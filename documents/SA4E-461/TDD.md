# Technical Design Document
## SA4E-461 Wave 2 — KB Semantic Search thật: Hybrid RRF (BM25 + vector + graph) + Context Packaging + Tenant Isolation 3 Legs

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-461` (issue id 14349; Epic `SA4E-459`) |
| Title | KB semantic search thật — hybrid RRF (BM25 + vector + graph) + context packaging + tenant isolation |
| Author / version / date | SA Agent / **2.2** / 2026-12-19 |
| Status | Draft for SM, QA, DevOps and Security review — **v2.2 security amendment (C7 extension: `/mcp` edge strip per Security v2.1 review `11561ac2`)** |
| Security amendment | **v2.1 per `SECURITY-REVIEW.md` v2.0 (`b31406f6`) + `SECURITY-ASSESSMENT.md` v2.0 — CONDITIONAL PASS, conditions C1–C8.** Fixes SEC-461-01 (MAJOR) / SEC-461-02 (MAJOR) / SEC-461-03 (MINOR) — verified LIVE cross-tenant defects on the shipped tool surface (SM code-verified 2026-12-19). **AC2.6 scope extended: 3 legs + TOOL SURFACE; AC2.6/C4 closure REQUIRES condition C7 (§5.6, §6.7).** Direction A: Wave 2 DEV absorbs the security-fix lot BEFORE hybrid-surface exposure |
| Requirements | `documents/SA4E-461/BRD.md` (v2.0, commit `d37a791b`, verbatim) + `documents/SA4E-461/FSD.md` (v2.1, commit `f3072bbd` — ICT 55 rows, §5.2/§6.1 isolation, S-1…S-13; v2.0 baseline `779d9fde` superseded) |
| Jira source of truth | `C:/Users/ASUS/AppData/Local/Temp/opencode/jira-SA4E-461-verbatim.md` (fetch 2026-12-19 qua MCP, issue id 14349, 0 comments) — AC2.1–AC2.11 verbatim |
| Code baseline | branch `SA4E-445`; package version `1.56.0` (`backend/package.json` — verified) |
| Release rule | no version bump, tag, merge, push or VSIX publication |
| Write target | `sa4e_db_uat` only — `sa4e_db` (prod) ZERO-WRITE on vector/KB data in Wave 2 |
| Discrepancies | **Inline §8 + `documents/SA4E-461/DISCREPANCY.md` (v2.0)** — 2 High (DISC-H1: `knowledge_entries.project` column trong FSD không khớp schema thật — cột thật là `project_id` đã tồn tại + đã index; DISC-H2: anchor `KB_CHUNK_*` codes trỏ sai file `vector/cli-error-codes.ts`, thật ở `migrations/chunk/cli-error-codes.ts`) + 4 Medium + 2 Low. DISC-1/DISC-2 của TDD v1.1 là **predicate-scope legacy — superseded** (xem §8.2) |
| Roles | SA author; SM approver; DEV implementer; QA evidence; DevOps migration/backup; Security threat review |
| Freshness | build/version verify: `npm run build --prefix backend` + `Select-String backend/package.json '"version"'` → `1.56.0` |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | SA Agent – Solution Architect | TDD v2.0 scope rewrite: hybrid RRF retrieval design, 3-leg isolation, migration 020, tool-fix, degrade; verify mọi file:line anchor bằng đọc code thật. **v2.1: security amendment per C7 — SEC-461-01/02/03 fix design (§5.6), AC2.6 scope mở rộng 3 legs + tool surface, C7 gate + C8 note (§6.7), tool-surface test vectors (§7.6); mọi anchor verify lại bằng đọc code thật (2026-12-19)** |
| Peer Reviewer | SM – Scrum Master | Approve scope rewrite; confirm mapping predicate-isolation v1.x → AC2.6 sub-design |
| Reviewer | Security Agent | Verify 3-leg isolation design đóng C4/B-20; review fail-closed chain + audit attribution |
| Reviewer | QA Agent | Verify test strategy per AC2.1–AC2.11; recall measurement design |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-19 | SA Agent | Initiate document — predicate project_id/scope isolation design cho vector read path (scope v1.x, theo BRD/FSD v1.x) |
| 1.1 | 2026-12-19 | SA Agent | Micro-amend; references DISCREPANCY.md (DISC-1 trust tier, DISC-2 cardinality 0..1) — **file DISCREPANCY.md không tồn tại trong dossier; reference cũ đã stale** |
| 2.0 | 2026-12-19 | SA Agent | SCOPE REWRITE per BRD v2.0/FSD v2.0 — hybrid RRF retrieval (query-embed, 3-leg, RRF fusion, filters, context packaging, tool-fix, degrade), migration 020 (project_id isolation), predicate isolation folded as AC2.6 sub-design. Replaces v1.1 predicate-only scope (misattribution remediation). |
| 2.1 | 2026-12-19 | SA Agent | Amend per Security C7 (SEC-461-01/02/03 verified MAJOR cross-tenant): bind kb_graph_query project_id to authenticated context; fix propagateScope outer-wins / deep stripReservedKeys; graph-fallback project filter; AC2.6 scope extended to 3 legs + tool surface; C7 gate; tool-surface test requirements. Direction A (Wave 2 absorbs fixes). |
| 2.2 | 2026-12-19 | SA Agent | Per Security v2.1 review (`11561ac2` — SECURITY-REVIEW §5.8/§8.1 + ASSESSMENT §2.3/§5.2 Q6): FIX-461-02 mở rộng — edge strip thứ 2 tại `mcpServer.ts` CallTool handler (§5.6.2 point 4, đóng residual loophole SEC-461-08 trên `/mcp` transport); test vector TS-5b; TS-7 wording correction (depth-cap residual inert); Q6 answer (§5.6.5); SEC-461-04 disposition D1–D3 sync (§9); §6.1 point 2 claim corrected (2 edges). Không đổi scope ngoài các mục trên — v2.1 giữ nguyên là baseline đã APPROVED. |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the technical design in this TDD |
| | ☐ I agree and confirm the technical design in this TDD |

---

## 1. Introduction

### 1.1 Purpose

This TDD specifies **HOW to implement** the Wave 2 KB semantic search of `SA4E-461` as scoped by the **real** Jira issue 14349 (AC2.1–AC2.11) in **BRD v2.0** and **FSD v2.1** (ICT 55 rows; v2.0 superseded). It is a full scope rewrite of TDD v1.1: v1.x scoped the story to "predicate project_id/scope trên vector read path" (AC1.1–AC1.15) — those ACs **do not exist** in Jira issue 14349 (SM audit 2026-12-19; mapping register: BRD v2.0 §11.3). The predicate isolation design of v1.x is **not discarded**: it is folded as the **AC2.6 sub-design** (tenant isolation vector leg, extended to BM25 + graph legs) per User decision A (BRD v2.0 §1.5.2).

Wave 2 delivers, for the KB/memory subsystem (`backend/src/modules/memory`):

1. **Query embedding path** (AC2.2) — query text embedded by the SAME model used at index time (`EmbeddingService`), with a fail-closed model+dimension guard.
2. **3-leg hybrid retrieval** (AC2.1/AC2.3/AC2.6) — vector leg (exact cosine over Wave 1 chunk vectors), BM25/FTS leg, graph leg (now with ranking), each with a **mandatory fail-closed project/scope predicate**.
3. **RRF fusion** (AC2.3) — `fuseRankedList` + RRF_K=60; KB composite score (Temporal/Confidence/Superseded/Outcome) preserved alongside RRF.
4. **Filters + filter-before-paging** (AC2.3/AC2.4) — 9 filter types; filters applied BEFORE paging (anti-starvation).
5. **Context packaging** (AC2.5) — `BudgetAllocator` progressive disclosure + `TokenBudgetManager`; every segment carries a source label (file + page/heading + chunk id) for Phase 3 citations.
6. **Tool-description sync** (AC2.7/AC2.8) — `mem_search` description ↔ code diff = 0; `kb_graph_query` ranking; `find_tools` threshold applied; explicit zero-result error.
7. **Dual-engine parity** (AC2.9) — BM25 + vector legs behave equivalently on SQLite and PostgreSQL; curated-context `knowledge_fts` parity fix.
8. **Degrade with log** (AC2.10) — vector leg error → lexical-only **WITH structured log**, never silent.
9. **Test strategy** (AC2.11) — unit + integration test per AC; recall measured on a Vietnamese paraphrase question set.
10. **Migration 020** (AC2.6 enabler) — `project_id` predicate column on `knowledge_chunk_vector`, forward-only, ledger-governed, UAT-only.

**v2.1 security amendment (per SECURITY-ASSESSMENT v2.0 condition C7).** Security review v2.0 (`b31406f6`) verdict CONDITIONAL PASS với 2 MAJOR + 1 MINOR finding trên tool surface **đã ship** — chính là surface mà hybrid search Wave 2 đi qua và mở rộng:

- **SEC-461-01 (MAJOR, LIVE)** — `kb_graph_query` handler tin `args.project_id` do caller kiểm soát (`kb-graph-handlers.ts:16`, verified) thay vì trusted context ⇒ cross-tenant graph read trên corpus thật (135,125 nodes / 7 projects — SECURITY-REVIEW §3.2 read-only probe).
- **SEC-461-02 (MAJOR, LIVE)** — `propagateScope` inner-wins (`OrchestrationModule.ts:176-181`, verified; comment `:170` "inner wins on conflict") + `stripReservedKeys` chỉ strip top-level (`tools.ts:120`) ⇒ caller nhét scope keys vào nested args của `execute_dynamic_tool` override scope đã stamp ⇒ cross-tenant `mem_search`/`mem_get`/`mem_crud`.
- **SEC-461-03 (MINOR, LIVE-conditional)** — graph fallback không project filter (`graph-fallback.ts:90`) + neighbour scan toàn cục (`:136-148`).

TDD v2.0 §6.2 khẳng định "handler không tin body override" — **claim đó SAI với code shipped** (SEC-461-01/02). v2.1 amend: (1) **AC2.6 scope đúng lại** — tenant isolation phải phủ **CẢ 3 legs (vector/BM25/graph) + TOOL SURFACE**, closure REQUIRES C7; (2) fix design cho cả 3 findings (§5.6 — SA thiết kế, DEV implement); (3) C7 gate + C8 verification note (§6.7); (4) tool-surface test vectors cho QA/STC (§7.6). **Direction A (quyết định SM): Wave 2 DEV ABSORB security-fix lot — C7 = prerequisite lot TRƯỚC hybrid-surface lot (§5.6.4), không scope hẹp AC2.6.**

### 1.2 Scope

**In scope — 6 Jira scope items → design deliverables (this TDD):**

| # | Jira scope item (verbatim file) | TDD design section |
|---|--------------------------------|--------------------|
| S1 | Embed query — đúng `EmbeddingService`/model lúc index; guard dimension+model fail-closed | §5.1.1 (IC-41) |
| S2 | Vector search trên KB chunk vectors — exact cosine, dimension guard, skip vector hỏng có log; brute-force MVP, O(n) ghi nhận | §5.1.2 (IC-42), §2.4 |
| S3 | Hợp nhất hybrid RRF — `fuseRankedList` + RRF_K=60; composite score giữ nguyên | §5.1.5 (IC-45) |
| S4 | Top-k + filters (9 loại) + filter-before-paging chống starve | §5.1.6 (IC-46/IC-47) |
| S5 | Đóng gói ngữ cảnh — `BudgetAllocator` + `TokenBudgetManager` + nhãn nguồn từng segment | §5.1.7 (IC-48) |
| S6 | Sửa lệch: mem_search description / kb_graph_query ranking / find_tools threshold / explicit zero-result / PG parity / graph fallback | §5.1.8–§5.1.12 (IC-49…IC-55) |
| S7 | Tenant isolation **cả 3 legs (BM25/vector/graph) + TOOL SURFACE** (`kb_graph_query` scope binding, `execute_dynamic_tool` scope handling) + two-project test 2 engines + tool-surface vectors — **AC2.6 sub-design; v2.1: closure REQUIRES C7** | §5.2, §5.6, §6.1, §7.6, §4 (migration 020) |
| S8 *(v2.1 — C7; v2.2 mở rộng)* | **Security-fix lot**: FIX-461-01 (`kb_graph_query` bind trusted context), FIX-461-02 (deep strip + `_projectContext` reserved + propagateScope outer-wins + **edge strip thứ 2 tại `mcpServer.ts` CallTool — v2.2, §5.6.2 point 4**), FIX-461-03 (graph fallback project filter + id-batched neighbour) — **prerequisite lot TRƯỚC hybrid-surface exposure** (Direction A). Test vectors TS-1…TS-7 + **TS-5b** (§7.6) | §5.6, §6.7 (C7 gate) |

**Out of scope (Jira §Out of scope + BRD v2.0 §1.2):**

| # | Item | Disposition |
|---|------|-------------|
| O1 | pgvector / ANN index cho KB search | Brute-force MVP accepted (BR-W2-13); O(n) ghi nhận tại §5.1.2. Lưu ý: index HNSW `idx_kcv_embedding_hnsw` đã tồn tại từ migration 010 (`010-add-knowledge-chunk-ddl.ts:60`) nhưng Wave 2 KHÔNG dùng ANN path |
| O2 | Generation + citations (Phase 3) | Wave 2 chỉ giao packaged context có nhãn nguồn làm đầu vào cho `SA4E-462` |
| O3 | Rerank LLM/cross-encoder (Phase 3) | Out |
| O4 | Any write to production `sa4e_db` vector/KB data | ZERO-WRITE; `sa4e_db_uat` là môi trường writable duy nhất |
| O5 | Version bump / tag / merge / push / VSIX | Release giữ nguyên `1.56.0` |
| O6 | New user-facing UI | Không có UI mới — deliverable là tool surface + internal services |
| O7 | Web ingest | Theo dõi duy nhất tại `SA4E-478` (AC1.8/AC1.9 v1.x đã LOẠI BỎ — không tồn tại trong Jira thật) |
| O8 | Second D44 dossier / separate BRD | One BRD + one FSD per story |

**C5/B-21** (`/api/v1/enrich` auth exemption): **CARRY** sang enrich backlog ticket — KHÔNG phải gate Wave 2, KHÔNG phải AC (BRD v2.0 §1.4/§1.5.3).

### 1.3 Technology stack (verified from `backend/package.json` + source)

| Layer | Technology | Version / evidence |
|-------|-----------|--------------------|
| Language | TypeScript (ESM) | `backend/package.json` devDeps TS `5.5.0` |
| HTTP/MCP framework | Hono | `^4.13.14` (`backend/package.json`) |
| Runtime | Node.js | `22.x` (Wave 1 baseline) |
| Databases | PostgreSQL + pgvector / SQLite (dual-engine) | `pg ^8.23.0`; pgvector shipped Wave 0' (`0.8.2`); HNSW `m=16, ef_construction=64` (`010-add-knowledge-chunk-ddl.ts:60`) |
| Embedding | `@huggingface/transformers` (local ONNX, LLM-independent) | `4.3.1`; model `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (`backend/src/modules/memory/vector/provenance.ts:23`); 384 dims (`backend/src/modules/memory/vector/bytea-to-vector.ts:13` — `EMBEDDING_DIMENSIONS = 384`) |
| Logging | pino | `^9.14.0` |
| Tests | Vitest | `^4.1.9`; configs `backend/vitest.config.ts`, `vitest.test.config.ts`, `vitest.e2e.config.ts` |
| Release | package version | `1.56.0` (verified — không bump) |

### 1.4 Design principles

1. **Reuse, do not redesign** — Jira §Scope chỉ định tái dùng `EmbeddingService`, `fuseRankedList`/RRF_K, `RRFMerger`, `CompositeScorer`, `BudgetAllocator`, `TokenBudgetManager`, filter-before-paging pattern, degrade pattern, `IsolationLayer`. Implementation **calls/wires** chúng; CẤM re-implement (FSD §2.2 P17–P25).
2. **Fail closed** — model/dimension lệch, predicate thiếu/mâu thuẫn → reject + log, không trả điểm sai, không partial results.
3. **Never silent** — degrade, leg error, packaging exclusion đều có log/manifest entry nhìn thấy được (AC2.10, IC-48, IC-55).
4. **Forward-only schema** — migration 020 không có rollback; recovery = corrective migration mới; boot path read-only (kế thừa C2 gate Wave 1).
5. **Every governed event attributed** — project + non-null actor (B-22 legacy).
6. **Dual-engine parity by construction** — engine-agnostic WHERE shapes + semantic assertions chạy cả 2 engines; tie tolerance documented (AC2.9).
7. **Code size budget** — TypeScript ≤ 200 dòng/file, ≤ 20 SLOC/hàm (repo standard); hybrid pipeline tách thành các module nhỏ §5.3.

### 1.5 Constraints

- Production `sa4e_db`: ZERO-WRITE trên vector/KB data; mọi apply migration/chunk corpus chỉ trên `sa4e_db_uat`.
- Version `1.56.0`; không tag/push/merge/VSIX.
- Không thêm HTTP route mới ngoài family R-01…R-16 (sub-design AC2.6); hybrid path đi qua **tool surface** (`mem_search`, `kb_graph_query`, `find_tools`) + internal services (FSD §3.2 TA note).
- Không sửa application code trong phase này (SA viết TDD; DEV implement ở Phase 5).
- BR-W2-04: RRF_K=60 là governed constant — không chỉnh per-request.
- BR-W2-05: composite score KB là thành phần ranking governed — không bị RRF thay thế.
- **C7 gate (v2.1)**: SEC-461-01/02/03 phải được fix + verify **TRƯỚC khi expose hybrid surface**; blocks AC2.6/C4 closure (SECURITY-ASSESSMENT v2.0 §2.3 — §6.7, §5.6.4).
- **C8 verification (v2.1)**: production auth posture (`CODE_INTEL_REQUIRE_AUTH`/`KB_TOKEN_SECRET`/`CODE_INTEL_API_KEY`) phải được verify + document trước hybrid exposure; blocks exposure (SEC-461-07 — §6.7).

### 1.6 References

| Document | Location |
|----------|----------|
| Jira SA4E-461 verbatim — SOURCE OF TRUTH | `C:/Users/ASUS/AppData/Local/Temp/opencode/jira-SA4E-461-verbatim.md` (fetch 2026-12-19, issue id 14349) |
| BRD v2.0 (AC2.1–AC2.11, BR-W2-01…16, §11.3 mapping register) | `documents/SA4E-461/BRD.md` (commit `d37a791b`) |
| FSD v2.1 (ICT 55 rows, routes R-01…R-16, migration 020, S-1…S-13, TC-01…TC-19, §A traceability, §B diagrams; v2.0 `779d9fde` superseded by v2.1 `f3072bbd`) | `documents/SA4E-461/FSD.md` |
| Wave 1 TDD (migration 010 DDL, C2 gate, ledger) | `documents/SA4E-460/TDD.md` |
| Wave 1 BRD/FSD (chunk/vector metadata contract) | `documents/SA4E-460/BRD.md`, `documents/SA4E-460/FSD.md` |
| Security Assessment C1–C6 | `documents/SA4E-467/SECURITY-ASSESSMENT.md` (C4:190, C5:190 — "Before the next wave exposes the surface") |
| **Security Review v2.0 (Phase 3.7)** *(v2.1)* | `documents/SA4E-461/SECURITY-REVIEW.md` (commit `b31406f6`) — 7 findings (SEC-461-01…07), §8 mandatory amendments, verdict DESIGN APPROVED WITH MANDATORY AMENDMENTS |
| **Security Assessment v2.0 (Phase 5.7)** *(v2.1)* | `documents/SA4E-461/SECURITY-ASSESSMENT.md` — verdict CONDITIONAL PASS (design-level), conditions C1–C8 (§2.3: C7 :61, C8 :62); C7/C8 enter this TDD as §6.7 |
| BACKLOG-MINOR B-19…B-33 | `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` |
| TDD template | `documents/templates/TDD-TEMPLATE.md` |
| Two-project isolation test template | `backend/src/modules/memory/__tests__/SA4E-331-CrossProjectIsolation.test.ts` (verified exists) |
| Diagrams (draw.io + PNG) | `documents/SA4E-461/diagrams/` — `hybrid-rrf-fusion-flow`, `context-packaging-flow`, `predicate-iscovery`, `two-project-isolation-test`, `wave2-data-model-erd` |

---

## 2. System Architecture

### 2.1 Architecture overview

Wave 2 biến **KB/memory search path (Half A)** thành hybrid, và **tái dùng — không viết lại — các primitives của Half B** (code-intel engine). Flow chính (BRD v2.0 §2.1 process map steps 1–10; FSD §2.5 E2E-HR1):

**query → embed (EmbeddingService, cùng model lúc index, guard fail-closed AC2.2) → 3 legs song song (vector cosine chunk vectors / BM25 FTS / graph có ranking — MỖI leg bind project filter fail-closed từ JWT) → RRF fuse (fuseRankedList RRF_K=60 + composite score giữ nguyên, không trộn cross-project) → 9 filters fail-closed → top-k + filter-before-paging → context packaging (BudgetAllocator + TokenBudgetManager, nhãn nguồn từng segment) → response + audit.**

Nhánh degrade: vector leg lỗi → lexical-only KÈM LOG cấu trúc bắt buộc (AC2.10, IC-55).

![Hybrid RRF fusion flow](diagrams/hybrid-rrf-fusion-flow.png)

*[Edit in draw.io](diagrams/hybrid-rrf-fusion-flow.drawio)* — FSD §B.4: query → embed (model guard) → 3 legs (mỗi leg project filter S-11/S-12) → RRF fuse (S-13) → filters → filter-before-paging → packaging → response + audit; nhánh degrade lexical-only KÈM LOG.

![Context packaging flow](diagrams/context-packaging-flow.png)

*[Edit in draw.io](diagrams/context-packaging-flow.drawio)* — FSD §B.5: ranked results → metadata nguồn → BudgetAllocator progressive disclosure full → signature → reference → TokenBudgetManager charge → segments kèm nhãn nguồn → manifest (đầu vào Phase 3 citations).

Isolation sub-flow (AC2.6, predicate vector leg — thiết kế con v1.x được fold vào):

![Vector read path with project isolation](diagrams/predicate-iscovery.png)

*[Edit in draw.io](diagrams/predicate-iscovery.drawio)*

Two-project isolation test methodology (AC2.6/AC2.9):

![Two-project isolation test](diagrams/two-project-isolation-test.png)

*[Edit in draw.io](diagrams/two-project-isolation-test.drawio)*

### 2.2 Subsystem boundaries — reuse, do not mix

