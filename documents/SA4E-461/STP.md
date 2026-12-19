# Software Test Plan (STP)

## SDLC-Agents-4-Enterprise — SA4E-461: Wave 2 — KB Semantic Search (Hybrid RRF) + Context Packaging + Tenant Isolation 3 Legs

---

> ## ⛔ TEST-REPORT: DEFERRED PENDING WAVE 2 DEV IMPLEMENTATION
>
> **Wave 2 (SA4E-461) DEV chưa implement** — hybrid retrieval pipeline (TDD v2.2 §5.3: `HybridSearchService`, `QueryEmbedGuard`, `VectorLeg`, `Bm25Leg`, `GraphLeg`, `ContextPackager`, `DegradeHandler`, migration 020) **chưa tồn tại trong codebase**. Lot này CHỈ là **test PLANNING**: STP + STC + RTM + 5 test-data CSVs. Thứ tự execution theo TDD v2.2 §5.6.4: **Lot 1 (C7 security fixes FIX-461-01/02/03 — gồm v2.2 point 4 `/mcp` edge strip tại `mcpServer.ts` — + tool-surface vectors TS-1…TS-7 + TS-5b + regression gate) TRƯỚC LOT 2 (hybrid search)**.
>
> - **KHÔNG có TEST-REPORT** trong lot này. **KHÔNG simulate / KHÔNG bịa kết quả thực thi** — mọi TC trong STC đều ở trạng thái **PLANNED (NOT_RUN)**.
> - Execution (vitest unit/integration, dual-engine parity, recall measurement) sẽ do QA chạy **sau khi Wave 2 DEV xong** (DEV Phase 5 theo TDD §5.3).
> - Evidence paths trong RTM là **RESERVATIONS** (BRD v2.0 §10.1) — path reserved mà không có file thật không tính là evidence.

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-461` (issue id 14349, Epic SA4E-459) |
| Title | Wave 2 — Test Plan for KB Semantic Search: Hybrid RRF (BM25 + vector + graph) + Context Packaging + Tenant Isolation 3 Legs |
| Author | QA Agent |
| Version | 1.2 |
| Date | 2026-12-19 |
| Status | Draft — PLANNING ONLY (TEST-REPORT deferred pending Wave 2 DEV) |
| Related BRD | `documents/SA4E-461/BRD.md` v2.0 — 11 AC (AC2.1–AC2.11), 16 BR (BR-W2-01–16), 5 UC (UC-W2-01–05) |
| Related FSD | `documents/SA4E-461/FSD.md` v2.1 — ICT 55 rows (IC-01…IC-40 predicate sub-design + IC-41…IC-55 hybrid), 19 test scenarios (TC-01…TC-19), security S-1…S-13 |
| Related TDD | `documents/SA4E-461/TDD.md` v2.2 — §5.6 security-fix lot (C7; v2.2 point 4: `/mcp` edge strip thứ 2 tại `mcpServer.ts`), §6.1 AC2.6 (3 legs + tool surface), §6.7.1 C7 gate (widened v2.1: + SEC-461-08 + TS-5b), §7 Test Strategy + §7.6 tool-surface test vectors (TS-1…TS-7 + TS-5b), §5.1 contracts, migration 020 |
| Related Discrepancy | `documents/SA4E-461/DISCREPANCY.md` v2.0 — 8 findings (DISC-H1/H2, M1–M4, L1/L2); **DISC-M4** định hình vocabulary isolation test |
| Test Data | 5 CSV files tại `documents/SA4E-461/test-data/` (xem §4.3) |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Agent – QA Engineer | Create STP/STC/RTM + test-data CSVs; define test strategy for Wave 2 D44 unit |
| Peer Review | SM – Scrum Master | Review and approve test plan gate; chốt recall threshold (A16) trước execution |
| Security Review | Security Agent | Validate AC2.6 isolation coverage (C4 closure evidence), S-1…S-13 enforcement |
| Business Review | BA Agent | Confirm AC2.1–AC2.11 verbatim coverage; business semantics of expected results |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-19 | QA Agent | Initiate document from BRD v2.0, FSD v2.1, TDD v2.0, DISCREPANCY v2.0. PLANNING-ONLY lot — TEST-REPORT deferred pending Wave 2 DEV implementation. 76 test cases across PBT/UT/IT/E2E-API/SIT (E2E-UI: N/A — no UI in Wave 2). |
| 1.1 | 2026-12-19 | QA Agent | Amend per **TDD v2.1**: §10.3 recall threshold **SM approved 2026-12-19** (A16 closed) — bỏ mọi reference "PENDING SM/QA AGREEMENT", sync toàn bộ chỗ mention threshold (§1.2, §2.3, §2.5, §5, §7 R14, §9.1 M2, §10.2); AC2.6 scope cập nhật **3 legs + TOOL SURFACE** (vectors TS-1…TS-7 — C7 gate, TDD v2.1 §6.1/§7.6); thêm Lot 1 → Lot 2 sequencing (§5.6.4) + risk R15; STC total cập nhật 76 → 84 TC (+7 E2E-API vectors + TC-805 regression gate). |
| 1.2 | 2026-12-19 | QA Agent | Sync per **Security v2.1** (`11561ac2`) + **TDD v2.2** (`99402e50`) — SEC-W2-NEW-01 → **SEC-461-08 CONFIRMED MAJOR (~CVSS 8.1, write-capable: `mem_ingest`/`mem_crud` qua `dispatcher.ts:73/77`)** (bỏ mọi "pending Security confirmation"); vectors TS-1…TS-7 → **+ TS-5b** (E2E-API-06…13 — `/mcp` no-header fail-closed; edge strip thứ 2 tại `mcpServer.ts`, TDD v2.2 §5.6.2 point 4); TDD reference v2.1 → v2.2; STC total 84 → **85 TC** (13 E2E-API). Không đổi strategy/threshold — chỉ sync references + counts. |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the test plan in this STP |
| | ☐ I agree and confirm the recall threshold (§10.3 — **SM approved 2026-12-19**) and the DEFERRED status |

---

## 1. Introduction

### 1.1 Purpose

This test plan defines the test strategy, scope, resources, and schedule for validating the Wave 2 D44 deliverable of `SDLC-Agents-4-Enterprise`: `SA4E-461` — **KB semantic search thật**: embed query cùng model lúc index, vector search trên chunk vectors, hợp nhất BM25 + vector + graph bằng RRF (RRF_K=60), đóng gói context theo token budget kèm nhãn nguồn, tenant isolation trên **cả 3 legs**, và sửa mọi chỗ mô tả/khả năng lệch với code thực tế (`mem_search`, `kb_graph_query`, `find_tools`).

Test coverage đảm bảo **toàn bộ 11 acceptance criteria (AC2.1–AC2.11)** — verbatim từ Jira SA4E-461 (issue id 14349) — được test, cùng 16 business rules (BR-W2-01–16), 5 user stories (UC-W2-01–05), 55 interface contracts (IC-01…IC-55) và security enforcement S-1…S-13.

**Trạng thái lot này (trung thực):** Wave 2 DEV **chưa implement** → STP/STC/RTM là bản kế hoạch (planning artefacts). Không test nào đã chạy; không kết quả nào được simulate. TEST-REPORT sẽ được tạo riêng sau execution thật.

### 1.2 Test Objectives

- **O1 (AC2.1/AC2.11):** Chứng minh `mem_search` trả kết quả khi câu hỏi PARAPHRASE (không trùng từ khoá) — test tự động before/after trên bộ câu hỏi tiếng Việt paraphrase; đo recall@k đạt ngưỡng thống nhất (**SM approved 2026-12-19** — §10.3; A16 closed).
- **O2 (AC2.2):** Verify model/dimension guard fail-closed: query vector lệch model/dimension (gồm hash-fallback) → reject + structured log, không trả điểm similarity sai, terminal cho query đó.
- **O3 (AC2.3/AC2.4):** Verify RRF fusion (BM25+vector+graph, RRF_K=60 governed) + composite score KB giữ nguyên; filters fail-closed trên cả 3 legs; filter-before-paging chống starve.
- **O4 (AC2.5):** Verify context packaging trong token budget (BudgetAllocator progressive disclosure) — 100% segment kèm nhãn nguồn file + page/heading + chunk id; exclusion có manifest entry.
- **O5 (AC2.6/AC2.9 — C4/B-20 closure; v2.2: closure REQUIRES C7):** Verify tenant isolation trên **cả 3 legs (BM25/vector/graph) × cả 2 engines (SQLite + PostgreSQL) + TOOL SURFACE (vectors TS-1…TS-7 + TS-5b — TDD v2.2 §7.6)** — two-project test tương đương `SA4E-331-CrossProjectIsolation`, 0 cross-tenant findings, không partial results. Project context theo **vocabulary thật của code** (DISC-M4): header `X-Project-Id` / claim `pid` → `ProjectContext` — KHÔNG dùng "role/scope claim". Tool-surface vectors bắt buộc vì SEC-461-02/461-08 không qua service layer (TDD §6.1) — C7 gate blocks AC2.6/C4 closure + hybrid exposure (TDD §6.7.1).
- **O6 (AC2.7/AC2.8/AC2.10):** Verify tool-description sync (diff = 0), `kb_graph_query` có ranking, `find_tools` áp threshold, explicit zero-result (`PROJECT_CONTEXT_REQUIRED`), và degrade lexical-only KÈM LOG (không silent).
- **O7:** Confirm Go/No-Go verdict với real-run evidence sau execution (KHÔNG phải lot này) — mọi claim trong STC là PLANNED, không phải PASS.

### 1.3 References

| Document | Location |
|----------|----------|
| BRD v2.0 (AC2.1–AC2.11 verbatim + §10.1 reserved test IDs/evidence) | `documents/SA4E-461/BRD.md` |
| FSD v2.1 (ICT 55 rows, §6.2 two-project methodology, §7.1 S-1…S-13, §10.1 TC-01…TC-19) | `documents/SA4E-461/FSD.md` |
| TDD v2.2 (§5.1 contracts, §5.3 package structure, §5.6 security-fix lot C7 — v2.2 point 4 `/mcp` edge strip, §6.1 AC2.6 3 legs + tool surface, §6.7.1 C7 gate, §7 test strategy, §7.6 tool-surface test vectors TS-1…TS-7 + TS-5b, §9 traceability) | `documents/SA4E-461/TDD.md` |
| Discrepancy Report v2.0 (DISC-M4 vocabulary; DISC-M1 anchor; DISC-M2 no admin role) | `documents/SA4E-461/DISCREPANCY.md` |
| Security Assessment (C1–C6; C4 đóng qua AC2.6) | `documents/SA4E-467/SECURITY-ASSESSMENT.md` |
| BACKLOG-MINOR (B-20, B-21, B-30…B-33) | `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` |
| Wave 1 mẫu chuẩn (STP/STC/RTM/test-data) | `documents/SA4E-460/` |
| Isolation test pattern thật | `backend/src/modules/memory/__tests__/SA4E-331-CrossProjectIsolation.test.ts` |
| Jira verbatim source of truth | `C:/Users/ASUS/AppData/Local/Temp/opencode/jira-SA4E-461-verbatim.md` (fetch 2026-12-19) |

---

## 2. Test Strategy

### 2.1 Test Levels

| Level | Scope | Automation | Tools | Wave 2 applicability |
|-------|-------|------------|-------|----------------------|
| **PBT** | Correctness properties: guard dimension/model, RRF determinism, filter-before-paging | ✅ Automated | `fast-check` | ✅ 3 properties (PBT-01…03) |
| **UT** | Unit tests per component: QueryEmbedGuard, legs, fusion, filter pipeline, ContextPackager, DegradeHandler | ✅ Automated | `vitest` (colocated `__tests__/`) | ✅ Primary level |
| **IT** | Integration: two-project isolation (2 engines × 3 legs), dual-engine parity, paraphrase before/after, recall, migration 020 | ✅ Automated | `vitest` + `sa4e-testkit` (`makeTempDb`) + `backend/docker-compose.test.yml` | ✅ 7 TCs + isolation suite (K10) |
| **E2E-API** | Tool surface E2E: `mem_search`/`kb_graph_query`/`find_tools` qua MCP dispatch với JWT thật (`X-Project-Id`/`pid`) | ✅ Automated | `vitest` + handler dispatch (pattern `SA4E-331-CrossProjectIsolation.test.ts`) | ✅ 13 TCs — 5 hiện có + **8 tool-surface vectors TS-1…TS-7 + TS-5b (E2E-API-06…13 — TDD v2.2 §7.6, C7 gate)** |
| **E2E-UI** | Browser UI E2E | — | Playwright | ⛔ **N/A — Wave 2 KHÔNG có UI** (TDD §10.3: non-UI deliverable; tool surface + API only) |
| **SIT** | Manual exploratory: log-sink visibility, freshness verification (TDD §10.4), recall threshold sign-off | ❌ Manual | Browser/log sink + UAT run | ✅ 2 TCs |

**Test architecture (verified — TDD §7.1):**

| Layer | Location | Framework |
|-------|----------|-----------|
| Unit | `backend/src/modules/memory/engine/hybrid/__tests__/*.test.ts` (colocated, thiết kế mới theo TDD §5.3) | Vitest `^4.1.9`; `backend/vitest.config.ts` |
| Integration | `*.it.test.ts` colocated + `backend/src/modules/memory/__tests__/SA4E-461-TwoProjectIsolation.test.ts` (K10) | Vitest + `sa4e-testkit` |
| E2E | `backend/tests/e2e/` (nếu cần HTTP route surface) | `backend/vitest.e2e.config.ts` |
| Isolation template | `backend/src/modules/memory/__tests__/SA4E-331-CrossProjectIsolation.test.ts` (shipped) | K10 mở rộng từ template này |
| Fixtures | `backend/src/modules/memory/__tests__/fixtures.ts`, `helpers.ts` (shipped) — tái dùng cho seed corpus | — |

### 2.2 Test Type Coverage

| Type | Description | Applicable |
|------|-------------|------------|
| **Functional** | Verify 11 AC theo FSD use cases + ICT contracts (IC-41…IC-55 hybrid; IC-01…IC-40 predicate sub-design) | Yes |
| **Regression** | Graph fallback Pega-pattern (`graph-fallback.test.ts`), SA4E-331 isolation, worker-findings gate, Wave 1 chunk/vector ingest path, **+ Lot 1 security-fix regression gate (TC-805 — 6 suite phải xanh trước Lot 2; TDD v2.2 §5.6.4/§7.6)** | Yes |
| **Performance** | PF-1 (vector read with predicate p95 < 150ms, 12k-row corpus), PF-4 (isolation test < 60s); brute-force O(n) MVP ghi nhận giới hạn | Yes (sau execution) |
| **Security** | Tenant isolation 3 legs (AC2.6/C4), fail-closed chain (S-3…S-6), audit attribution (B-22), error message discipline (S-10) | Yes — Security Agent review |
| **Usability** | UI/UX | ⛔ No — no UI in Wave 2 |
| **Compatibility** | **Dual-engine parity** SQLite vs PostgreSQL cho BM25 + vector legs (AC2.9); migration 020 idempotent (COM-3) | Yes |

### 2.3 Test Approach

- **Risk-based prioritization:** AC2.6 (isolation/C4 — security gate) và AC2.2/AC2.8/AC2.10 (fail-closed semantics) test đầu tiên; rồi AC2.3/AC2.4/AC2.5; AC2.1/AC2.11 (recall) cuối vì phụ thuộc corpus seed + threshold agreement; AC2.7/AC2.9 song song.
- **Automation-first:** PBT/UT/IT/E2E-API automated từ đầu (sau DEV xong); SIT chỉ cho 2 mục manual (log visibility + freshness/sign-off).
- **Dual-engine parity (AC2.9):** Cùng bộ semantic assertions chạy trên SQLite (test stack local) và PostgreSQL (`sa4e_db_uat` / test compose); tie tolerance `|ΔfinalScore| < 1e-6` → tie-break `chunk_id ASC` (TDD §5.1.5 point 4) để parity không flaky.
- **Two-project isolation (AC2.6):** Methodology FSD §6.2 — seed Project A + B (50 distinct vectors each), JWT riêng mỗi project, assert cả 3 legs × 2 engines, 0 cross-tenant findings. **Vocabulary claims thật (DISC-M4):** project context truyền qua header `X-Project-Id` / claim `pid` → `ProjectContext`; scope = scope clauses WORKSPACE/PROJECT/SHARED của `IsolationLayer.buildReadFilter`; KHÔNG có claim `project_id`/`scope`/`role` trong JWT. Model theo `SA4E-331-CrossProjectIsolation.test.ts` (`makeTempDb` + `MemoryEngine` + dispatchers với scopeCtx `{userId, projectId}`).
- **Degrade testing (AC2.10):** Inject lỗi VectorLeg (throw/timeout/corpus hỏng) → assert lexical-only results + `degraded: true` + structured log entry `HYBRID_SEARCH_VECTOR_DEGRADE` tồn tại từng event (không dedupe); **silent degrade = FAIL** (WR-14).
- **Recall measurement (AC2.11):** recall@10 trên bộ 22 câu hỏi tiếng Việt paraphrase (gold labels trong `test-data/paraphrase-questions.csv`); baseline FTS-only ghi nhận làm đối chứng before/after (AC2.1); **ngưỡng đã SM approve 2026-12-19 (§10.3 — A16 closed):** recall@10 ≥ 0.80, recall@5 ≥ 0.60, delta vs baseline ≥ +0.40, ≤ 4 misses.
- **Tool-surface security vectors (AC2.6 — TDD v2.2 §7.6/C7):** 8 vectors TS-1…TS-7 + **TS-5b** chạy qua **tool surface thật** (REST `POST /mcp/tools/call` cho TS-1…TS-7; **`/mcp` streamable-HTTP** cho TS-5b), không bypass route — verify FIX-461-01/02/03 + **SEC-461-08** (`_projectContext` forgery direct path + `/mcp` no-header — SECURITY-REVIEW v2.1 `11561ac2` §5.8 **CONFIRMED MAJOR ~CVSS 8.1, write-capable: `mem_ingest` poisoning + `mem_crud` delete qua `dispatcher.ts:73/77`**; = SA working ID SEC-W2-NEW-01). Service-level-only test sẽ PASS trong khi holes còn mở (SEC-461-02/461-08 không qua service layer — TDD §6.1) ⇒ vectors là **bắt buộc, không tùy chọn**; C7 không satisfied khi bất kỳ transport còn pass caller args chưa strip vào `withScopeContext` (REVIEW §8.1). **Lot ordering (TDD §5.6.4):** Lot 1 (security fixes + vectors TS-1…TS-7 + TS-5b + regression suite TC-805) PHẢI xanh **trước** Lot 2 (hybrid search) — FIX-461-02 chạm shared scope chain. AC2.6 evidence gộp cả 2 lot (3 legs + tool surface).
- **Fail-closed verification:** Mọi path fail (model/dimension lệch, predicate thiếu/mâu thuẫn, filter malformed) phải produce error code cụ thể (`EMBEDDING_MODEL_MISMATCH`, `EMBEDDING_DIMENSION_MISMATCH`, `ISOLATION_VIOLATION`, `PROJECT_CONTEXT_REQUIRED`, `INVALID_FILTER`) + structured log — không bao giờ trả kết quả sai hoặc im lặng.
- **UAT-only writes:** Mọi write test target `sa4e_db_uat`; prod `sa4e_db` **ZERO-WRITE** (GOV-2); migration 020 apply UAT-only qua controlled CLI; version giữ `1.56.0`.
- **Traceability:** Mọi TC reference source requirement (AC2.x, BR-W2-x, IC-xx, FSD TC-xx) trong RTM.md.

### 2.4 Entry Criteria

| Level | Entry Criteria |
|-------|----------------|
| **Planning (lot này)** | BRD v2.0 + FSD v2.1 + TDD v2.0 + DISCREPANCY v2.0 hiện diện; SM lot brief giao quyền QA planning; **KHÔNG cần code** (TEST-REPORT deferred) |
| **PBT + UT** | Wave 2 DEV xong: package `engine/hybrid/` tồn tại (TDD §5.3: HybridSearchService, QueryEmbedGuard, legs/, HybridFilterPipeline, ContextPackager, DegradeHandler); unit tests của DEV pass; build sạch |
| **IT** | Migration 020 apply UAT-only qua `npm run kb:chunk:migrate:apply` + guards (TDD §4.5); test stack PostgreSQL lên qua `npm run db:test:up` (project `sa4e-test` — guardrail SA4E-335); seed corpus (Project A/B + paraphrase gold labels) sẵn sàng từ 5 CSVs |
| **E2E-API** | Backend chạy trên build Wave 2; JWT auth operational (`KB_TOKEN_SECRET`, `CODE_INTEL_REQUIRE_AUTH`); tool definitions mới (description synced) load được qua `tools/list`; **vectors TS-1…TS-7 + TS-5b yêu cầu Lot 1 (C7) implement xong + regression gate TC-805 xanh trước (TDD v2.2 §5.6.4)** |
| **SIT** | UAT environment stable; freshness verification points TDD §10.4 (1–6) reachable; recall threshold đã approve (§10.3 — SM 2026-12-19) |

### 2.5 Exit Criteria

| Level | Exit Criteria |
|-------|---------------|
| **PBT** | 100% properties pass across random seeds; không counter-example shrink-wrapped |
| **UT** | 100% unit tests pass; 0 failures |
| **IT** | All integration tests pass trên **cả 2 engines**; two-project isolation: **0 cross-tenant findings** (M4); migration 020 verified (idempotent, backfill đúng); dual-engine parity với tie tolerance documented |
| **E2E-API** | Tool surface tests pass; error codes match FSD §9.1 (`PROJECT_CONTEXT_REQUIRED`, `ISOLATION_VIOLATION`, `EMBEDDING_*_MISMATCH`); description↔code diff = 0; **tool-surface vectors TS-1…TS-7 + TS-5b pass (E2E-API-06…13): ISOLATION_VIOLATION reject / PROJECT_CONTEXT_REQUIRED refuse / strip semantics / `/mcp` no-header fail-closed / 0 foreign hits read+write — C7 evidence** |
| **SIT** | Manual cases executed; freshness points TDD §10.4 pass; recall threshold sign-off recorded |
| **Recall gate (AC2.11)** | recall@10 ≥ 0.80 + recall@5 ≥ 0.60 + delta vs FTS-only baseline ≥ +0.40 + ≤ 4 misses (ngưỡng **SM approved 2026-12-19** — §10.3) trên bộ paraphrase tiếng Việt; metrics file `ac2.11-recall-paraphrase-vi.metrics.txt` tồn tại |
| **Overall** | Go/No-Go Phase 6 verdict: **GO** nếu 11/11 AC có real evidence (BRD §10.1 reserved paths đầy đủ), RTM 100%, 0 Critical defects, recall đạt ngưỡng, version `1.56.0`, prod zero-write attestation; ngược lại **NO-GO**. ⛔ Lot planning này KHÔNG cấp verdict — verdict chỉ sau execution thật. |

---

## 3. Test Scope

### 3.1 Features In Scope

| # | Feature / Story | AC | Priority | FSD Reference | Test Type |
|---|----------------|-----|----------|---------------|-----------|
| 1 | Paraphrase semantic search — before/after tự động trên bộ câu hỏi tiếng Việt | AC2.1 | MUST HAVE | BRD §2.3 UC-W2-01; FSD TC-12; IC-42/IC-45 | IT (integration, 2 transcripts) |
| 2 | Model/dimension guard fail-closed + log (gồm hash-fallback reject) | AC2.2 | MUST HAVE | BRD §2.4 BR-W2-02; FSD TC-18; IC-41 | UT + PBT |
| 3 | RRF fusion BM25+vector+graph (RRF_K=60) + composite score preserved + filters fail-closed 3 legs | AC2.3 | MUST HAVE | BRD §2.4 BR-W2-03/04/05; FSD IC-43/44/45/46; S-11/S-12/S-13 | UT + IT |
| 4 | Filter-before-paging chống starve | AC2.4 | MUST HAVE | BRD §2.4 BR-W2-06; FSD TC-14; IC-47 | UT + PBT |
| 5 | Context packaging theo token budget + nhãn nguồn (file + page/heading + chunk id) | AC2.5 | MUST HAVE | BRD §2.3 UC-W2-04; FSD IC-48; §6.4 | UT |
| 6 | Tenant isolation **3 legs + TOOL SURFACE** × 2 engines (two-project test tương đương SA4E-331 + vectors TS-1…TS-7 + TS-5b) — đóng C4/B-20; **closure REQUIRES C7** (TDD v2.2 §6.1/§6.7.1) | AC2.6 | MUST HAVE | BRD §1.4 C4; FSD §6.2, TC-01/TC-02, S-1…S-13; IC-01…IC-40; TDD v2.2 §5.6/§6.1/§7.6 | IT (2 engines) + E2E-API (incl. 8 vectors + TC-805 gate) |
| 7 | Tool-description sync: mem_search/kb_graph_query/find_tools (diff = 0; ranking; threshold) | AC2.7 | MUST HAVE | BRD §2.3 UC-W2-05; FSD TC-17; IC-49/50/51 | UT + E2E-API |
| 8 | Explicit zero-result — `PROJECT_CONTEXT_REQUIRED` khi thiếu project context | AC2.8 | MUST HAVE | BRD §2.4 BR-W2-09; FSD TC-19; IC-52 | UT + E2E-API |
| 9 | Dual-engine parity SQLite + PostgreSQL (BM25 + vector legs; curated-helpers fix) | AC2.9 | MUST HAVE | BRD §2.3 UC-W2-03; FSD TC-15; IC-53 | IT (2 engines) |
| 10 | Degrade lexical-only KÈM LOG (không silent) — pattern `symbol-search.ts:56-71` | AC2.10 | MUST HAVE | BRD §2.4 BR-W2-08; FSD TC-16; IC-55 | UT + SIT (log visibility) |
| 11 | Unit + integration test cho từng AC; recall@k trên bộ paraphrase tiếng Việt | AC2.11 | MUST HAVE | BRD §8 M2; FSD TC-13; TDD §7.3 | IT + metrics + SIT (sign-off) |
| 12 | Migration 020 — `project_id` trên `knowledge_chunk_vector` (AC2.6 enabler): DDL + backfill + index, 2 engines, idempotent | AC2.6 (enabler) | MUST HAVE | FSD IC-15/IC-29; TDD §4 | IT |
| 13 | Audit attribution (B-22) trên hybrid search operations | BR-W2-14 | MUST HAVE | FSD IC-11, S-7; TDD §6.4 | UT + Security |

### 3.2 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| O1 | pgvector / ANN index | Explicitly out of scope (Jira §Out of scope; BRD §1.2). Brute-force MVP accepted (BR-W2-13) |
| O2 | Generation + citations (Phase 3) | Wave 3 `SA4E-462`; Wave 2 chỉ cung cấp packaged context + manifest làm đầu vào |
| O3 | Rerank LLM/cross-encoder | Explicitly out of scope (Jira; BRD §1.2) |
| O4 | Web ingest | Theo dõi duy nhất tại story `SA4E-478`; AC1.8/AC1.9 v1.x đã LOẠI BỎ (BRD §11.3) |
| O5 | Admin cross-project exception (`role: admin`) | **KHÔNG implement Wave 2** (DISC-M2; TDD §6.5; IC-10/R-16/S-8) — jwt-auth.ts không có role claim; mọi cross-project read: 403. BR-W2-15 chỉ là design decision, không phải Jira AC |
| O6 | C5/B-21 (`/api/v1/enrich` exemption narrowing) | **CARRY** → enrich backlog ticket; KHÔNG phải gate Wave 2 (BRD §1.4/§1.5.3) |
| O7 | Any write to production `sa4e_db` vector/KB data | ZERO-WRITE (GOV-2); `sa4e_db_uat` là môi trường writable duy nhất |
| O8 | Version bump / tag / merge / push / VSIX | Release giữ nguyên `1.56.0` (BRD §1.2) |
| O9 | A new user-facing UI | Wave 2 là tool surface + API (TDD §10.3); nếu phát sinh UI cần spec riêng |
| O10 | TEST-REPORT execution report | **DEFERRED pending Wave 2 DEV** — lot này chỉ planning; không simulate kết quả |
| O11 | FSD TC-09 (quarantine review authorization) — route Wave 1 | Đã có suite Wave 1; không phải scope hybrid Wave 2 — regression qua TC-802 |
| O12 | FSD TC-07 (`/api/v1/enrich` exemption narrowing test) | CARRY (O6) — không test trong Wave 2 |

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL/Path | Database | Purpose |
|-------------|----------|----------|---------|
| **UAT** | localhost:48721 (Hono backend) | `sa4e_db_uat` (PostgreSQL 16.13 + pgvector 0.8.2) — **duy nhất writable** | E2E-API, SIT, migration 020 apply, recall corpus |
| **Test stack (PG)** | `backend/docker-compose.test.yml` — `npm run db:test:up` / `db:test:down`, project `sa4e-test`, volumes `*_test_data` | PostgreSQL tách biệt prod | IT dual-engine (PostgreSQL leg) — ⛔ guardrail SA4E-335: KHÔNG `down -v`/`volume rm`/`prune`/`rm -f` |
| **DEV (local)** | vitest configs | SQLite (in-memory/temp via `sa4e-testkit` `makeTempDb`) | PBT/UT + IT SQLite leg |

### 4.2 Database & Schema Requirements

| Requirement | Detail |
|-------------|--------|
| Target database | `sa4e_db_uat` — writable duy nhất cho Wave 2; prod `sa4e_db` ZERO-WRITE |
| Migration 020 | Apply UAT-only qua `npm run kb:chunk:migrate:apply` + guards (TDD §4.5); version 20 trong ledger; DISC-L1: DEV confirm 011–019 unreserved trước khi ghi ledger |
| Schema sau 020 | `knowledge_chunk_vector.project_id` (TEXT NOT NULL, backfill từ `knowledge_chunk.project_id`) + index; `knowledge_entries.project_id` đã có sẵn (DISC-H1 — KHÔNG thêm cột `project`) |
| Boot path | 009/010/020 read-only tại boot (IC-17); mutation chỉ qua controlled CLI |
| Embedding model | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` — 384-dim, ONNX (`EmbeddingService`); `backend_kind='onnx'` invariant |
| JWT auth | Claims thật: `sub`/`wid`/`pid` + header `X-Project-Id` → `ProjectContext` (DISC-M4); `KB_TOKEN_SECRET`, `CODE_INTEL_REQUIRE_AUTH` |

### 4.3 Test Data Requirements — 5 CSV files tại `documents/SA4E-461/test-data/`

| # | File | Nội dung | AC phục vụ |
|---|------|----------|-----------|
| 1 | `paraphrase-questions.csv` | 22 câu hỏi tiếng Việt paraphrase (không trùng từ khoá với tài liệu) + gold labels (target file/chunk) + baseline check | AC2.1, AC2.11 |
| 2 | `isolation-fixtures.csv` | Fixture 2 projects (A: `proj-sa4e461-a`, B: `proj-sa4e461-b`) × 3 legs × 2 engines + no-context + cross-project cases; expected isolation matrix | AC2.6 (AC2.9) |
| 3 | `model-mismatch-cases.csv` | 8 case lệch model/dimension/hash-fallback/backend-kind + expected error codes + log events | AC2.2 |
| 4 | `filter-cases.csv` | 9 loại filter (scope/project/type/tier/tags/source_prefix/module/page/heading) + anti-starvation + override attempt + malformed | AC2.3, AC2.4 |
| 5 | `degrade-cases.csv` | 7 case inject lỗi vector-leg/BM25-leg/all-legs + expected degrade mode + log assertions + isolation-when-degraded | AC2.10 |

### 4.4 External Dependencies

| System | Dependency | Mock/Stub Available |
|--------|------------|---------------------|
| **ONNX embedding model** | `@huggingface/transformers`, 384-dim, model contract index-time | ✅ real model cho IT/E2E; ❌ không mock cho AC2.1/AC2.11 (recall cần vector thật); stub cho UT guard |
| **PostgreSQL 16.13 + pgvector 0.8.2** | Test stack + UAT | ✅ — `docker-compose.test.yml` cho IT |
| **SQLite** | Test leg local | ✅ — `sa4e-testkit` `makeTempDb` (shipped) |
| **IsolationLayer / jwt-auth** | Primitives shipped Wave 1 (reuse, không mock trong IT) | ✅ shipped — `IsolationLayer.ts`, `jwt-auth.ts` |
| **pino logger / log sink** | Degrade log + guard reject log assertions | ✅ — spy logger trong UT; log sink thật trong SIT |
| **BudgetAllocator / TokenBudgetManager / CompositeScorer / fuseRankedList** | Primitives shipped (TDD §2.4 reuse contracts) | ✅ shipped — reuse-only, CẤM re-implement |

---

## 5. Test Schedule

> ⚠️ Các phase execution **PENDING Wave 2 DEV** — ngày dưới đây là kế hoạch có điều kiện (sẽ chốt lại khi DEV xong). Lot planning hoàn thành 2026-12-19.

| Phase | Start Date | End Date | Duration | Milestone |
|-------|-----------|----------|----------|-----------|
| **Test Planning (lot này)** | 2026-12-19 | 2026-12-19 | 1 day | ✅ STP + STC + RTM + 5 CSVs created; BA review; SM gate |
| **Recall threshold agreement (A16)** | 2026-12-19 | 2026-12-19 | 0.5 day | ✅ **DONE — SM approve 2026-12-19** (§10.3: recall@10 ≥ 0.80, recall@5 ≥ 0.60, delta ≥ +0.40, ≤ 4 misses). A16 closed |
| **Wave 2 DEV completion (prerequisite)** | — | — | — | DEV Phase 5 (TDD §5.3) xong; build sạch; **Lot 1 (C7 security fixes + vectors TS-1…TS-7 + TS-5b + regression gate TC-805) trước Lot 2 (hybrid)** (TDD v2.2 §5.6.4) — PENDING |
| **Test Data Prep** | T0 | T0+1 | 1 day | Seed corpus UAT (Project A/B + paraphrase gold labels) từ CSVs |
| **PBT + UT** | T0+1 | T0+3 | 3 days | QueryEmbedGuard/legs/fusion/filter/packager/degrade unit tests pass |
| **IT (SQLite + PostgreSQL)** | T0+3 | T0+6 | 4 days | Two-project isolation 3 legs × 2 engines; dual-engine parity; migration 020; paraphrase before/after |
| **E2E-API (tool surface)** | T0+6 | T0+8 | 3 days | mem_search/kb_graph_query/find_tools E2E; error codes; description sync |
| **Recall measurement (AC2.11)** | T0+8 | T0+9 | 2 days | recall@10 + baseline transcript; metrics file |
| **SIT (Manual)** | T0+9 | T0+10 | 2 days | Log-sink visibility; freshness TDD §10.4; threshold sign-off |
| **Defect Fix & Retest** | T0+10 | T0+12 | 3 days | All Critical/Major fixed |
| **Go/No-Go Phase 6 + TEST-REPORT** | T0+12 | T0+12 | 1 day | TEST-REPORT thật (KHÔNG simulate); DOCX + Jira attach |

**Milestones:**
- **S1**: STP + STC + RTM approved by SM + BA (lot này — 2026-12-19)
- **S2**: ✅ Recall threshold SM approve 2026-12-19 (§10.3) — A16 closed
- **S3**: Wave 2 DEV xong (Lot 1 trước Lot 2 — TDD v2.2 §5.6.4) — PENDING (entry cho mọi execution)
- **S4**: Isolation 3 legs × 2 engines pass — C4/B-20 closure evidence
- **S5**: Recall đạt ngưỡng + 11/11 AC evidence — GO/NO-GO Phase 6

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility |
|------|------|----------------|
| **Test Lead** | QA Agent | Test planning (STP/STC/RTM/CSVs), execution sau DEV, defect reporting, go/no-go evidence pack |
| **QA Engineer** | QA Agent | Test case design + execution + CSV test data prep + evidence collection |
| **BA (UAT support)** | BA Agent | Business review của STC (semantic expected results); AC verbatim confirmation |
| **Developer** | DEV Agent | Wave 2 implementation (TDD §5.3); bug fixing; unit tests shipped cùng code |
| **DevOps** | DevOps Agent | Test stack (`sa4e-test` compose), migration 020 UAT apply support, UAT environment |
| **Security Agent** | Security Agent | AC2.6 isolation review (C4 closure), S-1…S-13 enforcement verification, gate verdict security |
| **SM (Scrum Master)** | SM | Gate orchestration; recall threshold agreement (A16); DOCX/XLSX export; Jira status; STATUS.json |

**Tools:**
- Test management: Jira (STP/STC/RTM tickets)
- Automation: vitest, fast-check
- Test data: 5 CSV files tại `documents/SA4E-461/test-data/`
- Bug tracking: Jira (defects linked to test cases)
- Evidence: `documents/SA4E-461/evidence/` (reserved paths BRD §10.1 — tạo khi execution)
- Memory ingest: `mem_ingest_file` cho STP/STC/RTM

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| **R1** | Recall dưới ngưỡng trên bộ paraphrase tiếng Việt (AC2.11; BRD WR-1) | High | Medium | Đo recall sớm với baseline question set; tuning RRF/composite weighting trước gate; tài liệu hoá ngưỡng đã thống nhất; đề xuất ngưỡng tham khảo §10.3 |
| **R2** | RRF fusion sai thứ tự do tương tác composite score (WR-2) | Medium | Medium | Golden-ranking tests (TC-004); tie tolerance 1e-6 documented; PBT-02 determinism |
| **R3** | Filter starvation — page rỗng khi filter loại nhiều kết quả (WR-3) | High | Medium | Filter-before-paging pattern; test chống starve chuyên dụng (TC-005/TC-401/TC-402/PBT-03) |
| **R4** | Parity lệch SQLite ≠ PostgreSQL (WR-4) | High | Medium | Semantic assertions engine-agnostic; tie tolerance; chạy cả 2 engines trong CI; sửa leg `knowledge_fts` SQLite-only (IC-53) |
| **R5** | Vector leg lỗi mà degrade silent (WR-5) | High | Medium | Degrade bắt buộc log từng event; TC-210/TC-211 assert log entry tồn tại; SIT-01 log-sink visibility |
| **R6** | Mở rộng graph fallback gây regression Pega-pattern (WR-6) | Medium | Medium | TC-801: `graph-fallback.test.ts` phải pass; fallback mở rộng additive |
| **R7** | Cross-tenant leak qua BM25/graph legs chứ không chỉ vector (WR-7) | High | Medium | Isolation test phủ cả 3 legs × 2 engines (TC-007/TC-008); S-11/S-12/S-13 verification; **tool-surface vectors TS-1…TS-7 + TS-5b (E2E-API-06…13 — SEC-461-01/02/03 + SEC-461-08 CONFIRMED MAJOR; TDD v2.2 §7.6)** |
| **R8** | Tool description sync thiếu sót (WR-8) | Medium | Medium | TC-310 description↔code diff check; audit sweep toàn bộ tool definitions trước gate (M3) |
| **R9** | Brute-force vector scan O(n) chậm ở quy mô prod (WR-9) | Medium | Medium | MVP brute-force accepted theo Jira; TC-603/TC-604 ghi nhận p95 + giới hạn O(n) vào tài liệu kiến trúc |
| **R10** | Production data bị ghi để chứng minh feature (WR-10) | Critical | Low | UAT-only execution; zero-write attestation; User approval trước mọi hành động prod |
| **R11** | **TEST-REPORT bị tạo sớm/simulate khi DEV chưa xong** | High | Medium | Lot này ghi rõ DEFERRED; mọi TC = PLANNED/NOT_RUN; evidence paths là reservations; QA chỉ execute sau S3 |
| **R12** | Vocabulary isolation test sai (dùng "role/scope claim" không tồn tại — DISC-M2/M4) | High | Medium | STC isolation TCs dùng `X-Project-Id`/`pid` → ProjectContext; scope = scope clauses; không test admin exception (không implement) |
| **R13** | Migration 020 conflict numbering (DISC-L1) | Low | Low | DEV confirm 011–019 unreserved trước khi ghi ledger version 20; TC-704 verify ledger |
| **R14** | Recall threshold không được chốt → gate blocked (A16) | Medium | **Low (đã mitigate)** | ✅ **SM approve 2026-12-19 (§10.3) — A16 closed**; residual risk: re-confirm + formal sign-off tại SIT-02 khi execution |
| **R15** | Tool-surface holes (SEC-461-01/02 live MAJOR + SEC-461-03 conditional + **SEC-461-08 `_projectContext` forgery — CONFIRMED MAJOR ~CVSS 8.1, write-capable** — Security v2.1 `11561ac2`) khiến service-level isolation test PASS trong khi leak vẫn mở (TDD v2.2 §6.1) | Critical | High (defects verified live — SM code-verify + Security code-verify 2026-12-19) | Tool-surface vectors TS-1…TS-7 + TS-5b bắt buộc (E2E-API-06…13); C7 gate blocks AC2.6 closure + hybrid exposure (TDD §6.7.1 — C7 widened v2.1: SEC-461-08 không defer được); Lot 1 trước Lot 2 (§5.6.4); regression suite TC-805 xanh trước Lot 2; SEC-461-08 fix = FIX-461-02 + v2.2 point 4 (`mcpServer.ts` edge strip) |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example |
|----------|------------|---------|
| **Critical** | System crash, data loss, security breach, cross-tenant leak | Project B vector/entry/node xuất hiện qua bất kỳ leg nào; predicate bị bỏ mà vẫn trả results |
| **Major** | Feature không hoạt động, workaround tồn tại, gate blocker | Silent degrade (không log); guard trả điểm sai khi model lệch; `PROJECT_CONTEXT_REQUIRED` thay bằng "No knowledge found" |
| **Minor** | Vấn đề nhỏ, cosmetic, documentation gap | Log field thiếu nhưng đủ assert; tie-break không deterministic trong trường hợp hiếm |
| **Trivial** | Typo, alignment, whitespace | Mô tả tool lệch 1 từ không đổi nghĩa |

### 8.2 Priority Levels

| Priority | Definition | SLA (Fix Time) |
|----------|------------|----------------|
| **P1** | Must fix immediately; blocks test execution | 4 hours |
| **P2** | Must fix before release; blocks go/no-go | 1 business day |
| **P3** | Should fix if time permits | 3 business days |
| **P4** | Nice to fix, can defer to next release | Next release |

### 8.3 Defect Lifecycle

```
New → Open → In Progress → Fixed → Ready for Retest → Verified → Closed
              ↓
          Reopened → In Progress
```

### 8.4 SLA per Severity

| Severity | SLA for Fix | SLA for Verification |
|----------|-------------|----------------------|
| Critical | 4 hours | 2 hours after fix |
| Major | 1 business day | 1 business day after fix |
| Minor | 3 business days | 1 business day after fix |
| Trivial | Next release | At discretion |

---

## 9. Test Metrics & Reporting

### 9.1 Metrics (BRD v2.0 §8 M1–M7)

| Metric | Formula | Target |
|--------|---------|--------|
| **M1 — AC pass rate** | AC2.1–AC2.11 pass with real evidence / 11 | 11/11 |
| **M2 — Recall paraphrase set** | recall@k hybrid trên bộ 22 câu tiếng Việt | recall@10 ≥ 0.80 (approved — §10.3; kèm recall@5 ≥ 0.60, delta vs baseline ≥ +0.40, ≤ 4 misses) |
| **M3 — Tool description sync** | Description↔code diff = 0 cho mọi tool thay đổi | 100% |
| **M4 — Cross-tenant leak** | Entry project khác xuất hiện qua BM25/vector/graph | 0 |
| **M5 — Dual-engine parity** | Isolation + behavior tests pass trên cả 2 engines | 100% |
| **M6 — Architecture documentation** | Tài liệu kiến trúc cập nhật (gồm giới hạn O(n) BR-W2-13) | Updated |
| **M7 — Memory sync** | KB/memory sync sau implementation | Done |
| Test Execution Rate | Executed / Total × 100% | 100% (sau execution) |
| Pass Rate | Passed / Executed × 100% | ≥ 95% |
| Defect Density | Defects / Test Cases | ≤ 0.1 |
| Critical Defect Count | Count Critical | 0 |
| RTM Coverage | Requirements có ≥1 TC / Total | 100% |

### 9.2 Reporting Schedule

| Report | Frequency | Audience |
|--------|-----------|----------|
| Test plan status (lot này) | 1× (2026-12-19) | SM, BA, Security |
| Daily Test Status | Hàng ngày trong execution (sau S3) | Project team, SM |
| Defect Summary | Hàng ngày trong execution | Dev team, SM |
| TEST-REPORT (thật) | 1× sau execution — **DEFERRED hiện tại** | All stakeholders |
| Go/No-Go Phase 6 Report | 1× (cuối execution) | SM, Release Owner, Security, QA |

---

## 10. Appendix

### 10.1 Glossary

| Term | Definition |
|------|------------|
| STP / STC / RTM | Software Test Plan / Test Cases / Requirements Traceability Matrix |
| PBT / UT / IT | Property-Based Test / Unit Test / Integration Test |
| E2E-API / E2E-UI / SIT | End-to-End API / End-to-End UI / System Integration Testing (manual) |
| RRF | Reciprocal Rank Fusion — score = Σ 1/(RRF_K + rank_i); RRF_K=60 governed constant |
| Legs | 3 retrieval channels: BM25 (lexical/FTS), vector (cosine), graph (ranked nodes) |
| Paraphrase | Câu hỏi diễn đạt không trùng từ khoá với tài liệu mục tiêu (bộ test AC2.1) |
| Filter-before-paging | Pattern áp filters trước paging chống starve — `symbol-search.ts:90-98` |
| Degrade (lexical-only) | Rút lui về lexical-only khi vector leg lỗi — bắt buộc KÈM LOG (AC2.10) |
| Fail-closed | Từ chối thao tác khi validation thiếu/mâu thuẫn — không trả dữ liệu |
| ProjectContext | Identity project trong code thật: từ header `X-Project-Id` / claim `pid` → `createProjectContext` (DISC-M4) |
| Scope clauses | WORKSPACE/PROJECT/SHARED clauses trong `IsolationLayer.buildReadFilter` — KHÔNG phải JWT claim (DISC-M4) |
| ISOLATION_VIOLATION | Error code cho predicate failure / cross-tenant attempt |
| PROJECT_CONTEXT_REQUIRED | Error code cho zero-result do thiếu project context (AC2.8) |
| C4 / B-20 | Security condition: vector read path phải có predicate + two-project isolation test trước khi expose — đóng qua AC2.6 |
| A16 | Assumption: recall threshold phải được SM/QA thống nhất trước gate — ✅ **closed: SM approved 2026-12-19 (§10.3)** |
| T-AC2.x | Reserved test IDs (BRD §10.1) — reservations, không phải claim đã pass |

### 10.2 Assumptions

- Wave 1 primitives còn tương thích và được reuse (không redesign): `fuseRankedList`, `BudgetAllocator`, `TokenBudgetManager`, `CompositeScorer`, `IsolationLayer`, `EmbeddingService` (TDD §2.4 reuse contracts).
- Chunk vectors Wave 1 đủ chất lượng cho vector leg (384-dim, ONNX, cùng model contract).
- RRF_K=60 là hằng số đã validated (đang dùng bởi snapshot-retrieval/hybridSearch).
- Thiết kế predicate FSD/TDD mở rộng được sang BM25 + graph legs (sub-design AC2.6).
- **Recall threshold đã chốt** — SM approve 2026-12-19 (§10.3): recall@10 ≥ 0.80, recall@5 ≥ 0.60, delta vs FTS-only baseline ≥ +0.40, ≤ 4 misses. A16 closed.
- SM gán test/evidence identifiers từ reserved IDs BRD §10.1; tài liệu này không claim test nào đã pass.
- Không có user-facing UI trong Wave 2; E2E-UI level = N/A.
- Web ingest ngoài scope (SA4E-478); C5/B-21 carry (enrich backlog ticket).
- DISCREPANCY v2.0 đã neo spec vào code thật: isolation test dùng vocabulary `X-Project-Id`/`pid` (DISC-M4); admin exception không test (DISC-M2); anchor `dispatchers/search.ts:24` (DISC-M1).

### 10.3 Recall Threshold (AC2.11 / A16 — ✅ SM APPROVED 2026-12-19)

> ✅ **SM approved ngày 2026-12-19** — A16 closed. Các giá trị dưới đây là **ngưỡng chính thức** cho AC2.11 recall gate (các giá trị này vốn là đề xuất tham khảo của QA từ v1.0 — SM xác nhận, không thay đổi số). Khi execution chạy, ngưỡng được **ghi lại vào TEST-REPORT** + formal sign-off tại SIT-02.

| # | Metric | Approved threshold | Rationale |
|---|--------|--------------------|-----------|
| 1 | **recall@10 (primary)** | **≥ 0.80** (≥ 18/22 queries có gold chunk trong top-10) | Bộ 22 câu paraphrase; corpus seed UAT có chủ đích; hybrid (vector+BM25+graph) phải vượt đáng kể baseline FTS-only |
| 2 | recall@5 (secondary) | **≥ 0.60** (≥ 14/22) | Chất lượng thứ hạng, không chỉ recall thô |
| 3 | Baseline đối chứng (before) | Ghi nhận, không đặt ngưỡng | FTS-only trên cùng bộ câu — làm bằng chứng "before/after" cho AC2.1; kỳ vọng baseline miss đa số câu paraphrase |
| 4 | Delta requirement | Hybrid recall@10 − baseline recall@10 **≥ +0.40** | Chứng minh semantic search thật sự cải thiện paraphrase, không chỉ do corpus dễ |
| 5 | Per-query misses | **≤ 4 queries miss** | Mỗi miss phải có analysis (gold label sai? corpus thiếu? ranking?) trong metrics file |

**Procedure sau approval:** QA trình bộ câu hỏi + gold labels (`paraphrase-questions.csv`) tại SIT-02 → xác nhận ngưỡng không đổi (hoặc SM quyết định thay đổi → cập nhật STC TC-705/SIT-02 theo quyết định đó) → ghi vào TEST-REPORT (khi execution) → sign-off tại SIT-02. Metrics output: `ac2.11-recall-paraphrase-vi.metrics.txt` (recall@k, precision, per-query hits/misses).

---

## 11. Requirements Traceability Matrix (RTM) — Pointer

RTM đầy đủ nằm tại **`documents/SA4E-461/RTM.md`** (file riêng, format Wave 1 `documents/SA4E-460/RTM.md`).

**Tóm tắt coverage (chi tiết trong RTM.md):**

| Category | Total | Covered by STC | Coverage |
|----------|-------|----------------|----------|
| Acceptance Criteria (AC2.1–AC2.11) | 11 | 11 (mỗi AC ≥ 3 TC) | 100% |
| Business Rules (BR-W2-01–16) | 16 | 16 | 100% |
| User Stories (UC-W2-01–05) | 5 | 5 | 100% |
| FSD test scenarios (TC-01–TC-19) | 19 | 17 (TC-07 CARRY; TC-09 Wave 1 regression) | 100% applicability |
| ICT rows (IC-01…IC-55) | 55 | 55 (grouped mapping) | 100% |
| Security enforcement (S-1…S-13) | 13 | 13 | 100% |
| Error codes (FSD §9.1 / TDD §5.4) | 10 | 10 | 100% |

**Tổng STC: 85 test cases** — 67 TC-numbered (TC-001…TC-805) + 3 PBT + 13 E2E-API (gồm **8 tool-surface vectors TS-1…TS-7 + TS-5b** — TDD v2.2 §7.6/C7) + 2 SIT. E2E-UI: N/A (no UI). Trạng thái tất cả: **PLANNED / NOT_RUN** (TEST-REPORT deferred pending Wave 2 DEV).

---

**End of STP.**
