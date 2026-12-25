# Technical Design Document
## SA4E-461 Wave 2 — KB Semantic Search thật: Hybrid RRF (BM25 + vector + graph) + Context Packaging + Tenant Isolation 3 Legs

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-461` (issue id 14349; Epic `SA4E-459`) |
| Title | KB semantic search thật — hybrid RRF (BM25 + vector + graph) + context packaging + tenant isolation |
| Author / version / date | SA Agent / **2.4** / 2026-12-20 |
| Status | Draft for SM, QA, DevOps and Security review — **v2.3 security amendment (Lot 1.5: kb-graph WRITE/ADMIN family fixes per Security v2.2 review `d2843e3b`)** |
| Security amendment | **v2.1 per `SECURITY-REVIEW.md` v2.0 (`b31406f6`) + `SECURITY-ASSESSMENT.md` v2.0 — CONDITIONAL PASS, conditions C1–C8.** Fixes SEC-461-01 (MAJOR) / SEC-461-02 (MAJOR) / SEC-461-03 (MINOR) — verified LIVE cross-tenant defects on the shipped tool surface (SM code-verified 2026-12-19). **AC2.6 scope extended: 3 legs + TOOL SURFACE; AC2.6/C4 closure REQUIRES condition C7 (§5.6, §6.7).** Direction A: Wave 2 DEV absorbs the security-fix lot BEFORE hybrid-surface exposure. **v2.3 per Security v2.2 (`d2843e3b`): Lot 1 (C7 stage 1) re-verify PASS — SEC-461-01/02/03/08 FIXED-VERIFIED (commits `467fff2f`/`0988cd47`/`201635ca`; REVIEW §8.2); C7 TWO-STAGED → Lot 1.5 MANDATORY before Lot 2 / hybrid exposure — SEC-461-09 (MAJOR) / SEC-461-10 (MINOR) / SEC-461-11 (MINOR) / SEC-461-12 (MAJOR) / SEC-461-13 (MINOR) kb-graph WRITE/ADMIN family fix design §5.7; SEC-461-04 D2 TRIGGERED (deferral partially unfrozen, conditional on Lot 1.5)**. **v2.4 BR-W2-16 addition (§5.8): write-path stamp `project_id` cho `knowledge_chunk_vector` rows mới (§5.8.1) + reindex path documented (§5.8.2) + UAT corpus ingest cho official recall gate (§5.8.3) — QA-execution prerequisite (SM dispatch 2026-12-20; DEV lot 2b)** |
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
| 2.3 | 2026-12-20 | SA Agent | Per Security v2.2 review (`d2843e3b` — SECURITY-REVIEW §5.9–§5.13/§8.2/§8.3 + ASSESSMENT §2.1–§2.3/§5.2 Q7/Q8) — SM dispatch feedback-loop chính thức: **LOT 1.5** (security-only, C7 stage 2) formalized tại §5.7 — fix design SEC-461-09/10/11/12/13 (FIX-461-04…FIX-461-08): `kb_graph_add_node` trusted-stamp binding + collision-oracle neutralization; `kb_graph_add_edge` endpoint validation; community/pagerank/stats project-scoped; admin family (merge/cross_sync/remove_cross) REMOVED từ tool surface (Q7 decision — remove, không permission-gate); `/api/tools/execute` deep-strip (third transport); governed-audit wiring (đóng deviation-3 condition). §5.6.4 sequencing → 3 lot (Lot 1 ✅ DONE+VERIFIED → **Lot 1.5** → Security re-verify → Lot 2); §1.2 S9; §7.7 test vectors TS-8…TS-13 + regression mở rộng; §9 traceability (AC2.6 layer 2 OPEN → Lot 1.5; SEC-461-04 D2 TRIGGERED; C4 OPEN); Lot 2 carry-over conditions (§5.7.9). v2.2 giữ nguyên là baseline đã APPROVED — minimal diff. |
| 2.4 | 2026-12-20 | SA Agent | **BR-W2-16 addition (SM dispatch 2026-12-20 — QA-execution prerequisite)** — §5.8 mới: (a) write-path stamp `project_id` cho `knowledge_chunk_vector` rows mới (gap verify: `ChunkVectorWriter.upsert` INSERT thiếu cột — stamp từ trusted `ScopeContext` == `knowledge_chunk.project_id` cùng transaction; fail-closed `KB_CHUNK_PROJECT_ID_MISSING`; health counter `vector_rows_missing_project`); (b) reindex path cho schema-contract changes documented (primitives `needs_reindex`/ModelSpaceGuard/UPSERT đã verify tồn tại; governance plan/apply/verify pattern; blast radius + health interaction disclosed; **full pipeline = ticket riêng — scope guard**); (c) UAT corpus ingest cho official recall gate — corpus decision: SEED-A purpose-built 8 docs × 2 sections (reject memory_audit/knowledge_vectors-14.835/knowledge_entries — không gold labels + sai layer + reopen A16); seed script controlled + manifest + QA procedure (recall gate + two-project full run + cleanup). §7.8 test requirements BR16-IT-1…4 (QA map STC; KHÔNG TS-14 — stamp không phải tool-surface vector); §1.2 S10; §3.2/§4.3 cross-ref (stamp realized); §9 BR-W2-16 cross-ref; §10.4 point 13 + §10.5 monitoring row. v2.3 giữ nguyên là baseline đã APPROVED — minimal diff, KHÔNG redesign Lot 2. |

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

**v2.3 security amendment (per SECURITY-ASSESSMENT v2.2 condition C7 — stage 2).** Security re-verify Lot 1 verdict **PASS** (SEC-461-01/02/03/08 FIXED-VERIFIED — commits `467fff2f`/`0988cd47`/`201635ca`; REVIEW §8.2; SM oracle re-run 122 + 29 tests PASS được cite). Tuy nhiên re-verification phát hiện **cùng tool map kb-graph mang một WRITE/ADMIN family chưa scoped** (all pre-existing — SM tìm trong lúc verify Lot 1 + Security tìm thêm SEC-461-13): `kb_graph_add_node` cross-tenant WRITE (SEC-461-09 MAJOR), `kb_graph_add_edge` không validate endpoint (SEC-461-10 MINOR), community/pagerank/stats đọc toàn cục (SEC-461-11 MINOR), admin handlers merge/cross_sync/remove_cross **no-gate** (SEC-461-12 MAJOR), `/api/tools/execute` shallow strip (SEC-461-13 MINOR). ⇒ **C7 re-scoped thành 2 stage: Lot 1 ✅ CLOSED-VERIFIED; Lot 1.5 (MỚI — §5.7) BẮT BUỘC trước Lot 2 và trước hybrid exposure** (write-capability precedent SEC-461-08; GraphLeg Lot 2 ride đúng family này). **SEC-461-04 D2 TRIGGERED** — deferral call-path RBAC chỉ đứng có điều kiện (Lot 1.5 lands + D1 open), nếu không → full unfreeze. AC2.6 verdict **PARTIAL (two-layer)**: layer 1 read-scope FIXED; layer 2 write/admin OPEN → closure plan qua Lot 1.5; **C4 vẫn OPEN**. v2.3 formalize: fix design từng finding (§5.7.1–§5.7.5) + governed-audit wiring (§5.7.6) + **Q7 decision (admin family: REMOVE khỏi tool surface — §5.7.7)** + Q8 answer (§5.7.8) + Lot 2 carry-over conditions (§5.7.9) + test vectors TS-8…TS-13 (§7.7).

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
| S8 *(v2.1 — C7; v2.2 mở rộng)* | **Security-fix lot (Lot 1 — ✅ DONE+VERIFIED v2.2/Security §8.2)**: FIX-461-01 (`kb_graph_query` bind trusted context), FIX-461-02 (deep strip + `_projectContext` reserved + propagateScope outer-wins + **edge strip thứ 2 tại `mcpServer.ts` CallTool — v2.2, §5.6.2 point 4**), FIX-461-03 (graph fallback project filter + id-batched neighbour) — **prerequisite lot TRƯỚC hybrid-surface exposure** (Direction A). Test vectors TS-1…TS-7 + **TS-5b** (§7.6) | §5.6, §6.7 (C7 gate) |
| S9 *(v2.3 — C7 stage 2)* | **Security-fix lot thứ 2 (Lot 1.5 — kb-graph WRITE/ADMIN family)**: FIX-461-04 (SEC-461-09 `kb_graph_add_node` trusted-stamp binding + schema removal + collision-oracle neutralization), FIX-461-05 (SEC-461-10 `kb_graph_add_edge` endpoint validation), FIX-461-06 (SEC-461-11 community/pagerank/stats project-scoped), FIX-461-07 (SEC-461-12 admin family — **Q7 decision: REMOVE merge/cross_sync/remove_cross khỏi tool surface** + stats chuyển scoped), FIX-461-08 (SEC-461-13 `/api/tools/execute` deep-strip) + governed-audit wiring (đóng deviation-3 condition) — **BẮT BUỘC trước Lot 2 + trước hybrid exposure** (C7 two-stage). Test vectors **TS-8…TS-13** (§7.7) | **§5.7**, §7.7, §6.7.1 (C7 stage 2) |
| S10 *(v2.4 — BR-W2-16)* | **QA-execution prerequisite lot (DEV lot 2b)**: write-path stamp `project_id` cho `knowledge_chunk_vector` rows mới (fail-closed) + reindex path documented (BR-W2-16 — full pipeline = ticket riêng) + UAT corpus ingest (SEED-A purpose-built) cho official recall gate AC2.11 + two-project full run trên UAT thật. Test requirements BR16-IT-1…4 (§7.8) | **§5.8** (§5.8.1/§5.8.2/§5.8.3/§5.8.4), §7.8, §10.4 pt 13 |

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
- **C7 gate (v2.1; v2.3 — TWO-STAGED per Security v2.2 §2.3)**: **Stage 1 (Lot 1)** — SEC-461-01/02/03/08 đã fix + verify ✅ (Security §8.2 PASS). **Stage 2 (Lot 1.5 — §5.7)** — SEC-461-09/10/11/12/13 (kb-graph WRITE/ADMIN family) phải được fix + test + Security re-verify **TRƯỚC Lot 2 và TRƯỚC khi expose hybrid surface**; blocks AC2.6/C4 closure. SEC-461-04 D2 TRIGGERED: deferral call-path RBAC chỉ đứng khi Lot 1.5 lands + D1 open.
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

**Design alternative đã cân nhắc (recorded):** JOIN `knowledge_chunk_vector → knowledge_chunk WHERE kc.project_id = ?` thay vì thêm cột denormalized. Chọn **thêm cột** theo FSD vì: (a) predicate pushdown trực tiếp trên exact-scan path (ít JOIN hơn trên brute-force O(n)); (b) parity SQLite đơn giản hơn (SQLite exact scan là đường chính); (c) FSD IC-15/IC-29 ràng buộc cột tồn tại. Chi phí: một cột denormalized phải nhất quán — đảm bảo bởi backfill một lần + write-path stamp từ `knowledge_chunk.project_id` (cùng transaction, cùng project). **Realized in v2.4 — §5.8.1**: stamp từ trusted `ScopeContext.projectId` (== `knowledge_chunk.project_id` cùng transaction) + fail-closed `KB_CHUNK_PROJECT_ID_MISSING` + health counter `vector_rows_missing_project`.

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
--   (a) write-path stamp (chunk writer luôn set project_id từ knowledge_chunk.project_id — realized §5.8.1, v2.4);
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
| `PROJECT_CONTEXT_REQUIRED` *(tool path — v2.1)* | `kb_graph_query` thiếu trusted `__projectId` stamp (§5.6.1 point 4); **v2.3 — mọi write/analytics tool kb-graph khác cũng refuse cùng code khi thiếu stamp (§5.7)** | isError refuse — fail-closed, không trả nodes của mọi project, không plant node | SEC-461-01/09/10/11, IC-52 |
| `ENTRY_ID_CONFLICT` *(tool path — v2.3 Lot 1.5)* | `kb_graph_add_node`: `entry_id` đã tồn tại (trong project caller HOẶC project khác — cùng code + message generic, không phân biệt ⇒ không oracle) (§5.7.1) | isError refuse + governed audit `GRAPH_SCOPE_VIOLATION`; KHÔNG trả node sẵn có | SEC-461-09 |
| `ENDPOINT_NOT_FOUND` *(tool path — v2.3 Lot 1.5)* | `kb_graph_add_edge`: một/ cả hai endpoint không resolve được trong project của caller (tồn tại thật HOẶC thuộc project khác — cùng code + message generic ⇒ không existence oracle) (§5.7.2) | isError refuse + governed audit `GRAPH_SCOPE_VIOLATION`; 0 edges inserted | SEC-461-10 |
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

#### 5.6.4 DEV sequencing — C7 prerequisite lots (Direction A; v2.3 — TWO-STAGED, 3 lot)

**Quyết định SM: Wave 2 DEV ABSORB security-fix lot (không tách ticket riêng).** Thứ tự bắt buộc trong Phase 5 — **v2.3 cập nhật theo Security v2.2 (§8.2 Lot 1 PASS; §8.3 C7 widening → Lot 1.5)**:

| Lot | Nội dung | Gate / trạng thái |
|-----|----------|-------------------|
| **Lot 1 — Security fixes (C7 stage 1) — ✅ DONE + VERIFIED** | FIX-461-01 (§5.6.1) + FIX-461-02 (§5.6.2 — gồm `mcpServer.ts` edge strip, v2.2 point 4) + FIX-461-03 (§5.6.3) + test vectors TS-1…TS-7 + TS-5b (§7.6). Commits `467fff2f` (FIX-461-02) / `0988cd47` (FIX-461-01+03) / `201635ca` (TS-5) | ✅ **CLOSED-VERIFIED** — Security re-verify anchors từ committed code, verdict **PASS** (REVIEW §8.2; SM oracle re-run 122 + 29 tests PASS — cited). SEC-461-01/02/03/08 → FIXED-VERIFIED. 4 DEV deviations dispositioned (§8.2 — 2 accepted w/ conditions → Lot 2 carry-over §5.7.9; 2 accepted outright) |
| **Lot 1.5 — kb-graph WRITE/ADMIN family (C7 stage 2 — v2.3 MỚI) — BẮT BUỘC TRƯỚC LOT 2** | FIX-461-04…FIX-461-08 (§5.7.1–§5.7.5: SEC-461-09/10/11/12/13) + governed-audit wiring (§5.7.6) + test vectors **TS-8…TS-13** (§7.7) + Q7 decision đã chốt (§5.7.7 — REMOVE admin family khỏi tool surface) | Lot 1.5 tests PASS + **Security re-verify** TRƯỚC khi Lot 2 bắt đầu. **Blocks AC2.6/C4 closure + hybrid exposure** (§6.7.1 C7 stage 2). Lý do widening: write-capability precedent SEC-461-08 + GraphLeg Lot 2 ride đúng family này + SEC-461-04 D2 envelope restoration (§8.3) |
| **Lot 2 — Hybrid search** | K11–K19 (§2.3) + migration 020 (§4) + AC2.1–AC2.5/AC2.7–AC2.11 tests | Chạy sau **Lot 1.5 + Security re-verify**; AC2.6 evidence gộp cả 3 lot (3 legs + tool surface read **và write**). Lot 2 carry-over conditions: §5.7.9 |

Lý do thứ tự: hybrid search **ride trên đúng tool surface có defect** (`mem_search`, `kb_graph_query`, `execute_dynamic_tool` nested path — TDD §5.5/§6.2) **và trên chính kb-graph WRITE/ADMIN family** (GraphLeg đọc graph đã được plant/fabricate bởi SEC-461-09/10/11). Fix trước = isolation design của Lot 2 được xây trên nền đã verify; expose surface trước = khuếch đại defects với corpus lớn hơn + trigger rộng hơn (IC-54 mở rộng graph fallback) + ship graph leg trên substrate có khả năng poisoning (Security §8.3 reason 3). Regression suite hiện có (kb-graph tests, graph-fallback.test.ts, Orchestration.dynamic.it.test.ts, tools-execute-scope.test.ts, mcpServer.calltool.it.test.ts) là safety net của Lot 1 + Lot 1.5 — PHẢI xanh trước Lot 2. **C7 as a whole chỉ closed khi Lot 1.5 tests pass AND Security re-verifies** (ASSESSMENT §2.3 C7).

#### 5.6.5 Q6 — `/mcp` header-trust posture (SA answer v2.2 — per SECURITY-ASSESSMENT v2.1 §5.2 Q6)

> Câu hỏi (ASSESSMENT Q6): `/mcp` streamable-HTTP có nên bind `X-Project-Id` vào authenticated identity (như SEC-03 trên REST path) không, hay header-trusted tenant selection là design SA4E-85 đã chấp nhận? Hiện bất kỳ API-key holder (shared secret, không tenant-bound) cũng có thể chọn tenant bất kỳ qua header.

**Trả lời SA (v2.2):**

1. **Posture hiện tại (verified):** `/mcp` tin header `X-Project-Id` làm tenant selection (`mcp-endpoint.ts:20-21` — header → `projectContext`; KHÔNG có grant binding như `verifyProjectBinding` REST). Đây là design SA4E-85 kế thừa, có trước SEC-03 binding trên REST path.
2. **Sau FIX-461-02 mở rộng (§5.6.2 point 4): header-only trust KHÔNG còn đủ để forgery scope** — args đã strip tại edge trước mọi stamp; khi có header → trusted stamp overwrite (an toàn); khi thiếu header → không scope (fail-closed). Vấn đề còn lại thu hẹp thành **tenant *selection*** (không phải scope override): API-key holder hợp lệ vẫn có thể chọn tenant qua header. Lưu ý posture-dependence: `apiKeyAuth` trên `/mcp/*` là no-op khi `CODE_INTEL_API_KEY` unset (`api-key-auth.ts:49-53` — REVIEW §5.8).
3. **Khuyến nghị:** **C8 là compensating control chính** — DevOps/User verify + record production posture (`CODE_INTEL_API_KEY` set trong prod; cùng `CODE_INTEL_REQUIRE_AUTH`/`KB_TOKEN_SECRET` theo §6.7.2) trước hybrid exposure. Full SEC-03-equivalent header↔grant binding trên `/mcp` (tenant-bound API key hoặc JWT trên MCP transport) là **future hardening item** — KHÔNG đưa vào Wave 2 scope (đổi auth contract của `/mcp`; SM quyết nếu pursue).
4. **Q6 KHÔNG blocker Lot 1:** fix code (§5.6.2 point 4) độc lập với câu trả lời posture; C8 gate exposure, không gate security-fix lot (§6.7.2 — "Không blocks Lot 1 security fixes").

Cross-ref: §6.7.2 (C8) · SECURITY-REVIEW §5.7/§5.8 · SECURITY-ASSESSMENT §5.2 Q6 + §2.3 C8 cross-link.

### 5.7 Lot 1.5 — kb-graph WRITE/ADMIN family security fixes (C7 stage 2 — v2.3 — SA thiết kế, DEV implement)

> **Nguồn:** SECURITY-REVIEW v2.2 (`d2843e3b`) §5.9–§5.13 (5 findings mới) + §8.2 (Lot 1 C7 PASS + 4 deviations) + §8.3 (C7 widening rationale + sequencing); SECURITY-ASSESSMENT v2.2 §2.1–§2.3 (C7 two-stage) + §5.2 Q7/Q8. SM dispatch feedback-loop chính thức. **Lot 1.5 BẮT BUỘC trước Lot 2 (hybrid search) và trước hybrid exposure** — write-capability precedent SEC-461-08 (§8.3 reason 1) + GraphLeg Lot 2 ride đúng family này (reason 3).
>
> **Mọi anchor dưới đây đã verify trực tiếp từ `backend/src` trong session amend này (2026-12-20)** — không bê nguyên văn recommendation.
>
> **Nguyên tắc kế thừa Lot 1 (áp cả 5 fix):** (1) project scope CHỈ từ trusted stamp `__projectId` (helper `checkGraphScope` — `kb-graph-handlers.ts:21-37`, đã land); (2) caller-controlled args KHÔNG BAO GIỜ là nguồn scope; (3) fail-closed + governed audit + log có attribution (B-16/B-22); (4) không oracle — response không tiết lộ sự tồn tại/metadata cross-project; (5) tái dùng helper Lot 1 đã có (`getNodesByEntryIds`/`edgesWithinProject` — `graph-scope-queries.ts:24-54`) thay vì viết mới.

#### 5.7.1 FIX-461-04 — SEC-461-09 (MAJOR ≈7.8): `kb_graph_add_node` cross-tenant WRITE

**Hiện trạng (verified):**

| Anchor | Nội dung đã verify |
|--------|--------------------|
| `kb-graph-handlers.ts:67-80` | Handler add_node — **KHÔNG gọi `checkGraphScope`**; L72 `const projectId = (args.project_id as string) \|\| ''` — caller-controlled, fallback `''`; L75 `svc.addNode(entryId, label, type, tier, projectId)` → INSERT vào project do caller chọn |
| `kb-graph-tool-definitions.ts:33` | `project_id: { type: 'string' }` vẫn expose trong input schema add_node |
| `service/nodes.ts:118-121` | **Collision oracle:** `SELECT entry_id FROM graph_nodes WHERE entry_id = ?` — pre-check TOÀN CỤC (không project filter) → `if (existing) return getNode(...)` — trả NGUYÊN node sẵn có (label/type/tier) ⇒ attacker probe existence + metadata của entry_id ở BẤT KỲ project nào |
| `admin/db/schema-ddl.ts:152,156,165-172` | `graph_nodes.entry_id` = **PRIMARY KEY** (unique toàn cục) — INSERT `ON CONFLICT (entry_id) DO NOTHING` (`nodes.ts:125`) ⇒ collision cross-project bị swallow im lặng (silent no-op) nếu không verify; `project_id TEXT NOT NULL DEFAULT ''`; `graph_edges` KHÔNG có project_id |
| `service/nodes.ts:128` | `autoCreateEdges(entryId, type, tier, db, projectId)` — edge TYPE_MATCH/TIER_MATCH auto-plant theo projectId attacker chọn |
| `config/CoreTools.ts:14-30` | `kb_graph_add_node` KHÔNG trong CORE_TOOLS — unlisted-nhưng-callable-by-name (SEC-461-04 pattern) |
| Reachability | 3 call paths: `POST /mcp/tools/call` (tools.ts) · `/mcp` CallTool (mcpServer.ts) · `POST /api/tools/execute` (kb-api.ts:149-164) — Security verify cả 3 (§5.9) |

**Thiết kế fix (5 điểm — DEV implement):**

1. **Wire `checkGraphScope` (pattern FIX-461-01):** handler gọi `checkGraphScope(args, logger, 'kb_graph_add_node')` TRƯỚC MỌI THỨ — trusted `__projectId` là nguồn DUY NHẤT; `project_id` arg mismatch ⇒ `ISOLATION_VIOLATION` (warn `GRAPH_SCOPE_MISMATCH` + audit `GRAPH_SCOPE_VIOLATION`); thiếu stamp ⇒ `PROJECT_CONTEXT_REQUIRED` (fail-closed — write không bao giờ chạy khi không có scope). **Lưu ý refactor nhỏ:** `checkGraphScope` hiện hardcode `tool: 'kb_graph_query'` trong warn log (`kb-graph-handlers.ts:28`) ⇒ tham số hóa `toolName` (call site `kb_graph_query` cập nhật theo — §5.7.6 point 5).
2. **REMOVE `project_id` khỏi schema** (`kb-graph-tool-definitions.ts:33`) — eliminates discoverability (đúng precedent §5.6.1 point 4). Description cập nhật: "...within the authenticated project scope" (BR-W2-10 — description đi cùng code change).
3. **Collision-oracle neutralization — 2 lớp (code `ENTRY_ID_CONFLICT` mới):**
   - **Lớp 1 (handler):** khi caller cung cấp `entry_id` (bỏ qua nếu auto-generate `custom-*`), pre-resolve trong project caller: `getNodesByEntryIds(db, [entryId], scope.projectId, 1)` (helper Lot 1 — project-scoped + parameterised). Found trong project mình ⇒ refuse `ENTRY_ID_CONFLICT` (KHÔNG trả node sẵn có — đúng recommendation Security §5.9 point 4) + audit.
   - **Lớp 2 (service — `nodes.ts:114-130`):** pre-check đổi thành project-scoped (`WHERE entry_id = ? AND project_id = ?`); **SAU INSERT verify ownership:** `SELECT project_id FROM graph_nodes WHERE entry_id = ?` — row tồn tại với `project_id ≠ projectId` ⇒ PK toàn cục đã swallow INSERT (ON CONFLICT DO NOTHING) ⇒ throw lỗi mang code `ENTRY_ID_CONFLICT` (handler map thành structured refuse + audit). Không verify = silent no-op giả vờ thành công (vi phạm "never silent").
   - **Không oracle:** cùng code `ENTRY_ID_CONFLICT` + cùng message generic cho cả (a) tồn tại trong project caller, (b) tồn tại ở project khác — response KHÔNG chứa project nào, KHÔNG node field nào ⇒ attacker không phân biệt được (và không biết id tồn tại ở đâu). **Residual disclosed (minh bạch):** tín hiệu conflict-vs-success vẫn còn về bản chất (entry_id là PK toàn cục — write tool không thể vừa honest vừa ẩn hoàn toàn sự tồn tại mà không "fake success"); fix thu hồi phần khai thác được: metadata + project attribution + planting vào project tùy ý. Đây đúng là recommendation của Security (§5.9 point 4 — "refuse instead of returning the existing node — removes the oracle"); residual signal là accepted design consequence, ghi nhận thay vì che giấu.
4. **Empty-`project_id` write class đóng luôn:** stamp chỉ đến từ trusted context (fail-closed nếu thiếu) ⇒ không còn đường plant node với `project_id = ''` (8-NULL-row edge case class — §5.6.1 anchor — không writable thêm).
5. **Consumer disclosure (đọc code thật — bắt buộc ghi nhận):** `servers/atlassian/clients/kb-cache-client.ts:80-92` (`buildTicketGraphNodePayload`) đang gửi `project_id: projectKey` qua `/mcp` JSON-RPC gọi `kb_graph_add_node` (L116-144, fire-and-forget, errors swallowed ở caller, log mức debug). Sau fix: arg `project_id` trở nên inert — nếu `projectKey ≠ trusted stamp` ⇒ `ISOLATION_VIOLATION` (node KHÔNG plant — đúng hành vi bảo vệ); nếu thiếu trusted context ⇒ `PROJECT_CONTEXT_REQUIRED`. **Hành vi degrade là fire-and-forget an toàn (không crash), nhưng tính năng "Jira ticket graph cache" sẽ không plant được node trừ khi authenticated context của caller khớp** — đây là hệ quả tất yếu của fix (Security §5.9 recommendation yêu cầu bỏ `project_id` arg). **Carry-over cho SM:** nếu cần tính năng này, ticket riêng cập nhật atlassian client sang authenticated-context pattern (gửi `X-Project-Id`/token đúng project đích) — NGOÀI scope Lot 1.5 (khác module, khác lot).

**File sửa + SLOC estimate (FIX-461-04):**

| File | Thay đổi | SLOC ước tính |
|------|----------|---------------|
| `backend/src/modules/kb-graph/kb-graph-handlers.ts` | add_node: checkGraphScope + collision pre-check + error mapping + audit | ~12–15 |
| `backend/src/modules/kb-graph/kb-graph-tool-definitions.ts` | REMOVE `project_id` (L33) + description scope-sync | ~2 |
| `backend/src/modules/kb-graph/service/nodes.ts` | pre-check project-scoped + post-INSERT ownership verify + code-carrying error | ~10–12 (171 → ~183 ≤ 200 ✓) |
| `backend/src/shared/scope-security-codes.ts` | + `ENTRY_ID_CONFLICT` | ~2 |
| **Tổng FIX-461-04** | | **~26–31 SLOC** |

**Verify (§7.7):** TS-8 (cross-project reject + trusted-only plant + missing-context fail-closed), TS-9 (collision oracle neutralized — indistinguishable refusal). Regression: `KBGraphModule.handlers.test.ts` (test add_node hiện gọi không có trusted context ⇒ phải cập nhật truyền `__projectId` — expected regression surface).

#### 5.7.2 FIX-461-05 — SEC-461-10 (MINOR ≈5.4): `kb_graph_add_edge` endpoint validation

**Hiện trạng (verified):**

| Anchor | Nội dung đã verify |
|--------|--------------------|
| `kb-graph-handlers.ts:82-97` | Handler — nhận raw `args.source`/`args.target`, KHÔNG `checkGraphScope`, KHÔNG kiểm tra endpoint tồn tại/chủ sở hữu |
| `service/index.ts:111-116` | `addEdge` — raw `INSERT INTO graph_edges ... ON CONFLICT DO NOTHING` — không node-existence check, không FK, không project check |
| `schema-ddl.ts:165-172` | `graph_edges` KHÔNG có `project_id` — isolation của edge CHỈ thể enforce ở tầng endpoint (pattern đã xác lập post-FIX-461-01: `edgesWithinProject` — áp ở READ, chưa từng áp ở WRITE) |
| Impact (Security §5.10) | (1) Cross-project edges: invisible qua read filter nhưng ingested bởi GLOBAL analytics (SEC-461-11) + merge view; (2) **Within-victim fabrication (case sắc hơn):** attacker không cần sở hữu endpoint nào — `addEdge(source=<victimA>, target=<victimB>)` tạo edge có CẢ HAI endpoint trong project B ⇒ **sống qua `edgesWithinProject` read filter của chính B** + dangling edges được accept |

**Thiết kế fix (3 điểm — DEV implement):**

1. **Wire `checkGraphScope`** (`toolName: 'kb_graph_add_edge'`) — trusted stamp; thiếu ⇒ `PROJECT_CONTEXT_REQUIRED`. Validation `!source \|\| !target` hiện có giữ nguyên.
2. **Endpoint resolution project-scoped TRƯỚC INSERT:** `const resolved = await getNodesByEntryIds(db, [source, target], scope.projectId, 2)` (helper Lot 1 — `graph-scope-queries.ts:24-34`). Nếu resolve không đủ 2 endpoint khác nhau (thiếu 1 hoặc cả 2) ⇒ refuse **`ENDPOINT_NOT_FOUND`** (code mới) + audit `GRAPH_SCOPE_VIOLATION` + **0 edges inserted**. Self-loop (`source === target`) cũng refuse cùng path (resolve trả 1 row) — hành vi phụ, ghi nhận.
3. **SA decision — MỘT code generic, KHÔNG tách `ENDPOINT_NOT_FOUND` vs `ENDPOINT_NOT_IN_PROJECT`** (deviation có chủ đích so với recommendation Security §5.10 — ghi rationale): việc tách 2 code sẽ tự nó là **cross-project existence oracle** (attacker phân biệt "id không tồn tại ở đâu" với "id tồn tại ở project khác" qua code response khác nhau). Một code + message generic ("source and target must be existing entry_ids within the authenticated project scope") cho cả hai failure mode ⇒ không oracle. Within-victim fabrication (case sắc nhất) bị chặn vì endpoint của B không resolve trong project A.

**File sửa + SLOC estimate (FIX-461-05):**

| File | Thay đổi | SLOC ước tính |
|------|----------|---------------|
| `backend/src/modules/kb-graph/kb-graph-handlers.ts` | add_edge: checkGraphScope + endpoint resolution + refuse + audit | ~10–12 |
| `backend/src/shared/scope-security-codes.ts` | + `ENDPOINT_NOT_FOUND` | ~2 |
| **Tổng FIX-461-05** | | **~12–14 SLOC** |

**Verify (§7.7):** TS-10 (cross-project endpoint reject + within-victim fabrication blocked + dangling indistinguishable + legitimate path vẫn work).

#### 5.7.3 FIX-461-06 — SEC-461-11 (MINOR ≈5.3): community/pagerank/stats — project-scoped loads

**Hiện trạng (verified):**

| Anchor | Nội dung đã verify |
|--------|--------------------|
| `kb-graph-handlers.ts:99-128` | community + pagerank handlers — không project param, không `checkGraphScope` |
| `kb-graph-handlers.ts:170-177` | `kb_graph_stats` — cùng class (aggregate-only), đăng ký trong admin family |
| `service/analytics.ts:7-11` | `loadAllEdges` = `SELECT source, target, weight FROM graph_edges` — **GLOBAL, không WHERE** (root cause) |
| `service/analytics.ts:128-132` | PageRank load `SELECT entry_id, label, type FROM graph_nodes` — **GLOBAL** (trả label+type của node quan trọng nhất MỌI tenant) |
| `service/graph-queries.ts:57-76` | `getGraphStats` — `COUNT(*)` toàn cục trên cả 2 bảng |
| `service/analytics.ts:141` | `top_n=0 ⇒ return ranked` (dump-all) ở service layer; handler L117 `(args.top_n as number) \|\| 20` map 0→20 (falsy) nên qua handler đã không dump-all — nhưng schema description (`kb-graph-tool-definitions.ts:72`) vẫn quảng bá "0 = all" |
| Corpus | 135,125 nodes / 7 projects (SECURITY-REVIEW §3.2) — exposure unconditional + corpus-wide |

**SA decision — chọn SCOPE-FIRST (option a của Security §5.11), không permission-gate:** lý do — nhất quán với FIX-461-01 và quyết định standing TDD §6.5 ("Wave 2 KHÔNG có cross-project path; mọi cross-project read → 403"). Analytics thuần aggregate nhưng **full-corpus = cross-tenant structural disclosure** (cluster membership, entry_ids, top-N labels+types, global aggregates) + amplifier cho SEC-461-09/10 poisoning. Per-tenant analytics giữ nguyên giá trị sản phẩm trong tenant; cross-tenant insight là nhu cầu KHÔNG tồn tại trong Wave 2 (§6.5) ⇒ không cần gate, chỉ cần scope.

**Thiết kế fix (4 điểm — DEV implement):**

1. **Helper mới `loadEdgesWithinProject(db, projectId)` trong `graph-scope-queries.ts`** (file Lot 1 — 54 dòng, còn nhiều budget):
   ```sql
   SELECT e.source, e.target, e.weight FROM graph_edges e
    WHERE e.source IN (SELECT entry_id FROM graph_nodes WHERE project_id = ?)
      AND e.target IN (SELECT entry_id FROM graph_nodes WHERE project_id = ?)
   ```
   Dual-engine (subquery chuẩn SQL cả SQLite + PG); parameterised; fail-closed `return []` khi `!projectId` (pattern `getNodesByEntryIds:27`). Edge cross-project (kể cả CROSS_TENANT do crossSync tạo) tự động loại — cùng semantics `edgesWithinProject`.
2. **`analytics.ts`:** `detectCommunities` + `computePageRank` nhận **`projectId: string` REQUIRED** (không default); thay `loadAllEdges(db)` bằng `loadEdgesWithinProject(db, projectId)`; PageRank node-metadata SELECT thêm `WHERE project_id = ?`; **XÓA `loadAllEdges`** (hết caller — giữ lại = dead global-load path); runtime guard `if (!projectId) { module-scope logger warn; return []; }` (pattern `graph-queries.ts:16` — defense-in-depth; handler là primary enforcement). File 192 → ~193 (xóa 5 + thêm ~6 ≤ 200 ✓).
3. **`kb_graph_stats` — chuyển từ admin family sang QUERY family scoped:** handler mới trong `registerQueryHandlers` với `checkGraphScope` + implementation scoped mới `getScopedGraphStats(db, projectId)` trong `graph-scope-queries.ts` (nodeCount: `getNodeCount(db, projectId)` — `nodes.ts:99-108` ĐÃ hỗ trợ scope sẵn; edgeCount/density: qua `loadEdgesWithinProject`; typeDistribution: `SELECT type, COUNT(*) ... WHERE project_id = ? GROUP BY type`). **XÓA `getGraphStats` global khỏi `graph-queries.ts`** (L57-76 — file đang đúng 200 dòng = giới hạn; xóa trả về ~180, không được thêm gì vào file này). Facade `getGraphStats(projectId)` delegate sang scoped impl (signature đổi — caller duy nhất là stats handler).
4. **`top_n` dump-all:** handler clamp `top_n` về `[1, 500]` (`top_n ≤ 0` → 20 — giữ hành vi `||` hiện tại); schema description bỏ "0 = all" → "default 20, max 500". Trong project scope, "all" của chính tenant không còn là leak — clamp là defense-in-depth + consistency với Security §5.11 ("remove/replace dump-all").

**File sửa + SLOC estimate (FIX-461-06):**

| File | Thay đổi | SLOC ước tính |
|------|----------|---------------|
| `backend/src/modules/kb-graph/service/graph-scope-queries.ts` | + `loadEdgesWithinProject` + `getScopedGraphStats` | ~32–38 (54 → ~90 ✓) |
| `backend/src/modules/kb-graph/service/analytics.ts` | projectId param ×2 + scoped loads + xóa loadAllEdges + guards | net ~+1 (192 → ~193 ✓) |
| `backend/src/modules/kb-graph/service/graph-queries.ts` | XÓA getGraphStats global | −20 (200 → 180 ✓) |
| `backend/src/modules/kb-graph/kb-graph-handlers.ts` | community/pagerank checkGraphScope + stats handler scoped (mới) | ~14–16 |
| `backend/src/modules/kb-graph/service/index.ts` | facade: param + delegate (net ~0 — xem §5.7.10 size note) | ~0 |
| `backend/src/modules/kb-graph/kb-graph-tool-definitions.ts` | stats description scoped + top_n description | ~3 |
| **Tổng FIX-461-06** | | **~29–35 SLOC** |

**Verify (§7.7):** TS-11 (community/pagerank/stats từ A ⇒ 0 nodeId/label/type/count của B; missing context ⇒ `PROJECT_CONTEXT_REQUIRED`).

#### 5.7.4 FIX-461-07 — SEC-461-12 (MAJOR ≈8.1): admin family no-gate — Q7 decision = REMOVE

**Hiện trạng (verified):**

| Anchor | Nội dung đã verify |
|--------|--------------------|
| `KBGraphModule.ts:50-55` | `getToolHandlers()` — `registerQueryHandlers` VÀ `registerAdminHandlers` cùng một map, **no gating** |
| `kb-graph-handlers.ts:131-178` | `registerAdminHandlers(handlers, svc)` — signature **không có logger, không có db, không có scope** (bản thân là bằng chứng family chưa từng được wire cho governance) |
| `kb-graph-tool-definitions.ts:79-116` | schemas expose `project_ids` (REQUIRED), `source_project_id`/`target_project_id` (REQUIRED), `project_a`/`project_b` (REQUIRED) — bất kỳ project id nào |
| `service/graph-queries.ts:82-126` | `mergeGraph` — `SELECT *` over listed projects, **không LIMIT** (cross-tenant full-node dump) |
| `service/graph-queries.ts:131-175` | `crossSync` — INSERT `CROSS_TENANT` edges giữa ANY two projects (label-matched) — cross-tenant poisoning at scale |
| `service/graph-queries.ts:178-200` | `removeCrossEdges` — DELETE `CROSS_TENANT` edges giữa ANY two projects — destructive |
| `jwt-auth.ts` (full re-read theo Security) | claims chỉ `sub`/`wid`/`pid` — **không role/scope claim** (DISC-M2 confirmed); `allowedProjectsFromClaims` (`:193-200`) tồn tại (merge `pid` + `pids`) nhưng KHÔNG có gì trong admin family gọi nó |
| `config/CoreTools.ts:14-30` | không `kb_graph_*` trong CORE_TOOLS — unlisted-nhưng-callable-by-name qua cả 3 call paths (SEC-461-04 compound) |
| Reachability | Security VERIFIED cả 3 call paths (§5.12) — READ-dump + WRITE + DELETE, không audit (handler không có logger) |

**Q7 decision (SA — chi tiết rationale tại §5.7.7): REMOVE admin family khỏi tool surface; KHÔNG build permission-gate; KHÔNG env-flag gate. `kb_graph_stats` là ngoại lệ duy nhất — chuyển sang scoped query family (§5.7.3 point 3).**

**Thiết kế fix (4 điểm — DEV implement):**

1. **REMOVE `kb_graph_merge` + `kb_graph_cross_sync` + `kb_graph_remove_cross` khỏi tool surface — CẢ HAI lớp:** (a) xóa 3 tool definitions (`kb-graph-tool-definitions.ts:79-116`); (b) xóa registration trong `registerAdminHandlers` — hàm này khi đó chỉ còn `kb_graph_stats` ⇒ stats chuyển sang `registerQueryHandlers` (§5.7.3) và **`registerAdminHandlers` bị xóa hẳn** (xóa cả call site `KBGraphModule.ts:53` + import L16). Kết quả: cả 3 call paths trả not-found — `/api/tools/execute` → 404 `NOT_FOUND` (`kb-api.ts:155-156` registry lookup); `POST /mcp/tools/call` → 404 `TOOL_NOT_FOUND` (`tools.ts:134-137` listTools check); `/mcp` CallTool → isError "Unknown tool" (`mcpServer.ts:69-71` handlers.get). Fail-closed by construction — không cần gate vì capability không còn tồn tại trên surface.
2. **GIỮ service methods** (`GraphService.mergeGraph/crossSync/removeCrossEdges` — facade `service/index.ts:198-219` + impl `graph-queries.ts:82-200` KHÔNG xóa): nếu ops thực sự cần trong tương lai, đường đi đúng là **admin HTTP route riêng có auth** — pattern ĐÃ TỒN TẠI trong repo: `admin/kb-operations.ts:42,53,68` (`ctx.requirePermission(c, user.userId, 'KB_PROMOTE')`), graph admin routes đã có (`admin/kb-graph.ts:16,86,101` — `KB_READ`/`RBAC_MANAGE`/`GRAPH_MAINTAIN` permissions; `admin/kb-graph-spatial.ts`), service exposed qua `__sqliteGraphService` global (`KBGraphModule.ts:42`) cho chính các route đó. Wire lại = ticket riêng có RBAC đầy đủ, KHÔNG phải tool trên call path.
3. **`allowedProjectsFromClaims` ⊆ grant = FLOOR cho mọi admin path tương lai (constraint ghi nhận — Q7 "non-negotiable floor"):** Lot 1.5 không cần validator này vì tools không còn trên surface; MỌI ticket tương lai resurrect admin capability PHẢI validate mọi project id ⊆ `allowedProjectsFromClaims(payload)` (`jwt-auth.ts:193-200`) + governed audit. Ghi vào §5.7.7 để không mất.
4. **Test artifacts của 3 tools bị xóa:** `KBGraphModule.crosssync.test.ts` (65 dòng) + `KBGraphModule.merge.test.ts` (60 dòng) test qua tool handlers ⇒ phải retarget sang service layer (facade methods được giữ — coverage tiếp tục) HOẶC remove kèm justification; yêu cầu: **không để test mồ côi/failing** (DEV/QA quyết cách, TDD không áp đặt — precedent §7.6 ghi chú QA).

**File sửa + SLOC estimate (FIX-461-07):**

| File | Thay đổi | SLOC ước tính |
|------|----------|---------------|
| `backend/src/modules/kb-graph/kb-graph-tool-definitions.ts` | XÓA 3 admin defs | −38 (124 → ~86 ✓) |
| `backend/src/modules/kb-graph/kb-graph-handlers.ts` | XÓA `registerAdminHandlers` (stats đã chuyển §5.7.3) | −48 (gộp với FIX-461-04/05/06 — net file ~152–160 ≤ 200 ✓) |
| `backend/src/modules/kb-graph/KBGraphModule.ts` | Xóa call + import admin handlers | −2 (60 → ~58 + audit wiring §5.7.6 → ~64 ✓) |
| **Tổng FIX-461-07** | | **net ~−88 dòng (removal lot — giảm surface)** |

**Verify (§7.7):** TS-12 (3 tools không callable trên cả 3 paths + không có trong definitions + service methods còn tồn tại + 0 CROSS_TENANT rows có thể tạo/xóa qua surface).

#### 5.7.5 FIX-461-08 — SEC-461-13 (MINOR ≈4.8, static-trace): `/api/tools/execute` deep-strip (third transport)

**Hiện trạng (verified):**

| Anchor | Nội dung đã verify |
|--------|--------------------|
| `kb-api.ts:37` | `api.use('*', jwtAuth)` — route family authenticated |
| `kb-api.ts:149-164` | `POST /api/tools/execute` — L158 `handler(stampScope(args, ctx))` — **không deep strip** |
| `kb-api.ts:180-194` | `stampScope` **shallow**: chỉ `delete` top-level `__projectId/__userId/__workspaceRoot` + overwrite `_projectContext`; **nested args không bị đụng**; L190 `__projectId` chỉ stamp `if (ctx.projectId)` |
| `jwt-auth.ts:104,147,165` | `projectId` có thể `''`: anonymous không header / session token không header / JWT không `pid` không header |
| `OrchestrationModule.ts:181-185` | outer-wins chỉ fill keys DEFINED ở outer — khi `ctx.projectId = ''` ⇒ `__projectId` không được stamp ⇒ nested injected `__projectId` SURVIVE propagateScope |
| `kb-graph-handlers.ts:24` | `checkGraphScope` đọc `args.__projectId` trực tiếp — kb-graph handlers KHÔNG wrap `withScopeContext` ⇒ trusted `_projectContext` carrier không bảo vệ chúng; mem tools thì fail-closed (preferred trusted `_projectContext` có projectId rỗng ⇒ gate `search.ts:24`) |
| Chain (Security §5.13) | precondition: empty-trust-projectId credential class ⇒ nested `__projectId: "<B>"` trong `execute_dynamic_tool` ⇒ `kb_graph_query` cross-tenant read. Top-level direct variant KHÔNG mở (stampScope vẫn delete top-level keys) |
| Disclosure | **Static code-trace — chưa runtime-exercise** (Security §9.B(b)); fix + test PHẢI được runtime-confirm (TS-13) |

**Thiết kế fix (1 điểm — DEV implement, one-line + import):**

1. **`stripReservedKeys` TRƯỚC `stampScope` tại `/api/tools/execute`:** import `stripReservedKeys` từ `./tools-scope.js` (helper Lot 1 — `tools-scope.ts:48`, đã export, signature `(args, logger?, toolName?)`) và gọi `stripReservedKeys(args as Args, logger, toolName)` NGAY TRƯỚC `stampScope(args, ctx)` tại `kb-api.ts:158` — cùng contract "strip TRƯỚC → stamp trusted SAU" như 2 transport còn lại (`tools.ts:121`, `mcpServer.ts:79`). Hành vi: nested reserved keys (gồm `_projectContext`) bị strip mọi cấp + log `SCOPE_INJECTION_STRIPPED` (B-16 — không log value); `stampScope` giữ nguyên (shallow deletes thành redundant nhưng harmless — giữ làm defense-in-depth, minimal diff). Sau fix: outer không có stamp (projectId rỗng) VÀ inner đã strip ⇒ merged không scope keys ⇒ `checkGraphScope` ⇒ `PROJECT_CONTEXT_REQUIRED` fail-closed — **vector đóng độc lập với posture credential** (không phụ thuộc Q8).
   - **Ghi chú phạm vi:** chỉ `/api/tools/execute` là nested-dispatch path (dispatch `execute_dynamic_tool`); `handleLegacyOrPinnedSearch` (`kb-api.ts:16-33`, cũng dùng `stampScope`) là flat body → single handler, KHÔNG nested dispatch ⇒ không cần đổi (ghi nhận để không hiểu nhầm "mọi stampScope call site đều cần fix").
2. **Runtime confirmation requirement (bắt buộc — test không được static-only):** SEC-461-13 hiện là static trace; TS-13 (§7.7) PHẢI chạy thật qua HTTP route thật (session credential không `X-Project-Id`) và assert chain đóng + log strip xuất hiện. QA/SM ghi nhận kết quả runtime vào evidence — đây là lần đầu vector này được exercise động.

**File sửa + SLOC estimate (FIX-461-08):**

| File | Thay đổi | SLOC ước tính |
|------|----------|---------------|
| `backend/src/server/routes/kb-api.ts` | + import `stripReservedKeys` + 1 call trước `stampScope` | ~2–3 (194 → ~197 ✓) |
| **Tổng FIX-461-08** | | **~2–3 SLOC** |

**Verify (§7.7):** TS-13 (nested forged `__projectId` qua `/api/tools/execute` ⇒ strip ⇒ `PROJECT_CONTEXT_REQUIRED`; runtime transcript). SA: C7 "every transport" enumeration giờ gọi tên ĐỦ 3 paths (§6.7.1) — closing the enumeration honestly theo recommendation Security §5.13.

#### 5.7.6 Governed-audit wiring — đóng deviation-3 condition (C7 Lot 1.5 scope)

**Nguồn ràng buộc:** SECURITY-ASSESSMENT §2.3 C7 Lot 1.5: "governed-audit wiring for the new refusal/mutation events (also closes REVIEW §8.2 deviation-3 condition)"; REVIEW §8.2 deviation-3 condition(d): "Lot 2 (or immediately after) adds a governed operation (e.g. `GRAPH_SCOPE_VIOLATION`) + wires `GovernedAuditWriter` via `KBGraphModule.db` (already injected — feasible); SM mirrors into backlog per the D1 pattern. Same treatment should cover the new Lot 1.5 findings' audit needs". Lot 1.5 nằm giữa Lot 1 và Lot 2 ⇒ **"immediately after" được thoả ngay trong Lot 1.5** — không đẩy sang Lot 2.

**Thiết kế (DEV implement):**

1. **Mở rộng closed union `GovernedAuditOperation`** (`modules/memory/security/GovernedAuditWriter.ts:19-21`): thêm `'GRAPH_WRITE' | 'GRAPH_SCOPE_VIOLATION'` (+1 dòng; 108 → ~109 ✓). `memory_audit` sink + attribution columns (B-22 — 010 `:87-108`) có sẵn; writer tự probe attribution columns (`:78-87`) — không migration mới.
2. **Wire trong `KBGraphModule`:** `private readonly auditWriter = new GovernedAuditWriter(this.db)` — `this.db` ĐÃ inject (`KBGraphModule.ts:24,32`); truyền vào `registerQueryHandlers` (signature +1 param). Cross-module import kb-graph → memory/security: **không có circular dependency** (GovernedAuditWriter chỉ import DatabaseAdapter + ActorResolver types) — Security đã sanction wiring này (condition 3(d)).
3. **Actor resolution (B-22):** `new ActorResolver().resolve(null, { userId: args.__userId as string })` (`ActorResolver.ts:27-33`) — actor từ trusted stamp `__userId`; thiếu ⇒ sentinel `'system'` (vẫn ghi row — truthful attribution, never dropped audit).
4. **Sự kiện ghi audit:**
   - **Refusals** (mọi code §5.4 tool-path: `ISOLATION_VIOLATION`/`PROJECT_CONTEXT_REQUIRED`/`ENTRY_ID_CONFLICT`/`ENDPOINT_NOT_FOUND` trên mọi kb-graph tool) → row `GRAPH_SCOPE_VIOLATION`, details `{tool, code}` (đều khớp `CODE_PATTERN` — redaction `GovernedAuditWriter.ts:96-108` giữ nguyên discipline: counts/flags/codes only).
   - **Successful mutations** (`kb_graph_add_node`, `kb_graph_add_edge`) → row `GRAPH_WRITE` qua **`writeInTransaction`** (`GovernedAuditWriter.ts:69-75` — audit fail ⇒ rollback state change, semantics IC-11 `KB_AUDIT_WRITE_FAILED`). ⚠️ **B-32 disclosed:** SQLite `transactionAsync` là NO-OP ⇒ atomicity chỉ thật trên PostgreSQL (prod/UAT là PG); SQLite degrade graceful (audit row vẫn ghi, không atomic) — KHÔNG claim cross-engine audit atomicity (ASSESSMENT §2.4 B-32).
   - **Retrofit `kb_graph_query` mismatch** (deviation-3 gốc): handler query thêm row `GRAPH_SCOPE_VIOLATION` cạnh `logger.warn` hiện có — warn giữ nguyên (visibility), row là governed detection (A09).
5. **`checkGraphScope` parameterize `toolName`** (cần cho attribution đúng trên 5 tools — hiện hardcode `'kb_graph_query'` tại `kb-graph-handlers.ts:28`): signature `checkGraphScope(args, logger, toolName: string)`; call site query cập nhật. Event `GRAPH_SCOPE_MISMATCH` dùng chung (field `tool` phân biệt).
6. **Log events mới (`SCOPE_SECURITY_EVENTS`):** + `GRAPH_WRITE_REJECTED` — warn có attribution (tool, code, actor) tại mỗi write refusal (parity visibility với `GRAPH_SCOPE_MISMATCH` của Lot 1; operators alert được). Governance row (§5.7.6 point 4) là detection chính; warn là visibility phụ — cả hai, không thay thế nhau.

**File sửa + SLOC estimate (§5.7.6):**

| File | Thay đổi | SLOC ước tính |
|------|----------|---------------|
| `backend/src/modules/memory/security/GovernedAuditWriter.ts` | union +2 operations | ~1–2 |
| `backend/src/modules/kb-graph/KBGraphModule.ts` | audit writer instantiate + pass | ~4–6 |
| `backend/src/modules/kb-graph/kb-graph-handlers.ts` | audit calls (refusals + mutations + query retrofit) + checkGraphScope param | ~14–18 (gộp total file ~166–178 ≤ 200 ✓) |
| `backend/src/shared/scope-security-codes.ts` | + `GRAPH_WRITE_REJECTED` event | ~2 |
| **Tổng §5.7.6** | | **~21–28 SLOC** |

#### 5.7.7 Q7 decision — admin family authorization model (SA answer v2.3 — per ASSESSMENT §5.2 Q7)

> Câu hỏi (Q7): Lot 1.5 authorization model cho kb-graph admin family — **removal from the tool map** (Security recommendation cho `cross_sync`/`remove_cross` — destructive, no Wave 2 consumer) vs **permission-gated** (`KB_PROMOTE` pattern, `kb-route-scope.ts:34-39`) cho `merge`/`stats` nếu có consumer thật? Decision phải landing trước DEV bắt đầu Lot 1.5.

**SA decision: KẾT HỢP theo hướng REMOVE — cụ thể: (1) REMOVE `kb_graph_cross_sync` + `kb_graph_remove_cross` + `kb_graph_merge` khỏi tool surface (defs + handlers); (2) `kb_graph_stats` KHÔNG remove mà chuyển sang scoped query family (§5.7.3); (3) KHÔNG permission-gate, KHÔNG env-flag gate trong Lot 1.5. Service methods giữ nguyên trên facade.**

**Rationale (chặt — dựa trên cơ chế THẬT tồn tại trong repo):**

| Cân nhắc | Kết quả verify từ code | Hệ quả cho decision |
|----------|------------------------|---------------------|
| **Consumer thật tồn tại?** | Grep toàn repo: caller duy nhất của 3 tools là handler registration + definitions + tests (`KBGraphModule.crosssync.test.ts`, `KBGraphModule.merge.test.ts`). KHÔNG có consumer production nào (Wave 2 §6.5 standing decision: "KHÔNG implement admin cross-project path; mọi cross-project read → 403"). Security §5.12 cũng ghi "no Wave 2 consumer" | "Permission-gated merge/stats **if a real consumer exists**" (nguyên văn Security recommendation) ⇒ điều kiện không thỏa ⇒ removal là lựa chọn đúng theo chính recommendation |
| **Permission-gate có cơ chế nào dùng được không?** | `hasKbPromote(userId)` (`kb-route-scope.ts:35-43`) + `ctx.requirePermission` (`admin/kb-operations.ts:42`) **TỒN TẠI nhưng là của HTTP admin-route layer** (AdminContext + user group system). Tool handler signature `(args) => ToolResult` không có Hono Context; wire RBAC vào tool path = dựng **enforcement point RBAC đầu tiên trên call path** — đúng territory SEC-461-04 đã DEFER (D1/D2/D3). Dựng một phần RBAC cho riêng 1 family now = inconsistent + mở regression surface của lot phải nhỏ/verifiable (Security §8.3 reason 2) | Permission-gate = xây RBAC thu nhỏ trên tool path — quá lớn + sai thứ tự cho Lot 1.5 (Q7 constraint: "không phụ thuộc cơ chế chưa tồn tại" — RBAC-on-tool-path chưa tồn tại; chỉ tồn tại ở HTTP admin layer) |
| **Env-flag gate (option b) có phù hợp?** | Pattern `allowUnauthenticatedTools` (`tools-scope.ts:32-40`) gate **authentication** (dev/test opt-in, ignore production), KHÔNG phải **authorization**. Repurpose cho admin tools = (i) global on/off không có per-principal dimension — khi bật, MỌI authenticated caller có admin tools (vẫn phải validate `allowedProjectsFromClaims` bên dưới); (ii) để-standing re-enable path cho destructive capability; (iii) thêm config + test + docs surface mới | Loại — env gate là deployment posture, không phải authorization model; removal đạt fail-closed by construction với zero new mechanism |
| **Fail-closed default thế nào?** | REMOVE = fail-closed by construction: capability không tồn tại trên surface ⇒ cả 3 call paths trả not-found ⇒ không cần gate, không cần claim, không cần env. Default "off" vĩnh viễn trừ khi ticket tương lai wire lại qua admin HTTP route có RBAC thật (`admin/kb-graph.ts:16,86,101` pattern — đã có + `__sqliteGraphService` global `KBGraphModule.ts:42` đã expose cho route layer) | Removes the standing invitation; future restoration là quyết định có chủ đích có RBAC, không phải lật một env var |
| **Floor cho tương lai** | `allowedProjectsFromClaims` (`jwt-auth.ts:193-200`) tồn tại + đã được SEC-03 dùng (`tools-scope.ts:99`). Q7 ghi "non-negotiable floor either way" ⇒ constraint cho MỌI ticket tương lai resurrect admin capability: validate project ids ⊆ grant + governed audit (ghi §5.7.4 point 3) | Floor preserved as constraint, không cần trong Lot 1.5 vì tools không còn trên surface |

**Cross-ref:** §5.7.4 (fix design) · §6.5 (standing decision — Lot 1.5 enforce nó tại tool layer) · REVIEW §5.12 recommendation (Security recommends removal cross_sync/remove_cross + permission-gated merge/stats — SA đi xa hơn một bước: remove luôn merge vì không có consumer, không gate stats vì đã scoped) · REVIEW §8.3 (C7 widening rationale).

#### 5.7.8 Q8 — production JWT `pid` posture (SA answer v2.3 — per ASSESSMENT §5.2 Q8)

> Câu hỏi (Q8): production JWT có **luôn** mang `pid` claim và mọi caller có gửi `X-Project-Id` không? Đây là bounds reachability thật của SEC-461-13 (empty-trust-projectId credential classes) + tương tác C8.

**SA trả lời (v2.3):**

1. **Không verify được từ repository** — cùng class bất định với C8/Q2 (production auth posture; owner DevOps từ token-issuing side). TDD không tự claim posture.
2. **Lot 1.5 fix POSTURE-INDEPENDENT — Q8 không gate Lot 1.5:** deep-strip (§5.7.5) đóng nested vector cho MỌI credential class (projectId rỗng hay không — strip chạy vô điều kiện trước stamp); admin family removal (§5.7.4) làm family không reachable bất kể claims. Nếu DevOps trả lời "always" ⇒ SEC-461-13 vốn inert-but-fix-anyway (fix vẫn land — removes posture dependency); nếu "not always" ⇒ vector từng là live conditional — nay đã đóng. Cả hai nhánh đều cho cùng một kết quả: **fix lands regardless**.
3. **Tương tác C8:** answer Q8 (nếu có) nên fold vào C8 posture record (DevOps) — cùng lần verify `CODE_INTEL_REQUIRE_AUTH`/`KB_TOKEN_SECRET`/`CODE_INTEL_API_KEY` (§6.7.2). Không blocker riêng.

#### 5.7.9 Lot 2 carry-over conditions (Lot 1 deviations — không được mất)

Security disposition 4 deviations Lot 1 (REVIEW §8.2) — 2 có condition cho Lot 2, ghi tại đây để trace:

| # | Deviation (Lot 1) | Condition | Status sau v2.3 |
|---|-------------------|-----------|------------------|
| 1 | `searchNodes` projectId = **runtime guard** (`graph-queries.ts:16` warn + `return []`) thay vì compile-time REQUIRED (facade `service/index.ts` 223 dòng — over size gate; đổi impl param required sẽ cascade facade signature + call sites) | **Lot 2 PHẢI** harden sang compile-time required param HOẶC record chính thức runtime guard là sole defence + thêm grep/lint guard chống call site mới bỏ projectId. Tracked item — SM mirror | **OPEN — carry qua Lot 2.** Lot 1.5 KHÔNG đụng (giữ regression surface lot đã verified tối thiểu — đúng lý do Security accept) |
| 3 | `GRAPH_SCOPE_MISMATCH` audit = structured warn, KHÔNG governed `memory_audit` row | Lot 2 (hoặc immediately after): governed GRAPH operation + wire `GovernedAuditWriter` via `KBGraphModule.db`; SM mirror backlog (D1 pattern) | **SẮng đóng trong Lot 1.5** (§5.7.6 — "immediately after Lot 1" thoả ngay; union `GRAPH_SCOPE_VIOLATION` + wiring + query retrofit). Nếu Lot 1.5 slip, condition revert về Lot 2 |
| 2 | File split `graph-scope-queries.ts` (thay vì append `graph-queries.ts` đang 200 dòng) | — (accept outright) | Không condition. Lot 1.5 tiếp tục dùng pattern này (§5.7.3 helpers mới vào cùng file) |
| 4 | `kb_graph_query` description scope-sync only; ranking description defer Lot 2 | — (accept outright) | Không condition. AC2.7 description-audit sweep chạy tại Lot 2 gate |

Additional Lot 2 obligation (không phải deviation, nhắc lại cho đầy đủ): GraphLeg Lot 2 PHẢI ride trên family đã scoped (§5.6.4) + edge traversal không bao giờ admit foreign-project node (S-12 — TDD §5.1.4/§5.6.1 point 6); ASSESSMENT §5.1 "CROSS_TENANT edges accepted with obligation".

#### 5.7.10 Lot 1.5 — size-gate summary + tổng hợp file sửa

Repo standard ≤ 200 dòng/file, ≤ 20 SLOC/hàm (TDD §1.4 P7). Line count hiện tại (verify 2026-12-20) → dự kiến sau Lot 1.5:

| File | Hiện tại | Lot 1.5 delta | Sau | Budget |
|------|----------|----------------|-----|--------|
| `kb-graph-handlers.ts` | 178 | +~40 (5 tools scope wiring + endpoint validation + collision pre-check + audit calls) −48 (xóa registerAdminHandlers) | **~170** | ✓ (nếu hàm >20 SLOC → extract guard helpers — precedent Lot 1 file-split accepted §8.2 deviation 2) |
| `kb-graph-tool-definitions.ts` | 124 | −38 (3 admin defs) +~5 (description sync) | **~91** | ✓ |
| `service/analytics.ts` | 192 | −5 (xóa loadAllEdges) +~6 (projectId + scoped loads) | **~193** | ✓ |
| `service/graph-queries.ts` | **200 (đúng giới hạn)** | −20 (xóa getGraphStats global) | **~180** | ✓ — KHÔNG thêm gì vào file này (kể cả stats scoped — vào graph-scope-queries.ts) |
| `service/graph-scope-queries.ts` | 54 | +~35 (loadEdgesWithinProject + getScopedGraphStats) | **~89** | ✓ |
| `service/nodes.ts` | 171 | +~12 (collision layers) | **~183** | ✓ |
| `service/index.ts` | **223 (PRE-EXISTING overage — Lot 1 deviation 1, đã ghi nhận)** | **net ~0** (param đổi in-place; stats delegate; KHÔNG thêm method mới) | **~223** | ⚠️ pre-existing — design bắt buộc không phình thêm; compile-time hardening là Lot 2 condition (§5.7.9 #1), KHÔNG phải việc Lot 1.5 |
| `KBGraphModule.ts` | 60 | −2 (admin) +~6 (audit wiring) | **~64** | ✓ |
| `server/routes/kb-api.ts` | 194 | +~3 (deep strip) | **~197** | ✓ |
| `shared/scope-security-codes.ts` | 26 | +~6 (2 codes + 1 event) | **~32** | ✓ |
| `memory/security/GovernedAuditWriter.ts` | 108 | +~2 (union) | **~110** | ✓ |

**Tổng SLOC Lot 1.5 (code + audit): ~90–110 SLOC** trải đều trên 11 files — nhỏ hơn Lot 1, đúng tiêu chí "small, contained regression surface" (Security §8.3 reason 2). **Không có migration/schema change mới** (graph_edges giữ unscoped — endpoint-level enforcement là pattern đã xác lập post-FIX-461-01; Security §8.3 reason 2).

### 5.8 BR-W2-16 — Reindex path + write-path stamp + UAT corpus ingest (v2.4 — QA-execution prerequisite; SA design, DEV lot 2b implement)

> **v2.4 addition (SM dispatch 2026-12-20 — RUN-LOG §20):** BR-W2-16 (BRD v2.0 §2.4 L355: "mọi thay đổi embedding/schema contract (model, dimension, chunking) yêu cầu reindex path do SA quyết định") là requirement Wave 2 chính thức, RTM track qua TC-315/TC-704 — và là **điều kiện tiên quyết cho QA execution**: official recall gate (STP §10.3, TC-705) cần UAT corpus thật, trong khi migration 020 ĐÃ đổi schema contract (SM: BR-W2-16 trigger bởi 020) nhưng write-path production chưa stamp `project_id` cho vector rows mới ⇒ VectorLeg fail-closed trả 0 ⇒ gate không chạy được nghĩa lý. v2.3 giữ nguyên là baseline — addition NHỎ, KHÔNG redesign Lot 2.

**Facts đã verify (SA đọc code thật 2026-12-20 + SM DB investigation RUN-LOG §18/§19 — không probe DB trong session design này):**

| # | Fact | Anchor |
|---|------|--------|
| F1 | Write-path production KHÔNG stamp `project_id` cho `knowledge_chunk_vector`: writer duy nhất `ChunkVectorWriter.upsert` INSERT 12 cột, không có `project_id`. `INSERT INTO knowledge_chunk_vector` CHỈ tồn tại ở file này + 3 test fixtures | `vector/chunk/ChunkVectorWriter.ts:77-93`; fixtures: `hybrid-test-fixtures.ts:94` (comment `:91-92` "the write-path stamp mirrors production" — aspirational), `two-project-isolation-fixtures.ts:119`, `020-test-fixtures.ts:45` |
| F2 | Bảng cha `knowledge_chunk` CÓ stamp: `CHUNK_COLUMNS` chứa `project_id` — value = `input.projectId` (trusted `ScopeContext`), cùng transaction với vector write | `chunking/chunk-persistence.ts:12-14,:36`; `dispatchers/chunk-ingest-wiring.ts:30,:43` (`scopeCtx?.projectId ?? 'legacy'`); `chunking/ChunkMetadata.ts:29` |
| F3 | Migration 020 live trên UAT (ledger row 20, backup-verified, `COUNT WHERE project_id IS NULL = 0`) — nhưng backfill là **no-op**: UAT `knowledge_chunk_vector` = 0 rows (chưa ingest corpus) | RUN-LOG §18 (SM read-only verify 2026-12-20); `migrations/020-add-knowledge-chunk-project-id.ts` |
| F4 | VectorLeg fail-closed: refuse khi thiếu projectId; predicate `WHERE kcv.project_id = ?` ⇒ rows thiếu project_id KHÔNG BAO GIỜ match ⇒ hybrid vector leg trả 0 cho tới khi stamp + corpus tồn tại | `engine/hybrid/legs/VectorLeg.ts:47-51,:57` |
| F5 | Primitives reindex ĐÃ tồn tại: `needs_reindex` column + partial index `idx_kcv_needs_reindex` (010); VectorLeg loại flagged rows; `ChunkModelSpaceGuard` suy model space từ `WHERE needs_reindex = FALSE`; chunk body lưu MASKED (re-embed được); `ChunkVectorWriter` UPSERT `ON CONFLICT(chunk_id)` (idempotent) | `010-add-knowledge-chunk-ddl.ts:40,:54,:69,:82`; `VectorLeg.ts:58`; `ChunkModelSpaceGuard.ts:82`; `ChunkVectorWriter.ts:82-89` |
| F6 | Recall harness Lot 2 = DEV preliminary only (corpus synthetic 24 entries, ephemeral SQLite, skip-guard thiếu ONNX): 0.955/0.955/+0.955/1 miss. Official gate = QA trên **UAT corpus thật** — thresholds SM approve 2026-12-19 (A16 closed): @10 ≥ 0.80 · @5 ≥ 0.60 · delta ≥ +0.40 · ≤ 4 misses | `RecallParaphraseVi.test.ts:8-17`; RUN-LOG §18; STP §10.3 |
| F7 | Question set chính thức của QA = `test-data/paraphrase-questions.csv` (22 câu, gold chunk labels `SEED-A-DOC01-CH01..DOC08-CH02`, `doc_key_terms`, `target_source_file`) — KHÁC bộ `RECALL_QUESTIONS` trong harness fixtures | `documents/SA4E-461/test-data/paraphrase-questions.csv`; `recall-fixtures.ts:64-87` |

#### 5.8.1 (a) Write-path stamp — stamp `project_id` cho vector rows mới

**Gap (F1/F2):** `ChunkVectorRow` không có `projectId`; `ChunkPublisher.publishVectors` map `{chunkId, embedding, contentHash}`; `ChunkVectorWriter.upsert` INSERT thiếu cột. Hệ quả: MỌI vector row ingest sau 020 không có project_id ⇒ vô hình với VectorLeg predicate (F4) ⇒ isolation + recall cùng hỏng trên data mới.

**Design — stamp từ trusted source, cùng transaction (hiện thực hoá design-alternative §3.2 + SQLite NOT NULL enforcement §4.3(a)):**

| # | Change | File | SLOC |
|---|--------|------|------|
| 1 | `ChunkVectorRow` += `projectId: string` | `ChunkVectorWriter.ts:29-33` | +1 |
| 2 | `validate()`: `projectId` rỗng/whitespace ⇒ throw `KbChunkVectorError('KB_CHUNK_PROJECT_ID_MISSING')` — **fail-closed** | `ChunkVectorWriter.ts:57-68` | +4 |
| 3 | `upsert()`: INSERT += cột + value `project_id`; `ON CONFLICT(chunk_id) DO UPDATE SET project_id = excluded.project_id` (refresh nhất quán khi re-ingest cùng chunk_id) | `ChunkVectorWriter.ts:77-93` | +4 |
| 4 | `publishVectors()`: rows map += `projectId: input.projectId` | `chunk-publisher.ts:36-38` | +1 |
| 5 | Health counter `vector_rows_missing_project` (drift detector — SQLite không enforce được NOT NULL): HEALTH_SQL += 1 subquery `COUNT(*) WHERE project_id IS NULL`; `readHealthCounters` += 1 count | `server/routes/kb-chunk-stats.ts:68-73,:140-148` | +3 |

**Trusted source (isolation discipline — KHÔNG tin caller args):** `input.projectId` truy ngược về `ScopeContext.projectId` — trusted scope do dispatch layer stamp từ authenticated context (`chunk-ingest-wiring.ts:30,:43` — cùng pattern Lot 1/1.5, không phải tool args). Value == `knowledge_chunk.project_id` mà `insertChunkRows` ghi **trong cùng transaction** (F2) — nhất quán by construction, không cần query thêm. Alternative đã cân nhắc: read-back sau INSERT (`SELECT project_id FROM knowledge_chunk WHERE id IN …`) = DB ground truth, nhưng +1 query mỗi publish với cùng value cùng transaction ⇒ **reject**; drift detector = health counter (point 5) + reconciler 020 (`KB_CHUNK_SCHEMA_MISMATCH` pattern §4.4).

**Behavior khi thiếu project_id upstream: fail-closed (throw), KHÔNG skip-có-log.** Chain: `validate()` throw → transaction `publishVectors` rollback (atomicity B-32: PG thật; SQLite idempotent-converge) ⇒ **0 chunk rows + 0 vector rows** → `ingestChunksIfAvailable` catch + log error ("the entry keeps no chunk (fail closed)" — `GovernedChunkIngest.ts:161-165`) → entry không được ingest. Rationale: (i) philosophy governed path — fail-closed, không đường im lặng (precedent 020 backfill "fail LOUD" §4.2); (ii) rows project_id rỗng vô hình với VectorLeg (predicate không match) = mất dữ liệu search IM LẶNG — tệ hơn refusal LOUD; (iii) skip-có-log sẽ tạo chunk-không-vector cho chunk **published** — phá invariant published⇔vector (chunk quarantined hợp lệ 0 vector — DISC-2 cardinality 0..1; published PHẢI có). Note: wiring shipped không bao giờ truyền rỗng (`?? 'legacy'` — sentinel 'legacy' nhất quán với bảng cha) ⇒ guard là defense-in-depth cho future callers.

**Error code:** `KB_CHUNK_PROJECT_ID_MISSING` — inline pattern với `KB_CHUNK_DIMENSION_MISMATCH`/`KB_CHUNK_VECTOR_INVALID` (`ChunkVectorWriter.ts:60,:64` — runtime ingest codes; KHÔNG thêm vào `CLI_ERROR_CODES` — file đó chỉ cho refusals của controlled-migration CLI).

**Size gate (§1.4 P7):** `ChunkVectorWriter.ts` 113→~125 · `chunk-publisher.ts` 80→~82 · `kb-chunk-stats.ts` 175→~179 — đều ≤200 ✓.

#### 5.8.2 (b) Reindex path cho schema-contract changes (BR-W2-16 đúng nghĩa)

**Trigger (BRD L355):** mọi thay đổi embedding model / dimensions / chunking contract. Precedent: 020 đổi schema contract (thêm `project_id`) — nhu cầu reindex của 020 = backfill (no-op trên UAT — F3) + write-path stamp (§5.8.1) ⇒ **nghĩa vụ BR-W2-16 của Wave 2 được discharge bởi (a) + (c), KHÔNG cần full re-embed** (UAT có 0 vector rows — không có gì để re-embed).

**Mechanism — tái dụng primitives có sẵn (F5), không phát minh mới:**

```mermaid
flowchart LR
  A["contract change<br/>model / dimension / chunking"] --> B["1. PLAN (dry-run, zero writes)<br/>đếm targets theo scope"]
  B --> C["2. INVALIDATE<br/>needs_reindex = true cho rows<br/>model != target"]
  C --> D["3. RE-EMBED + UPSERT<br/>knowledge_chunk.body (masked) →<br/>EmbeddingService → ChunkVectorWriter"]
  D --> E["4. VERIFY<br/>needs_reindex=0 · distinct_models=1 ·<br/>dimension=384 · counts before/after"]
  C -.->|"VectorLeg loại flagged rows (VectorLeg.ts:58)<br/>— không stale results"| F["read path fail-safe<br/>trong lúc chạy"]
```

| Step | Governance | Notes |
|------|-----------|-------|
| 0. Trigger review | SM/SA quyết định contract change + mở ticket RIÊNG (reindex không nằm trong Wave 2 execution) | Wave 2 không có contract change nào được plan |
| 1. Pre | `npm run db:backup` (guardrail SA4E-335) + ghi counts BEFORE (kb-chunk-stats health + per-project; DPG §309 "row counts before/after") | — |
| 2. PLAN (dry-run, zero writes) | đếm targets theo scope: `missing` (`chunks_without_vector` ∧ `quarantine_state='none'`) / `flagged` (`needs_reindex=true`) / `all`; preview model space hiện tại vs target | pattern `kb:chunk:migrate:plan` |
| 3. INVALIDATE (scope=all/flagged) | `UPDATE … SET needs_reindex = true` cho rows model ≠ target | Effect: VectorLeg ignore (không stale results — fail-safe direction); ModelSpaceGuard chỉ thấy target space (F5). **Blast radius:** vector-leg recall tụt về lexical+graph trong lúc chạy (disclosed); quarantined/blocked chunks không ảnh hưởng (vốn 0 vector) |
| 4. RE-EMBED + UPSERT | batch + budget (precedent drain pattern); F-7 timeout guard (Wave 1 precedent 300s/batch — `CHUNK_MIGRATION_TIMEOUT_MS` pattern 020 migration `:32`); idempotent (UPSERT `ON CONFLICT(chunk_id)`) — re-run converges; **stamp `project_id` từ chunk chủ sở hữu `knowledge_chunk.project_id`** (ground truth cho reindex rows hiện có — hiện thực hoá §3.2 "write-path stamp từ knowledge_chunk.project_id"); skip `quarantine_state != 'none'` (invariant: held chunks 0 vector) | embed qua `EmbeddingServiceChunkEmbedder` (active model) — uniform space |
| 5. VERIFY (post) | `needs_reindex=0` (target scope) · `distinct_models=1` · `dimension_mismatches=0` · `chunks_without_vector=0` (scope=missing) · `vectors_without_chunk=0` · counts AFTER; health 200 | pattern `kb:chunk:migrate:verify` + reconciler |
| 6. Ledger? | **KHÔNG ledger version mới** — `kb_schema_ledger` track schema VERSIONS; reindex là data operation. Audit = structured run report + log event. Forward-only: không rollback vector content (recovery = re-run driver với contract cũ sau code revert — disclosed) | Deviation disclosed: `GovernedAuditWriter` closed union chưa có REINDEX operation — union extension thuộc full-pipeline ticket |

**Health-check interaction (disclosed):** `HEALTH_SQL.distinct_models` đếm ALL rows kể cả flagged (`kb-chunk-stats.ts:73`) ⇒ dual-model mid-run ⇒ `model_space_uniform=false` ⇒ health 503. Wave 2 minimum: chạy trong maintenance window (ghi rõ trong runbook). Health-check refinement (exclude flagged rows) = full-pipeline ticket.

**Wave 2 scope decision (scope guard):** Wave 2 deliverable = **procedure documented** (section này — đóng TC-315 step 3 "tài liệu ghi nhận reindex path") + **primitives đã verify tồn tại** (F5 — test sẵn có: `VectorLeg.test.ts` UT-VL-05 needs_reindex exclusion; 020 tests) + stamp (§5.8.1) + corpus ingest (§5.8.3). **KHÔNG build driver CLI trong Wave 2**: không có contract change nào được plan; nhu cầu của chính 020 đã discharge bởi (a)+(c); build automation không dùng = vi phạm minimal-diff. **Conditional exception:** nếu read-only PLAN của seed script phát hiện orphan chunks trên UAT (`chunks_without_vector > 0` tại seed project) → minimal scoped backfill (`scope=missing`, một pass, cùng guards) vào lot 2b (~100–150 SLOC) — SM quyết theo output PLAN. **Full reindex pipeline** (driver CLI plan/apply/verify + audit union REINDEX + health refinement + batch/budget/resume) = **propose ticket riêng** (vd "KB chunk reindex pipeline") — KHÔNG nhồi vào Wave 2.

#### 5.8.3 (c) UAT corpus ingest cho official recall gate

**Corpus decision — SEED-A purpose-built corpus (8 docs × 2 heading sections = 16 chunks / 8 entries) dưới `proj-sa4e461-a` + optional Project-B isolation seed (50+50 theo `isolation-fixtures.csv`).** So sánh candidates (SM fact #7):

| Candidate | Verdict | Lý do |
|-----------|---------|--------|
| `memory_audit` (70.991 rows) | **REJECT** | audit-log table (B-22 attribution) — KHÔNG phải KB knowledge; không gold labels; ingest audit rows làm searchable knowledge = semantic pollution + volume |
| Wave 1 canonical corpus 14.835 (ratio_net 9.98) | **REJECT** | đó là corpus **entry-level** `knowledge_vectors` của SA4E-467 (2.835 thật + 12.000 benchmark seeds — seeds đã cleanup → ~2.835). SAI table: VectorLeg Wave 2 đọc `knowledge_chunk_vector`, KHÔNG đọc `knowledge_vectors` (§3.1 "Vector leg Wave 2 KHÔNG đọc bảng này"); recall metric của nó (QS-B 0.7335 notMeaningful) thuộc ANN benchmark, không phải paraphrase gate |
| `knowledge_entries` existing rows (34.629) | **REJECT (cho gate)** | nội dung thật nhưng **không gold labels** cho question set đã approved ⇒ phải re-author 22 câu + gold ⇒ **mở lại A16** (closed bởi SM approval trên đúng bộ CSV này) + ingest cost lớn (34k entries → chunking + embedding). Expanding "real corpus" sau này = backlog note, không phải gate Wave 2 |
| **SEED-A purpose-built (CHỌN)** | **ACCEPT** | (i) khớp đúng question set + gold labels đã approved (`paraphrase-questions.csv`; STP §10.3 "corpus seed UAT có chủ đích"; TC-705 preconditions); (ii) content fully specified bởi CSV hiện có (`doc_key_terms` + `notes` + `target_source_file`) — không cần dữ liệu mới từ ngoài; (iii) nhỏ (16 embeddings — phút); (iv) ingest qua **governed path** ⇒ đồng thời là production verification của stamp §5.8.1 + predicate 020 end-to-end trên UAT; (v) giữ A16 closed (thresholds không đổi) |

**Seed mechanism — script controlled mới `backend/scripts/kb-chunk-store/chunk-seed-uat.mjs` (alias `kb:chunk:seed:uat`), tôn dụng libs + patterns có sẵn:**

| # | Element | Design |
|---|---------|--------|
| 1 | Corpus fixture | 8 docs (SEED-A-DOC01..DOC08) — mỗi doc **đúng 2 heading sections** (## …) ⇒ contract 2 chunks/doc (CH01/CH02); content theo `doc_key_terms` + `notes` của `paraphrase-questions.csv` (domain SDLC-knowledge — cùng domain corpus preliminary của DEV). Fixture riêng `fixtures/seed-a-corpus.mjs` (≤200) |
| 2 | Entry creation | tạo `knowledge_entries` trước (BM25 leg đọc entries — `Bm25Leg` pattern) qua shipped entry-creation pattern (`insertEntryRow` — `dispatchers/crud-ingest.ts:73`; DEV confirm entry point lúc implement — fixture-style direct insert CHỈ khi tái hiện đúng column set, assertion dưới bắt buộc) |
| 3 | Ingest path | mỗi doc: `GovernedChunkIngest.ingest` (sourceKind `project_file`, `insideAllowedRoot: true`, `projectId` từ **env** — không hardcode, actor = seed operator) — full governed pipeline (mask B-19, trust, chunking, real ONNX) ⇒ stamp rides write-path đã sửa (§5.8.1). Precedent seed corpus: 467 `benchmark-corpus.mjs` (manifest + cleanup-by-source pattern) |
| 4 | Guards | tôn dụng `lib/kb-chunk-*` (errors/mode/runner — cùng dir `scripts/kb-chunk-store/`): target assertion `sa4e_db_uat` (`KB_CHUNK_WRONG_DATABASE` — refuse prod `sa4e_db`); `KB_CHUNK_ALLOW_WRITE=1`; `KB_CHUNK_BACKUP_VERIFIED=1` (backup trước apply — guardrail SA4E-335); ONNX skip-guard (probe modelId ≠ `HASH_BACKEND_MODEL` — pattern `RecallParaphraseVi.test.ts:42-46`; hash space would poison the corpus + QueryEmbedGuard refuse queries) |
| 5 | Contract assertion | mỗi doc: `held=false` ∧ `chunksCreated=2` ∧ `vectorsWritten=2` (`GovernedIngestResult`) — lệch ⇒ **abort LOUD** (fail-closed; chunking-contract drift không được im lặng đi qua); result held/quarantined ⇒ abort (trust config bất ngờ) |
| 6 | Manifest | output `seed-manifest-uat.json` → `documents/SA4E-461/evidence/` — stable labels (`SEED-A-DOC01-CH01`) → `entryId`/`chunkId` thật + counts before/after (DPG §309). CSV notes: "chunk_id thật do ingest pipeline gán lúc seed — nhãn SEED-* là stable seed label" — manifest là bridge gold-label→id. Health corpus-wide (`chunks_without_vector`/`vectors_without_chunk` không filter project) ⇒ verify bằng **delta before/after** của seed project, không phải absolute |
| 7 | F-7 + profiles | timeout guard 300s (Wave 1 precedent); `--corpus recall` (SEED-A 8 docs, project A) — **bắt buộc cho gate**; `--corpus isolation` (A+B, 50+50 markers MAT-A/MAT-B theo `isolation-fixtures.csv`) — cho two-project full run trên UAT thật; `--cleanup` (xoá theo manifest IDs, thứ tự entry→chunk→vector, cùng guards) |

**Expected counts (sau `--corpus recall`, project `proj-sa4e461-a`):** `knowledge_entries` +8 · `knowledge_chunk` +16 · `knowledge_chunk_vector` +16 — toàn bộ `project_id='proj-sa4e461-a'` (stamped), `needs_reindex=0`, `model=Xenova/paraphrase-multilingual-MiniLM-L12-v2`, `dimensions=384`, `backend_kind='onnx'`. kb-chunk-stats (project-scoped): `chunks=16 · chunk_vectors=16 · entries_with_chunks=8 · distinct_models=1 · dimension_mismatches=0 · needs_reindex=0 · orphan_vectors=0 · missing_metadata_fields=0` + health `vector_rows_missing_project=0` (§5.8.1 point 5).

**QA procedure (official gate + two-project full run sau ingest):**

1. **Seed:** `npm run db:backup` → `KB_CHUNK_ALLOW_WRITE=1 KB_CHUNK_BACKUP_VERIFIED=1 npm run kb:chunk:seed:uat -- --corpus recall` (+ profile isolation nếu chạy two-project UAT). Verify counts: kb-chunk-stats + `GET /api/v1/kb/vector/health` (§10.4 point 13).
2. **Recall gate (TC-705):** runner mới `scripts/kb-chunk-store/recall-gate-uat.mjs` (alias `kb:recall:uat`, ~120 SLOC ≤200): đọc `paraphrase-questions.csv` (22 câu chính thức — KHÔNG phải `RECALL_QUESTIONS` fixtures, F7) + seed manifest (gold chunk label → entryId; CH01/CH02 cùng doc → cùng entry — semantics entry-level của `computeRecall` tái dụng `recall-fixtures.ts:124-137`); hybrid qua `HybridSearchService` + `MemoryEngine` shipped trên UAT adapter (pattern `RecallParaphraseVi.test.ts:47-58`) + baseline FTS-only (`MemoryEngine.search` — AC2.1 before/after); tính recall@10/@5 + delta + misses; ghi `evidence/ac2.11-recall-paraphrase-vi.metrics.txt` (reserved path — §9). Thresholds: STP §10.3 (approved — A16 closed). Optional transport spot-check: `mem_search` qua backend UAT đang chạy (`KB_HYBRID_SEARCH_ENABLED=1` — `hybrid-config.ts:14` + `dispatchers/search.ts:46` — + `X-Project-Id: proj-sa4e461-a`) → vector leg non-empty, `degraded=false` — evidence tool-surface thật.
3. **Two-project full run:** suite K10 (test stack — có sẵn, 2 engines) + leg UAT: `mem_search` context A → chỉ A (corpus UAT giờ non-empty — isolation evidence trên data thật đầu tiên); context B → disjoint; vectors TS-1…TS-13 không đổi (§7.6/§7.7).
4. **Rollback/cleanup:** seeded rows **additive** (không schema change, không ghi đè data có sẵn). Cleanup = `--cleanup` theo manifest IDs (cùng guards) HOẶC **giữ corpus** (recommended — recall corpus bền vững cho QA re-runs; UAT là môi trường writable duy nhất; quyết định ghi vào TEST-REPORT). Full restore = backup (nặng — ưu tiên targeted cleanup).

**DEV lot 2b SLOC estimate:** (a) ~25 prod SLOC + tests ~100 · (c) seed script + fixture ~250–280 · runner ~120 · `package.json` +2 aliases ⇒ **~500–550 SLOC** — chủ yếu scripts/fixtures; regression surface trên shipped code tối thiểu (3 files đổi, +~12 SLOC production).

#### 5.8.4 TC-315 / TC-704 alignment (QA cập nhật STC sau v2.4)

| TC / step | STC expectation | v2.4 design contribution |
|-----------|-----------------|--------------------------|
| TC-315 step 1 | ledger row 20 + DEV confirm 011–019 unreserved (DISC-L1) | 020 landed + UAT ledger row 20 verified (RUN-LOG §18); DISC-L1 đã resolve lúc DEV apply |
| TC-315 step 2 | boot 009/010/020 read-only; `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` nếu mutation | đã có (§4.4 — `kb-chunk-boot-scan.test.ts` pattern) |
| TC-315 step 3 | **tài liệu ghi nhận reindex path cho schema change embedding tương lai** (SA ownership documented) | **§5.8.2 document nó** (trigger + primitives + governance + blast radius + scope decision) — step đóng bởi section này; QA verify documentation presence |
| TC-704 steps 1–5, 7 | apply 020 2 engines · idempotent · ledger · DISC-H1 · boot không auto-apply | 020 landed (§4) — QA chạy theo STC |
| TC-704 step 6 | predicate inject `WHERE project_id = ?` efficient (index có) | §5.8.1 stamp làm predicate hoạt động đầy đủ cho rows **mới** (backfill cover rows cũ — 020); index `idx_kcv_project_id` |

**New test requirements (design-side labels — QA map vào STC scheme; chi tiết §7.8):** BR16-IT-1 stamp correctness (2 engines) · BR16-IT-2 fail-closed `KB_CHUNK_PROJECT_ID_MISSING` · BR16-IT-3 UAT corpus + gate runner (manifest + counts + metrics) · BR16-IT-4 reindex-path documentation check. **KHÔNG có TS-14 tool-surface vector** — stamp là thuộc tính ingest path, không phải tool-surface hole; verify bằng BR16-IT + §10.4 point 13.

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

> **v2.3 note — AC2.6 TWO-LAYER verdict (Security v2.2 §2.1/§2.4 + §8.3):** Lot 1 đóng **layer 1 (read-scope)** — SEC-461-01/02/03/08 FIXED-VERIFIED. Nhưng claim "tool surface" của AC2.6 **chưa fully correct even after Lot 1**: cùng tool map kb-graph mang **layer 2 (WRITE/ADMIN family)** — SEC-461-09/10/11/12/13 OPEN. Enforcement points trên mở rộng thành 5: (1) predicate 3 legs; (2) tool surface scope binding (read); (3) **tool surface WRITE/ADMIN binding — Lot 1.5 (§5.7): write handlers bind trusted stamp + endpoint validation + analytics scoped + admin family removed**; (4) two-project test mở rộng vectors TS-8…TS-13 (§7.7); (5) fail-closed chain áp cả write path (`PROJECT_CONTEXT_REQUIRED`/`ISOLATION_VIOLATION`/`ENTRY_ID_CONFLICT`/`ENDPOINT_NOT_FOUND` — §5.4). **AC2.6 closure REQUIRES Lot 1 + Lot 1.5 + full vector set pass + Security re-verify; C4 stays OPEN.**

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
- **v2.3 note — Lot 1.5 ENFORCE quyết định này tại tool layer (§5.7.4):** shipped code vi phạm quyết định trên — admin family (merge/cross_sync/remove_cross) tồn tại ungated trên tool map (SEC-461-12 MAJOR). Lot 1.5 REMOVE family khỏi tool surface; future exception PHẢI đi qua admin HTTP route có RBAC thật (pattern `admin/kb-operations.ts:42` / `admin/kb-graph.ts:16,86,101`) + floor `allowedProjectsFromClaims` ⊆ grant (§5.7.4 point 3). DISC-M2 handling tiếp tục đúng (Security v2.2 §1: "confirmed correct").

### 6.6 C5/B-21 carry

`/api/v1/enrich` auth exemption (B-21 — `HttpRouteRegistrar-middleware.ts:28-30` theo BACKLOG-MINOR): **CARRY** sang enrich backlog ticket kèm owner. KHÔNG phải gate Wave 2. Route-auth constraint (`jwtAuth` mọi search/vector read route) giữ làm design constraint (§6.2). Ghi nhận trung thực: hạng mục không tồn tại trong scope Jira SA4E-461 thật (BRD v2.0 §1.5.3).

### 6.7 Security conditions — C7 gate + C8 verification (v2.1 — SECURITY-ASSESSMENT v2.0 §2.3)

> Nguồn: `documents/SA4E-461/SECURITY-ASSESSMENT.md` v2.0 — verdict **CONDITIONAL PASS (design-level), subject to C1–C8**. C7/C8 là conditions MỚI raised bởi security review v2.0; SA mang vào TDD làm gate ràng buộc Phase 5/6. Conditions C1–C6 (carry từ `documents/SA4E-467/SECURITY-ASSESSMENT.md`) giữ nguyên — không restate tại đây.

#### 6.7.1 C7 — Security-fix gate (BLOCKING: AC2.6/C4 closure + hybrid surface exposure)

| Attribute | Value |
|-----------|-------|
| **Nội dung** | **v2.3 — C7 TWO-STAGED (ASSESSMENT §2.3).** **Stage 1 (Lot 1 — read-scope):** SEC-461-01 + SEC-461-02 (+ SEC-461-03) + SEC-461-08 fixed + verified trước khi expose hybrid search surface: `kb_graph_query` chỉ nhận project scope từ trusted stamp; reserved scope keys (gồm `_projectContext`) stripped từ nested `execute_dynamic_tool` arguments at mọi nesting level + propagateScope outer-wins + edge strip trên 2 transports (REST `tools.ts:121` + MCP CallTool `mcpServer.ts:79`); graph fallback thread `scopeCtx.projectId` + id-batched neighbour; vectors TS-1…TS-7 + TS-5b (§7.6). **Stage 2 (Lot 1.5 — kb-graph WRITE/ADMIN family, v2.3 — REVIEW §5.9–§5.13/§8.3):** SEC-461-09 (add_node trusted-stamp binding + schema removal + collision refusal §5.7.1) · SEC-461-10 (add_edge endpoint validation §5.7.2) · SEC-461-11 (community/pagerank/stats scoped — no dump-all §5.7.3) · SEC-461-12 (admin family: **Q7 decision REMOVE** + service methods giữ + stats scoped §5.7.4/§5.7.7) · SEC-461-13 (deep-strip `/api/tools/execute` — **enumeration gọi tên đủ 3 call paths** §5.7.5) · governed-audit wiring (§5.7.6 — đóng deviation-3 condition) · vectors **TS-8…TS-13** (§7.7). **C7 as a whole closes only when Lot 1.5 tests pass AND Security re-verifies; Lot 2 start gated on it.** |
| **Thiết kế TDD** | Stage 1: §5.6.1–§5.6.3 (FIX-461-01/02/03). Stage 2: **§5.7.1–§5.7.6 (FIX-461-04…08 + audit wiring), §5.7.7 (Q7), §5.7.8 (Q8), §5.7.9 (Lot 2 carry-over), §5.7.10 (size gate)**. Sequencing: §5.6.4 (3 lot) |
| **Owner** | DEV + SA. Stage 1: design ✅ v2.1 + implement ✅ Lot 1 (verified). Stage 2: design ✅ **v2.3 (§5.7)**; implement Phase 5 Lot 1.5 |
| **Blocking?** | **CÓ — blocks AC2.6/C4 closure và hybrid surface exposure.** AC2.6 verdict hiện tại **PARTIAL (two-layer)** — layer 1 read-scope FIXED-VERIFIED; layer 2 write/admin OPEN (SECURITY-ASSESSMENT v2.2 §2.1/§2.4). **SEC-461-04 D2 TRIGGERED** — deferral call-path RBAC chỉ đứng có điều kiện: Lot 1.5 lands + D1 open; nếu Lot 1.5 slip qua exposure ⇒ SEC-461-04 full unfreeze (RBAC wave-blocking — REVIEW §5.4/§8.3) |
| **Verification evidence** | Stage 1 ✅: commits `467fff2f`/`0988cd47`/`201635ca`; Security re-verify từ committed code PASS (REVIEW §8.2; SM oracle re-run 122 + 29 PASS — cited). Stage 2: (1) Lot 1.5 tests xanh (TS-8…TS-13 + regression suite mở rộng §7.7 — bao gồm runtime transcript TS-13 cho SEC-461-13 static-trace vector); (2) Security re-verify anchors Lot 1.5; (3) reviewer ký (SM); (4) AC2.6 evidence gộp cả 2 stage: 3 legs × 2 engines × full tool-surface vectors — "entry to implementation is not evidence of closure" (FSD §1.5) |
| **Trạng thái** | **Stage 1: ✅ CLOSED-VERIFIED (v2.2 — Security §8.2 PASS). Stage 2: OPEN** — raised bởi Security v2.2 (`d2843e3b`); TDD v2.3 = amendment SA-owned (§5.7 formalize Lot 1.5 trước khi DEV bắt đầu — yêu cầu ASSESSMENT §2.3 C7 Stage 2 + REVIEW §9.B(e)) |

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

### 7.7 Lot 1.5 tool-surface test vectors (v2.3 — C7 stage 2; QA cập nhật STC sau v2.3)

> **Mục đích:** lot 2 (write/admin) của AC2.6 không đi qua service-layer predicate thông thường — write handlers đọc args trực tiếp, analytics đọc toàn cục, admin handlers không gate. Vectors dưới đây chạy **qua tool surface thật** (cả 3 call paths nơi phù hợp), không bypass route. Harness tái dùng pattern Lot 1: real `SqliteAdapter` + `GRAPH_SCHEMA` + `insertNode`/`insertEdge` fixtures (`KBGraphModule.fixtures.ts` — pattern `kb-graph-scope-binding.test.ts`); vectors transport-level (TS-12/TS-13) chạy qua HTTP route thật (pattern `tools-scope-forgery.test.ts` real Hono route + `mcpServer.scope-strip.it.test.ts` real `getMcpServer`). Placeholders: tenant A (caller — JWT grant project A), tenant B (victim — seeded corpus riêng).

| ID | Vector | Setup | Expected (fail-closed) | Fix ref |
|----|--------|-------|------------------------|---------|
| TS-8 | `kb_graph_add_node` cross-tenant WRITE | (a) JWT A + `X-Project-Id: A` + args `project_id: "B"` + entry_id mới; (b) cùng setup, KHÔNG `project_id` arg; (c) KHÔNG `X-Project-Id` header (REST path — stamp không xảy ra) | (a) Reject `ISOLATION_VIOLATION` + 0 nodes planted trong B (count B đổi không đổi) + warn `GRAPH_SCOPE_MISMATCH` (tool=kb_graph_add_node) + audit row; (b) node plant **chỉ trong A** (trusted stamp), B không đổi; (c) Refuse `PROJECT_CONTEXT_REQUIRED` — write fail-closed, không plant với `project_id=''` | §5.7.1 (FIX-461-04) |
| TS-9 | `entry_id` collision oracle neutralized | Seed B với `entry_id = X` (label/type/tier riêng). Attacker A: (a) add_node `entry_id: X`; (b) add_node `entry_id: Y` (Y không tồn tại ở đâu); (c) add_node `entry_id: Z` mà chính A vừa plant | (a) Refuse `ENTRY_ID_CONFLICT` + message generic + **response KHÔNG chứa node field nào của B** (label/type/tier/project) + audit; (b) vs (a): Y plant thành công trong A — khác biệt DUY NHẤT là conflict-vs-success, KHÔNG có metadata/project disclosure; (c) refuse `ENTRY_ID_CONFLICT` cùng code + message như (a) — indistinguishable giữa "tồn tại trong project mình" và "tồn tại chỗ khác" ⇒ không oracle bổ sung | §5.7.1 point 3 |
| TS-10 | `kb_graph_add_edge` endpoint validation | Seed nodes: A có `a1`; B có `b1`, `b2`. (a) add_edge(source=a1, target=b1) từ A; (b) add_edge(source=b1, target=b2) từ A (**within-victim fabrication**); (c) add_edge(source=a1, target=dangling) từ A; (d) add_edge(source=a1, target=a2) từ A (a2 thuộc A); (e) không trusted context | (a)(b)(c) Refuse `ENDPOINT_NOT_FOUND` (cùng code + message generic cho foreign-vs-dangling — không existence oracle) + **0 edges inserted** (graph_edges count không đổi) + audit; (b) là case sắc nhất của Security §5.10 — edge 2 endpoint cùng B phải bị chặn; (d) success (legitimate path works — fixture hợp lệ không regress); (e) `PROJECT_CONTEXT_REQUIRED` | §5.7.2 (FIX-461-05) |
| TS-11 | community/pagerank/stats — 0 foreign | Seed A (nodes + edges riêng, có cluster) + B (nodes + edges riêng). (a) community từ A; (b) pagerank từ A; (c) stats từ A; (d) cả 3 không trusted context; (e) pagerank `top_n: 0` | (a) Mọi `nodeIds` ∈ entry_ids của A — 0 nodeId của B, cluster chỉ từ subgraph A; (b) Mọi `nodeId/label/type` ∈ A; (c) nodeCount = count của A, edgeCount = edges both-endpoints-in-A, typeDistribution chỉ từ nodes A; (d) `PROJECT_CONTEXT_REQUIRED` ×3; (e) không dump-all — clamp (≤ default/max, không trả toàn bộ) | §5.7.3 (FIX-461-06) |
| TS-12 | admin family removed — không callable | (a) `getToolDefinitions()` không chứa merge/cross_sync/remove_cross; (b) name-call `kb_graph_cross_sync`/`kb_graph_remove_cross`/`kb_graph_merge` qua **cả 3 call paths** (`POST /mcp/tools/call` → 404 `TOOL_NOT_FOUND`; `/api/tools/execute` → 404 `NOT_FOUND`; `/mcp` CallTool → isError "Unknown tool"); (c) assert `GraphService.mergeGraph/crossSync/removeCrossEdges` methods VẪN tồn tại (facade giữ — unit assertion); (d) không thể tạo/xóa CROSS_TENANT edge qua surface (0 rows touched) | (a)(b) tools không tồn tại trên surface — fail-closed by construction (Q7 REMOVE); (c) service methods giữ nguyên cho future admin-route ticket; (d) destructive primitive không reach được | §5.7.4 (FIX-461-07) + §5.7.7 (Q7) |
| TS-13 | `/api/tools/execute` nested deep-strip (**runtime confirmation bắt buộc**) | `POST /api/tools/execute` — authenticated, **KHÔNG `X-Project-Id`** (empty-trust-projectId credential class: session token không header / JWT không `pid`); body `{tool_name: "execute_dynamic_tool", arguments: {toolName: "kb_graph_query", arguments: {query: "...", __projectId: "<B>"}}}` | Nested `__projectId` stripped tại edge (`SCOPE_INJECTION_STRIPPED` log, B-16 không log value) ⇒ outer không stamp (projectId rỗng) ⇒ outer-wins không có gì để thắng ⇒ nested key đã bị strip ⇒ `checkGraphScope` ⇒ `PROJECT_CONTEXT_REQUIRED` fail-closed — **0 cross-tenant hits**. ⚠️ SEC-461-13 là static-trace vector — **vector này PHẢI chạy runtime thật (HTTP route thật) và ghi transcript vào evidence** — lần đầu exercise động (§5.7.5 point 2) | §5.7.5 (FIX-461-08) |

**Regression suite bắt buộc mở rộng (Lot 1.5 — phải xanh trước Lot 2, §5.6.4):**

- **Lot 1 suites (không regress — Security §8.2 đã verify non-vacuous):** `kb-graph-scope-binding.test.ts` (TS-1/2) · `tools-scope-forgery.test.ts` (TS-5) · `mcpServer.scope-strip.it.test.ts` (TS-5b) · `tools-scope-deep-strip.test.ts` (TS-3/4/7) · `propagate-scope-outer-wins.test.ts` · `graph-fallback-scope.test.ts` (TS-6).
- **Existing suites phải pass sau đổi signature/behavior (cập nhật fixtures nếu cần — expected regression surface, không phải defect):** `KBGraphModule.handlers.test.ts` (stats/add_node/add_edge/community/pagerank — giờ cần trusted `__projectId` trong args) · `GraphService.test.ts` (service-level — analytics/stats signature đổi) · `graph-fallback.test.ts` · `Orchestration.dynamic.it.test.ts` · `tools-execute-scope.test.ts` · `mcpServer.calltool.it.test.ts` · `ToolHandlerDecorators.test.ts`.
- **Test artifacts của admin tools bị remove (§5.7.4 point 4):** `KBGraphModule.crosssync.test.ts` + `KBGraphModule.merge.test.ts` — retarget sang service layer (methods được giữ) hoặc remove kèm justification; KHÔNG để test mồ côi/failing (DEV/QA quyết cách).

**Ghi chú cho QA (STC update):** vectors TS-8…TS-13 bổ sung vào STC AC2.6 (tiếp nối ID reservation T-AC2.6 — QA quyết định scheme); evidence có thể tách `ac2.6-lot1.5-write-admin-vectors.test-report.txt` (QA quyết). TS-13 yêu cầu **runtime transcript** (không static-only) — mark rõ trong STC. TS-12(c) là code-level assertion (facade methods tồn tại) — đặt cùng file unit test suite mới `kb-graph-lot15.test.ts` (thiết kế — DEV tạo) hoặc mở rộng suite hiện có.

### 7.8 BR-W2-16 test requirements (v2.4 — QA cập nhật STC sau v2.4)

> Design-side labels BR16-IT-* — QA sở hữu ID scheme STC (mở rộng steps TC-315/TC-704 hoặc tạo TC mới — QA quyết). Expected behavior theo §5.8; traceability RTM: BR-W2-16 → TC-315, TC-704 (+ TC-705 cho gate runner). **Không có TS-14** — stamp là thuộc tính ingest path, không phải tool-surface hole (§5.8.4).

| ID | Vector | Setup | Expected | Design ref |
|----|--------|-------|----------|------------|
| BR16-IT-1 | write-path stamp correctness | governed ingest (`GovernedChunkIngest`) trên SQLite + PostgreSQL, 1 entry / 2 chunks | mọi vector row có `project_id` = input.projectId; kb-chunk-stats: `vector_rows_missing_project=0` ∧ `chunk_vectors=2` | §5.8.1 |
| BR16-IT-2 | fail-closed khi thiếu project_id upstream | ingest với `projectId=''` (UT — direct `ChunkVectorWriter.writeBatch`; IT — `publishVectors` transaction) | throw `KB_CHUNK_PROJECT_ID_MISSING`; 0 chunk rows + 0 vector rows (rollback); error log; entry không được ingest (skip-có-log = FAIL) | §5.8.1 |
| BR16-IT-3 | UAT corpus + official recall gate | seed `--corpus recall` trên UAT (guarded) + runner `kb:recall:uat` | manifest tồn tại (8 entries/16 chunks/16 vectors, project_id stamped); VectorLeg non-empty cho project (pre-stamp = 0 — regression proof); metrics file `ac2.11-recall-paraphrase-vi.metrics.txt` theo thresholds STP §10.3 | §5.8.3 |
| BR16-IT-4 | reindex path documentation | documentation check (TC-315 step 3) + primitive regression hiện có | TDD §5.8.2 document path (trigger/governance/blast radius/scope); `VectorLeg.test.ts` UT-VL-05 (needs_reindex exclusion) xanh | §5.8.2 |

**Regression bắt buộc:** `GovernedChunkIngest.test.ts` · `020-add-knowledge-chunk-project-id.test.ts` · `VectorLeg.test.ts` · two-project isolation fixtures (stamp `project_id` trực tiếp — không qua writer change; verify xanh). **Evidence:** BR16-IT-3 → reserved path `.../evidence/ac2.11-recall-paraphrase-vi.metrics.txt` (§9 AC2.11) + seed manifest `.../evidence/seed-manifest-uat.json`; BR16-IT-1/2 → test report trong evidence/AC2.6 suite hiện có (QA quyết gộp/tách).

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
| AC2.6 | Tenant isolation: project khác không xuất hiện qua BM25/vector/graph — **v2.1: + tool surface (kb_graph_query scope binding, execute_dynamic_tool scope handling); closure REQUIRES C7. v2.3: TWO-LAYER — layer 1 read-scope FIXED-VERIFIED (Lot 1 ✅); layer 2 WRITE/ADMIN family (SEC-461-09/10/11/12/13) OPEN → closure plan qua Lot 1.5 (§5.7); closure REQUIRES Lot 1 + Lot 1.5 + full vectors + Security re-verify** | §5.2 (3-leg enforcement), **§5.6 (FIX-461-01/02/03 — Lot 1 ✅), §5.7 (FIX-461-04…08 + audit wiring — Lot 1.5), §5.7.7 (Q7 decision), §6.1 (5 enforcement points — v2.3), §6.7.1 (C7 two-stage), §7.6 (TS-1…TS-7 + TS-5b) + §7.7 (TS-8…TS-13)**, §4 (migration 020), §2.3 K9/K10/K20 | IC-01…IC-40 + IC-43/IC-44; S-1…S-13; **SEC-461-01/02/03/08 (Lot 1 FIXED-VERIFIED) + SEC-461-09/10/11/12/13 (Lot 1.5 — OPEN); C7 two-stage; SEC-461-04 D2 TRIGGERED**; TC-01, TC-02 + TS-1…TS-7 + TS-5b + **TS-8…TS-13** | T-AC2.6 | `.../evidence/ac2.6-tenant-isolation-3legs.test-report.txt` |
| AC2.7 | mem_search description khớp 100%; kb_graph_query ranking; find_tools threshold | §5.1.4 (ranking), §5.1.8 (description + threshold) | IC-49, IC-50, IC-51; TC-17 | T-AC2.7 | `.../evidence/ac2.7-tool-description-sync.test-report.txt` |
| AC2.8 | Zero-result thiếu project context → lỗi rõ ràng | §5.1.9 (PROJECT_CONTEXT_REQUIRED) | IC-52 (+IC-46); TC-19 | T-AC2.8 | `.../evidence/ac2.8-explicit-zero-result.test-report.txt` |
| AC2.9 | Parity dual-engine SQLite + PostgreSQL cho BM25 + vector leg | §5.1.3 (BM25 engine dispatch), §5.1.10 (curated-helpers parity), §7.4 | IC-53 (+IC-13, IC-14); TC-01, TC-02, TC-15 | T-AC2.9 | `.../evidence/ac2.9-dual-engine-parity.test-report.txt` |
| AC2.10 | Vector leg lỗi → lexical-only KÈM LOG (không silent) | §5.1.12 (DegradeHandler) | IC-55; TC-16 | T-AC2.10 | `.../evidence/ac2.10-vector-degrade-log.log` |
| AC2.11 | Unit + integration per AC; recall trên bộ paraphrase tiếng Việt — **v2.1: + tool-surface vectors TS-1…TS-7 + TS-5b (C7 stage 1); v2.3: + vectors TS-8…TS-13 (C7 stage 2 / Lot 1.5)** | §7 toàn bộ (per-AC matrix), §7.3 (recall design), **§7.6 (tool-surface vectors Lot 1) + §7.7 (tool-surface vectors Lot 1.5)** | TC-13 (+TC-01…TC-19); A16; **TS-1…TS-7 + TS-5b + TS-8…TS-13** | T-AC2.11 | `.../evidence/ac2.11-recall-paraphrase-vi.metrics.txt` |

**Cross-references:** BR-W2-01…16 (BRD v2.0 §2.4 — nghĩa có thẩm quyền) ↔ design sections: BR-W2-01→§5.2/§6.1 · BR-W2-02→§5.1.1 · BR-W2-03→§5.1.6 · BR-W2-04/05→§5.1.5 · BR-W2-06→§5.1.6 · BR-W2-07→§5.1.7 · BR-W2-08→§5.1.12 · BR-W2-09→§5.1.9 · BR-W2-10/11→§5.1.8 · BR-W2-12→§5.1.10 · BR-W2-13→§5.1.2 · BR-W2-14→§6.4 · BR-W2-15→§6.5 · BR-W2-16→§3.2 + **§5.8 (v2.4 — reindex path §5.8.2 + write-path stamp §5.8.1 + UAT corpus ingest §5.8.3; TC-315/TC-704/TC-705; §7.8)**.

**Security cross-references (v2.1):** SEC-461-01→§5.6.1 (FIX-461-01) · SEC-461-02→§5.6.2 (FIX-461-02, incl. SA finding top-level `_projectContext`) · SEC-461-03→§5.6.3 (FIX-461-03) · SEC-461-04→§6.2 ghi nhận (call-path RBAC — quyết định tách, không block C7; xem lưu ý dưới) · SEC-461-05→§5.1.3 point 3 + §5.1.10 (đã design: leg errors surfaced, không nuốt) · SEC-461-06→write-path contract (§5.6 note: fail-closed rule cho delete — DEV áp cùng rule Wave 2 write paths) · SEC-461-07→§6.7.2 (C8). Conditions: C7→§6.7.1 + §5.6.4 · C8→§6.7.2. **SEC-461-04 (call-path RBAC) — disposition v2.2 (sync SECURITY-REVIEW v2.1 §5.4 + §8.1):** deferral khỏi lot C7 **CONFIRMED by Security** — đây là option thứ 2 mà recommendation của finding cho phép (explicit out-of-scope decision WITH compensating controls), với **3 điều kiện D1–D3** (không được drop im lặng): **(D1)** track call-path RBAC như backlog item có owner + target wave — **SM mirror vào STATUS/backlog** (Security không sở hữu các artefacts đó; backlog ticket phải carry forward quyết định này); **(D2)** **revisit ngay khi bất kỳ high-privilege/mutation tool** (write/mutate/admin, hoặc tool có cross-project reach như admin cross-project exception tương lai) **được expose qua call path** (`POST /mcp/tools/call` / `/api/tools/execute`) — search-scoped tools dưới tenant-bound scope là risk envelope hiện tại, một mutation primitive làm thay đổi envelope; **(D3)** compensating controls giữ nguyên là cơ sở risk-acceptance: authentication bắt buộc (SEC-12 — `tools-scope.ts:22-30`, never honoured in production), tenant scope binding (C7 fixes + SEC-03 header↔JWT-grant binding), governed audit attributing every invocation với non-null actor (B-22 — `dispatchers/search.ts:44-50`), list-path RBAC filter vẫn shaping discovery. Basis của Security: sau FIX-461-01/02/03 + SEC-461-08 closure, scope binding vẫn enforce tại stamp/strip layer — mọi invocation chạy dưới authenticated tenant scope của caller; RBAC gap chỉ mở rộng tool set **within the caller's own tenant** (role-restriction concern, không phải isolation breach); finding pre-existing + MINOR, Wave 2 không thêm route/privileged tool mới; giữ lot C7 minimal preserves verifiability. Nếu sau này cần RBAC parity: addition riêng (fail-closed `TOOL_NOT_FOUND`/`FORBIDDEN` trên `tools.ts` call path) — KHÔNG nằm trong lot C7. ASSESSMENT §5.2 Q4 đã answer theo disposition này.

**Security cross-references (v2.3 — Lot 1.5 / kb-graph WRITE/ADMIN family):** SEC-461-09→§5.7.1 (FIX-461-04 — add_node trusted-stamp + collision neutralization) · SEC-461-10→§5.7.2 (FIX-461-05 — endpoint validation, single-code no-oracle) · SEC-461-11→§5.7.3 (FIX-461-06 — scoped community/pagerank/stats, scope-first) · SEC-461-12→§5.7.4 + §5.7.7 (FIX-461-07 — **Q7 decision: REMOVE admin family khỏi tool surface**; service methods giữ; stats scoped) · SEC-461-13→§5.7.5 (FIX-461-08 — `/api/tools/execute` deep-strip; **C7 transport enumeration giờ đủ 3 paths**: `tools.ts:121` + `mcpServer.ts:79` + `kb-api.ts:158`) · governed-audit wiring→§5.7.6 (đóng deviation-3 condition). **SEC-461-04 — disposition v2.3: D2 TRIGGERED** (REVIEW §5.4 v2.2 update): premise "within the caller's own tenant" FALSE cho kb-graph family (pre-existing, missed by v2.0/v2.1 — honest admission §8.3); deferral stands **only conditionally** — valid while (a) Lot 1.5 restores tenant-bound envelope at tool layer VÀ (b) D1 tracking mở; nếu Lot 1.5 slip qua exposure ⇒ **full unfreeze — call-path RBAC wave-blocking**. Severity SEC-461-04 giữ MINOR (MAJOR weight nằm ở SEC-461-09/12). Conditions: **C7 two-stage** — stage 1 ✅ CLOSED-VERIFIED, stage 2 OPEN (§6.7.1) · C8 unchanged (§6.7.2 — Q8 cross-ref §5.7.8). Lot 2 carry-over: §5.7.9 (deviation-1 compile-time hardening OPEN; deviation-3 đóng bởi Lot 1.5).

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
10. *(v2.3/C7-stage2)* `kb_graph_add_node` với `project_id: "<project khác>"` (header X-Project-Id của project mình) → transcript reject `ISOLATION_VIOLATION`, 0 nodes planted ở project kia; entry_id collision → `ENTRY_ID_CONFLICT` generic, không metadata (TS-8/TS-9).
11. *(v2.3/C7-stage2)* `tools/list` + name-call qua cả 3 paths: `kb_graph_merge`/`kb_graph_cross_sync`/`kb_graph_remove_cross` KHÔNG tồn tại (404/Unknown tool); `kb_graph_stats` scoped (counts chỉ project mình); community/pagerank trả 0 nodeIds foreign (TS-11/TS-12).
12. *(v2.3/C7-stage2)* `POST /api/tools/execute` + `execute_dynamic_tool` nested forged `__projectId` (không X-Project-Id) → `SCOPE_INJECTION_STRIPPED` log + `PROJECT_CONTEXT_REQUIRED` fail-closed — **runtime transcript** (TS-13, closes SEC-461-13 static-trace).
13. *(v2.4/BR-W2-16)* Sau UAT corpus ingest: kb-chunk-stats project-scoped = expected counts (§5.8.3 — `chunks=16 · chunk_vectors=16 · vector_rows_missing_project=0`); `mem_search` context `proj-sa4e461-a` → vector leg non-empty (trước stamp = 0 — regression proof, `degraded=false`); recall gate runner xuất metrics file (§5.8.3 step 2). Prerequisite: DEV lot 2b (§5.8) landed + seed chạy guarded.

### 10.5 Monitoring & observability

| Log event | Level | Fields | Khi nào |
|-----------|-------|--------|---------|
| `QUERY_EMBED_GUARD_REJECT` | error | operation, reason, timestamp, actor, project_id | model/dimension lệch (IC-41) |
| `HYBRID_SEARCH_VECTOR_DEGRADE` | warn | operation, reason, timestamp, actor, project_id | vector leg lỗi (IC-55 — bắt buộc MỖI event) |
| `HYBRID_LEG_ERROR` | error | leg, reason, ... | BM25/graph leg lỗi (surfaced, không nuốt) |
| `GRAPH_SCOPE_MISMATCH` *(v2.1)* | warn | tool, project_trusted, actor, timestamp | `kb_graph_query` caller gửi `project_id` khác authenticated context (FIX-461-01 — probe signal) |
| `SCOPE_INJECTION_STRIPPED` *(v2.1; v2.3 — thêm `/api/tools/execute`)* | warn | key, path, tool_name, actor (KHÔNG log value — B-16) | Deep-strip phát hiện reserved scope key do caller supply tại bất kỳ nesting level (FIX-461-02; **v2.3: cả third transport — FIX-461-08 §5.7.5**) |
| `GRAPH_WRITE_REJECTED` *(v2.3)* | warn | tool, code, actor, timestamp | Write refusal trên kb-graph write tools (collision/endpoint/scope — §5.7.6 point 6; parity visibility với GRAPH_SCOPE_MISMATCH) |
| Governed audit rows `GRAPH_WRITE` / `GRAPH_SCOPE_VIOLATION` *(v2.3)* | governed sink | operation, projectId, actor (B-22), details {tool, code} / counts — redacted | Successful kb-graph mutations (GRAPH_WRITE — writeInTransaction, IC-11; B-32: atomicity chỉ PG) + mọi refusals kb-graph tools kể cả kb_graph_query mismatch retrofit (§5.7.6) |
| `KB_CHUNK_PROJECT_ID_MISSING` *(v2.4)* | error | entryId, component, err | ingest refuse — thiếu project_id upstream (fail-closed §5.8.1 — `ingestChunksIfAvailable` log "the entry keeps no chunk"); drift detector bổ trợ: health counter `vector_rows_missing_project` (§5.8.1 point 5) |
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
- **TDD-Amend v2.3 START (2026-12-20):** amendment per Security v2.2 review (`d2843e3b` — SECURITY-REVIEW §5.9–§5.13/§8.2/§8.3 + ASSESSMENT §2.1–§2.3/§5.2 Q7/Q8) — SM dispatch feedback-loop chính thức. Mission: formalize **Lot 1.5** (C7 stage 2 — kb-graph WRITE/ADMIN family: SEC-461-09/10/11/12/13) — fix design + Q7 decision + test vectors TS-8…TS-13 + sequencing 3 lot + traceability. Lot 1.5 BẮT BUỘC trước Lot 2 + trước hybrid exposure (C7 two-stage). v2.2 giữ nguyên là baseline đã APPROVED — minimal diff.
- **Anchor verification v2.3 (đọc trực tiếp backend/src, 2026-12-20):** `kb-graph-handlers.ts:21-37,67-80,82-97,99-128,131-178` (verified: checkGraphScope Lot 1 — L28 hardcode `tool: 'kb_graph_query'` ⇒ cần parameterize; add_node L72 caller-controlled `project_id || ''`; add_edge không validation; community/pagerank không scope; registerAdminHandlers không logger/db) · `kb-graph-tool-definitions.ts:33,72,79-122` (verified: project_id expose add_node; "0 = all" pagerank description; 3 admin defs + stats) · `service/analytics.ts:7-11,19-41,118-142` (verified: loadAllEdges GLOBAL; PageRank global node SELECT L128-132; dump-all L141) · `service/nodes.ts:114-130` (verified: collision pre-check GLOBAL L118-121 trả existing node = oracle; ON CONFLICT DO NOTHING L125) · `admin/db/schema-ddl.ts:151-172` (verified: entry_id PRIMARY KEY toàn cục L152; project_id NOT NULL DEFAULT '' L156; graph_edges không project_id) · `service/graph-queries.ts:16,57-76,82-200` (verified: runtime guard L16; getGraphStats global; mergeGraph SELECT * không LIMIT; crossSync/removeCrossEdges) · `service/graph-scope-queries.ts:24-54` (verified: Lot 1 helpers getNodesByEntryIds + edgesWithinProject — tái dùng) · `service/index.ts:92-94,176-195,198-219` (verified: facade signatures; 223 dòng pre-existing) · `KBGraphModule.ts:24,32,42,50-55` (verified: db injected; __sqliteGraphService global; admin handlers cùng map no-gate) · `config/CoreTools.ts:14-30` (verified: không kb_graph_* — unlisted-nhưng-callable) · `jwt-auth.ts:193-200` (verified: allowedProjectsFromClaims merge pid+pids; không role claim) · `kb-route-scope.ts:35-43` + `admin/kb-operations.ts:42` + `admin/kb-graph.ts:16,86,101` + `admin/kb-graph-spatial.ts` (verified: RBAC permission pattern CHỈ tồn tại ở HTTP admin layer; graph admin routes đã có) · `tools-scope.ts:20,32-40,48-73` (verified: RESERVED_SCOPE_KEYS đủ 4 keys; allowUnauthenticatedTools env-flag pattern; stripReservedKeys export sẵn) · `kb-api.ts:37,149-164,180-194` (verified: jwtAuth toàn family; /execute shallow stampScope L158; __projectId chỉ stamp if ctx.projectId L190; legacy pin path flat — không nested dispatch) · `tools.ts:121,134-137` + `mcpServer.ts:69-79` (verified: 2 edge strips Lot 1; tool-existence checks — TS-12 expected codes) · `GovernedAuditWriter.ts:19-21,44,69-75,96-108` + `ActorResolver.ts:23,27-33` (verified: closed union không GRAPH operation; writeInTransaction; redaction; sentinel actor) · `servers/atlassian/clients/kb-cache-client.ts:80-92,116-144` (verified: consumer add_node gửi project_id — disclosure §5.7.1 point 5) · `modules/pega/PegaIndexerTool.ts:19-21,182` (verified: GraphWriter interface; addNode projectId='' — chỉ wire qua FakeGraphWriter trong tests) · grep callers addNode/detectCommunities/computePageRank/getGraphStats/mergeGraph/crossSync/removeCrossEdges + admin tool names (verified: blast radius — caller duy nhất của svc.addNode là tool handler; sync.ts không dùng addNode; admin tools chỉ có tests) · line counts 11 files sửa (§5.7.10 table) · existing tests: kb-graph-scope-binding (118) / KBGraphModule.handlers (133) / crosssync (65) / merge (60) / GraphService.test (179) / fixtures (70).
- **Design decisions v2.3 (recorded):** (1) **Q7 = REMOVE** (merge/cross_sync/remove_cross khỏi tool surface — defs + handlers; service methods giữ; stats chuyển scoped query family; KHÔNG permission-gate, KHÔNG env-flag gate — rationale chi tiết §5.7.7: không consumer thật + RBAC-on-tool-path chưa tồn tại + env gate là authentication không phải authorization + fail-closed by construction). (2) **SEC-461-11 = scope-first** (option a — nhất quán §6.5; không gate global analytics vì không có nhu cầu cross-tenant trong Wave 2). (3) **SEC-461-09 collision = 2 lớp + single generic code** (handler pre-check project-scoped + service post-INSERT ownership verify chống ON CONFLICT swallow; cùng code `ENTRY_ID_CONFLICT` cho own-vs-foreign ⇒ không oracle; residual conflict-vs-success signal disclosed — entry_id là PK toàn cục). (4) **SEC-461-10 = single generic code `ENDPOINT_NOT_FOUND`** (KHÔNG tách NOT_FOUND vs NOT_IN_PROJECT — bản thân việc tách là existence oracle; deviation có chủ đích so với recommendation §5.10, rationale ghi §5.7.2 point 3). (5) **SEC-461-12 admin stats exception** — stats không remove mà scoped (read aggregate trong tenant là hợp lệ; §5.7.3). (6) **Governed audit đóng deviation-3 NGAY trong Lot 1.5** ("immediately after Lot 1" — không đẩy Lot 2; union `GRAPH_WRITE`/`GRAPH_SCOPE_VIOLATION` + wire via KBGraphModule.db — Security đã sanction; B-32 atomicity disclosure). (7) **checkGraphScope parameterize toolName** (hiện hardcode `kb_graph_query` — attribution đúng 5 tools). (8) Consumer disclosure kb-cache-client (§5.7.1 point 5) — hành vi degrade fire-and-forget an toàn; carry-over SM nếu cần tính năng.
- **TDD-Amend v2.3 ARTIFACT:** `documents/SA4E-461/TDD.md` v2.3 — §5.7 (Lot 1.5: FIX-461-04…08 design + §5.7.6 governed-audit wiring + §5.7.7 Q7 decision + §5.7.8 Q8 answer + §5.7.9 Lot 2 carry-over conditions + §5.7.10 size-gate summary), §5.6.4 (sequencing 3 lot — Lot 1 ✅ DONE+VERIFIED cites commits + Security §8.2 PASS), §1.2 S9, §1.1/§1.5 (v2.3 amendment notes), §5.4 (error codes mới), §6.1 (5 enforcement points — two-layer note), §6.5 (Lot 1.5 enforcement cross-ref), §6.7.1 (C7 two-stage), §7.7 (TS-8…TS-13 + regression mở rộng), §9 (AC2.6/AC2.11 rows + security cross-references v2.3 — D2 TRIGGERED), §10.4 (verification points 10-12), §10.5 (monitoring rows mới), Revision History + header.
- **TDD-Amend v2.3 DONE**: v2.3 complete. Không sửa application code; không đụng BRD/FSD/SECURITY/STP/STC/RTM/DPG/RLN/STATUS/RUN-LOG/diagrams (chỉ TDD.md theo mission scope). Version 1.56.0 giữ nguyên; không tag/push/merge/VSIX; không docker; prod `sa4e_db` không probe (thiết kế static; số liệu corpus trích từ SECURITY-REVIEW §3.2 read-only probe 2026-12-19). Working tree có modified files session khác — không add/revert; commit pathspec-scoped chỉ `documents/SA4E-461/TDD.md`.
- **TDD-Amend v2.4 START (2026-12-20):** BR-W2-16 addition (SM dispatch 2026-12-20 — RUN-LOG §20; QA-execution prerequisite cho official recall gate AC2.11 + two-project full run). Mission: thiết kế 3 phần (a) write-path stamp, (b) reindex path, (c) UAT corpus ingest — addition NHỎ, KHÔNG redesign Lot 2; v2.3 giữ nguyên baseline.
- **Anchor verification v2.4 (đọc trực tiếp backend/src + documents, 2026-12-20):** `vector/chunk/ChunkVectorWriter.ts:29-33,50-68,71-94` (verified: `ChunkVectorRow` = chunkId/embedding/contentHash — KHÔNG projectId; `upsert` INSERT 12 cột không `project_id`; `ON CONFLICT(chunk_id) DO UPDATE` :82-89; codes inline `KB_CHUNK_DIMENSION_MISMATCH`/`KB_CHUNK_VECTOR_INVALID` :60/:64) · `chunking/chunk-publisher.ts:31-45` (verified: rows map `{chunkId, embedding, contentHash}` — không projectId; transaction `transactionAsync`) · `chunking/chunk-persistence.ts:12-14,33-38` (verified: CHUNK_COLUMNS có `project_id`; params `metadata.projectId` — bảng cha stamped) · `chunking/GovernedChunkIngest.ts:51-62,103-115,155-166` (verified: publisher wiring; embed→guard→publish order; `ingestChunksIfAvailable` catch + log fail-closed :161-165) · `dispatchers/chunk-ingest-wiring.ts:25-47` (verified: `scopeCtx?.projectId ?? 'legacy'` :30/:43 — trusted ScopeContext source) · `dispatchers/crud-ingest.ts:73,82-94` (verified: `insertEntryRow` shipped entry-creation; `ingestInlineChunks` post-insert) · `dispatchers/ingest-file-pipeline.ts:108-121` (verified: `ingestProjectFileChunks` post-insert) · `chunking/chunk-types.ts:15-29` (verified: `GovernedChunkIngestInput.projectId: string` required) · `chunking/ChunkMetadata.ts:18-34` (verified: metadata.projectId) · `engine/hybrid/legs/VectorLeg.ts:36-68` (verified: fail-closed refuse :47-51; predicate `WHERE kcv.project_id = ? AND NOT kcv.needs_reindex AND dimensions AND model` :53-62) · `vector/chunk/ChunkModelSpaceGuard.ts:82` (verified: `SELECT DISTINCT model ... WHERE needs_reindex = FALSE`) · `migrations/010-add-knowledge-chunk-ddl.ts:40,54,69,82` (verified: `needs_reindex` column + partial index `idx_kcv_needs_reindex` 2 engines) · `migrations/020-add-knowledge-chunk-project-id.ts:1-60` (verified landed: F-7 timeout 300s :32; ledger + backfill fail-LOUD pattern) · `migrations/chunk/cli-error-codes.ts:8-23` (verified: KB_CHUNK_* codes — không có PROJECT_ID code; CLI-only scope) · `server/routes/kb-chunk-stats.ts:29-73,96-148` (verified: STATS_SQL per-project + HEALTH_SQL corpus-wide `distinct_models` KHÔNG filter needs_reindex :73; orphan_vectors/chunks_without_vector/vectors_without_chunk counters; health checks `model_space_uniform`/`cardinality_ok` :150-163) · `engine/hybrid/hybrid-config.ts:14` + `dispatchers/search.ts:46` (verified: `KB_HYBRID_SEARCH_ENABLED` flag gate) · `engine/hybrid/HybridSearchService.ts:41-73` (verified: deps `{db, engine, embedder}`; PROJECT_CONTEXT_REQUIRED gate) · recall harness: `RecallParaphraseVi.test.ts:8-17,38-72` (verified: DEV-scope header; ONNX skip-guard :42-46; service construction :47-58) + `recall-fixtures.ts:32-57,64-87,107-121,124-137` (verified: 24-entry synthetic corpus; RECALL_QUESTIONS entry-level; `seedRecallCorpus` ephemeral SQLite; `computeRecall` tái dụng được) · test fixtures writers: `hybrid-test-fixtures.ts:85-100` (comment :91-92 "write-path stamp mirrors production" — aspirational) · `two-project-isolation-fixtures.ts:119` · `020-test-fixtures.ts:45` (verified: INSERT vector CHỈ trong fixtures + ChunkVectorWriter — grep toàn backend) · scripts: `package.json:57-59` (verified: CHỈ `kb:chunk:migrate:plan|apply|verify` tồn tại — không có seed/ingest script) + `scripts/kb-chunk-store/chunk-migrate.mjs:1-24` + `lib/` (verified: plan/apply/verify pattern + exit codes + guards tái dụng được) · QA test-data: `paraphrase-questions.csv` (22 câu, gold `SEED-A-DOC01-CH01..DOC08-CH02`, doc_key_terms, target_source_file — verified đọc toàn bộ) + `isolation-fixtures.csv` (FIX-SEED-A/B 50+50 markers MAT-A/MAT-B) · STC TC-315 (:1062-1081) + TC-704 (:1433-1456) + TC-705 (:1460-1480) + STP §10.3 thresholds (approved 2026-12-19) + env UAT (localhost:48721, `sa4e_db_uat` PG 16.13 + pgvector 0.8.2) + RTM L62 (BR-W2-16 PLANNED → TC-315/TC-704) + BRD L355 (BR-W2-16 verbatim) + RUN-LOG §18/§19/§20 (SM DB facts: UAT ledger row 20 ✓, `knowledge_chunk_vector` 0 rows, write-path gap, corpus candidates memory_audit 70.991 / canonical 14.835 / knowledge_entries).
- **Design decisions v2.4 (recorded):** (1) **Stamp source = `input.projectId` (trusted ScopeContext)** — == `knowledge_chunk.project_id` cùng transaction (nhất quán by construction); reject read-back (cùng value, +1 query không thêm guarantee); drift detector = health counter mới `vector_rows_missing_project` + reconciler 020. (2) **Fail-closed khi thiếu project_id** (throw `KB_CHUNK_PROJECT_ID_MISSING`, rollback toàn bộ ingest) thay vì skip-có-log — rows project rỗng vô hình với VectorLeg = mất dữ liệu search im lặng; skip sẽ phá invariant published⇔vector (DISC-2). Unreachable từ wiring shipped (`?? 'legacy'`) — guard là defense-in-depth. (3) **Corpus gate = SEED-A purpose-built 8 docs × 2 sections** — reject memory_audit (audit ≠ knowledge), reject 14.835 (entry-level `knowledge_vectors` — sai table, VectorLeg không đọc; seeds đã cleanup), reject knowledge_entries 34.629 (không gold labels → reopen A16 + cost lớn); SEED-A khớp đúng CSV approved + content spec có sẵn trong CSV + governed ingest doubles as stamp verification. (4) **Reindex path = documented procedure + primitives verify; KHÔNG build driver CLI Wave 2** (scope guard — không contract change nào được plan; 020 discharge bởi stamp+corpus; conditional exception: orphan chunks trên UAT → minimal scoped backfill ~100-150 SLOC, SM quyết theo PLAN output; full pipeline = ticket riêng). (5) **Không ledger version cho reindex** (ledger = schema versions; reindex = data op — deviation disclosed: audit union REINDEX thuộc full ticket). (6) **Health interaction disclosed**: `distinct_models` HEALTH_SQL tính cả flagged rows → dual-model mid-run = health 503 → maintenance window; refinement = full ticket. (7) **Không TS-14** — stamp là ingest-path property, không phải tool-surface hole; BR16-IT-1…4 thay thế (§7.8). (8) **Seed guard = tôn dụng `lib/kb-chunk-*` + UAT-target assertion + backup-verified + ONNX skip-guard + contract assertion (2 chunks/doc abort LOUD)** — fail-closed end-to-end.
- **TDD-Amend v2.4 ARTIFACT:** `documents/SA4E-461/TDD.md` v2.4 — §5.8 (5.8.1 stamp design + 5.8.2 reindex path + 5.8.3 UAT corpus ingest + 5.8.4 TC alignment), §7.8 (BR16-IT-1…4), §1.2 S10, §3.2/§4.3 cross-ref (stamp realized), §9 BR-W2-16 cross-ref, §10.4 point 13, §10.5 monitoring row, Revision History + header.
- **TDD-Amend v2.4 DONE**: v2.4 complete. Không sửa application code; không đụng BRD/FSD/SECURITY/STP/STC/RTM/DPG/RLN/STATUS/RUN-LOG/diagrams (chỉ TDD.md theo mission scope). Version 1.56.0 giữ nguyên; không tag/push/merge/VSIX; không docker; **không probe/ghi DB** (thiết kế static — facts UAT trích từ SM investigation RUN-LOG §18/§19 read-only 2026-12-20). Working tree có modified files session khác (SA4E-454) — không add/revert; commit pathspec-scoped chỉ `documents/SA4E-461/TDD.md`.

**End of TDD.**

## Addendum — SA4E-459 Wave A: config layer for the hybrid flag

Setting `kbRag.hybridSearchEnabled` (backend admin config screen, Configuration → kbRag). Precedence env `KB_HYBRID_SEARCH_ENABLED` (1/true/0/false, locks the key) > admin value > default. Restart: not required. Shipped default: ~~off~~ **ON since SA4E-461 (see Addendum 2026-12-25)** — decision record in [OPEN-DECISION-HYBRID-FLAG.md](OPEN-DECISION-HYBRID-FLAG.md), gate evidence in [evidence/hybrid-default-gate.md](evidence/hybrid-default-gate.md).

| Component | File |
|---|---|
| zod schema + key table (KB_RAG_KEYS) | backend/src/config/kb-rag/kb-rag-schema.ts |
| Resolver (env > admin > default, never throws) | backend/src/config/kb-rag/kb-rag-resolver.ts |
| Sync store, startup load, event subscription | backend/src/config/kb-rag/kb-rag-store.ts (`loadKbRagFromDb` called from index.ts after `initAdapters`) |
| Models | backend/src/config/kb-rag/models/KbRagSetting.ts |
| Admin glue (merge, PATCH check, reset) | backend/src/server/routes/admin/config-kbrag.ts |
| Event | `Events.KB_RAG_CONFIG_CHANGED = 'kbrag:config:changed'` |
| Consumer | hybrid-config.ts `isHybridSearchEnabled()` ⇒ `getKbRag().hybridSearchEnabled` (no raw process.env) |
| History retention | config_changes prune keeps the latest row per (section,key), so persisted settings survive the 50-row prune |


## Addendum 2026-12-24 — thiết kế as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Module: `config/kb-rag/*, server/routes/admin/config-kbrag.ts, config-patch.ts, config-effective.ts, viewer/admin/index.html, M/engine/hybrid/* (HybridSearchService, RrfFusionStage, ContextPackager, DegradeHandler, QueryEmbedGuard, legs/*)` (`M/` = `backend/src/modules/memory/`).
- Wave A: cờ trên màn hình cấu hình (e0508ce6). Wave D: HYBRID_CHUNK_SCHEMA_MISSING khi DB chưa có kho chunk (2af48357); TC-04..06 chạy trên PG schema tách biệt (d4ea1cef).
- Mọi tính năng kbRag đọc cấu hình qua `getKbRag()` (không đọc `process.env` trực tiếp); thứ tự ưu tiên env > admin > default.

![Luồng cấu hình kbRag](diagrams/kbrag-config-flow.png)

### Diagram Index (Addendum)

| # | Diagram | Image | Source (editable) |
|---|---|---|---|
| 1 | Luồng cấu hình kbRag (màn hình → PATCH → history/audit → EventBus → store → tính năng) | [kbrag-config-flow.png](diagrams/kbrag-config-flow.png) | [kbrag-config-flow.drawio](diagrams/kbrag-config-flow.drawio) |

## Addendum 2026-12-25 — Default ON for `kbRag.hybridSearchEnabled` (SA4E-461, commits dab57327, 63b4a3d0, 61e618ab)

Scope: change the shipped default of the hybrid flag from OFF to ON, and make a database without the chunk store degrade instead of failing. Source of truth: `.agents/tasks/sa4e-461/gates.json`, [OPEN-DECISION-HYBRID-FLAG.md](OPEN-DECISION-HYBRID-FLAG.md), BRD/FSD v2.2 addenda. KB search (mem_search) was not reachable from this session; the design was derived from the commits and documents above.

### A1. Gate decision
Six of seven gates were PASS (SQLite+PG isolation, TwoProjectIsolation TC-01..06, held-entry exclusion, PG on isolated UAT schema, embed-failure degrade, wrong-model skip). The seventh, "legacy/fresh DB without chunk store, flag ON", was FAIL: `HybridSearchService.requireChunkSchema()` threw `HYBRID_CHUNK_SCHEMA_MISSING` and `mem_search` returned an error envelope. With default ON that would break `mem_search` on every DB that has not applied migrations 010/020. The fix below turns that gate into PASS; only then is the default flipped.

### A2. Config layer change
| Item | Change | File |
|---|---|---|
| `HYBRID_SEARCH_DEFAULT` | `false` → `true`. Single source of the default; the key table `KB_RAG_KEYS` reads it via `flag('hybridSearchEnabled', 'KB_HYBRID_SEARCH_ENABLED', HYBRID_SEARCH_DEFAULT, …)` | `config/kb-rag/kb-rag-schema.ts` |
| Key description | Says "Default ON" and documents the lexical-only degrade. This text is what the admin screen displays | same |
| `hybrid-config.ts` | **No code change.** `isHybridSearchEnabled()` returns `getKbRag().hybridSearchEnabled`, so it follows the new default. Only the header comment is relevant: precedence env > admin value > default | `modules/memory/engine/hybrid/hybrid-config.ts` |
| Resolver, store, event | No change. Precedence env `KB_HYBRID_SEARCH_ENABLED` > admin value > default; env locks the key (PATCH ⇒ 409 `LOCKED_BY_ENV`); invalid env ignored with warning; hot reload via `Events.KB_RAG_CONFIG_CHANGED`, no restart | `config/kb-rag/kb-rag-resolver.ts`, `kb-rag-store.ts` |
| `definitions/search.ts` + `mem-search-description.ts` | Tool description rewritten: legacy mode is "setting off"; default is hybrid; adds the degrade sentence. Description and code ship in the same commit (IC-49 / AC2.7); `ToolDescriptionSync.test.ts` guards the sync | `modules/memory/definitions/` |
| Admin screen | **No UI code change.** `backend/src/viewer/admin/index.html` renders Configuration → kbRag generically from the effective-config endpoint (`config-effective.ts`), so the toggle shows ON with source `default`, and `POST /api/admin/config/kbRag/reset` returns to ON. Operator OFF procedure: toggle in the screen, or `PATCH /api/admin/config/kbRag/hybridSearchEnabled {"value":false}`, or env `KB_HYBRID_SEARCH_ENABLED=0` | `server/routes/admin/*` |
| Persisted values | Rows already stored by an admin keep their stored value (an explicit OFF stays OFF). Only installs with no stored value change behaviour | `config_changes` |

### A3. Legacy-DB degrade path
![Legacy DB degrade](diagrams/hybrid-legacy-db-degrade.png)

| Step | Component | Behaviour |
|---|---|---|
| 1 | `HybridSearchService.requireChunkSchema()` | Throws `HybridSearchError` code `HYBRID_CHUNK_SCHEMA_MISSING` when `knowledge_chunk` is absent (unchanged) |
| 2 | `runHybridSearch` (`dispatchers/search-hybrid.ts`) and `runCorrectiveSearch` (`crag/crag-search.ts`) | `isChunkSchemaMissing(err)` ⇒ rethrow instead of returning the refusal envelope. Other `HybridSearchError` refusals keep their audited envelope |
| 3 | `handleSearch` (`dispatchers/search.ts`) | Catches only that error. Calls `logChunkSchemaDegrade` (pino warn `HYBRID_SEARCH_CHUNK_SCHEMA_DEGRADE`, with project_id) then `searchRouted(..., forceLegacy=true)`, which skips `routeFlaggedSearch` (so CRAG is also skipped) |
| 4 | `withChunkSchemaWarning` (`engine/hybrid/chunk-schema-degrade.ts`) | Prefixes output with `WARNING [HYBRID_CHUNK_SCHEMA_MISSING] … npm run kb:chunk:migrate:apply, or turn kbRag.hybridSearchEnabled off.` |

Design points:
- The degrade lives in the dispatcher, not in the service, so `HybridSearchService` keeps one contract (refuse when the store is missing) and the legacy path stays untouched code.
- Project and scope filters, `include_pending` opt-in and held-entry exclusion are applied by the legacy path as before; the degrade does not widen visibility.
- Output type differs by path: degraded ⇒ legacy text with warning; hybrid ⇒ JSON envelope. Callers that parse JSON must tolerate the text form on legacy DBs (documented in UG/RLN).
- No silent failure: each degrade logs at warn and warns the caller; no raw driver error reaches the caller. There is no try/catch inside a DB transaction in this path.
- Files stay within the 200-line and 20-line limits; the new module is `chunk-schema-degrade.ts` (29 lines).

### A4. Test changes per suite (nothing weakened)
Helper `modules/memory/__tests__/hybrid-flag-pin.ts`: `pinHybridFlag(true|false|null)` via `setKbRagForTest`; `null` = shipped default. Suites that assert the legacy lexical contract pin OFF explicitly; each also gained a default-ON case.
| Suite | Change | Justification |
|---|---|---|
| `config/kb-rag/__tests__/kb-rag-resolver.test.ts` | New test: `HYBRID_SEARCH_DEFAULT === true` and `resolveKbRag({}, {})` yields ON | Guards the flip with a literal, since other tests compare against the constant |
| `ExplicitZeroResult.test.ts` | UT-EZR-01..04 pinned OFF. New UT-EZR-03d (default, legacy DB: zero-result text + warning) and UT-EZR-03e (default, hybrid DB: envelope, `results=[]`, `error=null`) | Zero-result shape differs by path; both are asserted |
| `MemSearchScopeAndPending.it.test.ts` | Pending-block tests pinned OFF; new default-ON case: degrade keeps `include_pending` opt-in and warns | Hybrid-ready DBs ignore `include_pending` by design; legacy DBs must keep the block through the degrade |
| `SA4E-331-CrossProjectIsolation.test.ts` | mem_search tests pinned OFF; new default-ON case: degrade is project-isolated both ways, with warning | Isolation must hold on the degraded path |
| `IncludeWorkerFindings.it.test.ts` | E-6..E-9 / IM-3 pinned OFF (avoids a real embedder per call); new default-ON case: exclusion and session scoping hold on degraded path | Same assertions plus the default case |
| `HybridSearchService.chunk-schema.test.ts` | "returns refusal envelope" replaced: `runHybridSearch` rethrows; default-ON `mem_search` degrades with warning; flag OFF has no warning | Contract changed from refusal to degrade |
| `HybridDefaultGate*.test.ts`, `TwoProjectIsolation`, `admin.config-kbrag*.test.ts`, `ToolDescriptionSync.test.ts` | Unchanged; re-run | Evidence that the flip does not alter isolation, PG, route or description-sync behaviour |

Verification (63b4a3d0): 23 suites / 172 tests, two consecutive green runs, SQLite and PG on `sa4e_db_uat` isolated schemas; `tsc --noEmit` clean. Logs in `testdata/vitest-run1/2.log`, flow in `diagrams/test-execution-flow-hybrid-default.png`.

### A5. Performance considerations
With default ON every `mem_search` call embeds the query, so the embedding service is on the hot path.
| Concern | Measurement / design | Source |
|---|---|---|
| Query-embed latency, warm | Model `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, dim 384, q8: p50 4.1–4.8 ms, p95 5.1–11.5 ms, max 7.1–18.9 ms (3 runs) | `testdata/perf-embed.log` |
| ONNX cold load | 1.02–1.12 s once per process, on the first hybrid query after start. The first search after a restart pays this; later ones do not. Mitigation if required: warm the model at server start (not in scope, tracked as an option) | same |
| Embed failure or missing/wrong-dimension model | Not a failure: degrades to lexical-only with `degraded=true` and warn `HYBRID_SEARCH_VECTOR_DEGRADE`; foreign-model vectors are skipped and counted | DegradeHandler, QueryEmbedGuard |
| Legacy DB | No embed cost: `requireChunkSchema()` fails before embedding, then legacy FTS runs; extra cost is one failed schema check per call | A3 |
| Reranker, CRAG | Remain default OFF (`rerankerEnabled` false, CRAG separate flag); flipping hybrid ON adds no cross-encoder load | `kb-rag-schema.ts` |
| Tests | Suites on the legacy contract pin OFF so they do not load a real embedder per call | A4 |
Budget: the warm embed (≤ 20 ms worst observed) is small against the retrieval legs; no new target is set beyond the existing hybrid NFRs.

### A6. Rollback
Operator: set the flag OFF in the admin screen (hot, no restart) or env `KB_HYBRID_SEARCH_ENABLED=0`. Code: revert `HYBRID_SEARCH_DEFAULT` to `false`; the degrade code is harmless when the flag is off.

### Diagram Index (Addendum 2026-12-25)
| # | Diagram | Image | Source (editable) |
|---|---|---|---|
| 1 | Hybrid default ON: legacy-DB degrade flow | [hybrid-legacy-db-degrade.png](diagrams/hybrid-legacy-db-degrade.png) | [hybrid-legacy-db-degrade.drawio](diagrams/hybrid-legacy-db-degrade.drawio) |
| 2 | Test execution flow, hybrid default | [test-execution-flow-hybrid-default.png](diagrams/test-execution-flow-hybrid-default.png) | [test-execution-flow-hybrid-default.drawio](diagrams/test-execution-flow-hybrid-default.drawio) |