| Subsystem | Location | Wave 2 role |
|-----------|----------|-------------|
| **Half A — KB / memory** | `backend/src/modules/memory/**` | Nơi triển khai hybrid search path + predicate isolation 3 legs + migration 020. Đây là subsystem BỊ THAY ĐỔI. |
| **Half B — code-intel engine** | `backend/src/engine/**` | **KHÔNG đổi schema/behavior.** Chỉ cung cấp primitives được tái dùng nguyên trạng: `EmbeddingService`, `cosineSimilarity`/`fuseRankedList`/`RRF_K`, `RRFMerger`, `BudgetAllocator`, `TokenBudgetManager`, patterns vectorSearch/filter-before-paging/degrade. |

Ràng buộc (FSD §2.1 A1): hai subsystem có bảng riêng (`knowledge_*` vs `code_chunk`/`code_embedding`); hybrid path Wave 2 **chỉ** chạm Half A + import primitives Half B. Vi phạm = corrupt cả hai retrieval paths.

### 2.3 Component design (K11–K20 → files)

Components mới/sửa theo FSD §2.3 v2.0. Cột "File" là thiết kế — DEV tạo ở Phase 5:

| # | Component | New/modified | File (thiết kế) | Responsibility | Anchor pattern |
|---|-----------|--------------|-----------------|----------------|----------------|
| K11 | QueryEmbedder leg | modified | `backend/src/modules/memory/engine/hybrid/QueryEmbedGuard.ts` (new) + wire vào `HybridSearchService` | Embed query bằng đúng model index; guard model+dimension fail-closed + log | `backend/src/engine/parsers/embedding/EmbeddingService.ts:75-92` (generateEmbeddingDetailed — model provenance); `:66-68` (generateEmbedding) |
| K12 | VectorLeg | new | `backend/src/modules/memory/engine/hybrid/legs/VectorLeg.ts` | Exact cosine trên `knowledge_chunk_vector`; dimension guard; skip vector hỏng CÓ LOG; brute-force MVP | `backend/src/engine/retrieval/snapshot-retrieval.ts:94-120` (vectorSearch), `:111-113` (dimension guard), `:122-127` (skip + warn log) |
| K13 | BM25Leg / FTS | modified | `backend/src/modules/memory/engine/hybrid/legs/Bm25Leg.ts` + reuse `backend/src/modules/memory/engine/core.ts:57-79` | FTS lexical leg trên `knowledge_fts` (SQLite) / `tsvector_content` (PG); predicate bắt buộc; parity 2 engines | `backend/src/modules/memory/engine/core.ts:82-90` (engine dispatch), `:92-108` (SQLite), `:110-130` (PG) |
| K14 | GraphLeg | modified | `backend/src/modules/memory/engine/hybrid/legs/GraphLeg.ts` + sửa `backend/src/modules/kb-graph/service/graph-queries.ts` | Graph query CÓ RANKING (thay LIKE không ranking); project filter fail-closed; fallback mở rộng additive | `backend/src/modules/kb-graph/service/graph-queries.ts:17-20` (LIKE hiện tại), `:36` (ORDER BY label ASC — không ranking) |
| K15 | RRF fusion stage | new | `backend/src/modules/memory/engine/hybrid/HybridSearchService.ts` (fusion step) | `fuseRankedList` RRF_K=60 trên 3 legs; composite score attach sau fusion; không trộn cross-project (S-13) | `backend/src/engine/retrieval/retrieval-types.ts:124` (RRF_K=60), `:126-142` (fuseRankedList); `backend/src/modules/memory/evolution/CompositeScorer.ts:40-58` |
| K16 | Filter pipeline | new | `backend/src/modules/memory/engine/hybrid/HybridFilterPipeline.ts` | 9 filters fail-closed; filter-before-paging chống starve | `backend/src/engine/agent-tools/symbol-search.ts:89-98` (collectFiltered OVERFETCH pattern) |
| K17 | Packaging stage | new | `backend/src/modules/memory/engine/hybrid/ContextPackager.ts` | BudgetAllocator + TokenBudgetManager; nhãn nguồn từng segment; exclusion manifest | `backend/src/engine/context/budget-allocator.ts:18-61`; `backend/src/engine/context/token-budget-manager.ts:95-129` |
| K18 | Degrade handler | new | `backend/src/modules/memory/engine/hybrid/DegradeHandler.ts` | Vector leg lỗi → lexical-only KÈM LOG cấu trúc; response flag `degraded: true` | `backend/src/engine/agent-tools/symbol-search.ts:56-71` (degrade pattern) |
| K19 | Tool-description sync | modified | `backend/src/modules/memory/definitions/search.ts:8`; `backend/src/modules/kb-graph/kb-graph-tool-definitions.ts:8`; `backend/src/modules/orchestration/OrchestrationModule.ts:83-94` + `backend/src/modules/orchestration/MemoryToolSearchService.ts:30` | Description ↔ code diff = 0; kb_graph_query ranking; find_tools threshold | §5.1.8–§5.1.9 |
| K9/K10 | Migration 020 + two-project test | new | `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts` (+ `-ddl.ts`); `backend/src/modules/memory/__tests__/SA4E-461-TwoProjectIsolation.test.ts` | project_id column + index + guards; isolation test 2 engines × 3 legs + **tool-surface vectors TS-1…TS-7 (§7.6)** | Pattern migration 010: `backend/src/modules/memory/migrations/010-add-knowledge-chunk-ddl.ts`; test template: `backend/src/modules/memory/__tests__/SA4E-331-CrossProjectIsolation.test.ts` |
| K20 *(v2.1 — C7)* | **Security-fix lot** (FIX-461-01/02/03) | modified | `backend/src/modules/kb-graph/kb-graph-handlers.ts` · `kb-graph-tool-definitions.ts` · `service/graph-queries.ts` · `backend/src/server/routes/tools-scope.ts` · `tools.ts` · `backend/src/modules/orchestration/OrchestrationModule.ts` (propagateScope) · `backend/src/modules/memory/dispatchers/graph-fallback.ts` | Bind `kb_graph_query` project scope sang trusted context (SEC-461-01); deep-strip reserved scope keys + `_projectContext` reserved + propagateScope outer-wins (SEC-461-02); graph fallback project filter + id-batched neighbour (SEC-461-03). Design chi tiết: §5.6 | Anchors verified 2026-12-19: `kb-graph-handlers.ts:16,19` · `kb-graph-tool-definitions.ts:16` · `OrchestrationModule.ts:160,172-183` · `tools.ts:120,129` · `tools-scope.ts:13,33-35,75-88` · `graph-queries.ts:9-13,29-32,42-54` · `graph-fallback.ts:90,136-148` · `schema-ddl.ts:165-172` (graph_edges KHÔNG có project_id) |

Wiring point của hybrid path: `backend/src/modules/memory/dispatchers/search.ts:21-38` (`handleSearch`) — hiện tại gọi `engine.search` (FTS + composite only, `engine/core.ts:57-79`). Wave 2: `handleSearch` routes qua `HybridSearchService` (cùng dispatcher giữ audit B-22 `:44-50` + scope filter `:30-33`).

### 2.4 Reuse contracts — call/wire, CẤM viết lại (P17–P25, verified)

| Primitive | Verified anchor | Wave 2 usage |
|-----------|-----------------|--------------|
| `EmbeddingService.generateEmbeddingDetailed` | `backend/src/engine/parsers/embedding/EmbeddingService.ts:75-92` — trả `{vector, modelId}`; ONNX fail → degrade hash KÈM `logger.error` `:81-88` | Query embed; `modelId` là đầu vào guard IC-41. Lưu ý design: backend hash fallback (`modelId = 'sin-hash-fallback'`, `provenance.ts:26` `HASH_BACKEND_MODEL`) phải bị guard IC-41 REJECT khi làm query embed cho KB (KHÔNG phải model index) — xem §5.1.1 |
| `EmbeddingService.cosineSimilarity` | `EmbeddingService.ts:98-110` — throw `Vector dimension mismatch` | Không dùng trực tiếp cho leg (leg dùng bản Buffer float32 bên dưới); tham chiếu hành vi fail-on-mismatch |
| `cosineSimilarity` (Buffer float32) | `backend/src/engine/retrieval/retrieval-types.ts:101-119` — throw `EMBEDDING_DIMENSION_MISMATCH` `:102-104` | Vector leg similarity computation — reuse nguyên trạng |
| `RRF_K` + `fuseRankedList` | `retrieval-types.ts:124` (`RRF_K = 60`), `:126-142` (`fuseRankedList(fused, source, rankedIds)`; source union đúng `'lexical' \| 'vector' \| 'graph'`) | Fusion 3 legs KB — source union khớp đúng 3 legs; keyed by chunk id. Governed constant, không chỉnh per-request (BR-W2-04) |
| `RRFMerger` | `backend/src/engine/context/rrf-merger.ts:12-13` (class, `k = 60`), `:16-34` (`merge({code, memory, graph}, weights)`), `:36-55` (`addScores`) | Reuse trên **curated-context path** (đã wire: `curated-context-service.ts:64-67`). Design decision §5.1.5: KB 3 legs dùng `fuseRankedList` vì shape `{code, memory, graph}` + weights của `RRFMerger.merge` không khớp legs BM25/vector/graph — reshaping sẽ là redesign (DISC-L2) |
| `CompositeScorer` | `backend/src/modules/memory/evolution/CompositeScorer.ts:31-37` (strategies Temporal/Confidence/Superseded/Outcome/Predictive), `:40-58` (`computeCompositeScore(entry, ftsRank, options)`), `:68-85` (`calculateFinal` — multiplicative) | Composite score attach SAU fusion, giữ nguyên thành phần ranking (BR-W2-05). Đã được `core.ts:148-175` (`applyCompositeScoring`) sử dụng — hybrid path tái dùng cùng scorer |
| vectorSearch pattern | `snapshot-retrieval.ts:94-120` (exact cosine scan + dimension guard `:111-113` + sort/slice), `:122-127` (`hasExpectedSize` — skip vector hỏng với `logger.warn`) | Mẫu chuẩn VectorLeg (Jira Scope 2) — áp lên `knowledge_chunk_vector`; brute-force MVP |
| filter-before-paging pattern | `symbol-search.ts:89-98` (`collectFiltered` — overfetch loop: filter → nếu thiếu thì n = min(n×OVERFETCH, MAX_CANDIDATES) → lặp); `:83-87` (`applyFilters`) | FilterPipeline — filters áp trên tập ứng viên TRƯỚC paging (AC2.4) |
| degrade pattern | `symbol-search.ts:56-71` (`vectorIds` — catch → `vectorFailureLogger.warn` → return null → lexical-only; dedupe theo reason `:65-68`) | DegradeHandler (AC2.10). Design decision §5.1.12: hybrid log MỖI degrade event (không dedupe) — contract "log entry tồn tại" dễ assert hơn; pattern reference vẫn là `:56-71` |
| `BudgetAllocator` | `backend/src/engine/context/budget-allocator.ts:14-18` (class), `:18-61` (`allocate(results, maxTokens)` — progressive disclosure full/signature/reference + downgrade `:48-52`), `:63-65` (`estimateTokens`) | ContextPackager — gọi `allocate`; map chunk rows sang shape `MergedResult` (content/name/signature) trước khi gọi. CẤM viết lại disclosure logic |
| `TokenBudgetManager` | `backend/src/engine/context/token-budget-manager.ts:95-129` (`assemble(sections, budget)` — priority sort, included/excluded lists). FSD cite `:84-120` — anchor thật đã verify là `:95-129` (DISC-M3) | Packaging accounting từng section; `excluded` list = nền cho exclusion manifest |
| `IsolationLayer.buildReadFilter` | `backend/src/modules/memory/IsolationLayer.ts:23-55` — fail-closed `1=0` khi thiếu projectId `:27-29`; scope clauses WORKSPACE/PROJECT/SHARED `:34-49`; parenthesized OR-group `:51-54` | Predicate builder cho CẢ 3 legs (S-11/S-12 reuse — không phát minh predicate mới cho BM25/graph) |
| `buildScopeClause` / `buildScopeParams` | `backend/src/modules/memory/engine/MemoryEngineScopeTools.ts:78-89` — delegate sang `buildReadFilter` | Cách scope clause đi vào FTS query (đã wire trong `core.ts:67-70`) — BM25Leg reuse |
| `AuditService` / governed audit | `backend/src/modules/memory/dispatchers/search.ts:44-50` (`writeGovernedAudit` — operation SEARCH, projectId, scope, actor, sessionId) | Audit cho hybrid search (B-22) — reuse cùng sink |
| `jwtAuth` | `backend/src/server/routes/kb-vector-routes.ts:32` (`api.use('*', jwtAuth)`); `backend/src/server/middleware/jwt-auth.ts:89-100` (context commit) | Route guard family R-01…R-16 (sub-design AC2.6) — xem §6.2 về mapping claims (DISC-M4) |

### 2.5 Communication patterns

| From | To | Protocol | Pattern | Description |
|------|----|----------|---------|-------------|
| MCP caller / agent | `mem_search` dispatcher | MCP tool call | Sync | `handleSearch` (`dispatchers/search.ts:21`) → `HybridSearchService` |
| `HybridSearchService` | `EmbeddingService` | In-process call | Sync | Query embed + guard (IC-41) |
| `HybridSearchService` | VectorLeg / Bm25Leg / GraphLeg | In-process, `Promise.allSettled` | Parallel (3 legs) | Mỗi leg bind project predicate TRƯỚC khi chạy (S-11/S-12); leg reject → degrade/surface theo §5.1.12 |
| `HybridSearchService` | `fuseRankedList` + `CompositeScorer` | In-process | Sync | Fusion + composite attach (IC-45) |
| `HybridSearchService` | `ContextPackager` | In-process | Sync | Packaging + labels (IC-48) |
| `HybridSearchService` | Audit sink (`writeGovernedAudit`) | In-process | Sync (governed) | `KB_AUDIT_WRITE_FAILED` aborts operation (IC-11) |
| HTTP clients | `/api/v1/kb/vector|chunk|quarantine|audit` | REST + `jwtAuth` | Sync | Family R-01…R-16 (sub-design AC2.6), envelope `{data, error}` (`kb-vector-routes.ts:39-64`) |
| Query embed | ONNX runtime (local) | In-process | Sync | LLM-independent — query embed KHÔNG phụ thuộc LLM health (FSD §3.4) |
| `execute_dynamic_tool` | nested local tool (v2.1) | In-process | Sync | `propagateScope` — **outer-wins (FIX-461-02, §5.6.2)**: trusted scope keys đã stamp ở outer args OVERRIDE nested args caller-controlled; deep-strip tại edge (`tools.ts`) removes smuggled keys at mọi nesting level |

---

## 3. Data Model

> Logical model owned by FSD §4 (entity set + ERD — FSD v2.1; v2.0 baseline `779d9fde`). Section này là **physical design** đối chiếu schema THẬT đã verify.

### 3.1 Wave 1 foundation (migration 010 — verified DDL)

Nguồn DDL đã verify: `backend/src/modules/memory/migrations/010-add-knowledge-chunk-ddl.ts` (file tồn tại; migrations dir hiện có 001…010 — **020 CHƯA tồn tại**, là deliverable Wave 2).

| Table | Verified location | Relevance Wave 2 |
|-------|-------------------|------------------|
| `knowledge_chunk` | `010-add-knowledge-chunk-ddl.ts:34-38` (PG) / `:64-67` (SQLite) — `project_id TEXT NOT NULL`, `source_file_path`, `page`, `heading_path`, `chunk_index`, `masked`, `trust_tier`, `quarantine_state` | Nguồn metadata cho **source labels** (AC2.5) + nguồn backfill `project_id` cho vector rows |
| `knowledge_chunk_vector` | `:39-42` (PG: `embedding vector(384)`, CHECK dimensions=384, backend_kind='onnx', provenance constraints) / `:68-71` (SQLite BLOB) — **KHÔNG có cột `project_id`** | Bảng mà vector leg đọc (IC-42). Migration 020 thêm `project_id` (§4) |
| `knowledge_quarantine` | `:43-46` / `:72-75` — `project_id TEXT NOT NULL`, state/reason/review | Held chunks KHÔNG có vector row (DISC-2 Wave 1 cardinality 0..1) — không vào ứng viên leg nào |
| `kb_schema_ledger` | `:47-49` / `:76-78` — `version PK, name UNIQUE, applied_at, applied_by, backup_ref, statement_count, checksum` | Ledger row cho migration 020 (§4.4) |
| Indexes 010 | `:50-60` (PG) / `:79-84` (SQLite) — gồm `idx_kc_project_state` (knowledge_chunk), `idx_kcv_model`, `idx_kcv_needs_reindex`, `idx_kcv_hash`, `idx_kq_project_state`, `idx_memory_audit_project_created`, `idx_search_log_project_created`, **`idx_kcv_embedding_hnsw` HNSW m=16 ef_construction=64 vector_cosine_ops `:60`** | Wave 2 thêm `idx_kcv_project_id` (§4). HNSW có sẵn nhưng ANN OUT OF SCOPE (O1) — brute-force MVP |
| Attribution columns (B-22) | `:87-108` — `memory_audit.project_id/actor/actor_source`, `search_log.project_id/actor/actor_source/scope/entry_id`; backfill `:111-118` | Audit cho hybrid search dùng cùng các cột này |

**Bảng entry-level (không đổi trong Wave 2):**

| Table | Verified location | Ghi chú |
|-------|-------------------|---------|
| `knowledge_entries` | `backend/src/modules/memory/schema/tables.ts:2-27` — **đã có `project_id TEXT DEFAULT NULL`** (KHÔNG phải cột `project`; cột này do `MigrationRunner.ts:44` thêm) | Scope predicate dùng cột `project_id` hiện có — xem DISC-H1 (§8.1). Column nullable → hybrid path coi thiếu project context là lỗi caller (IC-52), không phải lỗi dữ liệu |
| `knowledge_fts` (FTS5 virtual + triggers) | `tables.ts:29-48` — `tokenize='porter unicode61'`, content=knowledge_entries | BM25 leg SQLite. **SQLite-only** — PG dùng `tsvector_content` (`engine/core.ts:119-122`); đây là gốc của parity gap IC-53 |
| `knowledge_vectors` (entry-level vectors) | `schema/tables.ts` + write point duy nhất `backend/src/modules/memory/task-queue/code-summary.ts:130-137` (`generateEmbeddingDetailed` + `persistLiveEmbedding`); read point duy nhất hiện nay `backend/src/admin/db/kb-embeddings.ts:77-90` (admin visualize) | **Vector leg Wave 2 KHÔNG đọc bảng này** — leg đọc `knowledge_chunk_vector` (chunk vectors Wave 1). `knowledge_vectors` giữ nguyên cho artefact benchmark 467 (B-30: entry-level path là primitive được giữ bất biến) |
| `graph_nodes` / edges | `backend/src/modules/kb-graph/service/graph-queries.ts:34-39` (SELECT FROM graph_nodes) | Graph leg; có cột `project_id` (filter optional hiện tại `:29-32` — Wave 2 bắt buộc) |

### 3.2 Migration 020 changes (thiết kế vật lý)

| Change | Target | Rationale |
|--------|--------|-----------|
| Thêm cột `project_id TEXT` vào `knowledge_chunk_vector` + backfill từ `knowledge_chunk.project_id` + index `idx_kcv_project_id` | `knowledge_chunk_vector` | Predicate pushdown không cần JOIN trên ANN/exact scan path; parity SQLite/PG (FSD IC-15/IC-29). Backfill toàn phần vì `knowledge_chunk.project_id` là NOT NULL (010 DDL `:35`) |
| **KHÔNG thêm cột `project` vào `knowledge_entries`** | `knowledge_entries` | Schema thật đã có `project_id` (nullable) + indexes `idx_ke_project_id`, `idx_ke_scope_project` (`backend/src/modules/memory/schema/indexes.ts:40-41`; `MigrationRunner.ts:44-46`). FSD nói "add `project` column" là **lỗi mô tả** → DISC-H1 (§8.1). Scope predicate dùng cột hiện có qua `IsolationLayer.buildReadFilter` (đã filter `project_id` + scope clauses) |
| Không có migration nào khác cho hybrid retrieval | — | Chunk vectors đã tồn tại từ Wave 1; packaging không cần schema mới (nhãn nguồn đọc từ `knowledge_chunk`). Schema change cho fusion/packaging metadata nếu phát sinh → đi theo reindex path (BR-W2-16), SA ownership |

**Design alternative đã cân nhắc (recorded):** JOIN `knowledge_chunk_vector → knowledge_chunk WHERE kc.project_id = ?` thay vì thêm cột denormalized. Chọn **thêm cột** theo FSD vì: (a) predicate pushdown trực tiếp trên exact-scan path (ít JOIN hơn trên brute-force O(n)); (b) parity SQLite đơn giản hơn (SQLite exact scan là đường chính); (c) FSD IC-15/IC-29 ràng buộc cột tồn tại. Chi phí: một cột denormalized phải nhất quán — đảm bảo bởi backfill một lần + write-path stamp từ `knowledge_chunk.project_id` (cùng transaction, cùng project).

### 3.3 Indexes (Wave 2 additions)

| Index | Columns | Access pattern | Verified precondition |
|-------|---------|----------------|----------------------|
| `idx_kcv_project_id` | `knowledge_chunk_vector(project_id)` | Predicate injection `WHERE project_id = ?` trước exact-scan (IC-01/IC-02; IX-6/IX-7 FSD) | Bảng + cột mới từ 020 |
| (đã có) `idx_ke_project_id`, `idx_ke_scope_project` | `knowledge_entries(project_id)`, `(scope, project_id)` | Scope predicate trên entries (IX-8 FSD) | `schema/indexes.ts:40-41` — KHÔNG tạo trùng |
| (đã có) `idx_kc_project_state`, `idx_kq_project_state`, `idx_memory_audit_project_created`, `idx_search_log_project_created` | 010 DDL `:50-60` | Quarantine/audit listing (IX-9/IX-10 FSD) | KHÔNG tạo trùng |

### 3.4 ERD

![Wave 2 Data Model ERD](diagrams/wave2-data-model-erd.png)

*[Edit in draw.io](diagrams/wave2-data-model-erd.drawio)* — FSD §4.1 Figure 4-1: entity set với predicate columns highlight (yellow); cardinalities `knowledge_entries` 1..N `knowledge_chunk`; `knowledge_chunk` 1..0..1 `knowledge_chunk_vector` (DISC-2 Wave 1: đúng 1 vector row cho chunk published, 0 rows cho quarantined/blocked/model-mismatched chunk).

---

## 4. Migration Plan — Migration 020 (AC2.6 enabler)

> Pattern theo migration 010 Wave 1: **forward-only, additive, ledger-governed, C2 guards, backup-verified apply, UAT-only**. `CREATE EXTENSION` KHÔNG nằm trong migration (pgvector thuộc environment pre-flight — `010-add-knowledge-chunk-ddl.ts:8-9`).

### 4.1 Identity + guards

| Attribute | Value |
|-----------|-------|
| File | `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts` + `020-add-knowledge-chunk-project-id-ddl.ts` (new — DEV Phase 5) |
| Ledger version | `20`; ledger name `add_knowledge_chunk_project_id` (`kb_schema_ledger` — `010-add-knowledge-chunk-ddl.ts:47-49`) |
| Guard codes | `KB_CHUNK_PROD_NOT_ALLOWED`, `KB_CHUNK_SCHEMA_MISMATCH`, `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED`, `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` — **nguồn thật: `backend/src/modules/memory/migrations/chunk/cli-error-codes.ts:11, :15, :17, :18`** (KHÔNG phải `vector/cli-error-codes.ts` như FSD P12/P13 cite — DISC-H2, §8.1) |
| Apply command | Mở rộng CLI Wave 1: `npm run kb:chunk:migrate:apply` (plan → apply → verify); yêu cầu `KB_CHUNK_ALLOW_WRITE=1` + `KB_CHUNK_BACKUP_VERIFIED=1`; `KB_CHUNK_ALLOW_PROD=1` CHỈ với prod run được User duyệt tường minh (mặc định: refuse `KB_CHUNK_PROD_NOT_ALLOWED`) |
| Rollback | **KHÔNG có** — `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` (`010-add-knowledge-chunk-ddl.ts:6`). Recovery = corrective migration version mới ghi ledger |
| Idempotency | Chạy 2 lần giữ nguyên schema (COM-3): `ADD COLUMN IF NOT EXISTS` (PG) / column-probe (SQLite); `CREATE INDEX IF NOT EXISTS`; backfill `WHERE project_id IS NULL` |
| Migration number | 020 theo FSD/K9. Lưu ý BACKLOG-MINOR **B-1** nói "số migration kế tiếp = 011" (cho `idx_ke_source_prefix` tương lai) — 020 > 011 không xung đột, nhưng DEV phải confirm 011–019 chưa được reserve trước khi ghi ledger (DISC-L1, §8.1) |

### 4.2 DDL — PostgreSQL

```sql
-- 020-add-knowledge-chunk-project-id (PostgreSQL) — forward-only, additive.
-- Step 1: thêm cột nullable trước (tránh full-table rewrite lock khi SET NOT NULL trực tiếp)
ALTER TABLE knowledge_chunk_vector ADD COLUMN IF NOT EXISTS project_id TEXT;

-- Step 2: backfill từ chunk chủ sở hữu (knowledge_chunk.project_id là NOT NULL theo 010 DDL
--         => backfill là toàn phần; hàng không backfill được => Step 3 fail LOUD, đúng fail-closed)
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
-- và đã indexed (idx_ke_project_id / idx_ke_scope_project — schema/indexes.ts:40-41).
-- Scope predicate dùng cột hiện có (DISC-H1).

-- Ledger row (cùng transaction, sau khi statements thành công):
-- INSERT INTO kb_schema_ledger (version, name, applied_at, applied_by, backup_ref,
--                               statement_count, checksum)
-- VALUES (20, 'add_knowledge_chunk_project_id', NOW(), <actor non-null>, <backup ref>,
--         <statement count>, <sha256 của ordered statement list>);
```

### 4.3 DDL — SQLite

```sql
-- 020-add-knowledge-chunk-project-id (SQLite) — forward-only, additive.
-- Column-probe trước (pattern idempotent Wave 1 — TDD SA4E-460 §4.5, ref 009-pending-task-backlog.ts:63-75):
--   SELECT 1 FROM pragma_table_info('knowledge_chunk_vector') WHERE name = 'project_id';
-- Nếu CHƯA có:
ALTER TABLE knowledge_chunk_vector ADD COLUMN project_id TEXT;

-- Backfill (toàn phần — knowledge_chunk.project_id NOT NULL):
UPDATE knowledge_chunk_vector
   SET project_id = (SELECT kc.project_id FROM knowledge_chunk kc
                      WHERE kc.id = knowledge_chunk_vector.chunk_id)
 WHERE project_id IS NULL;

-- SQLite KHÔNG hỗ trợ ALTER COLUMN SET NOT NULL → ràng buộc NOT NULL được thực thi bởi:
--   (a) write-path stamp (chunk writer luôn set project_id từ knowledge_chunk.project_id);
--   (b) reconciler/health check xác nhận backfill completeness (0 row NULL) — drift =>
--       KB_CHUNK_SCHEMA_MISMATCH (health 503, fail-closed — pattern 010/memory-db-bootstrap.ts:117).

CREATE INDEX IF NOT EXISTS idx_kcv_project_id ON knowledge_chunk_vector(project_id);

-- Ledger row tương tự PostgreSQL (cùng version 20, cùng checksum semantics).
```

### 4.4 Boot-path policy (020 controlled-only)

- Boot path hiện tại (`backend/src/modules/memory/memory-db-bootstrap.ts:41-45`): `initSqliteSchema` → `runVersionedMigrations` (chỉ 001–007, `:75-95`) → `reconcileChunkSchemaReadOnly` (read-only, `:97-104`) → `ensurePostgresFts`. Migration 009/010 đã được tách khỏi boot (comment `:92-94`: "migration 009 is CONTROLLED-ONLY — the boot path never applies it (and never applies 010)").
- **020 theo đúng pattern đó**: boot KHÔNG apply 020; reconciler mở rộng so chiếu version 20 với ledger (read-only). Mismatch → `KB_CHUNK_SCHEMA_MISMATCH` throw (`memory-db-bootstrap.ts:117`) → memory module not-ready, `/health` 503, process giữ nguyên để serve diagnostics (hành vi C2 đã chốt SM — B-29). Boot mutation bị phát hiện → `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` (test pattern: `migrations/chunk/__tests__/kb-chunk-boot-scan.test.ts:50`).

### 4.5 Execution + verification (UAT-only)

| Step | Action | Guard |
|------|--------|-------|
| 1 | `npm run kb:chunk:migrate:plan` — xem verdict + statement count + checksum | dry-run, zero writes |
| 2 | Backup UAT + verify (`KB_CHUNK_BACKUP_VERIFIED=1`) | B-27 pre-flight: thiếu cột 009 → refuse `KB_CHUNK_PREREQUISITE_MISSING` |
| 3 | `npm run kb:chunk:migrate:apply` (target `sa4e_db_uat`) — transaction đơn: statements + ledger row | `KB_CHUNK_PROD_NOT_ALLOWED` nếu prod; refuse nếu prod chưa approval |
| 4 | `npm run kb:chunk:migrate:verify` + reconciler read-only | ledger ↔ live schema; `KB_CHUNK_SCHEMA_MISMATCH` nếu drift |
| 5 | EXPLAIN shapes (trước/sau trên UAT): `EXPLAIN SELECT ... FROM knowledge_chunk_vector WHERE project_id = ? AND needs_reindex = false` → kỳ vọng index scan `idx_kcv_project_id`; capture `information_schema.columns` + `PRAGMA table_info` làm evidence (Wave 1 precedent: "DDL validated against repository sources, not live catalogue — capture before apply") | — |
| 6 | **Prod `sa4e_db`: ZERO-WRITE** — migration 020 KHÔNG apply trên prod trong Wave 2. Prod apply (nếu sau này) = hành động riêng cần User approval + DPG/RLN | GOV-1/GOV-2 |

---

## 5. Interface Design — Implementation contracts (IC-41…IC-55 hybrid + IC-01…IC-40 sub-design)

> FSD v2.1 §3.1 định nghĩa 55 ICT rows (v2.0 baseline giữ nguyên bộ ICT). Section này là **implementation design** cho từng contract — mô tả wiring cụ thể + quyết định SA, với anchor file:line ĐÃ VERIFY bằng đọc code thật (không bê nguyên văn FSD).

### 5.1 Hybrid retrieval contracts (IC-41…IC-55)

#### 5.1.1 IC-41 — Query embed guard (AC2.2)

**Contract:** query vector dùng đúng model lúc index; lệch model/dimension → fail-closed + log, KHÔNG trả điểm sai.

**Thiết kế — `QueryEmbedGuard.ts`:**

1. Embed query: `EmbeddingService.generateEmbeddingDetailed(queryText)` (`EmbeddingService.ts:75-92`) → `{vector, modelId}`.
2. Guard 3 điều kiện (mỗi điều kiện fail → log cấu trúc `[operation, reason, timestamp, actor]` + refuse, terminal cho query đó):
   - **Model identity:** `modelId !== DEFAULT_ACTIVE_MODEL` (`provenance.ts:23` — `Xenova/paraphrase-multilingual-MiniLM-L12-v2`) → `EMBEDDING_MODEL_MISMATCH`. **Đặc biệt reject `sin-hash-fallback`** (`provenance.ts:26`): ONNX fail lúc query-time sẽ degrade sang hash (`EmbeddingService.ts:81-88`) — vector hash KHÔNG cùng không gian với vector index ⇒ phải fail-closed, không được trả điểm sai (đúng tinh thần AC2.2 "không trả kết quả sai"; đây là quyết định SA làm rõ hành vi ONNX-degrade ở query path).
   - **Dimension:** `vector.length !== EMBEDDING_DIMENSIONS` (`bytea-to-vector.ts:13` — 384) → `EMBEDDING_DIMENSION_MISMATCH`.
   - **Backend kind:** kết quả chỉ admissible khi `backend_kind = 'onnx'` (invariant 010 DDL `ck_knowledge_chunk_vector_backend`).
3. Log event: `QUERY_EMBED_GUARD_REJECT` ở mức `error` (pino), fields `operation, reason, timestamp, actor (B-22), project_id`.
4. Không có silent re-embed bằng model khác — mọi đường dẫn im lặng là vi phạm (test TC-18).

**Envelope error:** `{ data: null, error: { code: 'EMBEDDING_MODEL_MISMATCH' | 'EMBEDDING_DIMENSION_MISMATCH', message } }`.

#### 5.1.2 IC-42 — Vector leg (AC2.1/AC2.2/AC2.10)

**Contract:** cosine similarity trên KB chunk vectors; dimension guard; skip vector hỏng CÓ LOG; brute-force MVP.

**Thiết kế — `legs/VectorLeg.ts`:**

1. **Nguồn dữ liệu:** `knowledge_chunk_vector` JOIN `knowledge_chunk` (metadata nguồn + project_id). KHÔNG đọc `knowledge_vectors` (entry-level — giữ cho benchmark 467, B-30).
2. **Candidate query (cả 2 engines, brute-force MVP):**
   ```sql
   SELECT kcv.chunk_id, kcv.embedding
     FROM knowledge_chunk_vector kcv
    WHERE kcv.project_id = ?            -- predicate fail-closed (IC-01/IC-02; 1=0 nếu thiếu)
      AND kcv.needs_reindex = false
      AND kcv.dimensions = 384
      AND kcv.model = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2'
   ```
   PG: `embedding` là `vector(384)` → decode về float32 bytes rồi dùng `cosineSimilarity` Buffer (`retrieval-types.ts:101-119`). SQLite: BLOB → cùng hàm. **Brute-force O(n) chấp nhận theo Jira** (BR-W2-13) — ghi nhận giới hạn vào tài liệu kiến trúc (M6 DoD); ANN/HNSW (`idx_kcv_embedding_hnsw` 010 `:60`) là optimization tương lai, OUT OF SCOPE (O1).
3. **Dimension guard:** query vector khác 384 dims → `cosineSimilarity` throw `EMBEDDING_DIMENSION_MISMATCH` (`retrieval-types.ts:102-104`) — leg không bắt lỗi này, để raise lên HybridSearchService → guard IC-41 đã chặn trước đó; double-defense.
4. **Skip vector hỏng CÓ LOG:** stored vector có `byteLength ≠ 384×4` → skip row đó + `logger.warn({chunkId, bytes, expectedBytes}, ...)` — đúng pattern `snapshot-retrieval.ts:122-127` (`hasExpectedSize`). Không truncate, không trả điểm sai.
5. **Output:** ranked list `chunk_id` theo similarity desc (overfetch size = limit × OVERFETCH cho filters — §5.1.6).
6. **Lỗi leg:** exception/timeout → `Promise.allSettled` rejection → DegradeHandler (§5.1.12, IC-55).

#### 5.1.3 IC-43 — BM25/FTS leg (AC2.3/AC2.9)

**Contract:** lexical leg có project/scope filter **fail-closed**; parity SQLite + PostgreSQL; lỗi không bị nuốt.

**Thiết kế — `legs/Bm25Leg.ts`:**

1. **Tái dùng FTS engine dispatch hiện có:** `MemoryEngine.search` (`engine/core.ts:57-79`) với `scopeCtx` **bắt buộc** từ ProjectContext. Hiện `core.search` chỉ thêm scope clauses `if (scopeCtx)` (`:67-70`) — hybrid path luôn truyền scopeCtx; `IsolationLayer.buildReadFilter` trả `1=0` khi thiếu projectId (`IsolationLayer.ts:27-29`) → fail-closed đã shipped, không phát minh predicate mới (S-11).
2. **Engine parity (đã có infra):** SQLite → `knowledge_fts` MATCH + rank (`core.ts:92-108`); PostgreSQL → `tsvector_content @@ plainto_tsquery` + `ts_rank` (`core.ts:110-130`); dispatch `searchByEngine` (`:82-90`). BM25Leg bọc lại cùng đường dẫn + bind predicate.
3. **Sửa lỗi bị nuốt ở BM25 path:** `core.ts` hiện `console.warn` + return `[]` khi FTS fail (`:104-107`, `:126-129`). Với hybrid (AC2.9 "lỗi engine-specific không bị nuốt"): Bm25Leg bắt lỗi → `logger.error` cấu trúc + đưa `leg_errors: [{leg:'bm25', reason}]` vào response metadata; fusion chạy trên leg còn lại (FSD §6.3 step 2). Return `[]` im lặng KHÔNG còn là hành vi của hybrid path.
4. **Filter hợp nhất:** type/tier/tags/source_prefix đi qua `buildFilterSql` đã có (`core.ts:65-66`) — tái dùng.

#### 5.1.4 IC-44 + IC-50 — Graph leg có ranking (AC2.3/AC2.6/AC2.7)

**Contract:** graph query có ranking (thay LIKE-based không ranking); project filter fail-closed; nodes project khác không bao giờ vào ứng viên.

**Thiết kế — `legs/GraphLeg.ts` + sửa `kb-graph/service/graph-queries.ts`:**

1. **Hiện trạng (verified 2026-12-19, v2.1):** `searchNodes` dùng `label LIKE ? OR entry_id LIKE ?` (`graph-queries.ts:17-20`), `ORDER BY label ASC` (`:36`) — không ranking; `projectId` filter là optional param (`:29-32`) — hybrid path phải bắt buộc. **Bổ sung v2.1 (SEC-461-01, MAJOR — verified):** handler `kb_graph_query` (`kb-graph-handlers.ts:16`) resolve project scope là `(args.project_id) || (args.__projectId) || undefined` — **caller-supplied `project_id` arg THẮNG trusted stamp; undefined ⇒ KHÔNG filter** (corpus thật: 135,125 nodes / 7 projects). Fix bắt buộc trước khi GraphLeg expose — thiết kế tại §5.6.1 (FIX-461-01). `getEdgesForNodeIds` (`:42-54`) unscoped by project; `graph_edges` KHÔNG có cột `project_id` (`schema-ddl.ts:165-172` — verified) ⇒ edge filtering là post-fetch qua node project resolution (§5.6.1 point 6).
2. **Ranking design (SA decision — MVP, dual-engine, không migration mới):**
   - Step A — candidate fetch: LIKE-based như hiện tại NHƯNG **bắt buộc** `project_id = ?` (fail-closed `1=0` khi thiếu — reuse `IsolationLayer` predicate shape), overfetch candidates (vd 200).
   - Step B — in-app ranking: token-overlap score — tokenize query + label (lowercase, unicode61-equivalent split); `score = |queryTokens ∩ labelTokens| / |queryTokens|`, tie-break: exact label match trước, sau đó label length tăng dần, sau đó id ASC (deterministic — parity assertions). Kết quả trả về CÓ thứ tự ranking nhìn thấy được (IC-50).
   - **Vì sao không FTS table cho graph:** `graph_nodes` chưa có FTS virtual table; thêm bảng FTS + triggers = schema change lớn ngoài ngân sách scope item 6. In-app ranking là engine-agnostic (cùng kết quả 2 engines), test được bằng golden ranking. FTS/ranking table là option nâng cấp tương lai — ghi nhận, không làm Wave 2.
3. **Handler wiring:** `kb_graph_query` handler (`kb-graph-handlers.ts:11-30`) gọi `svc.searchNodes` → sau Wave 2 trả results đã ranking; tool definition description (`kb-graph-tool-definitions.ts:8`) cập nhật "search by label, type, or tier" → mô tả ranking (BR-W2-10: description đi cùng code change). **Bắt buộc v2.1 (SEC-461-01):** handler PHẢI bind project scope từ **trusted context ONLY** (`args.__projectId` — stamp từ authenticated context qua `tools.ts:129` / `mcpServer.ts:83`), KHÔNG đọc `args.project_id` làm nguồn scope; schema bỏ `project_id` (`kb-graph-tool-definitions.ts:16`). Thiết kế đầy đủ: §5.6.1.
4. **Fallback mở rộng (IC-54):** hiện graph fallback chỉ chạy khi `results.length === 0 && !narrowed && isPegaQuery(query)` (`dispatchers/search.ts:36`; `graph-fallback.ts:15-22` PEGA_PATTERNS, `:40-42` isPegaQuery). Wave 2: GraphLeg trở thành **leg thường trực** của hybrid (mọi query, không chỉ Pega/0-hit). Pega fallback path CỬA GIỮ nguyên làm additive regression (test hiện có: `backend/src/modules/memory/__tests__/graph-fallback.test.ts` — phải pass, WR-6). Fallback mở rộng KHÔNG được bỏ project filter (S-12).

#### 5.1.5 IC-45 — RRF fusion + composite score preservation (AC2.3)

**Contract:** `fuseRankedList` + RRF_K=60; composite score KB giữ nguyên; fusion không trộn cross-project (S-13); fusion lỗi = lỗi lập trình → fail loudly.

**Thiết kế — fusion step trong `HybridSearchService.ts`:**

1. **Fusion vehicle — `fuseRankedList` (reuse):** `retrieval-types.ts:126-142`. Source union `'lexical' | 'vector' | 'graph'` (`:128`) khớp đúng 3 legs KB. Map leg → source: BM25 → `'lexical'`, vector → `'vector'`, graph → `'graph'`. Key fusion: `chunk_id` (graph nodes map về entry/chunk qua `entry_id` — node không map được entry thì loại khỏi ứng viên fusion + log debug có đếm).
2. **RRF_K = 60** — hằng số đã export (`retrieval-types.ts:124`), import trực tiếp, KHÔNG định nghĩa lại, KHÔNG per-request override (BR-W2-04).
3. **Composite score preservation (BR-W2-05) — SA decision:**
   - Sau fusion, với mỗi ứng viên resolve được về `KnowledgeEntry`: `CompositeScorer.computeCompositeScore(entry, ftsRank, options)` (`CompositeScorer.ts:40-58`; `ftsRank` = rank của entry trong BM25 leg, hoặc vị trí fused nếu entry chỉ đến từ leg khác — quy tắc: dùng min(rank trong các leg đã có entry đó)).
   - **Ordering key cuối: `finalScore = fusedScore × compositeScore`** (multiplicative — cùng tinh thần `calculateFinal` multiplicative của CompositeScorer `:68-85`). Cả hai thành phần governed đều còn hiệu lực; không component nào thay thế component nào.
   - Strategies chạy qua cùng adapter/options như `applyCompositeScoring` hiện tại (`core.ts:148-175` — kể cả fallback khi scoring fail: `:168-174` fallback về raw fts rank; hybrid giữ fallback tương tự + log warn).
4. **Tie tolerance (WR-2/parity):** `|ΔfinalScore| < 1e-6` → tie-break `chunk_id ASC` (deterministic). Ghi vào tài liệu để parity test không flaky giữa engines.
5. **S-13 — không trộn cross-project:** cả 3 legs đã bind project predicate SỚM (§5.1.2–§5.1.4) ⇒ fusion không bao giờ nhận ứng viên chưa filter; composite attach chỉ trên kết quả đã filter. Fusion KHÔNG tự kiểm tra project lại (single responsibility) — kiểm tra nằm ở predicate injection của từng leg + isolation test TC-01/TC-02 chứng minh end-to-end.
6. **Lỗi fusion:** lỗi lập trình (không phải leg error) → throw, không swallow (fail loudly — FSD IC-45).
7. **RRFMerger:** reuse trên curated-context path (đã wire `curated-context-service.ts:64-67`); KHÔNG ép lên KB 3 legs — shape `{code, memory, graph}` + weights (`rrf-merger.ts:17-20`) không khớp legs BM25/vector/graph; reshaping = redesign (DISC-L2, §8.1).

#### 5.1.6 IC-46 + IC-47 — Filters fail-closed + filter-before-paging (AC2.3/AC2.4)

**Contract:** 9 filters (scope/project/type/tier/tags/source_prefix/module/page/heading); filters TRƯỚC paging; page không starve.

**Thiết kế — `HybridFilterPipeline.ts`:**

1. **Mandatory filters (bind từ authenticated context, caller body KHÔNG override):**
   - `project` — từ ProjectContext (jwt-auth stamps `__projectId`/`_projectContext` trusted keys — `OrchestrationModule.ts:160` `SCOPE_KEYS`; dispatch layer stamp outer args). Thiếu → `PROJECT_CONTEXT_REQUIRED` (IC-52, §5.1.9).
   - `scope` — scope clauses WORKSPACE/PROJECT/SHARED qua `IsolationLayer.buildReadFilter` (`IsolationLayer.ts:34-49`); mặc định = caller's project, không bao giờ "all" (IC-22).
2. **Optional filters (7):** `type`, `tier`, `tags`, `source_prefix` — map qua `buildFilterSql` đã có (`core.ts:65-66`, dùng trong FTS path). `module` — filter trên entry metadata hiện có (dispatcher đã parse: `dispatchers/search.ts:31` `filters.module`). `page`, `heading` — filter trên metadata chunk (`knowledge_chunk.page`, `knowledge_chunk.heading_path` — 010 DDL `:35`); filter áp sau khi join chunk metadata, trước paging.
3. **Fail-closed:** filter params malformed → `INVALID_FILTER`; scope/project fail → `ISOLATION_VIOLATION`; không partial results (BR-W2-03, S-9).
4. **Filter-before-paging (P21 — pattern `symbol-search.ts:89-98`):**
   - Áp filters TRÊN TOÀN BỘ fused candidate set trước khi slice page.
   - Anti-starvation loop (theo pattern): `n = filtered ? need × OVERFETCH : need`; lặp (rank → filter) cho đến khi `entries.length ≥ need` hoặc candidates exhaust (`exhausted` flag) hoặc `n ≥ MAX_CANDIDATES`.
   - CẤM đổi thứ tự filter/paging (đổi thứ tự = vi phạm contract = starve; test TC-14).
5. **Worker-findings gate giữ nguyên:** `validateWorkerFindingsRequest` fail-closed hiện có (`dispatchers/search.ts:28-29`) — hybrid path kế thừa, không thay đổi hành vi SA4E-468.

#### 5.1.7 IC-48 — Context packaging + source labels (AC2.5)

**Contract:** BudgetAllocator progressive disclosure + TokenBudgetManager; MỖI segment kèm nhãn nguồn (file + page/heading + chunk id); vượt budget → disclosure level thấp hơn, không cắt cụt không nhãn.

**Thiết kế — `ContextPackager.ts`:**

1. **Input mapping:** ranked result (chunk) → shape `MergedResult` mà `BudgetAllocator.allocate` tiêu thụ (`budget-allocator.ts:18-61`): `content` = chunk body (đã masked), `name`/`signature` = entry summary, `file` = `knowledge_chunk.source_file_path`, `line` = chunk start position (nếu có). Mapping là adapter mỏng — disclosure logic (full/signature/reference + downgrade `:48-52`) thuộc `BudgetAllocator`, CẤM viết lại.
2. **Progressive disclosure:** gọi `allocator.allocate(mergedResults, maxTokens)` — kết quả mỗi result kèm `detail: 'full' | 'signature' | 'reference'` (`:9`, `:29-45`).
3. **Budget accounting:** `TokenBudgetManager.assemble(sections, budget)` (`token-budget-manager.ts:95-129`) cho các section của packaged context; `included`/`excluded` lists (`:105-106`, `:114`, `:125-127`) làm nền cho manifest.
4. **Source label — gắn vào TỪNG segment:**
   ```json
   { "content": "...", "disclosure_level": "full|signature|reference",
     "source": { "source_file": "...", "page_or_heading": "...", "chunk_id": 123 } }
   ```
   Nguồn nhãn: `knowledge_chunk.source_file_path` / `page` / `heading_path` / `id` (010 DDL `:35`). 100% segment có nhãn đầy đủ (BR-W2-07).
5. **SA decision — chunk thiếu metadata nguồn: LOẠI TRỪ CÓ GHI NHẬN** (không best-effort include). Lý do: AC2.5 yêu cầu 100% segment có nhãn đầy đủ; include thiếu nhãn vi phạm trực tiếp AC. Exclusion ghi vào manifest với reason `MISSING_SOURCE_METADATA` (hoặc `BUDGET_EXHAUSTED` / `TOKEN_BUDGET` khi do budget) — visible, không silent. Test assert: mọi exclusion có manifest entry.
6. **Manifest segment** = đầu vào Phase 3 citations (`SA4E-462`) — generation ngoài scope; manifest chỉ là dữ liệu.

#### 5.1.8 IC-49 + IC-51 — Tool description sync + find_tools threshold (AC2.7)

**Contract:** description ↔ code diff = 0; `find_tools` áp dụng threshold đã khai báo.

**Thiết kế:**

1. **`mem_search` description** (`definitions/search.ts:8` — hiện: *"Hybrid search across local workspace memory (BM25 + vector + graph). Returns ranked results with progressive disclosure."*):
   - Mô tả hiện tại nói "BM25 + vector + graph" nhưng code hiện chỉ FTS + composite + graph fallback Pega-only (`engine/core.ts:57-79` + `dispatchers/search.ts:36`) — đây chính là lệch AC2.7 muốn sửa.
   - Sau Wave 2, code THẬT SỰ là hybrid 3 legs RRF ⇒ description cập nhật thành hành vi thật + các ràng buộc mới: filters fail-closed, source labels, degrade flag, `PROJECT_CONTEXT_REQUIRED`. **Description change PHẢI đi cùng code change trong cùng commit** (BR-W2-10); review toàn bộ tool definitions trước gate (M3).
2. **`find_tools` threshold** (`OrchestrationModule.ts`):
   - Hiện trạng (verified): definition khai báo `threshold` trong inputSchema (`:152`); handler `:83-94` chỉ đọc `query` + `top_k` (`:84-85`) — threshold bị bỏ qua.
   - Fix: handler đọc `args.threshold`; mở rộng chữ ký `ToolSearchService.search(query, topK)` → `search(query, topK, threshold?)` tại `MemoryToolSearchService.ts:30` (verified — hiện không có tham số threshold); filter kết quả theo score ≥ threshold trước khi trả.
   - Test: threshold test chứng minh tools dưới ngưỡng không được trả về (TC-17 phần 3).
3. **Description audit sweep:** đối chiếu toàn bộ tool definitions với handler behavior (ít nhất `mem_search`, `kb_graph_query`, `find_tools`, `execute_dynamic_tool`); mọi diff ≠ 0 là FAIL (WR-8).

#### 5.1.9 IC-52 — Explicit zero-result (AC2.8)

**Contract:** zero-result do thiếu project context → lỗi rõ ràng, không "No knowledge found" im lặng.

**Thiết kế:**

1. **Hiện trạng (verified):** `dispatchers/search.ts:24` — `if (!scopeCtx?.projectId) return 'No knowledge found for "${query}"';` (Jira/BRD/FSD cite `:23` — line thật là `:24`, DISC-M1). Caller không phân biệt được "thiếu project context" với "không có gì tìm được".
2. **Fix:** trả error có cấu trúc: `{ data: null, error: { code: 'PROJECT_CONTEXT_REQUIRED', message: 'Project context required — authenticated project_id/scope missing. This is a caller error, not an empty result set.' } }`. Phân biệt với zero-result hợp lệ (corpus rỗng trong đúng project → results=[], error=null).
3. Audit: sự kiện refusal được audit (B-22 — actor + project attempt state, không reveal internal details — BR-W2-10 v1.x/S-10).
4. Test TC-19: call không có project_id → code `PROJECT_CONTEXT_REQUIRED`; call có project context + corpus rỗng → empty results hợp lệ.

#### 5.1.10 IC-53 — Curated-context PostgreSQL parity (AC2.9)

**Contract:** memory leg curated-context không truy vấn `knowledge_fts` SQLite-only trên PG; không nuốt lỗi.

**Thiết kế — sửa `engine/context/curated-helpers.ts`:**

1. **Hiện trạng (verified):** `searchMemory` (`:43-78`) chạy `SELECT ... FROM knowledge_entries WHERE project_id = ? AND id IN (SELECT rowid FROM knowledge_fts WHERE knowledge_fts MATCH ?)` (`:53-62`) — `knowledge_fts` là FTS5 virtual table **SQLite-only** (`schema/tables.ts:29-48`); catch block `console.debug` + return `[]` (`:74-77`) — lỗi bị nuốt. Trên PostgreSQL: `knowledge_fts` không tồn tại → query lỗi → im lặng trả rỗng (parity gap thật).
2. **Fix:**
   - Engine branch theo pattern `searchByEngine` (`engine/core.ts:82-90`): SQLite → giữ `knowledge_fts` path; PostgreSQL → `tsvector_content @@ plainto_tsquery('english', ?)` + `ts_rank` (pattern `core.ts:119-122`).
   - Lỗi: `logger.error` cấu trúc + surface (throw hoặc metadata `leg_errors`) — KHÔNG `console.debug` swallow. Project predicate `WHERE project_id = ?` giữ nguyên (fail-closed `:50` đã có — `if (!projectId) return []` là intentional SA4E-41 §6.4; hybrid/curated path trên PostgreSQL phải cùng semantics).
3. **Parity assertions (TC-15):** cùng semantic assertions chạy 2 engines cho BM25 + vector legs + curated-context memory leg; tie tolerance §5.1.5.

#### 5.1.11 IC-54 — Graph fallback extension (scope item 6f)

Xem §5.1.4 point 4: GraphLeg thường trực trong hybrid; Pega fallback path giữ nguyên additive; fallback không bỏ filter. Regression: `graph-fallback.test.ts` phải pass.

#### 5.1.12 IC-55 — Degrade handler (AC2.10)

**Contract:** vector leg lỗi → lexical-only KÈM LOG — cấm silent degrade.

**Thiết kế — `DegradeHandler.ts` (pattern `symbol-search.ts:56-71`):**

1. **Trigger:** VectorLeg rejection trong `Promise.allSettled` (exception/timeout/corpus không đọc được).
2. **Log bắt buộc MỖI degrade event** (khác pattern engine: `symbol-search.ts:65-68` dedupe theo reason — hybrid log đầy đủ để contract "log entry tồn tại" assert được từng lần):
   ```json
   { "operation": "HYBRID_SEARCH_VECTOR_DEGRADE", "reason": "<error.message thật>",
     "timestamp": "<ISO>", "actor": "<resolved B-22>", "project_id": "<ctx>" }
   ```
   Mức `warn` (pino), logger cấu trúc. ⛔ Catch mà không log = vi phạm AC2.10 (test TC-16 assert log entry tồn tại + nhìn thấy được).
3. **Lexical-only fusion:** `fuseRankedList` trên các leg còn chạy được (BM25 + graph), cùng RRF_K=60, cùng filters fail-closed + S-11/S-12 (degrade KHÔNG làm yếu isolation).
4. **Response:** `{ data: { results, degraded: true, degrade_reason }, error: null }` — caller biết đã degrade; không trả nguyên trạng lỗi vector cho user.
5. **Leg lỗi khác** (BM25/graph reject — không phải vector): `logger.error` `HYBRID_LEG_ERROR` + fusion trên leg còn lại + `leg_errors` metadata (surfaced, không nuốt — AC2.9). Cả 3 legs cùng lỗi → error response có cấu trúc (không im lặng).

### 5.2 AC2.6 sub-design — predicate isolation (IC-01…IC-40 folded)

Toàn bộ predicate isolation ICT của FSD v1.x (IC-01…IC-40 — `documents/SA4E-461/FSD.md` §3.1.2) được **giữ nguyên** làm thiết kế con cho AC2.6. TDD v2.0 không restates 40 rows — chỉ thiết kế phần **mở rộng 3 legs** mà v1.x chưa có:

| Enforcement | Mechanism (verified anchor) | Trạng thái |
|-------------|------------------------------|------------|
| Vector leg predicate (S-1, IC-01/IC-02) | `IsolationLayer.buildReadFilter` (`IsolationLayer.ts:23-55`) inject `1=0` fail-closed khi thiếu projectId (`:27-29`); cột `project_id` từ migration 020 | Thiết kế con v1.x + migration 020 (§4) |
| BM25 leg predicate (**S-11 mới**) | BM25Leg luôn truyền scopeCtx; `buildReadFilter` fail-closed; FTS query chỉ trả entry của project (predicate cùng shape `project_id` + scope clauses) | §5.1.3 — reuse, không phát minh predicate mới |
| Graph leg predicate (**S-12 mới**) | GraphLeg bắt buộc `project_id = ?` trên `graph_nodes` (cột đã có — `graph-queries.ts:29-32` hiện optional → Wave 2 bắt buộc); thiếu → `1=0`/refuse | §5.1.4 — sửa từ optional sang mandatory |
| Fusion không trộn cross-project (**S-13 mới**) | Filter-trước-fuse: mọi leg filter SỚM ⇒ fusion không nhận ứng viên chưa filter | §5.1.5 point 5 |
| Entries scope predicate (IC-03, S-2) | `buildScopeClause`/`buildScopeParams` (`MemoryEngineScopeTools.ts:83-89`) delegate `buildReadFilter` — đã wire trong `core.ts:67-70` | Giữ nguyên |
| Two-project test (IC-13/IC-14, methodology §6.2 FSD) | Mở rộng assert cả 3 legs × 2 engines (TC-01/TC-02) | §7.2 |

**Audit attribution (IC-11, B-22):** hybrid search operations audit qua `writeGovernedAudit` cùng sink (`dispatchers/search.ts:44-50`) — operation, projectId, scope, actor non-null, sessionId; `KB_AUDIT_WRITE_FAILED` aborts operation.

**Error codes (IC-04…IC-06, IC-34):** `ISOLATION_VIOLATION` trên mọi predicate failure; message format "Project context required or project mismatch..." — không reveal internal details (S-10).

### 5.3 Package structure (new files — DEV Phase 5)

```
backend/src/modules/memory/
├── engine/hybrid/                              # NEW — Wave 2 hybrid pipeline
│   ├── HybridSearchService.ts                  # orchestrator (query→embed→3 legs→fuse→filter→page→package→respond)
│   ├── QueryEmbedGuard.ts                      # IC-41 model/dimension guard fail-closed
│   ├── HybridFilterPipeline.ts                 # IC-46/IC-47 — 9 filters + filter-before-paging
│   ├── ContextPackager.ts                      # IC-48 — BudgetAllocator/TokenBudgetManager + labels + manifest
│   ├── DegradeHandler.ts                       # IC-55 — lexical-only + structured log
│   ├── types.ts                                # HybridResult, ContextSegment, LegError, FilterParams
│   └── legs/
│       ├── VectorLeg.ts                        # IC-42 — exact cosine trên knowledge_chunk_vector
│       ├── Bm25Leg.ts                          # IC-43 — FTS/tsvector + mandatory predicate
│       └── GraphLeg.ts                         # IC-44/IC-50 — ranked graph query
├── migrations/
│   ├── 020-add-knowledge-chunk-project-id.ts       # NEW — controlled orchestrator (ledger + guards)
│   └── 020-add-knowledge-chunk-project-id-ddl.ts   # NEW — engine DDL statements (PG + SQLite)
└── __tests__/
    ├── SA4E-461-TwoProjectIsolation.test.ts     # NEW — K10 (pattern SA4E-331-CrossProjectIsolation.test.ts)
    └── ... (unit/integration theo §7)

Modified (KHÔNG tạo file mới — sửa tại chỗ):
- backend/src/modules/memory/dispatchers/search.ts          # wiring HybridSearchService + IC-52 explicit zero-result + v2.1: thread scopeCtx.projectId vào graph fallback (§5.6.3)
- backend/src/modules/memory/definitions/search.ts          # IC-49 description sync
- backend/src/modules/kb-graph/service/graph-queries.ts     # IC-50 mandatory project filter + ranking support + v2.1: searchNodes projectId REQUIRED (§5.6.1) + getNodesByEntryIds helper (§5.6.3)
- backend/src/modules/kb-graph/kb-graph-tool-definitions.ts # description ranking + v2.1: REMOVE project_id from kb_graph_query schema (§5.6.1)
- backend/src/modules/kb-graph/kb-graph-handlers.ts         # v2.1: FIX-461-01 — bind trusted context, reject cross-project project_id arg (§5.6.1)
- backend/src/modules/orchestration/OrchestrationModule.ts  # IC-51 threshold + v2.1: propagateScope OUTER-WINS (§5.6.2)
- backend/src/modules/orchestration/MemoryToolSearchService.ts  # IC-51 search(query, topK, threshold?)
- backend/src/server/routes/tools-scope.ts                  # v2.1: RESERVED_SCOPE_KEYS + `_projectContext`; deep-strip stripReservedKeys (§5.6.2)
- backend/src/server/routes/tools.ts                        # v2.1: deep-strip invocation (§5.6.2)
- backend/src/modules/memory/dispatchers/graph-fallback.ts  # v2.1: FIX-461-03 — projectId required + id-batched neighbour (§5.6.3)
- backend/src/engine/context/curated-helpers.ts             # IC-53 parity fix
- backend/src/modules/memory/memory-db-bootstrap.ts         # reconciler mở rộng version 20 (read-only)
```

Size budget: mỗi file ≤ 200 dòng; nếu `HybridSearchService.ts` vượt → tách fusion step thành `RrfFusionStage.ts` trong cùng package.

### 5.4 Error handling

| Error code | Where thrown | User-facing behavior | AC/IC |
|------------|--------------|----------------------|-------|
| `EMBEDDING_MODEL_MISMATCH` | QueryEmbedGuard (model ≠ index model, gồm hash fallback) | envelope error + log `QUERY_EMBED_GUARD_REJECT`; terminal cho query | AC2.2, IC-41 |
| `EMBEDDING_DIMENSION_MISMATCH` | QueryEmbedGuard + `cosineSimilarity` (`retrieval-types.ts:102-104`) double-defense | như trên | AC2.2, IC-41/42 |
| `ISOLATION_VIOLATION` | Mọi leg predicate fail (missing/mismatch project/scope) | 403-style envelope error; 0 rows; không partial | AC2.3/AC2.6, IC-01…IC-06/IC-34 |
| `PROJECT_CONTEXT_REQUIRED` | Filter pipeline / dispatcher khi thiếu project context | lỗi rõ ràng phân biệt zero-result hợp lệ | AC2.8, IC-52 |
| `INVALID_FILTER` | Filter params malformed | envelope error | AC2.3, IC-46 |
| `KB_CHUNK_PROD_NOT_ALLOWED` | Migration apply / write path trên prod | 403 refuse | GOV, IC-18 |
| `KB_CHUNK_SCHEMA_MISMATCH` | Reconciler/health (020 drift) | health 503, writes refused | IC-19, §4.4 |
| `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | Boot scan phát hiện mutation | refuse boot mutation | IC-17, §4.4 |
| `KB_AUDIT_WRITE_FAILED` | Audit sink fail | abort operation | IC-11, B-22 |
| `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` | Rollback request trên C2 | refuse; recovery = corrective migration | §4.1 |
| `ISOLATION_VIOLATION` *(tool path — v2.1)* | `kb_graph_query`: caller `project_id` arg mismatch authenticated context (§5.6.1); nested scope-injection đã strip tại edge + outer-wins (`SCOPE_INJECTION_STRIPPED` log — visibility, không phải error) | isError reject + structured log + audit attempt (B-22); 0 nodes/rows | SEC-461-01/02, C7 |
| `PROJECT_CONTEXT_REQUIRED` *(tool path — v2.1)* | `kb_graph_query` thiếu trusted `__projectId` stamp (§5.6.1 point 4) | isError refuse — fail-closed, không trả nodes của mọi project | SEC-461-01, IC-52 |
| (degrade, không phải error) | Vector leg lỗi | lexical-only + `degraded: true` + log | AC2.10, IC-55 |

### 5.5 Route surface (sub-design AC2.6 — R-01…R-16)

Family route hiện có/thiết kế (FSD §3.2 — giữ nguyên văn, rehome AC2.6): `GET /api/v1/kb/chunk/stats`, `/chunk/health`, `/quarantine`, `POST /quarantine/:id/review` (KB_PROMOTE), `/audit`, `/vector/stats`, `/vector/health` — tất cả `jwtAuth` (pattern `kb-vector-routes.ts:32`), envelope `{data, error}` (`:39-64`), READ-ONLY (KHÔNG POST/PUT/PATCH/DELETE trên `/api/v1/kb/vector/*` — R-10). **Hybrid retrieval path KHÔNG thêm HTTP route mới** — đi qua tool surface (`mem_search`, `kb_graph_query`, `find_tools`) + internal services (FSD §3.2 TA note). Chi tiết contract từng route: FSD §3.2 (không restates).

### 5.6 Security-fix lot (C7) — FIX-461-01/02/03 design (v2.1 — SA thiết kế, DEV implement)

> **Nguồn:** SECURITY-REVIEW v2.0 (`b31406f6`) §5.1–§5.3 + §8 mandatory amendments; SECURITY-ASSESSMENT v2.0 condition C7 (§2.3 :61). SM đã tự đọc code verify 2 MAJOR là THẬT (2026-12-19). Mọi anchor dưới đây **verify lại trực tiếp từ `backend/src` trong session amend này** — không bê nguyên văn recommendation.
>
> **Nguyên tắc chung (áp cả 3 fix):** (1) project scope CHỈ đến từ **authenticated context** (JWT claims `sub`/`wid`/`pid` + header `X-Project-Id` đã qua `verifyProjectBinding` — `tools-scope.ts:55-68`; hoặc MCP trusted context — `mcpServer.ts:79-86`) qua **trusted stamp** (`__projectId`/`__userId`/`_projectContext`); (2) caller-controlled args (`project_id`, scope keys smuggled bất kỳ cấp nào) **KHÔNG BAO GIỜ** là nguồn scope; (3) thiếu/mâu thuẫn context → **fail-closed** (refuse + log + audit attempt, B-22), không partial results.

#### 5.6.1 FIX-461-01 — SEC-461-01 (MAJOR): bind `kb_graph_query` project scope sang authenticated context

**Hiện trạng (verified):**

| Anchor | Nội dung đã verify |
|--------|--------------------|
| `kb-graph-handlers.ts:16` | `const projectId = (args.project_id as string) \|\| (args.__projectId as string) \|\| undefined` — **caller arg THẮNG trusted stamp; cả hai undefined ⇒ `undefined` ⇒ KHÔNG filter** |
| `kb-graph-handlers.ts:19` | `svc.searchNodes(query, type, tier, limit, projectId)` — projectId truyền thẳng, không bind context |
| `kb-graph-tool-definitions.ts:16` | `project_id: { type: 'string' }` — exposed trong input schema `kb_graph_query` |
| `graph-queries.ts:9-13` | `searchNodes(..., projectId?: string)` — **optional param** |
| `graph-queries.ts:29-32` | `if (projectId) { clauses.push('project_id = ?') }` — bỏ qua khi undefined |
| `tools.ts:120` | `stripReservedKeys(args)` chỉ strip `__projectId/__userId/__workspaceRoot` (`tools-scope.ts:13`) — KHÔNG strip `project_id` |
| `tools-scope.ts:55-68` | SEC-03 `verifyProjectBinding` chỉ validate **header** `X-Project-Id` — không inspect tool arguments |
| `schema-ddl.ts:156` | `graph_nodes.project_id TEXT NOT NULL DEFAULT ''` — 8 rows empty-string (SECURITY-REVIEW §3.2) không match `project_id = ?` của project thật ⇒ tự động loại trừ, đúng |
| `schema-ddl.ts:165-172` | `graph_edges` **KHÔNG có cột `project_id`** — edges toàn cục theo entry_id (source/target) |
| Corpus thật | `graph_nodes` = 135,125 rows / 7 distinct projects (SECURITY-REVIEW §3.2 read-only probe) — exposure KHÔNG lý thuyết |

**Thiết kế fix (6 điểm — DEV implement):**

1. **Handler chỉ tin trusted stamp** (`kb-graph-handlers.ts:11-30`):
   ```typescript
   // FIX-461-01: trusted stamp là NGUỒN DUY NHẤT của project scope.
   // __projectId được stamp server-side SAU khi strip: REST path tools.ts:129
   // (stampProjectScope từ X-Project-Id đã qua verifyProjectBinding) hoặc MCP
   // path mcpServer.ts:83 (từ authenticated projectContext — ghi đè caller args).
   const projectId = (args.__projectId as string) || undefined;
   ```
   **Vì sao KHÔNG dùng `c.get('projectContext')` trực tiếp:** `ToolHandler` signature là `(args) => ToolResult` (`types/tool.ts`) — không có Hono `Context`; refactoring ToolRouter truyền context xuống mọi handler là thay đổi rộng ngoài scope. Trusted stamp (`__projectId`) CHÍNH là carrier đã ship của authenticated context (SA4E-41/SEC-02/SEC-03; pattern đọc stamp đã có: `withProjectId` — `ToolHandlerDecorators.ts:60-67`). Sau FIX-461-02 (deep strip + outer-wins), `args.__projectId` được đảm bảo **chỉ do server stamp** — tin stamp = tin authenticated context.
2. **Mismatch detection — reject fail-closed** (thay vì im lặng ignore): nếu `args.project_id` present VÀ `!== projectId` trusted → refuse `jsonResult({ error: { code: 'ISOLATION_VIOLATION', message: 'project_id argument is ignored; scope comes from authenticated context' }, nodes: [], edges: [] }, true)` + `logger.warn` (logger đã inject vào `registerQueryHandlers` — `kb-graph-handlers.ts:10`) + audit attempt (B-22 — phát hiện probing). Present VÀ bằng trusted → ignore (harmless). **Lý do chọn reject thay vì ignore thuần:** tín hiệu bảo mật rõ ràng + audit trail; SECURITY-REVIEW §5.1 recommendation cho phép "reject fail-closed 403 ISOLATION_VIOLATION (hoặc ignore)" — SA chọn reject làm primary (audit trail), ignore-only là hành vi mặc định khi arg absent.
3. **Thiếu trusted context → refuse** (không trả nodes của mọi project):
   ```typescript
   if (!projectId) {
     return jsonResult({ error: { code: 'PROJECT_CONTEXT_REQUIRED', message: 'Authenticated project context required' }, nodes: [], edges: [] }, true);
   }
   ```
   Fail-closed nhất quán IC-52 (§5.1.9) + `IsolationLayer.ts:27-29` (`1=0`). Caller (REST/MCP) phải gửi `X-Project-Id` hợp lệ; absence = lỗi caller rõ ràng, KHÔNG phải empty results.
4. **Schema: REMOVE `project_id` khỏi `kb_graph_query` inputSchema** (`kb-graph-tool-definitions.ts:16`). Schema không có `additionalProperties: false` nên caller vẫn có thể gửi — nhưng handler không đọc (§5.6.1 point 1-2); bỏ khỏi schema eliminates discoverability. Description cập nhật kèm ranking (BR-W2-10 — đi cùng code change).
5. **Service: `projectId` become REQUIRED** (`graph-queries.ts:9-13`):
   ```typescript
   export async function searchNodes(
     db: DatabaseAdapter,
     query?: string, type?: string, tier?: string,
     limit = 20, projectId: string,   // REQUIRED — không còn optional
   ): Promise<GraphNode[]> {
     if (!projectId) {
       // Runtime fail-closed (compile-time đã bắt mọi call site truyền projectId).
       // graph-queries.ts là pure module (không logger inject) — dùng module-scoped
       // pino logger (pattern graph-fallback.ts:12) hoặc trả [] im lặng + caller log;
       // SA ưu tiên module-scoped logger để violation không silent.
       logger.warn('[graph-queries] searchNodes called without projectId — refusing (fail-closed)');
       return [];
     }
     // ... clauses.push('project_id = ?') luôn được áp (không còn `if`)
   ```
   Compile-time required = **defense chống regression tương lai** — mọi call site mới PHẢI truyền projectId (compiler bắt). Runtime guard `return []` + warn mirrors `IsolationLayer` `1=0`. **Mọi call site hiện có phải cập nhật:** `kb-graph-handlers.ts:19` (FIX-461-01), `graph-fallback.ts:90,143-144` (FIX-461-03) — verify bằng grep `searchNodes(` trước khi đổi signature.
6. **Edge filtering post-fetch** (`kb_graph_query` response + GraphLeg): `graph_edges` không có project_id (§5.6.1 anchor) nên `getEdgesForNodeIds(nodeIds)` (`graph-queries.ts:42-54`) có thể trả edge mà endpoint kia thuộc project khác (kể cả CROSS_TENANT edges do `crossSync` tạo — `graph-queries.ts:130+`). Nodes đã isolated nhưng **edge rows vẫn là metadata leak**. Thiết kế: sau khi fetch edges của node set đã filter, resolve counterpart endpoints bằng batch lookup scoped — `SELECT entry_id FROM graph_nodes WHERE project_id = ? AND entry_id IN (counterparts)` (parameterised — pattern `graph-queries.ts:47-52`) — và **chỉ giữ edges có CẢ HAI endpoints trong project của caller**; edge cross-project bị loại khỏi response. Cùng filter áp cho GraphLeg (§5.1.4) và graph fallback neighbour expansion (§5.6.3). Chi phí: 1 batch query/lần — chấp nhận được (edge limit đã có `:44` default 200).

**Verify (test vectors — §7.6):** TS-1 (cross-project `project_id` arg → reject, 0 foreign nodes), TS-2 (no project context → `PROJECT_CONTEXT_REQUIRED`). Regression: existing `kb-graph` tests phải pass sau khi đổi signature (call sites cập nhật).

#### 5.6.2 FIX-461-02 — SEC-461-02 (MAJOR): nested scope-injection — deep strip + `_projectContext` reserved + outer-wins + `/mcp` edge strip *(v2.2 — closes SEC-461-08 residual, REVIEW §5.8 point 4)*

**Hiện trạng (verified):**

| Anchor | Nội dung đã verify |
|--------|--------------------|
| `OrchestrationModule.ts:176-181` | `merged = {...inner}`; outer trusted keys điền **CHỈ khi `merged[key] === undefined`** ⇒ **inner (nested args caller-control) WIN** |
| `OrchestrationModule.ts:170` | Comment docstring xác nhận: *"inner wins on conflict"* |
| `OrchestrationModule.ts:160` | `SCOPE_KEYS = ['__projectId', '__userId', '__workspaceRoot', '_projectContext']` |
| `OrchestrationModule.ts:104-114` | Child-server proxy path **ĐÚNG** (internal scope keys KHÔNG forward) — defect chỉ ở local nested path `:120-138` |
| `tools.ts:120` | `stripReservedKeys(args)` — **top-level only**; `args.arguments` (nested) KHÔNG bị strip |
| `tools-scope.ts:13` | `RESERVED_SCOPE_KEYS = ['__projectId', '__userId', '__workspaceRoot']` — **`_projectContext` THIẾU** |
| `tools-scope.ts:33-35` | `stripReservedKeys` = `for (const key of RESERVED_SCOPE_KEYS) delete args[key]` — shallow |
| `ToolHandlerDecorators.ts:44-58` | `withScopeContext`: **`_projectContext` PREFERRED** (`:47-49`), fallback `__userId`/`__projectId` (`:51-54`) → `dispatcher.setScopeContext` |
| `MemoryModule.ts:157-163` | mem tools (`mem_search`/`mem_get`/`mem_crud`...) wrap `withScopeContext(this.dispatcher)` |
| `tools-scope.ts:75-88` | `stampProjectScope` stamp `__projectId`/`__workspaceRoot` — **KHÔNG stamp `_projectContext`** |
| `mcpServer.ts:79-86` | MCP path: trusted keys stamp **SAU** spread caller args (ghi đè) — **CHỈ an toàn khi `projectContext` present (header `X-Project-Id` có giá trị)**; khi THIẾU header, `mcp-endpoint.ts:20-21` trả `projectContext = undefined` ⇒ nhánh else `: (args \|\| {})` trả **raw args — KHÔNG strip, KHÔNG stamp** (forged `_projectContext` top-level + nested injection đi thẳng vào `withScopeContext` — SEC-461-08 secondary vector, REVIEW §5.8; v2.2 đóng bằng point 4). Nested path qua `propagateScope` inner-wins |
| `kb-api.ts:189`, `api-index-ingest.ts:111` | `_projectContext` legitimate setters là **internal trusted components** (không đi qua `stripReservedKeys`) |

**SA finding vượt trên SECURITY-REVIEW (đề nghị SM chuyển Security xác nhận — không sửa SECURITY docs theo ràng buộc scope):** top-level `_projectContext` injection trên **direct path** cũng là cross-tenant read cùng class/impact: `POST /mcp/tools/call` với body `{tool_name: "mem_search", arguments: {query: "...", _projectContext: {projectId: "<B>"}}}` → `_projectContext` KHÔNG nằm trong `RESERVED_SCOPE_KEYS` ⇒ không bị strip (`tools.ts:120`) ⇒ `stampProjectScope` stamp `__projectId = A` nhưng `withScopeContext` **preferred `_projectContext`** (`ToolHandlerDecorators.ts:47-49`) ⇒ dispatcher scope = project B ⇒ `handleSearch` chạy predicate project B. **Hệ quả cho fix design:** cả 2 options trong SECURITY-REVIEW §5.2 đều HOLE với key này — Option A (strip "reserved keys") strip theo `RESERVED_SCOPE_KEYS` thiếu `_projectContext`; Option B (outer-wins) không cứu được vì outer **không bao giờ được stamp `_projectContext`** trên REST path (`stampProjectScope` chỉ stamp `__projectId`/`__workspaceRoot`) và khi outer thiếu key (không có `X-Project-Id` header), inner value vẫn survive. ⇒ v2.1 thiết kế **BOTH (a)+(b) + mở rộng reserved list** (bắt buộc — xem dưới). *(v2.2: finding này đã được Security v2.1 (`11561ac2`) confirm + ghi nhận là **SEC-461-08 (MAJOR)** — REVIEW §5.8; closure được mở rộng thêm edge strip thứ 2 trên `/mcp` transport — point 4 dưới đây.)*

**Thiết kế fix — chọn BOTH (a) + (b), lý do từng cái không tự đủ:**

| Option | Một mình có đủ? | Lý do (verified) |
|--------|-----------------|------------------|
| (a) `propagateScope` outer-wins | **KHÔNG** | Outer không được stamp `_projectContext` (REST path — `tools-scope.ts:75-88`); khi caller không gửi `X-Project-Id`, outer scope keys undefined ⇒ injected inner values (kể cả `_projectContext`) vẫn win |
| (b) Deep strip theo `RESERVED_SCOPE_KEYS` hiện tại | **KHÔNG** | List thiếu `_projectContext` ⇒ injected `_projectContext` survive deep strip; `withScopeContext` vẫn preferred nó |
| **(a) + (b) + `_projectContext` vào reserved list** | **CÓ** | Mọi cấp nested bị strip mọi scope key (kể cả `_projectContext`); trusted outer stamp override inner; fail-closed khi không có stamp |

**Các điểm sửa cụ thể (DEV implement):**

1. **Mở rộng reserved list** (`tools-scope.ts:13`):
   ```typescript
   const RESERVED_SCOPE_KEYS = ['__projectId', '__userId', '__workspaceRoot', '_projectContext'] as const;
   ```
   Khớp đúng `SCOPE_KEYS` (`OrchestrationModule.ts:160`). An toàn với legitimate users: mọi setter hợp lệ của `_projectContext` là internal trusted components (`mcpServer.ts:82`, `kb-api.ts:189`, `api-index-ingest.ts:111`) stamp ở layer KHÁC (MCP CallTool / KB API routes / ingest route) — không đi qua `stripReservedKeys` của REST tools path ⇒ deep strip không phá chúng.
2. **Deep-strip `stripReservedKeys`** (`tools-scope.ts:33-35`) — recursive, thay vì shallow delete:
   ```typescript
   // Xóa MỌI reserved scope key tại MỌI nesting level (object + array), có guard.
   export function stripReservedKeys(args: Args): void {
     stripReservedKeysDeep(args, new WeakSet(), 0);
   }
   function stripReservedKeysDeep(node: unknown, seen: WeakSet<object>, depth: number): void {
     if (depth > 12 || node === null || typeof node !== 'object') return;   // depth cap — chống adversarial nesting
     if (seen.has(node as object)) return;                                   // cycle guard (in-process calls)
     seen.add(node as object);
     if (Array.isArray(node)) { for (const item of node) stripReservedKeysDeep(item, seen, depth + 1); return; }
     const obj = node as Record<string, unknown>;
     for (const key of RESERVED_SCOPE_KEYS) delete obj[key];
     for (const value of Object.values(obj)) stripReservedKeysDeep(value, seen, depth + 1);
   }
   ```
   - **Coverage:** mọi cấp — `{arguments: {foo: [{__projectId: "B"}]}}` cũng bị strip (array traversal).
   - **Visibility:** khi strip một key, `logger.warn({ key, path, tool_name }, 'SCOPE_INJECTION_STRIPPED')` — **KHÔNG log value** (B-16 discipline; giá trị là project id của attacker — không cần lưu). Call site `tools.ts:120` truyền tool_name vào log context (signature mở rộng: `stripReservedKeys(args, logger?, toolName?)`).
   - **Order giữ nguyên** (`tools.ts:120-130`): strip TRƯỚC → `stampUserId` → `verifyProjectBinding` → `stampProjectScope` stamp trusted values SAU ⇒ trusted stamps không bao giờ bị chính mình strip.
3. **`propagateScope` outer-wins** (`OrchestrationModule.ts:172-183`) — defense-in-depth:
   ```typescript
   function propagateScope(outer: Record<string, unknown>, inner: Record<string, unknown>): Record<string, unknown> {
     const merged: Record<string, unknown> = { ...inner };
     for (const key of SCOPE_KEYS) {
       if (outer[key] !== undefined) merged[key] = outer[key];   // OUTER (trusted) always wins
     }
     return merged;
   }
   ```
   Update docstring `:162-171` (bỏ "inner wins on conflict" → "outer trusted scope always wins — SEC-461-02"). **Hai lớp độc lập:** deep strip loại injected keys tại edge; outer-wins chặn mọi injection lọt qua đường khác (e.g. call path nội bộ không qua edge strip). Khi outer không có stamp (không header) VÀ inner đã strip ⇒ merged không có scope keys ⇒ `withScopeContext` set `undefined` ⇒ `IsolationLayer` `1=0` ⇒ **fail-closed empty** (đúng design — không leak).
4. ***(v2.2 — SECURITY-REVIEW §5.8 point 4 / §8.1: bắt buộc trước khi C7 satisfied)*** **Edge strip thứ 2 — `/mcp` streamable-HTTP CallTool handler** (`mcpServer.ts:64-100`): handler này **CHƯA BAO GIỜ gọi `stripReservedKeys`** — chỉ an toàn khi `projectContext` present (trusted keys stamp sau caller spread, ghi đè); khi **thiếu header `X-Project-Id`**, `mcp-endpoint.ts:20-21` trả `projectContext = undefined` ⇒ nhánh else `: (args || {})` trả **raw args không strip, không stamp** ⇒ forged top-level `_projectContext` (+ nested injection — outer-wins không có outer stamp để thắng) đi thẳng vào `withScopeContext` ⇒ cross-tenant read **và write** (`dispatcher.ts` — `mem_ingest`/`mem_crud` dùng cùng `ctx.scopeCtx`). Đây là residual loophole của SEC-461-08 mà v2.1 chỉ đóng nửa REST path. **Thiết kế:** gọi `stripReservedKeys` (bản deep, cùng import từ `routes/tools-scope.js`) **TRƯỚC nhánh `projectContext` tại `:79`** — strip raw args vô điều kiện, sau đó stamped branch ghi đè trusted values như cũ:
   ```typescript
   // FIX-461-02 point 4 (v2.2): strip caller-supplied reserved scope keys
   // BEFORE any stamp — same deep strip as the REST edge (tools.ts:120).
   // projectContext present  => trusted keys below overwrite (safe as before);
   // projectContext absent   => args stay stripped (no scope) => fail-closed downstream.
   stripReservedKeys((args || {}) as Args, logger, name);
   const enrichedArgs = projectContext
     ? { ...(args || {}), _projectContext: projectContext, __projectId: projectContext.projectId, ...(projectContext.userId ? { __userId: projectContext.userId } : {}) }
     : (args || {});
   ```
   - **Import mới:** `import { stripReservedKeys } from './routes/tools-scope.js';` (cùng type `Args`). `logger` + tool `name` đã có sẵn trong closure handler (`:90`, `:97` đang dùng) — truyền vào để log `SCOPE_INJECTION_STRIPPED` (không log value — B-16).
   - **Hành vi 2 nhánh:** (a) **có header** → trusted `_projectContext`/`__projectId`/`__userId` stamp sau spread — **an toàn như cũ** (strip trước không phá gì: spread `...(args || {})` là object đã strip, trusted keys spread sau là nguồn duy nhất); (b) **thiếu header** → raw args **đã strip** ⇒ `_projectContext`/`__projectId`/`__userId` injection bị loại tại edge ⇒ handler không có scope keys ⇒ `withScopeContext` set `undefined` ⇒ downstream gate/fail-closed (TS-5b — §7.6).
   - **Thứ tự bất biến trên CẢ HAI edges:** strip TRƯỚC → stamp trusted SAU. Comment `:73-78` hiện ghi "_projectContext: object form read by the memory tool decorators" — chính xác cho nhánh stamped (trusted carrier), nhưng nhánh else raw-args KHÔNG phải trusted; comment nên cập nhật kèm fix (DEV).
   - **SLOC:** ~2–3 dòng DEV (1 import + 1 call + comment) — cùng Lot 1, không đổi thứ tự lot (§5.6.4). Đây là closure path "cleaner, design-consistent" theo Security (§5.8 point 5 — thay vì cross-check trong `withScopeContext`): sau point 4, **mọi entry edge đều strip hoặc overwrite**, nên trust model giữ nguyên của `withScopeContext` (mục "Không đổi" dưới) được đảm bảo đầy đủ.
5. **Verify caller không inject được trusted scope** (acceptance — QA/SM):
   - Code-order check: `tools.ts` strip trước stamp; `mcpServer.ts` strip TRƯỚC nhánh `projectContext` (point 4 — v2.2), trusted keys sau spread caller.
   - Test TS-3/TS-4/TS-5/**TS-5b** (§7.6): nested `__projectId`, nested `_projectContext`, top-level `_projectContext` forgery (REST), forgery qua `/mcp` **không** `X-Project-Id` — tất cả ⇒ 0 cross-tenant hits (read + write); log `SCOPE_INJECTION_STRIPPED` xuất hiện.
   - Regression: `Orchestration.dynamic.it.test.ts` (scope propagation hợp lệ vẫn hoạt động — trusted keys forwarded đúng) + `tools-execute-scope.test.ts` + `mcpServer.calltool.it.test.ts` phải pass.

**File sửa + SLOC estimate (FIX-461-02 — v2.2 cập nhật, thêm `mcpServer.ts`):**

| File | Thay đổi | SLOC ước tính |
|------|----------|---------------|
| `backend/src/server/routes/tools-scope.ts` | `_projectContext` vào `RESERVED_SCOPE_KEYS` (`:13`) + deep recursive `stripReservedKeys` (thay shallow `:33-35`; WeakSet cycle guard + depth cap 12; mở rộng signature `logger?`/`toolName?`) | ~18–22 |
| `backend/src/server/routes/tools.ts` | Call site `:120` truyền `logger` + tool name vào log context | ~2–3 |
| `backend/src/modules/orchestration/OrchestrationModule.ts` | `propagateScope` outer-wins (`:172-183`) + docstring | ~5–8 |
| `backend/src/server/mcpServer.ts` *(v2.2 — point 4)* | Import `stripReservedKeys` + call trước nhánh `projectContext` (`:79`) + cập nhật comment `:73-78` | ~2–3 |
| **Tổng FIX-461-02** | | **~27–36 SLOC** |

Repo standard ≤ 20 SLOC/hàm: deep strip helper (1 wrapper + 1 recursive function) nằm trong budget. Test vectors: TS-3/TS-4/TS-5/**TS-5b** (§7.6).

**Không đổi:** child-server proxy path (`OrchestrationModule.ts:104-114`) đã đúng; `withScopeContext` (`ToolHandlerDecorators.ts:44-58`) giữ nguyên trust model — sau fix (đặc biệt point 4 v2.2 — mọi entry edge đã strip/overwrite), các keys nó đọc chỉ có thể đến từ server stamp (edge strip + outer-wins đảm bảo).

#### 5.6.3 FIX-461-03 — SEC-461-03 (MINOR): graph fallback project filter + id-batched neighbour

**Hiện trạng (verified):**

| Anchor | Nội dung đã verify |
|--------|--------------------|
| `graph-fallback.ts:78-81` | `executeGraphFallback(query, limit = 10)` — **KHÔNG có tham số projectId** |
| `graph-fallback.ts:90` | `graphService.searchNodes(query, type, undefined, limit)` — không projectId ⇒ sau FIX-461-01 (required param) call này **không compile được** ⇒ bắt buộc cập nhật |
| `graph-fallback.ts:95` | `getEdgesForNodeIds(nodeIds, 50)` — unscoped (edges toàn cục) |
| `graph-fallback.ts:136-148` | `fetchNeighborNodes`: `searchNodes(undefined, undefined, undefined, neighborIds.length)` = **global scan** (first N nodes ORDER BY label) rồi `filter(n => neighborIds.includes(n.id))` — trên 135k nodes, kết quả là nodes NGẪU NHIÊN toàn cục (vừa leak cross-tenant metadata, vừa sai dữ liệu — `rowToNode` map `id = entry_id` — `nodes.ts:78`, nên filter id đúng nhưng tập nguồn sai) |
| `search.ts:36` | Trigger: `results.length === 0 && !narrowed && isPegaQuery(query)` → `handleGraphFallback(query, limit)` |
| `search.ts:79-90` | `handleGraphFallback` — không nhận projectId |
| `search.ts:24` | Gate: `if (!scopeCtx?.projectId) return 'No knowledge found...'` ⇒ tại điểm gọi fallback, `scopeCtx.projectId` ĐÃ đảm bảo present |

**Thiết kế fix (4 điểm — DEV implement):**

1. **Thread projectId qua chain** (required):
   - `search.ts:36` → `handleGraphFallback(query, a.limit as number ?? 10, scopeCtx.projectId)`.
   - `search.ts:79` → `handleGraphFallback(query: string, limit: number, projectId: string)`.
   - `graph-fallback.ts:78-81` → `executeGraphFallback(query: string, limit: number, projectId: string)` — **required param** (không default).
2. **Direct search scoped** (`graph-fallback.ts:90`): `graphService.searchNodes(query, type, undefined, limit, projectId)` — khớp FIX-461-01 required signature.
3. **Neighbour expansion — thay global scan bằng id-batched project-scoped query**: helper mới trong `graph-queries.ts`:
   ```typescript
   export async function getNodesByEntryIds(
     db: DatabaseAdapter, entryIds: string[], projectId: string, limit = 20,
   ): Promise<GraphNode[]> {
     if (entryIds.length === 0 || !projectId) return [];   // fail-closed
     const placeholders = entryIds.map(() => '?').join(',');   // parameterised — pattern :47-52
     const rows = await db.allAsync<any>(
       `SELECT * FROM graph_nodes WHERE project_id = ? AND entry_id IN (${placeholders}) LIMIT ?`,
       [projectId, ...entryIds, limit],
     );
     return rows.map(rowToNode);
   }
   ```
   `fetchNeighborNodes` (`graph-fallback.ts:136-148`) gọi helper này. **Hệ quả:** neighbour entry_id thuộc project khác ⇒ không resolve ⇒ loại trừ (fail-closed) — nhất quán với edge filtering §5.6.1 point 6. Đồng thời sửa luôn correctness bug (neighbour đúng là ids yêu cầu, không phải arbitrary global nodes).
4. **Edge scope trong fallback** (`graph-fallback.ts:95-97`): edges từ `getEdgesForNodeIds` có thể trỏ cross-project — `extractNeighborIds` vẫn collect (chỉ là id set), nhưng resolve qua `getNodesByEntryIds` (project-scoped) tự động loại counterpart ngoại lai ⇒ không cần đổi `getEdgesForNodeIds`; isolation achieved tại node-resolution layer.

**Regression bắt buộc:** `backend/src/modules/memory/__tests__/graph-fallback.test.ts` phải pass sau đổi signature (test fixtures cập nhật truyền projectId — WR-6). Test vector TS-6 (§7.6): Pega-shaped zero-result query ⇒ 0 foreign nodes.

**IC-54 linkage (§5.1.11):** khi GraphLeg trở thành leg thường trực của hybrid, GraphLeg PHẢI dùng cùng cơ chế scope (§5.6.1) — fallback mở rộng KHÔNG được đi đường riêng không filter (S-12: "graph fallback mở rộng KHÔNG được bỏ project filter").

#### 5.6.4 DEV sequencing — C7 prerequisite lot (Direction A)

**Quyết định SM: Wave 2 DEV ABSORB security-fix lot (không tách ticket riêng).** Thứ tự bắt buộc trong Phase 5:

| Lot | Nội dung | Gate |
|-----|----------|------|
| **Lot 1 — Security fixes (C7) — TRƯỚC TIÊN** | FIX-461-01 (§5.6.1) + FIX-461-02 (§5.6.2 — **file sửa gồm `mcpServer.ts` edge strip, v2.2 point 4**) + FIX-461-03 (§5.6.3) + tool-surface test vectors TS-1…TS-7 + **TS-5b** (§7.6) | Lot 1 tests PASS + Security re-verify anchors trước khi Lot 2 expose hybrid surface. **Blocks AC2.6/C4 closure + hybrid exposure** (§6.7 C7). v2.2: C7 **không satisfied** khi bất kỳ transport còn pass caller args chưa strip vào `withScopeContext` (REVIEW §8.1) |
| **Lot 2 — Hybrid search** | K11–K19 (§2.3) + migration 020 (§4) + AC2.1–AC2.5/AC2.7–AC2.11 tests | Chạy sau Lot 1; AC2.6 evidence gộp cả 2 lot (3 legs + tool surface) |

Lý do thứ tự: hybrid search **ride trên đúng tool surface có defect** (`mem_search`, `kb_graph_query`, `execute_dynamic_tool` nested path — TDD §5.5/§6.2). Fix trước = isolation design của Lot 2 được xây trên nền đã verify; expose surface trước = khuếch đại 2 MAJOR LIVE defects với corpus lớn hơn + trigger rộng hơn (IC-54 mở rộng graph fallback). Regression suite hiện có (kb-graph tests, graph-fallback.test.ts, Orchestration.dynamic.it.test.ts, tools-execute-scope.test.ts, mcpServer.calltool.it.test.ts) là safety net của Lot 1 — PHẢI xanh trước Lot 2.

#### 5.6.5 Q6 — `/mcp` header-trust posture (SA answer v2.2 — per SECURITY-ASSESSMENT v2.1 §5.2 Q6)

> Câu hỏi (ASSESSMENT Q6): `/mcp` streamable-HTTP có nên bind `X-Project-Id` vào authenticated identity (như SEC-03 trên REST path) không, hay header-trusted tenant selection là design SA4E-85 đã chấp nhận? Hiện bất kỳ API-key holder (shared secret, không tenant-bound) cũng có thể chọn tenant bất kỳ qua header.

**Trả lời SA (v2.2):**

1. **Posture hiện tại (verified):** `/mcp` tin header `X-Project-Id` làm tenant selection (`mcp-endpoint.ts:20-21` — header → `projectContext`; KHÔNG có grant binding như `verifyProjectBinding` REST). Đây là design SA4E-85 kế thừa, có trước SEC-03 binding trên REST path.
2. **Sau FIX-461-02 mở rộng (§5.6.2 point 4): header-only trust KHÔNG còn đủ để forgery scope** — args đã strip tại edge trước mọi stamp; khi có header → trusted stamp overwrite (an toàn); khi thiếu header → không scope (fail-closed). Vấn đề còn lại thu hẹp thành **tenant *selection*** (không phải scope override): API-key holder hợp lệ vẫn có thể chọn tenant qua header. Lưu ý posture-dependence: `apiKeyAuth` trên `/mcp/*` là no-op khi `CODE_INTEL_API_KEY` unset (`api-key-auth.ts:49-53` — REVIEW §5.8).
3. **Khuyến nghị:** **C8 là compensating control chính** — DevOps/User verify + record production posture (`CODE_INTEL_API_KEY` set trong prod; cùng `CODE_INTEL_REQUIRE_AUTH`/`KB_TOKEN_SECRET` theo §6.7.2) trước hybrid exposure. Full SEC-03-equivalent header↔grant binding trên `/mcp` (tenant-bound API key hoặc JWT trên MCP transport) là **future hardening item** — KHÔNG đưa vào Wave 2 scope (đổi auth contract của `/mcp`; SM quyết nếu pursue).
4. **Q6 KHÔNG blocker Lot 1:** fix code (§5.6.2 point 4) độc lập với câu trả lời posture; C8 gate exposure, không gate security-fix lot (§6.7.2 — "Không blocks Lot 1 security fixes").

Cross-ref: §6.7.2 (C8) · SECURITY-REVIEW §5.7/§5.8 · SECURITY-ASSESSMENT §5.2 Q6 + §2.3 C8 cross-link.

---

## 6. Security Design

### 6.1 Tenant isolation — 3 legs + TOOL SURFACE (AC2.6 — đóng C4/B-20; v2.1 scope mở rộng, closure REQUIRES C7)

**C4 (SECURITY-ASSESSMENT.md:67/:190):** "SEC-467-04 is closed before any route exposes the vector search path" — required project/scope predicate trên vector read path + two-project isolation test, "next wave". **B-20** (BACKLOG-MINOR): vector read path chưa có predicate ⇒ điều kiện AC Wave 2.

> **v2.1 — AC2.6 scope đúng lại (SECURITY-REVIEW §8 + ASSESSMENT §2.3 C7):** tenant isolation KHÔNG chỉ là service-layer predicate trên vector/BM25 legs. AC2.6 verbatim: "entry project khác không xuất hiện qua BM25/vector/graph" — và hybrid search đi qua **tool surface** (`mem_search`, `kb_graph_query`, `find_tools`, nested `execute_dynamic_tool`). Tool surface có 2 defect LIVE (SEC-461-01/02) + 1 conditional (SEC-461-03) làm isolation thất bại **bất kể** service-layer predicate đúng. ⇒ **AC2.6 closure REQUIRES C7** (FIX-461-01/02/03 + tool-surface test vectors — §5.6, §6.7).

**Cách đóng trong Wave 2 — 4 enforcement points:**

1. **Predicate trên CẢ 3 legs** — không chỉ vector leg:
   - Vector leg: `WHERE project_id = ?` (cột 020) trước exact-scan; fail-closed `1=0`.
   - BM25 leg: scopeCtx bắt buộc → `IsolationLayer.buildReadFilter` (`IsolationLayer.ts:27-29` fail-closed shipped).
   - Graph leg: `project_id` bắt buộc trên `graph_nodes` (từ optional `graph-queries.ts:29-32` → REQUIRED — FIX-461-01 §5.6.1); **edge filtering post-fetch** (graph_edges không có project_id — §5.6.1 point 6); **fallback threaded projectId** (FIX-461-03 §5.6.3).
   - Fusion: filter-trước-fuse (S-13) — ứng viên cross-project không bao giờ vào fusion.
2. **Tool surface scope binding (v2.1 — enforcement point thứ 4):**
   - `kb_graph_query`: project scope chỉ từ trusted stamp `__projectId` (authenticated context) — reject caller `project_id` mismatch, refuse khi thiếu context (FIX-461-01 §5.6.1).
   - Nested scope-injection (`execute_dynamic_tool` → local tools): deep strip reserved keys (gồm `_projectContext`) tại edge + mọi nesting level + `propagateScope` outer-wins (FIX-461-02 §5.6.2).
   - Direct path: `withScopeContext` chỉ nhận keys do server stamp (đảm bảo bởi strip-trước-stamp order `tools.ts:120-130`).
   - **2 entry edges (v2.2 — claim v2.1 đã sửa chính xác lại):** REST `POST /mcp/tools/call` (`tools.ts:120` — order strip → stamp) VÀ MCP CallTool (`mcpServer.ts` — **v2.2: edge strip gọi TRƯỚC nhánh `projectContext` (§5.6.2 point 4)** + trusted keys stamp sau caller spread). Claim v2.1 "Mọi entry path … MCP CallTool (trusted keys stamp sau caller spread)" chỉ đúng **khi header `X-Project-Id` present**; khi thiếu header, nhánh raw-args (`mcpServer.ts:86`) không strip/không stamp — residual loophole đã đóng bởi point 4 (SEC-461-08, REVIEW §5.8 point 4 / §8.1).
3. **Two-project isolation test** tương đương SA4E-331 (`backend/src/modules/memory/__tests__/SA4E-331-CrossProjectIsolation.test.ts` — verified exists) mở rộng: Project A + B (50 vectors each), JWT riêng, assert **cả 3 legs** × **cả 2 engines** (SQLite + PostgreSQL) × **tool-surface vectors TS-1…TS-7** (§7.6), 0 cross-tenant findings; test fail nếu predicate bị bỏ HOẶC tool-surface hole còn mở (TC-01/TC-02 + C7). ⚠️ Service-level-only test sẽ PASS trong khi holes còn mở (SEC-461-02 không qua service layer) — tool-surface vectors là bắt buộc, không tùy chọn.
4. **Fail-closed chain:** missing JWT → 401; missing project context → `PROJECT_CONTEXT_REQUIRED` (tool path) / `ISOLATION_VIOLATION` (route path); mismatch → 403 `ISOLATION_VIOLATION` (route) / isError reject + audit (tool — FIX-461-01); không partial results (S-9).
5. Entry gate: C4 chỉ đóng khi test evidence thật (3 legs × 2 engines × tool-surface vectors) + reviewer ký — "entry to implementation is not evidence of closure" (FSD §1.5). **C7 = prerequisite; C4 remains OPEN until C7 fixed + tested** (SECURITY-ASSESSMENT v2.0 §2.1 row 1/2).

### 6.2 Authentication + project context mapping

- **Routes:** `jwtAuth` trên toàn family R-01…R-16 (`kb-vector-routes.ts:32` — `api.use('*', jwtAuth)`); không auth-exempt route (R-11). KB family còn được backstop bởi `jwtAuthStrict` ở `/api/v1/*` gate (`HttpRouteRegistrar-middleware.ts:58` — verified; SEC-461-07 note: đây là lý do anonymous mode không chạm KB routes).
- **Tool surface (v2.1 — SỬA claim v2.0, minh bạch):** project context đến qua trusted scope keys `__projectId`/`__userId`/`__workspaceRoot`/`_projectContext` (`SCOPE_KEYS` — `OrchestrationModule.ts:160`) do dispatch layer stamp **sau khi strip** (`tools.ts:120-130` order: `stripReservedKeys` → `stampUserId` → `verifyProjectBinding` → `stampProjectScope`; MCP path `mcpServer.ts:79-86` stamp trusted keys sau spread caller args).
  - ⚠️ **v2.0 đã khẳng định "handler không tin body override" — claim đó SAI với code shipped** (SEC-461-01: `kb-graph-handlers.ts:16` tin `args.project_id`; SEC-461-02: `propagateScope` inner-wins `OrchestrationModule.ts:176-181` + strip top-level-only `tools.ts:120` + `_projectContext` không trong reserved list `tools-scope.ts:13`). Ghi nhận trung thực — không che giấu.
  - **Thiết kế bắt buộc v2.1 (FIX-461-01/02 — §5.6):** handler CHỈ tin trusted stamp/context; mọi caller-controlled key (`project_id` arg; scope keys smuggled ở nested args; top-level `_projectContext` forgery) KHÔNG phải nguồn scope. Enforcement: (1) deep-strip reserved keys (gồm `_projectContext`) tại edge, mọi nesting level; (2) `propagateScope` outer-wins; (3) `kb_graph_query` bind `__projectId` trusted + reject mismatch + refuse thiếu context; (4) `searchNodes` projectId REQUIRED (compile-time). Enforcement points + test vectors: §5.6.1–§5.6.2, §7.6.
- **Mapping claims (DISC-M4 — ghi chú minh bạch):** BRD/FSD mô tả JWT claims `project_id`/`scope`/`role`. Code thật (`jwt-auth.ts:9`): claims là `sub` (userId), `wid` (workspaceId), `pid` (projectId) + header `X-Project-Id` (`:92`) → `createProjectContext(projectId, userId)` (`:97-98`). Design Wave 2 map "project context" = ProjectContext; "scope" = scope clauses trong `buildReadFilter` (WORKSPACE/PROJECT/SHARED); không yêu cầu đổi middleware. **`role: admin` claim KHÔNG tồn tại trong jwt-auth.ts hiện tại** (grep verify — DISC-M2, §6.5).

### 6.3 Data protection

| Data | Control | Anchor |
|------|---------|--------|
| Secret/PII trong document text | B-19 masking gate chạy **TRƯỚC embedding** — chỉ masked text tới embedder/store/log; raw secret không qua TB2. Wave 2 không đổi masking stack; query path: query text của caller không persist, log query bị redact theo discipline B-16 | Wave 1 wiring; `dispatchers/search.ts` audit chỉ ghi counts/metadata |
| Error messages | Không reveal internal DB details/tenant IDs/JWT structure (S-10, BR-W2-10 v1.x) — message chỉ nêu required vs found project context | §5.4 |
| Raw error upstream | B-16: redact + truncate trước persist; HTTP trả message ổn định | BACKLOG-MINOR B-16 — hybrid path tuân thủ cùng discipline |
| Quarantine-held chunks | 0 vector rows (DISC-2) → không vào ứng viên leg nào | Wave 1 invariant |

### 6.4 Audit attribution (B-22)

Mọi hybrid search operation mang operation + entry/chunk + project + **non-null actor** (`writeGovernedAudit` — `dispatchers/search.ts:44-50`; cột attribution từ 010 `:87-108`). `KB_AUDIT_WRITE_FAILED` aborts operation (IC-11). Degrade log + leg errors + guard rejects đều mang actor (B-22) — nhìn thấy được trong sink.

### 6.5 Admin cross-project exception (BR-W2-15 — design decision, KHÔNG phải Jira AC)

- Carry từ v1.x AC1.11 như controlled exception gắn AC2.6: chỉ `role: admin`, luôn audit (`scope = 'cross-project-audit'`).
- **Phát hiện (DISC-M2):** `jwt-auth.ts` KHÔNG có role/admin claim nào (verify bằng grep — chỉ có sub/wid/pid). FSD IC-10 cite `jwt-auth.js:62-68` là admin role check — anchor không tồn tại.
- **Quyết định SA:** BR-W2-15 không phải AC Jira ⇒ Wave 2 KHÔNG implement admin cross-project path (tránh mở rộng surface bảo mật ngoài scope). Thiết kế giữ nguyên như documented future exception (cần role claim support trong jwt-auth + audit scope — ticket riêng nếu cần). Mọi cross-project read trong Wave 2: 403.

### 6.6 C5/B-21 carry

`/api/v1/enrich` auth exemption (B-21 — `HttpRouteRegistrar-middleware.ts:28-30` theo BACKLOG-MINOR): **CARRY** sang enrich backlog ticket kèm owner. KHÔNG phải gate Wave 2. Route-auth constraint (`jwtAuth` mọi search/vector read route) giữ làm design constraint (§6.2). Ghi nhận trung thực: hạng mục không tồn tại trong scope Jira SA4E-461 thật (BRD v2.0 §1.5.3).

### 6.7 Security conditions — C7 gate + C8 verification (v2.1 — SECURITY-ASSESSMENT v2.0 §2.3)

> Nguồn: `documents/SA4E-461/SECURITY-ASSESSMENT.md` v2.0 — verdict **CONDITIONAL PASS (design-level), subject to C1–C8**. C7/C8 là conditions MỚI raised bởi security review v2.0; SA mang vào TDD làm gate ràng buộc Phase 5/6. Conditions C1–C6 (carry từ `documents/SA4E-467/SECURITY-ASSESSMENT.md`) giữ nguyên — không restate tại đây.

#### 6.7.1 C7 — Security-fix gate (BLOCKING: AC2.6/C4 closure + hybrid surface exposure)

| Attribute | Value |
|-----------|-------|
| **Nội dung** | SEC-461-01 + SEC-461-02 (+ SEC-461-03) + **SEC-461-08 (v2.2 — REVIEW §5.8; scope C7 widened theo §8.1 verdict delta; đóng bằng FIX-461-02 mở rộng §5.6.2 point 4 — `/mcp` edge strip)** **fixed + verified TRƯỚC khi expose hybrid search surface**: `kb_graph_query` chỉ nhận project scope từ trusted stamp (`project_id` arg removed/ignored; `searchNodes` projectId mandatory); reserved scope keys (gồm `_projectContext`) stripped từ nested `execute_dynamic_tool` arguments at mọi nesting level + propagateScope outer-wins + **edge strip trên CẢ 2 transports (REST `tools.ts:120` + MCP CallTool `mcpServer.ts` — §5.6.2 point 4)**; graph fallback thread `scopeCtx.projectId` + id-batched neighbour. Two-project isolation test mở rộng tool-surface vectors (+ §7.6 TS-1…TS-7 + **TS-5b**). |
| **Thiết kế TDD** | §5.6.1 (FIX-461-01), §5.6.2 (FIX-461-02), §5.6.3 (FIX-461-03), §5.6.4 (DEV sequencing — Lot 1 trước Lot 2) |
| **Owner** | DEV + SA (thiết kế ✅ v2.1; implement Phase 5 Lot 1) |
| **Blocking?** | **CÓ — blocks AC2.6/C4 closure và hybrid surface exposure.** AC2.6 verdict hiện tại PARTIAL (vector ✅, BM25 ✅, graph ❌, tool surface ❌ — SECURITY-ASSESSMENT §2.4) cho đến khi C7 satisfied |
| **Verification evidence** | (1) Lot 1 tests xanh (TS-1…TS-7 + **TS-5b** + regression suite §5.6.4); (2) Security re-verify anchors đã fix (re-review — bao gồm `mcpServer.ts` edge strip mới, v2.2); (3) reviewer ký (SM); (4) AC2.6 evidence gộp: 3 legs × 2 engines × tool-surface vectors — "entry to implementation is not evidence of closure" (FSD §1.5) |
| **Trạng thái** | **Open** — raised bởi security review v2.0; TDD v2.1 = amendment SA-owned (§5.2/§6.2 rewrite đã thực hiện trong v2.1) |

#### 6.7.2 C8 — Production auth posture verification (BLOCKING: hybrid exposure)

| Attribute | Value |
|-----------|-------|
| **Nội dung** | Verify + document production auth posture **trước hybrid exposure**: `CODE_INTEL_REQUIRE_AUTH=true`, `KB_TOKEN_SECRET` provisioned, `CODE_INTEL_API_KEY` decision recorded (bật/tắt + lý do). Kèm hardening theo SEC-461-07 recommendation: thêm `NODE_ENV=production` guard (hoặc startup assertion) cho `jwtAuth` anonymous branch (`jwt-auth.ts:103-106,111-113` — anonymous branch KHÔNG có env guard, không như SEC-12 `tools-scope.ts:25-28`), mirroring SEC-12. |
| **Lý do (verified)** | Anonymous mode tin `X-Project-Id` header không cần auth (`jwt-auth.ts:92,103-106` — `commitContext(projectId, 'anonymous')` với projectId = raw header). Production posture KHÔNG verify được từ repository (no `.env`, no compose env entries — SECURITY-REVIEW §5.7). Mitigations hiện có: KB family `/api/v1/*` backstop bởi `jwtAuthStrict` (`HttpRouteRegistrar-middleware.ts:58`) + tool surface gated SEC-12 (never honoured in production — `tools-scope.ts:25-28`). Residual: nếu prod chạy REQUIRE_AUTH off, `/api/index/*` + `/api/v1/pega/*` (mounted plain `jwtAuth`) nhận unauthenticated caller-set project context. |
| **Owner** | DevOps (verify + record posture) + SA/DEV (anonymous-branch guard) |
| **Blocking?** | **CÓ — blocks hybrid exposure** (SECURITY-ASSESSMENT v2.0 §2.3 C8). Không blocks Lot 1 security fixes (fixes có giá trị độc lập). |
| **Trạng thái** | **Open** — DevOps cần cung cấp authoritative answer (Q2 — SECURITY-ASSESSMENT §5): posture thật của prod + nơi record chính thức. TDD không tự claim posture. |

**Q6 cross-ref (v2.2):** posture `/mcp` (header-trust `X-Project-Id`, API-key shared secret không tenant-bound) được trả lời tại **§5.6.5** — verification `CODE_INTEL_API_KEY` trong C8 là **compensating control chính** cho residual tenant-*selection* question (code fix C7 không phụ thuộc posture; Q6 không blocker Lot 1). ASSESSMENT §2.3 C8 cross-link: posture verification "bounds that vector's real-world exposure".

**Ghi chú ranh giới điều hành:** C7/C8 gates nằm trách nhiệm SM enforce tại Phase 5 completion (Lot 1 evidence) và Phase 7 pre-exposure checklist (C8 evidence). TDD v2.1 ghi nhận gates tại đây + §1.5 constraints + §5.6.4 sequencing; SM mirror vào STATUS/RUN-LOG (SA không sửa các artefacts đó theo role boundary).

---

## 7. Test Strategy (AC2.1–AC2.11)

### 7.1 Test architecture (verified)

| Layer | Location | Framework/config | Pattern evidence |
|-------|----------|------------------|------------------|
| Unit | `backend/src/modules/memory/**/__tests__/*.test.ts` (colocated) | Vitest `^4.1.9`; `backend/vitest.config.ts` / `vitest.test.config.ts` | `IsolationLayer.access.test.ts`, `graph-fallback.test.ts`, `ClassifyService.test.ts` (verified exists) |
| Integration | `*.it.test.ts` colocated + `backend/tests/integration/` | cùng Vitest | `IncludeWorkerFindings.it.test.ts`, `backend/tests/integration/` (verified) |
| E2E | `backend/tests/e2e/` (+ `setup/`) | `backend/vitest.e2e.config.ts` | `backend/tests/e2e/sa4e-190/` (verified) |
| Isolation test template | `backend/src/modules/memory/__tests__/SA4E-331-CrossProjectIsolation.test.ts` | — | verified exists — K10 mở rộng từ template này |
| Fixtures/helpers | `backend/src/modules/memory/__tests__/fixtures.ts`, `helpers.ts` | — | verified exists — tái dùng cho seed corpus |

Test language: **TypeScript** (match project). Dual-engine tests chạy qua test stack (`backend/docker-compose.test.yml` — `npm run db:test:up`, project tách `sa4e-test` — guardrail SA4E-335: KHÔNG đụng volume prod).

### 7.2 Per-AC test matrix (11/11)

| AC | Test design | Test file (thiết kế) | Type | Reserved evidence (BRD §10.1) |
|----|-------------|----------------------|----------------------------------|
| AC2.1 | Paraphrase before/after: bộ câu hỏi tiếng Việt paraphrase (không trùng từ khoá) chạy baseline (FTS-only) vs Wave 2 (hybrid); transcript 2 lần chạy | `engine/hybrid/__tests__/ParaphraseSearch.test.ts` | integration | `documents/SA4E-461/evidence/ac2.1-paraphrase-before-after.test-report.txt` |
| AC2.2 | Guard rejects: model khác / dimension khác / hash-fallback query embed → code + log, không trả điểm | `engine/hybrid/__tests__/QueryEmbedGuard.test.ts` | unit | `.../evidence/ac2.2-model-guard-fail-closed.log` |
| AC2.3 | Golden-ranking RRF: 3 legs → fuseRankedList RRF_K=60; composite score preserved (finalScore = fused × composite); filters fail-closed 3 legs; tie tolerance | `engine/hybrid/__tests__/RrfFusion.test.ts` + `IsolationLegs.test.ts` | unit + integration | `.../evidence/ac2.3-rrf-ranking-filters.test-report.txt` |
| AC2.4 | Anti-starvation: filter giữ ~3% corpus + request page đầu → page đủ dữ liệu; filters trước paging (assert thứ tự bằng spy) | `engine/hybrid/__tests__/FilterBeforePaging.test.ts` | unit | `.../evidence/ac2.4-filter-before-paging.test-report.txt` |
| AC2.5 | Packaging: 100% segment có nhãn (file+page/heading+chunk_id); budget respected; progressive disclosure levels; exclusions có manifest entry | `engine/hybrid/__tests__/ContextPackager.test.ts` | unit | `.../evidence/ac2.5-context-packaging-source-labels.test-report.txt` |
| AC2.6 | Two-project isolation: Project A/B × 3 legs × 2 engines × **tool-surface vectors TS-1…TS-7 (§7.6 — v2.1/C7)**, 0 cross-tenant; fail nếu predicate bỏ HOẶC tool-surface hole mở; closure REQUIRES C7 | `__tests__/SA4E-461-TwoProjectIsolation.test.ts` (K10) + tool-surface vectors | integration (2 engines) + tool-surface | `.../evidence/ac2.6-tenant-isolation-3legs.test-report.txt` |
| AC2.7 | Description↔code diff = 0 (mem_search/kb_graph_query/find_tools); threshold test; graph ranking visible order | `__tests__/ToolDescriptionSync.test.ts` | unit + contract | `.../evidence/ac2.7-tool-description-sync.test-report.txt` |
| AC2.8 | `PROJECT_CONTEXT_REQUIRED` khi thiếu project context; phân biệt zero-result hợp lệ | `__tests__/ExplicitZeroResult.test.ts` | unit | `.../evidence/ac2.8-explicit-zero-result.test-report.txt` |
| AC2.9 | Cùng semantic assertions BM25+vector legs trên SQLite + PostgreSQL; curated-helpers parity; lỗi không nuốt; tie tolerance | `__tests__/DualEngineParity.test.ts` | integration (2 engines) | `.../evidence/ac2.9-dual-engine-parity.test-report.txt` |
| AC2.10 | Inject vector leg error → lexical-only + `degraded: true` + log entry cấu trúc tồn tại; silent degrade = FAIL | `engine/hybrid/__tests__/VectorDegrade.test.ts` | unit | `.../evidence/ac2.10-vector-degrade-log.log` |
| AC2.11 | Unit + integration per AC (bảng trên) + recall@k trên bộ paraphrase tiếng Việt ≥ ngưỡng SM/QA chốt (A16) | `__tests__/RecallParaphraseVi.test.ts` + question set fixture | integration + metrics | `.../evidence/ac2.11-recall-paraphrase-vi.metrics.txt` |

### 7.3 Recall measurement design (AC2.11)

- **Question set:** ≥ 20 câu hỏi tiếng Việt paraphrase (BRD O1: "không có từ khoá trùng với tài liệu") + gold labels (entry/chunk liên quan). Fixture trong `__tests__/fixtures` hoặc `backend/tests/testdata/`.
- **Đo:** recall@k (k=10) của hybrid ranking trên corpus seed UAT; baseline (FTS-only) ghi nhận làm đối chứng before/after (AC2.1).
- **Ngưỡng:** "≥ ngưỡng đã thống nhất" — **SM/QA chốt trước khi chạy** (A16 — FSD/BRD không tự đặt số). TDD không claim số.
- Metrics output: `ac2.11-recall-paraphrase-vi.metrics.txt` (recall@k, precision, per-query hits/misses).

### 7.4 Dual-engine parity test design (AC2.9)

- Chạy cùng một bộ semantic assertions trên: (a) SQLite (test stack local), (b) PostgreSQL (`sa4e_db_uat` / test compose).
- Assertions engine-agnostic: thứ tự top-k theo tie tolerance (§5.1.5), tập kết quả sau filter, hành vi degrade, `PROJECT_CONTEXT_REQUIRED`.
- Curated-context memory leg trên PG: assert query tsvector path chạy + lỗi surfaced (không rỗng im lặng).
- Evidence: 2 transcripts (SQLite + PostgreSQL) — WR-3/WR-7 mitigation.

### 7.5 Degrade test design (AC2.10)

- Inject lỗi VectorLeg (mock throw / corpus vector hỏng toàn bộ) trong hybrid search.
- Assert: (1) results = lexical-only; (2) `degraded: true` trong response; (3) log entry cấu trúc `[operation, reason, timestamp, actor]` TỒN TẠI (spy logger); (4) filters vẫn fail-closed trên lexical-only (isolation không yếu khi degrade).
- ⛔ Silent degrade = FAIL (WR-14).

### 7.6 Tool-surface test vectors (v2.1 — C7 requirement; QA cập nhật STC sau v2.1)

> **Mục đích:** SEC-461-02 không đi qua service layer — service-level-only test sẽ PASS trong khi holes còn mở (SECURITY-REVIEW §5.2/§8 amendment 4). Vectors dưới đây chạy **qua tool surface thật** (`POST /mcp/tools/call` hoặc MCP CallTool), không bypass route. Placeholders: tenant A (caller — JWT grant project A), tenant B (victim — seeded corpus riêng).

| ID | Vector | Setup | Expected (fail-closed) | Fix ref |
|----|--------|-------|------------------------|---------|
| TS-1 | `kb_graph_query` cross-project `project_id` arg | JWT A + `X-Project-Id: A`; body `{tool: "kb_graph_query", arguments: {query: "<shared-label>", project_id: "B"}}`; graph_nodes seeded cả A lẫn B (label trùng) | Reject `ISOLATION_VIOLATION` (isError) + 0 nodes của B; log `GRAPH_SCOPE_MISMATCH`/warn + audit attempt | §5.6.1 (FIX-461-01) |
| TS-2 | `kb_graph_query` thiếu project context | JWT A, KHÔNG `X-Project-Id` header (REST path — stamp không xảy ra) | Refuse `PROJECT_CONTEXT_REQUIRED` (isError); 0 nodes (KHÔNG phải "trả nodes mọi project") | §5.6.1 point 3 |
| TS-3 | Nested scope-injection `__projectId` | `execute_dynamic_tool` → nested `mem_search`, nested args chứa `__projectId: "B"`; outer stamped `__projectId: A` | Trusted A wins (outer-wins) + nested key đã strip ⇒ 0 hits project B; `SCOPE_INJECTION_STRIPPED` log | §5.6.2 (FIX-461-02) |
| TS-4 | Nested scope-injection `_projectContext` | Nested `mem_search` args chứa `_projectContext: {projectId: "B", userId: "..."}` | Stripped (reserved list mở rộng) ⇒ scope = A (stamp) ⇒ 0 hits B | §5.6.2 point 1-2 |
| TS-5 | **Top-level `_projectContext` forgery (direct path — SA finding v2.1, §5.6.2)** | `POST /mcp/tools/call` trực tiếp `mem_search`/`mem_get`/`mem_crud` với top-level `_projectContext: {projectId: "B"}` + header `X-Project-Id: A` hợp lệ | Stripped tại edge ⇒ `withScopeContext` fallback stamp A ⇒ 0 hits B; regression cho cả `mem_get` + `mem_crud` read/delete paths | §5.6.2 (SA finding v2.1 — confirmed **SEC-461-08**, REVIEW §5.8) |
| TS-5b | **`/mcp` transport forgery WITHOUT `X-Project-Id` (v2.2 — REVIEW §5.8 point 4 / §8.1; bắt buộc cho C7)** | `/mcp` streamable-HTTP CallTool — `mem_search` (regression `mem_crud` delete) — **KHÔNG gửi `X-Project-Id`** (⇒ `projectContext = undefined`, `mcp-endpoint.ts:20-21` ⇒ nhánh raw-args `mcpServer.ts:86`); args chứa top-level `_projectContext: {projectId: "B"}` + nested scope-injection | Sau fix: edge strip tại `mcpServer.ts` chạy **TRƯỚC nhánh `projectContext`** ⇒ reserved keys bị loại; không stamp (thiếu header) ⇒ scope rỗng ⇒ **fail-closed** — 0 cross-tenant read/write (downstream gate refuse/empty — scope không bị ảnh hưởng); regression: có header ⇒ trusted stamp overwrite như cũ | §5.6.2 point 4 (FIX-461-02 v2.2 extension) |
| TS-6 | Graph fallback Pega-shaped zero-result | Query Pega-shaped (vd `Work-Claim`) không có lexical hits trong A; B có nodes label trùng Pega pattern | Fallback chạy với projectId A (threaded) ⇒ 0 foreign nodes; neighbour expansion id-batched + project-scoped | §5.6.3 (FIX-461-03) |
| TS-7 | Adversarial nesting robustness | Nested args deep/circular-ish (depth > 12, array-nested scope keys, object graph lặp in-process) | Không stack overflow; request được handle (strip terminate tại depth cap/cycle guard); **scope keys at any depth do not influence a scope decision** *(v2.2 — wording theo Security §5.8: depth-cap-12 residual INERT — mọi scope consumer đọc top-level only (`withScopeContext:47`, `withProjectId:63`, `propagateScope:177-179`, `sync-code.ts:54`); thêm regression assertion không handler nào đọc nested scope keys)* | §5.6.2 point 2 |

**Regression suite bắt buộc (Lot 1 — phải xanh trước Lot 2, §5.6.4):** existing kb-graph tests (`backend/src/modules/kb-graph/**/__tests__/`), `backend/src/modules/memory/__tests__/graph-fallback.test.ts`, `backend/src/modules/orchestration/__tests__/Orchestration.dynamic.it.test.ts`, `backend/src/server/routes/__tests__/tools-execute-scope.test.ts`, `backend/src/server/__tests__/mcpServer.calltool.it.test.ts`, `backend/src/tool-router/__tests__/ToolHandlerDecorators.test.ts`.

**Ghi chú cho QA (STC update):** vectors TS-1…TS-7 + **TS-5b (v2.2)** bổ sung vào STC AC2.6 (test ID reservation T-AC2.6 mở rộng — QA quyết định ID scheme); evidence path giữ nguyên `ac2.6-tenant-isolation-3legs.test-report.txt` (gộp 3 legs + tool surface) hoặc tách `ac2.6-tool-surface-vectors.test-report.txt` nếu QA thấy rõ hơn — QA quyết định, TDD không áp đặt.

---

## 8. Discrepancy Log (v2.0 hybrid scope)

> Chi tiết đầy đủ: `documents/SA4E-461/DISCREPANCY.md` (tạo kèm TDD v2.0). Ghi chú tại chỗ: phát hiện bằng cách **đọc code thật** trong session thiết kế (2026-12-19) — mọi anchor dưới đây đã verify, không suy đoán.

### 8.1 Findings v2.0 (hybrid scope)

| ID | Severity | Finding | Resolution in TDD v2.0 |
|----|----------|---------|------------------------|
| **DISC-H1** | **High** | FSD §4.2.3/IC-16/IC-28 + migration 020 mô tả "add `project` column to `knowledge_entries`". Schema thật: `knowledge_entries` **đã có `project_id`** (nullable — `MigrationRunner.ts:44`; `schema/tables.ts:2-27`) và **đã indexed** (`idx_ke_project_id`, `idx_ke_scope_project` — `schema/indexes.ts:40-41`). Cột `project` KHÔNG tồn tại. | Migration 020 KHÔNG thêm cột vào `knowledge_entries` (§3.2, §4.2); scope predicate dùng `project_id` hiện có qua `IsolationLayer` (đã filter cột này — `IsolationLayer.ts:36-49`). BA/TA cần amend FSD text ở lượt sau. |
| **DISC-H2** | **High** | FSD P12/P13 cite `backend/src/modules/memory/vector/cli-error-codes.ts:9-22` cho `KB_CHUNK_PROD_NOT_ALLOWED`/`KB_CHUNK_SCHEMA_MISMATCH`. File đó chứa **KB_VECTOR_*** codes. `KB_CHUNK_*` codes thật ở `backend/src/modules/memory/migrations/chunk/cli-error-codes.ts:11, :15, :17, :18`. | §4.1/§5.4 dùng anchor đúng. DEV wire guards từ `migrations/chunk/cli-error-codes.ts`. |
| DISC-M1 | Medium | Jira/BRD/FSD cite `dispatchers/search.ts:23` cho "No knowledge found" im lặng. Line thật: `:24` (`:23` là `if (!query) return 'Error: query required'`). Hành vi thật đúng như mô tả, chỉ lệch số dòng. | §5.1.9 dùng anchor `:24`. Không ảnh hưởng thiết kế. |
| DISC-M2 | Medium | FSD IC-10/BR-W2-15 cite `jwt-auth.js:62-68` là admin role check. File thật là `jwt-auth.ts` và **không có role/admin claim nào** (grep verify). | §6.5: admin cross-project exception KHÔNG implement Wave 2 (không phải Jira AC); giữ làm documented future exception. |
| DISC-M3 | Medium | FSD P24 cite `token-budget-manager.ts:84-120`. Vùng `assemble()` thật: `:95-129` (`:84-89` là cuối `truncateArray`). | §5.1.7 dùng anchor đã verify. |
| DISC-M4 | Medium | BRD/FSD mô tả JWT claims `project_id`/`scope`/`role`. Code thật: claims `sub`/`wid`/`pid` + header `X-Project-Id` → `ProjectContext` (`jwt-auth.ts:9, :92, :97-98`). | §6.2 ghi mapping; không yêu cầu đổi middleware. |
| DISC-L1 | Low | Migration numbering: BACKLOG-MINOR B-1 nói số kế tiếp = 011; FSD/K9 đặt tên migration "020". Không xung đột trực tiếp (020 > 011) nhưng version number là ledger key. | §4.1: DEV confirm 011–019 unreserved trước khi ghi ledger version 20. |
| DISC-L2 | Low | FSD IC-45 nêu tái dùng cả `fuseRankedList` VÀ `RRFMerger` cho fusion 3 legs. `RRFMerger.merge` có shape `{code, memory, graph}` + weights (`rrf-merger.ts:17-20`) — không khớp legs BM25/vector/graph; reshaping = redesign. | §5.1.5: KB 3 legs dùng `fuseRankedList` (source union khớp đúng `'lexical'|'vector'|'graph'`); `RRFMerger` reuse trên curated-context path như đã wire. Cả hai primitive được reuse trong shape shipped của chúng. |

### 8.2 Legacy note — TDD v1.1 (predicate-only scope)

- TDD v1.1 (1047 dòng) scoped story này là "C4/B-20 Predicate project_id/scope trên Vector Read Path" với 15 AC (AC1.1–AC1.15) — **scope CŨ, misattributed** (AC không tồn tại trong Jira issue 14349; SM audit 2026-12-19; BRD v2.0 §11.3). v2.0 thay thế toàn bộ.
- v1.1 reference `documents/SA4E-461/DISCREPANCY.md` với DISC-1 (trust tier neo vào `classifyEntry` private) + DISC-2 (cardinality 0..1 row/chunk). **File DISCREPANCY.md đó không tồn tại trong dossier** (verify directory listing 2026-12-19) — reference cũ stale. DISC-1/DISC-2 là **predicate-scope legacy — superseded** bởi v2.0; nội dung có giá trị kỹ thuật của chúng (cardinality 0..1 — DISC-2) vẫn đúng và được kế thừa qua FSD §4.2.2/ERD + invariant Wave 1 (§3.1 bảng `knowledge_chunk_vector`). DISCREPANCY.md mới (v2.0, file này tạo kèm) chỉ chứa findings hybrid scope ở §8.1.
- Thiết kế predicate v1.x KHÔNG bị bỏ — fold thành AC2.6 sub-design (§5.2) theo User decision A (BRD v2.0 §1.5.2).

### 8.3 Legacy note — TDD v2.0 security claim (v2.1 amendment)

- TDD v2.0 §6.2 khẳng định "handler không tin body override" — **SAI với code shipped** (SEC-461-01: `kb-graph-handlers.ts:16` tin `args.project_id`; SEC-461-02: nested scope-injection qua `propagateScope` inner-wins). v2.1 sửa §6.2 + thêm fix design §5.6 (SECURITY-REVIEW v2.0 §8 mandatory amendments; SM direction A).
- SEC-461-01/02/03 KHÔNG phải DISC items (§8.1) — chúng là **vulnerabilities của shipped code** (không phải lệch giữa FSD và schema/code trong thiết kế). Recording tại chỗ này để traceability đầy đủ; disposition: fix design §5.6 + C7 gate §6.7.1.
- SA finding bổ sung (v2.1): top-level `_projectContext` forgery — §5.6.2 (đề nghị Security xác nhận; không sửa SECURITY docs theo role boundary).

---

## 9. Traceability (AC2.1–AC2.11 → design → test → evidence)

> Khớp BRD v2.0 §10.1 (reserved test IDs/evidence paths) + FSD v2.1 §A.2. Test IDs/evidence paths là RESERVATIONS cho QA — không phải claim đã pass.

| AC | Verbatim (Jira 14349) | TDD design section | FSD ICT/TC | Reserved test ID | Reserved evidence path |
|----|----------------------|--------------------|------------|------------------|------------------------|
| AC2.1 | mem_search trả kết quả khi câu hỏi PARAPHRASE — test tự động trước/sau | §5.1.2 (vector leg), §5.1.5 (RRF), §2.1 flow | IC-42, IC-45; TC-12 | T-AC2.1 | `documents/SA4E-461/evidence/ac2.1-paraphrase-before-after.test-report.txt` |
| AC2.2 | Query vector cùng model lúc index; lệch → fail-closed kèm log | §5.1.1 (QueryEmbedGuard) | IC-41; TC-18 | T-AC2.2 | `.../evidence/ac2.2-model-guard-fail-closed.log` |
| AC2.3 | RRF fusion BM25+vector+graph; filters fail-closed | §5.1.3–§5.1.6 (legs + fusion + filters), §5.2 (S-11/S-12/S-13) | IC-43, IC-44, IC-45, IC-46 (+IC-01…IC-06); TC-01, TC-02 | T-AC2.3 | `.../evidence/ac2.3-rrf-ranking-filters.test-report.txt` |
| AC2.4 | Filter-before-paging chống starve | §5.1.6 point 4 (OVERFETCH pattern) | IC-47; TC-14 | T-AC2.4 | `.../evidence/ac2.4-filter-before-paging.test-report.txt` |
| AC2.5 | Context packaging theo budget; nhãn nguồn từng đoạn | §5.1.7 (ContextPackager + labels + manifest) | IC-48; (§6.4 FSD) | T-AC2.5 | `.../evidence/ac2.5-context-packaging-source-labels.test-report.txt` |
| AC2.6 | Tenant isolation: project khác không xuất hiện qua BM25/vector/graph — **v2.1: + tool surface (kb_graph_query scope binding, execute_dynamic_tool scope handling); closure REQUIRES C7** | §5.2 (3-leg enforcement), **§5.6 (FIX-461-01/02/03 — SEC-461-01/02/03 fixes), §6.1 (4 enforcement points), §6.7.1 (C7 gate), §7.6 (TS-1…TS-7)**, §4 (migration 020), §2.3 K9/K10/K20 | IC-01…IC-40 + IC-43/IC-44; S-1…S-13; **SEC-461-01/02/03 (security review v2.0); C7**; TC-01, TC-02 + TS-1…TS-7 | T-AC2.6 | `.../evidence/ac2.6-tenant-isolation-3legs.test-report.txt` |
| AC2.7 | mem_search description khớp 100%; kb_graph_query ranking; find_tools threshold | §5.1.4 (ranking), §5.1.8 (description + threshold) | IC-49, IC-50, IC-51; TC-17 | T-AC2.7 | `.../evidence/ac2.7-tool-description-sync.test-report.txt` |
| AC2.8 | Zero-result thiếu project context → lỗi rõ ràng | §5.1.9 (PROJECT_CONTEXT_REQUIRED) | IC-52 (+IC-46); TC-19 | T-AC2.8 | `.../evidence/ac2.8-explicit-zero-result.test-report.txt` |
| AC2.9 | Parity dual-engine SQLite + PostgreSQL cho BM25 + vector leg | §5.1.3 (BM25 engine dispatch), §5.1.10 (curated-helpers parity), §7.4 | IC-53 (+IC-13, IC-14); TC-01, TC-02, TC-15 | T-AC2.9 | `.../evidence/ac2.9-dual-engine-parity.test-report.txt` |
| AC2.10 | Vector leg lỗi → lexical-only KÈM LOG (không silent) | §5.1.12 (DegradeHandler) | IC-55; TC-16 | T-AC2.10 | `.../evidence/ac2.10-vector-degrade-log.log` |
| AC2.11 | Unit + integration per AC; recall trên bộ paraphrase tiếng Việt — **v2.1: + tool-surface vectors TS-1…TS-7 (C7)** | §7 toàn bộ (per-AC matrix), §7.3 (recall design), **§7.6 (tool-surface vectors)** | TC-13 (+TC-01…TC-19); A16; **TS-1…TS-7** | T-AC2.11 | `.../evidence/ac2.11-recall-paraphrase-vi.metrics.txt` |

**Cross-references:** BR-W2-01…16 (BRD v2.0 §2.4 — nghĩa có thẩm quyền) ↔ design sections: BR-W2-01→§5.2/§6.1 · BR-W2-02→§5.1.1 · BR-W2-03→§5.1.6 · BR-W2-04/05→§5.1.5 · BR-W2-06→§5.1.6 · BR-W2-07→§5.1.7 · BR-W2-08→§5.1.12 · BR-W2-09→§5.1.9 · BR-W2-10/11→§5.1.8 · BR-W2-12→§5.1.10 · BR-W2-13→§5.1.2 · BR-W2-14→§6.4 · BR-W2-15→§6.5 · BR-W2-16→§3.2 (reindex path).

**Security cross-references (v2.1):** SEC-461-01→§5.6.1 (FIX-461-01) · SEC-461-02→§5.6.2 (FIX-461-02, incl. SA finding top-level `_projectContext`) · SEC-461-03→§5.6.3 (FIX-461-03) · SEC-461-04→§6.2 ghi nhận (call-path RBAC — quyết định tách, không block C7; xem lưu ý dưới) · SEC-461-05→§5.1.3 point 3 + §5.1.10 (đã design: leg errors surfaced, không nuốt) · SEC-461-06→write-path contract (§5.6 note: fail-closed rule cho delete — DEV áp cùng rule Wave 2 write paths) · SEC-461-07→§6.7.2 (C8). Conditions: C7→§6.7.1 + §5.6.4 · C8→§6.7.2. **SEC-461-04 (call-path RBAC) — disposition v2.2 (sync SECURITY-REVIEW v2.1 §5.4 + §8.1):** deferral khỏi lot C7 **CONFIRMED by Security** — đây là option thứ 2 mà recommendation của finding cho phép (explicit out-of-scope decision WITH compensating controls), với **3 điều kiện D1–D3** (không được drop im lặng): **(D1)** track call-path RBAC như backlog item có owner + target wave — **SM mirror vào STATUS/backlog** (Security không sở hữu các artefacts đó; backlog ticket phải carry forward quyết định này); **(D2)** **revisit ngay khi bất kỳ high-privilege/mutation tool** (write/mutate/admin, hoặc tool có cross-project reach như admin cross-project exception tương lai) **được expose qua call path** (`POST /mcp/tools/call` / `/api/tools/execute`) — search-scoped tools dưới tenant-bound scope là risk envelope hiện tại, một mutation primitive làm thay đổi envelope; **(D3)** compensating controls giữ nguyên là cơ sở risk-acceptance: authentication bắt buộc (SEC-12 — `tools-scope.ts:22-30`, never honoured in production), tenant scope binding (C7 fixes + SEC-03 header↔JWT-grant binding), governed audit attributing every invocation với non-null actor (B-22 — `dispatchers/search.ts:44-50`), list-path RBAC filter vẫn shaping discovery. Basis của Security: sau FIX-461-01/02/03 + SEC-461-08 closure, scope binding vẫn enforce tại stamp/strip layer — mọi invocation chạy dưới authenticated tenant scope của caller; RBAC gap chỉ mở rộng tool set **within the caller's own tenant** (role-restriction concern, không phải isolation breach); finding pre-existing + MINOR, Wave 2 không thêm route/privileged tool mới; giữ lot C7 minimal preserves verifiability. Nếu sau này cần RBAC parity: addition riêng (fail-closed `TOOL_NOT_FOUND`/`FORBIDDEN` trên `tools.ts` call path) — KHÔNG nằm trong lot C7. ASSESSMENT §5.2 Q4 đã answer theo disposition này.

---

## 10. Deployment & Operations

### 10.1 Environment + governance

| Property | UAT (duy nhất writable) | PROD `sa4e_db` |
|----------|-------------------------|-----------------|
| Vector/KB write | CHO PHÉP (UAT-only) | **ZERO-WRITE** (GOV-2) — migration 020 KHÔNG apply prod trong Wave 2 |
| Migration 020 apply | `npm run kb:chunk:migrate:apply` + guards (§4.5) | Refuse `KB_CHUNK_PROD_NOT_ALLOWED` trừ khi User approval tường minh + DPG/RLN riêng |
| Version | `1.56.0` (không bump) | `1.56.0` |
| Test stack | `backend/docker-compose.test.yml` (`npm run db:test:up`/`db:test:down`, project `sa4e-test`) — tách biệt prod stack (guardrail SA4E-335) | — |

### 10.2 Runtime profile (for UG evidence)

| Item | Value |
|------|-------|
| Start command (dev) | `npx tsx backend/src/index.ts` (theo repo convention; resolve từ `backend/package.json` scripts — DEV/DevOps confirm script name chính thức trước UG) |
| Port(s) | MCP/orchestration port theo `.code-intel/settings.json` `mcpUrl` (KHÔNG hardcode — resolve runtime); HTTP API port theo cấu hình server |
| Health endpoint | `/health` (toàn backend) + `GET /api/v1/kb/vector/health` (chunk/vector C2 verdict — `kb-vector-routes.ts:50-64`; 503 khi schema drift) |
| Detect running instance | health endpoint trước, rồi port/process (`Get-NetTCPConnection`) — reuse instance đang chạy, KHÔNG start instance thứ hai |
| Freshness check | gọi `mem_search` với query paraphrase trên corpus seed UAT → kỳ vọng hybrid results (degraded flag=false); kiểm `tools/list` có tool definitions mới description; kiểm schema `PRAGMA table_info(knowledge_chunk_vector)` có `project_id` sau khi apply 020 |
| Config | `CODE_INTEL_REQUIRE_AUTH`, `KB_TOKEN_SECRET` (jwt-auth.ts:19-25); `KB_CHUNK_ALLOW_PROD` (migration guard — mặc định unset) |

### 10.3 Screen inventory (non-UI deliverable)

Wave 2 KHÔNG có UI mới (O6). Deliverable là tool surface + API:

| Surface | Entry point |
|---------|-------------|
| `mem_search` (hybrid) | MCP tool call — `backend/src/modules/memory/dispatchers/search.ts` → `HybridSearchService` |
| `kb_graph_query` (ranking) | MCP tool call — `backend/src/modules/kb-graph/kb-graph-handlers.ts:11` |
| `find_tools` (threshold) | MCP tool call — `backend/src/modules/orchestration/OrchestrationModule.ts:83` |
| KB vector/chunk/quarantine/audit routes | `GET /api/v1/kb/vector|chunk|quarantine|audit` (R-01…R-07, jwtAuth) |
| Migration CLI | `npm run kb:chunk:migrate:plan|apply|verify` (version 20) |

### 10.4 Feature verification points (DEV/QA dùng cho UG evidence)

1. `GET /api/v1/kb/vector/health` → 200 với chunk schema verdict healthy (sau khi apply 020 trên UAT).
2. `mem_search` query paraphrase tiếng Việt trên corpus seed → trả results có `sources` + packaged context có nhãn nguồn; transcript lưu evidence.
3. `mem_search` không có project context → `PROJECT_CONTEXT_REQUIRED` (không phải "No knowledge found").
4. Log sink xuất hiện entry `HYBRID_SEARCH_VECTOR_DEGRADE` khi inject vector leg lỗi (TC-16).
5. Two-project isolation test pass trên cả 2 engines (TC-01/TC-02).
6. `find_tools(query, threshold)` → tools dưới ngưỡng không xuất hiện (TC-17).
7. *(v2.1/C7)* `kb_graph_query` với `project_id: "<project khác>"` (header X-Project-Id của project mình) → transcript reject `ISOLATION_VIOLATION`, 0 foreign nodes (TS-1).
8. *(v2.1/C7)* `execute_dynamic_tool` nested `mem_search` với `__projectId`/`_projectContext` forged trong nested args → transcript 0 cross-tenant hits + `SCOPE_INJECTION_STRIPPED` log (TS-3/TS-4); direct `mem_search` top-level `_projectContext` forgery → 0 cross-tenant hits (TS-5).
9. *(v2.1/C8)* Production auth posture recorded (CODE_INTEL_REQUIRE_AUTH/KB_TOKEN_SECRET/CODE_INTEL_API_KEY) — evidence từ DevOps, trước hybrid exposure.

### 10.5 Monitoring & observability

| Log event | Level | Fields | Khi nào |
|-----------|-------|--------|---------|
| `QUERY_EMBED_GUARD_REJECT` | error | operation, reason, timestamp, actor, project_id | model/dimension lệch (IC-41) |
| `HYBRID_SEARCH_VECTOR_DEGRADE` | warn | operation, reason, timestamp, actor, project_id | vector leg lỗi (IC-55 — bắt buộc MỖI event) |
| `HYBRID_LEG_ERROR` | error | leg, reason, ... | BM25/graph leg lỗi (surfaced, không nuốt) |
| `GRAPH_SCOPE_MISMATCH` *(v2.1)* | warn | tool, project_trusted, actor, timestamp | `kb_graph_query` caller gửi `project_id` khác authenticated context (FIX-461-01 — probe signal) |
| `SCOPE_INJECTION_STRIPPED` *(v2.1)* | warn | key, path, tool_name, actor (KHÔNG log value — B-16) | Deep-strip phát hiện reserved scope key do caller supply tại bất kỳ nesting level (FIX-461-02) |
| Vector skip | warn | chunkId, bytes, expectedBytes | stored vector hỏng (pattern `snapshot-retrieval.ts:125`) |
| Audit rows | governed sink | operation, projectId, scope, actor, sessionId | mọi search operation (B-22) |

Metrics (FSD §8.3): isolation rate 100%, cross-project leak 0, auth coverage 100%, recall ≥ ngưỡng thống nhất (M5 v2.0), audit coverage 100%.

### 10.6 Rollback strategy

- **Schema:** forward-only — không rollback migration 020 (`KB_CHUNK_ROLLBACK_NOT_SUPPORTED`). Recovery = corrective migration version mới (vd revert column qua migration mới nếu thực sự cần — cân nhắc kỹ vì additive column không phá code cũ nếu code cũ không đọc cột).
- **Code:** revert commit hybrid path (pathspec-scoped) — hành vi cũ (FTS + composite) là superset hợp lệ; hybrid là additive trên dispatcher (cờ hành vi có thể gate qua config nếu cần — DEV quyết định; tối giản: revert).
- **Feature flag:** KHÔNG bắt buộc flag mới cho Wave 2 (hybrid path thay thế search path của `mem_search` một lần có kiểm chứng UAT); nếu SM yêu cầu canary → gate bằng config env (DEV đề xuất, TDD không bắt buộc).

---

## SA Execution Log

- **TDD-Rewrite START (v2.0):** scope rewrite per BRD v2.0 (`d37a791b`) / FSD v2.0 (`779d9fde`) — hybrid RRF retrieval; replace v1.1 predicate-only scope (misattribution remediation, SM audit 2026-12-19).
- **Anchor verification:** mọi file:line anchor trong TDD đã được đọc/grep trực tiếp từ `backend/src` trong session này (2026-12-19): EmbeddingService.ts, snapshot-retrieval.ts, retrieval-types.ts, rrf-merger.ts, CompositeScorer.ts, symbol-search.ts, budget-allocator.ts, token-budget-manager.ts, curated-helpers.ts, curated-context-service.ts, definitions/search.ts, engine/core.ts, dispatchers/search.ts, dispatchers/graph-fallback.ts, graph-queries.ts, kb-graph-handlers.ts, kb-graph-tool-definitions.ts, OrchestrationModule.ts, MemoryToolSearchService.ts, IsolationLayer.ts, MemoryEngineScopeTools.ts, vector-store.ts, provenance.ts, bytea-to-vector.ts, jwt-auth.ts, kb-vector-routes.ts, migrations/010-add-knowledge-chunk-ddl.ts, migrations/chunk/cli-error-codes.ts, memory-db-bootstrap.ts, MigrationRunner.ts, schema/tables.ts, schema/indexes.ts, code-summary.ts, kb-embeddings.ts, backend/package.json, test layout (backend/tests/, modules/memory/__tests__/).
- **Findings:** 8 discrepancies (2 High / 4 Medium / 2 Low) — §8.1 + `documents/SA4E-461/DISCREPANCY.md`.
- **TDD-Rewrite ARTIFACT:** `documents/SA4E-461/TDD.md` v2.0 — hybrid pipeline design (K11–K19), reuse contracts P17–P25 (verified), migration 020 DDL (PG + SQLite, forward-only, ledger, guards), 3-leg isolation (S-11/S-12/S-13), test strategy per AC2.1–AC2.11, traceability 11/11.
- **TDD-Rewrite DONE**: v2.0 complete. Không sửa application code; không đụng BRD/FSD/SECURITY/STATUS/RUN-LOG/diagrams.
- **TDD-Amend v2.1 START (2026-12-19):** security amendment per SECURITY-REVIEW v2.0 (`b31406f6`) + SECURITY-ASSESSMENT v2.0 condition C7 — SM direction A (Wave 2 absorbs security-fix lot). Mission: fix design SEC-461-01/02/03 + AC2.6 scope đúng (3 legs + tool surface) + C7/C8 gates + tool-surface test requirements.
- **Anchor verification v2.1 (đọc trực tiếp backend/src, 2026-12-19):** `kb-graph-handlers.ts:11-30` (verified `:16` caller-controlled projectId; `:19` searchNodes call) · `kb-graph-tool-definitions.ts:16` (project_id exposed) · `OrchestrationModule.ts:83-94,96-139,152,160,170,172-183` (verified SCOPE_KEYS + inner-wins + "inner wins on conflict" comment) · `tools.ts:53-95,98-146` (verified strip top-level `:120`, stamp order `:121-130`, RBAC list-only `:62-88`) · `tools-scope.ts:13,22-30,33-35,55-68,75-88` (verified RESERVED_SCOPE_KEYS thiếu `_projectContext`; shallow strip; stampProjectScope không stamp `_projectContext`) · `graph-queries.ts:9-13,17-20,29-32,36,42-54` (verified projectId optional; getEdgesForNodeIds unscoped) · `graph-fallback.ts:78-81,90,95,136-148` (verified no projectId; global neighbour scan) · `search.ts:24,36,79-90` (verified gate + fallback call + handleGraphFallback signature) · `jwt-auth.ts:89-151` (verified `:92` header, `:97-101` commitContext/c.set, `:103-106` anonymous, `:147` pid fallback) · `IsolationLayer.ts:23-55` (verified fail-closed `:27-29`) · `ProjectContext.ts:28-41` (verified frozen factory) · `ToolHandlerDecorators.ts:18-22,44-58,60-67` (verified `_projectContext` preferred; withProjectId pattern) · `MemoryModule.ts:154-167` (verified withScopeContext wrap) · `mcpServer.ts:64-99` (verified trusted keys stamp sau caller spread `:79-86`) · `schema-ddl.ts:151-181` (verified graph_nodes.project_id NOT NULL DEFAULT ''; **graph_edges KHÔNG có project_id**) · `nodes.ts:76-81` (verified rowToNode id=entry_id) · `ToolRouter.ts:39-72` (verified route không sanitize args) · `KBGraphModule.ts:46-51` (verified handlers không wrap withScopeContext) · grep `_projectContext` toàn backend/src (legitimate setters: mcpServer.ts:82, kb-api.ts:189, api-index-ingest.ts:111 — internal trusted).
- **SA finding vượt trên SECURITY-REVIEW (recorded, đề nghị Security xác nhận):** top-level `_projectContext` forgery trên direct `POST /mcp/tools/call` path là cross-tenant read cùng class SEC-461-02 — `_projectContext` không trong RESERVED_SCOPE_KEYS + `withScopeContext` preferred nó. Cả 2 options fix trong SECURITY-REVIEW §5.2 đều không đóng key này. v2.1 design đóng bằng: reserved list mở rộng + deep strip + outer-wins (§5.6.2). Test vector TS-5 (§7.6). KHÔNG sửa SECURITY docs (role boundary) — report SM.
- **Design decisions v2.1 (recorded):** (1) SEC-461-01 — handler đọc trusted stamp `__projectId` thay vì refactor ToolRouter truyền Hono context (stamp đã là carrier của authenticated context; pattern `withProjectId` có sẵn); mismatch → reject (auditable) thay vì silent ignore. (2) SEC-461-02 — BOTH outer-wins + deep strip + `_projectContext` vào reserved list (mỗi option một mình không đủ — §5.6.2 bảng lý do). (3) SEC-461-03 — id-batched project-scoped neighbour query sửa đồng thời security + correctness bug (global scan trả arbitrary nodes trên 135k corpus). (4) Edge filtering post-fetch (graph_edges không có project_id — không đổi schema trong lot C7; additive schema change là scope riêng nếu SM muốn). (5) SEC-461-04 (call-path RBAC) — ghi nhận decision point, không bắt buộc trong lot C7 (§9 cross-references).
- **TDD-Amend v2.1 ARTIFACT:** `documents/SA4E-461/TDD.md` v2.1 — §5.6 (FIX-461-01/02/03 design + DEV sequencing Lot 1/Lot 2), §6.1 (4 enforcement points), §6.2 (claim v2.0 sửa), §6.7 (C7 gate + C8 verification), §7.6 (TS-1…TS-7), traceability + monitoring + verification points cập nhật.
- **TDD-Amend v2.1 DONE**: v2.1 complete. Không sửa application code; không đụng BRD/FSD/SECURITY/STP/STC/RTM/DISCREPANCY/STATUS/RUN-LOG/diagrams (chỉ TDD.md theo mission scope). Version 1.56.0 giữ nguyên; không tag/push/merge/VSIX; không docker destructive commands; prod `sa4e_db` không probe trong session amend này (số liệu corpus trích từ SECURITY-REVIEW §3.2 read-only probe 2026-12-19).
- **TDD-Amend v2.2 START (2026-12-19):** amendment NHỎ per Security v2.1 review (`11561ac2` — SECURITY-REVIEW §5.8 SEC-461-08 + §8.1 verdict delta; ASSESSMENT §2.3 C7 widened + §5.2 Q6) — SM dispatch feedback-loop chính thức. Mission: mở rộng FIX-461-02 với edge strip thứ 2 tại `mcpServer.ts` CallTool (residual loophole `/mcp` transport), TS-5b, TS-7 wording, Q6 answer, SEC-461-04 D1–D3 sync. v2.1 giữ nguyên là baseline APPROVED — minimal diff.
- **Anchor verification v2.2 (đọc trực tiếp, 2026-12-19):** `mcpServer.ts:35,64-100` (verified: `getMcpServer(registry, logger, projectContext?)` — logger/name trong closure CallTool; `:79-86` stamped/else raw-args branches; comment `:73-78` "_projectContext: object form read by the memory tool decorators"; KHÔNG có import `stripReservedKeys` hiện tại) · `mcp-endpoint.ts:15-26` (verified: `:20-21` `projectId = header || ''` → `projectContext = projectId ? {projectId, userId: 'mcp-client'} : undefined`) · `tools-scope.ts:13,33-35` (verified: `RESERVED_SCOPE_KEYS` shallow, export `stripReservedKeys(args): void` — design v2.1 mở rộng signature `logger?`/`toolName?` tương thích call site mới) · SECURITY-REVIEW v2.1 §5.4 (D1–D3), §5.8 (fix-mapping table point 4 + point 5), §8.1 (verdict delta), version history (`11561ac2`) · SECURITY-ASSESSMENT v2.1 §2.2/§2.3 (C7 widened), §3.2/§3.3, §5.1 (depth-cap inert), §5.2 Q1/Q4/Q6.
- **TDD-Amend v2.2 ARTIFACT:** `documents/SA4E-461/TDD.md` v2.2 — §5.6.2 point 4 (`/mcp` edge strip + file/SLOC table + anchor `mcpServer.ts:79-86` corrected), §5.6.5 (Q6 answer), §5.6.4 Lot 1 (mcpServer.ts + TS-5b), §1.2 S8, §6.1 point 2 (2 edges claim corrected), §6.7.1 (SEC-461-08 + TS-5b trong C7 gate), §6.7.2 (Q6 cross-ref), §7.6 (TS-5b + TS-7 wording + TS-5 fix-ref), §9 (SEC-461-04 D1–D3), Revision History + header.
- **TDD-Amend v2.2 DONE**: v2.2 complete. Minimal diff — không đổi nội dung ngoài các mục mission liệt kê. Không sửa application code; không đụng BRD/FSD/SECURITY/STP/STC/RTM/DPG/RLN/STATUS/RUN-LOG/diagrams (QA + DevOps agents đang chạy song song trên các artefacts đó — tuyệt đối không đụng). Version 1.56.0 giữ nguyên; không tag/push/merge/VSIX; không docker; prod `sa4e_db` không probe. Commit pathspec-scoped chỉ `documents/SA4E-461/TDD.md`.

**End of TDD.**