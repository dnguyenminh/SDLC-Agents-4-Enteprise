# Software Test Plan (STP)

## SDLC-Agents-4-Enterprise — SA4E-461: Wave 2 — KB Semantic Search (Hybrid RRF) + Context Packaging + Tenant Isolation 3 Legs

---

> ## ✅ EXECUTION STATUS (v1.5) — ROUND A DONE: RECALL GATE AC2.11 PASS 4/4 · TEST-REPORT v1.0 ĐÃ TẠO
>
> **Round A (2026-12-20, HEAD `adde964a`, branch `SA4E-445`, v1.56.0 — evidence commit `a4b91b25`, SM verified):** QA đã execute chính thức phần gate cốt lõi của STP:
> - **UAT official seed (TC-709 steps 1–3): PASS** — entries +8 / chunks +16 / vectors +16 (toàn bộ stamped `proj-sa4e461-a`, health no-drift, manifest 16 labels unique).
> - **Official recall gate (TC-705/TC-709 step 4): PASS 4/4** — recall@10 1.000 ≥ 0.80 · recall@5 0.864 ≥ 0.60 · FTS baseline@10 0.000 (recorded) · delta +1.000 ≥ +0.40 · misses 0 ≤ 4.
> - **K10 two-project test-stack (TC-007/TC-008): PASS 8/8** (3 legs × 2 engines, migration 020).
> - **TS-12/TS-13 (E2E-API-18/19): PASS 7/7 in-process** (deployed-server transcript chưa sản xuất).
>
> **Residual gaps (trung thực, không simulate):** **R16** two-project UAT leg NOT RUN (không UAT server listener + `.env.uat` không JWT secret + không token-mint script + Project-B corpus UAT = 0); **invocation quirk:** npm strips `--corpus` — isolation profile phải gọi trực tiếp `npx tsx scripts/kb-chunk-store/chunk-seed-uat.mjs --corpus isolation`; **corpus KEPT** trên UAT (cleanup: `npm run kb:chunk:seed:uat -- --cleanup`); C8 posture verify pending DevOps (STATUS.json `4f5fe30f` — Blocker 3).
>
> **88/94 TC còn lại: PLANNED/NOT_RUN chính thức** — unit/IT suites xanh ở mức SM oracle (Lot 2: 53 files/356 PASS · Lot 2b: 39 files/219 PASS + 1 skip = live-UAT leg · Lot 1.5: 20 files/144 PASS · Lot 1: 17 files/122 + 5/29 PASS) — provenance ghi trung thực trong TEST-REPORT §3.1, KHÔNG đếm vào official execution.
>
> **Chi tiết đầy đủ:** `documents/SA4E-461/TEST-REPORT.md` (verdict từng AC2.1–AC2.11: 1 PASS + 10 PARTIAL + 0 FAIL; residual gaps §7; Go/No-Go conditional §9). Thresholds §10.3 KHÔNG đổi (SM approved 2026-12-19 — A16 closed). Evidence paths trong RTM: các path Round A giờ là **evidence thật**; các path còn lại vẫn là RESERVATION (BRD v2.0 §10.1).

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-461` (issue id 14349, Epic SA4E-459) |
| Title | Wave 2 — Test Plan for KB Semantic Search: Hybrid RRF (BM25 + vector + graph) + Context Packaging + Tenant Isolation 3 Legs |
| Author | QA Agent |
| Version | 1.5 |
| Date | 2026-12-21 |
| Status | **Execution Round A recorded — recall gate AC2.11 PASS 4/4; K10 8/8; TS-12/13 7/7 in-process; 6/94 TC executed (2 PASS + 4 PARTIAL); TEST-REPORT v1.0 đã tạo; residual: R16 + server transcript + C8** |
| Related BRD | `documents/SA4E-461/BRD.md` v2.0 — 11 AC (AC2.1–AC2.11), 16 BR (BR-W2-01–16), 5 UC (UC-W2-01–05) |
| Related FSD | `documents/SA4E-461/FSD.md` v2.1 — ICT 55 rows (IC-01…IC-40 predicate sub-design + IC-41…IC-55 hybrid), 19 test scenarios (TC-01…TC-19), security S-1…S-13 |
| Related TDD | `documents/SA4E-461/TDD.md` v2.4 — §5.6 security-fix lot C7 stage 1 (v2.2 point 4: `/mcp` edge strip), §5.7 Lot 1.5 (C7 stage 2 — FIX-461-04…08 kb-graph WRITE/ADMIN family + §5.7.6 governed-audit wiring + §5.7.7 Q7 REMOVE), §6.1 AC2.6 (3 legs + tool surface — two-layer), §6.7.1 C7 two-stage gate, §7 Test Strategy + §7.6 vectors TS-1…TS-7 + TS-5b + §7.7 vectors TS-8…TS-13, **§5.8 BR-W2-16 (v2.4 — QA-execution prerequisite: §5.8.1 write-path stamp fail-closed `KB_CHUNK_PROJECT_ID_MISSING` + §5.8.2 reindex path documented + §5.8.3 UAT corpus SEED-A + §5.8.4 TC-315/TC-704 alignment), §7.8 BR16-IT-1…4**, §5.1 contracts, migration 020 |
| Related Security | `documents/SA4E-461/SECURITY-REVIEW.md` v2.2 (§5.9–§5.13 — SEC-461-09/10/11/12/13; §8.2 Lot 1 PASS; §8.3 C7 widening) + `SECURITY-ASSESSMENT.md` v2.2 (§2.3 C7 two-stage; §5.2 Q7/Q8) |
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
| 1.3 | 2026-12-20 | QA Agent | Sync per **TDD v2.3** (`c2c030af`) + **Security v2.2** (`d2843e3b`) + **DEV Lot 1.5 landed** (`d51755c0`/`b4d2e179`/`05a85617`): (1) references TDD v2.2 → **v2.3** (§5.7 Lot 1.5 + §7.7 TS-8…TS-13 + §6.7.1 C7 two-stage); (2) sequencing 2-lot → **3-lot** (§5.6.4: Lot 1 ✅ → Lot 1.5 ✅ implement + unit tests xanh → Security re-verify → Lot 2); (3) STC total 85 → **92 TC** (+6 vectors E2E-API-14…19 + TC-806 Lot 1.5 regression gate — recount từ tài liệu: 68 TC-numbered + 3 PBT + 19 E2E-API + 2 SIT); (4) AC2.6 = **two-layer** — layer 1 read-scope FIXED-VERIFIED; layer 2 WRITE/ADMIN family (SEC-461-09/10/11/12/13) tests unit-green, awaiting Security re-verify; (5) risk **R15 update** — holes layer 2 đã fix (Lot 1.5) — risk còn lại = Security re-verify verdict; (6) **§10.3 threshold KHÔNG đổi** (SM approved 2026-12-19 — giữ nguyên). KHÔNG tạo TEST-REPORT; không simulate execution. |
| 1.3 (cont.) | 2026-12-20 | QA Agent | Status update theo **Security v2.3 (`725f27b8` — REVIEW+ASSESSMENT)**: C7 stage 2 re-verify **PASS** — SEC-461-09/10/11/12/13 FIXED-VERIFIED (REVIEW §8.4); Security oracle ĐỘC LẬP 22 files/132 tests PASS; TS-13 non-vacuous + runtime-confirmed; governed-audit wiring verified (deviation-3 CLOSED); 6 deviations dispositioned all CONFIRMED; **C7 FULLY CLOSED — Lot 2 start gate RELEASED**; SEC-461-04 envelope RESTORED (deferral STANDS conditional — D1 open + D2 standing trigger). R15: residual "awaiting Security re-verify" → **đã giải quyết bằng verdict PASS**; risk còn lại của R15 = exposure gate (C8 + Lot 2 + full two-project test). AC2.6 layer 2 → FIXED-VERIFIED (overall PARTIAL — C4 OPEN). Không đổi strategy/threshold — chỉ sync verdict references. |
| 1.4 | 2026-12-20 | QA Agent | Sync per **TDD v2.4 (`2253c2f8` — §5.8 BR-W2-16 + §7.8)** — QA-execution prerequisite cho official recall gate: (1) **§5.1 mới — UAT official run procedure** (SEED-A corpus seed guarded `kb:chunk:seed:uat` + expected counts entries +8/chunks +16/vectors +16 + stats `chunks=16 · chunk_vectors=16 · vector_rows_missing_project=0` + recall runner `kb:recall:uat` + thresholds §10.3 in ra QA quyết pass/fail + two-project full run + cleanup decision); **SEED-A rationale** (A16 stays closed — corpus purpose-built khớp đúng question set + gold labels đã approved; reject memory_audit/canonical-14.835/knowledge_entries — TDD §5.8.3); (2) **dependency Project-B credentials trên UAT** (§4.4 — cần xác nhận tồn tại trước two-project UAT run — SA disclose #2.iv) + risk **R16**; (3) references TDD v2.3 → **v2.4** (§1.3 + Document Info); (4) STC total 92 → **94 TC** (+TC-708 BR16-IT-1/2 stamp — AUTOMATED pending DEV lot 2b; +TC-709 BR16-IT-3 UAT official run — execution-pending guarded; TC-315/TC-704 aligned §5.8.4); entry criteria IT += UAT SEED-A seed. **Threshold §10.3 KHÔNG đổi** (SM approved 2026-12-19 — A16 closed). KHÔNG tạo TEST-REPORT; không simulate execution. |
| 1.5 | 2026-12-21 | QA Agent | **Execution Round A recorded** (2026-12-20, HEAD `adde964a`, evidence commit `a4b91b25` — SM verified; **TEST-REPORT v1.0 đã tạo**): (1) **banner planning-only thay bằng execution status** — recall gate AC2.11 **PASS 4/4** (recall@10 1.000 · recall@5 0.864 · delta +1.000 · 0 misses), UAT seed PASS (+8/+16/+16 stamped 100%), K10 test-stack 8/8, TS-12/13 in-process 7/7; **6/94 TC executed (2 PASS + 4 PARTIAL + 0 FAIL)**; 88 còn lại PLANNED/NOT_RUN (SM oracle provenance trung thực). (2) **§5.1 += execution outcome note** — **R16 residual outcome** (two-project UAT leg NOT RUN: không UAT server listener + `.env.uat` không JWT secret + không token-mint script + Project-B corpus UAT = 0; test-stack K10 8/8) + **invocation quirk** (npm strips `--corpus` — isolation profile gọi trực tiếp `npx tsx scripts/kb-chunk-store/chunk-seed-uat.mjs --corpus isolation`) + **corpus KEPT** (cleanup `npm run kb:chunk:seed:uat -- --cleanup`) + pre-existing 579 entries không project_id. (3) **§5 milestones — execution status DONE/PARTIAL với gap rõ** (không đổi nội dung planning/thresholds). KHÔNG đổi thresholds §10.3, KHÔNG đổi strategy/scope/risk nội dung — chỉ sync trạng thái. |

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

**Trạng thái lot này (trung thực):** Lot 2 (hybrid search) DEV **chưa implement** → STP/STC/RTM là bản kế hoạch (planning artefacts). Không kết quả execution chính thức nào được simulate. **Ngoại lệ an toàn code (v1.3):** security-fix lot đã land trước Lot 2 — Lot 1 FIXED-VERIFIED (Security v2.2 PASS) + Lot 1.5 implement + tests unit-green (DEV + SM oracle re-run 2026-12-20) — các vector TC tương ứng (E2E-API-14…19 + TC-806) ghi trạng thái **AUTOMATED-DEV-GREEN**, nhưng execution chính thức của STC (transcript + evidence + TEST-REPORT) vẫn thuộc sau. TEST-REPORT sẽ được tạo riêng sau execution thật.

### 1.2 Test Objectives

- **O1 (AC2.1/AC2.11):** Chứng minh `mem_search` trả kết quả khi câu hỏi PARAPHRASE (không trùng từ khoá) — test tự động before/after trên bộ câu hỏi tiếng Việt paraphrase; đo recall@k đạt ngưỡng thống nhất (**SM approved 2026-12-19** — §10.3; A16 closed).
- **O2 (AC2.2):** Verify model/dimension guard fail-closed: query vector lệch model/dimension (gồm hash-fallback) → reject + structured log, không trả điểm similarity sai, terminal cho query đó.
- **O3 (AC2.3/AC2.4):** Verify RRF fusion (BM25+vector+graph, RRF_K=60 governed) + composite score KB giữ nguyên; filters fail-closed trên cả 3 legs; filter-before-paging chống starve.
- **O4 (AC2.5):** Verify context packaging trong token budget (BudgetAllocator progressive disclosure) — 100% segment kèm nhãn nguồn file + page/heading + chunk id; exclusion có manifest entry.
- **O5 (AC2.6/AC2.9 — C4/B-20 closure; v2.2: closure REQUIRES C7; v1.3: C7 TWO-STAGE):** Verify tenant isolation trên **cả 3 legs (BM25/vector/graph) × cả 2 engines (SQLite + PostgreSQL) + TOOL SURFACE hai layer** — **layer 1 (read-scope): vectors TS-1…TS-7 + TS-5b (TDD v2.2 §7.6 — Lot 1 ✅ FIXED-VERIFIED)**; **layer 2 (WRITE/ADMIN family): vectors TS-8…TS-13 (TDD v2.3 §7.7 — Lot 1.5: add_node/add_edge trusted-scope binding + collision/endpoint refusal + analytics 0-foreign + admin family REMOVE + third-transport deep-strip; tests unit-green 2026-12-20 + **Security v2.3 re-verify PASS `725f27b8` — FIXED-VERIFIED)** — two-project test tương đương `SA4E-331-CrossProjectIsolation`, 0 cross-tenant findings, không partial results. Project context theo **vocabulary thật của code** (DISC-M4): header `X-Project-Id` / claim `pid` → `ProjectContext` — KHÔNG dùng "role/scope claim". Tool-surface vectors bắt buộc vì SEC-461-02/461-08 (layer 1) + SEC-461-09/10/11/12/13 (layer 2) không qua service layer (TDD §6.1 v2.3 two-layer note) — **C7 stage 2 gate blocks AC2.6/C4 closure + hybrid exposure** (TDD §6.7.1; SECURITY-ASSESSMENT v2.2 §2.3 — "C7 as a whole closes only when Lot 1.5 tests pass AND Security re-verifies" → **v2.3: cả hai điều kiện thoả — C7 FULLY CLOSED; AC2.6 closure cuối vẫn cần full two-project test trên 3 legs × 2 engines × full vector set + sign-off — C4 OPEN**).
- **O6 (AC2.7/AC2.8/AC2.10):** Verify tool-description sync (diff = 0), `kb_graph_query` có ranking, `find_tools` áp threshold, explicit zero-result (`PROJECT_CONTEXT_REQUIRED`), và degrade lexical-only KÈM LOG (không silent).
- **O7:** Confirm Go/No-Go verdict với real-run evidence sau execution (KHÔNG phải lot này) — mọi claim trong STC là PLANNED, không phải PASS.

### 1.3 References

| Document | Location |
|----------|----------|
| BRD v2.0 (AC2.1–AC2.11 verbatim + §10.1 reserved test IDs/evidence) | `documents/SA4E-461/BRD.md` |
| FSD v2.1 (ICT 55 rows, §6.2 two-project methodology, §7.1 S-1…S-13, §10.1 TC-01…TC-19) | `documents/SA4E-461/FSD.md` |
| TDD v2.4 (§5.1 contracts, §5.3 package structure, §5.6 security-fix lot C7 stage 1 — v2.2 point 4 `/mcp` edge strip + §5.6.4 sequencing 3 lot, §5.7 Lot 1.5 (C7 stage 2 — FIX-461-04…08 + §5.7.6 governed-audit wiring + §5.7.7 Q7 REMOVE + §5.7.8 Q8 posture-independence), **§5.8 BR-W2-16 (v2.4 — QA-execution prerequisite: §5.8.1 write-path stamp `project_id` fail-closed `KB_CHUNK_PROJECT_ID_MISSING` + §5.8.2 reindex path documented (full pipeline = ticket riêng) + §5.8.3 UAT corpus SEED-A ingest + §5.8.4 TC-315/TC-704 alignment), §7.8 BR16-IT-1…4 test requirements**, §6.1 AC2.6 3 legs + tool surface (two-layer), §6.7.1 C7 two-stage gate, §7 test strategy, §7.6 vectors TS-1…TS-7 + TS-5b, §7.7 vectors TS-8…TS-13, §9 traceability) | `documents/SA4E-461/TDD.md` |
| Security REVIEW v2.2 (§5.9–§5.13 — SEC-461-09/10/11/12/13; §8.2 Lot 1 re-verify PASS; §8.3 C7 widening + sequencing) + ASSESSMENT v2.2 (§2.1–§2.3 C7 two-stage; §5.2 Q7/Q8) | `documents/SA4E-461/SECURITY-REVIEW.md` + `SECURITY-ASSESSMENT.md` |
| Lot 1.5 implementation evidence (tests committed — automated-now evidence cho vectors TS-8…TS-13) | `backend/src/modules/kb-graph/__tests__/kb-graph-lot15-{write,analytics,surface}.test.ts` (commits `d51755c0`/`b4d2e179`/`05a85617`; SM oracle re-run RUN-LOG §15) |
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
| **IT** | Integration: two-project isolation (2 engines × 3 legs), dual-engine parity, paraphrase before/after, recall, migration 020; **Lot 1.5 harness `createLot15Harness` (real SqliteAdapter + handlers + GovernedAuditWriter) — vector suites `kb-graph-lot15-*.test.ts`** | ✅ Automated | `vitest` + `sa4e-testkit` (`makeTempDb`) + `backend/docker-compose.test.yml` | ✅ 7 TCs + isolation suite (K10) + Lot 1.5 suites (20 tests) |
| **E2E-API** | Tool surface E2E: `mem_search`/`kb_graph_query`/`find_tools`/`kb_graph_*` write+analytics+admin qua MCP dispatch với JWT thật (`X-Project-Id`/`pid`) — Lot 1.5 chạy in-process real routes (pattern `tools-scope-forgery.test.ts`) | ✅ Automated | `vitest` + handler dispatch (pattern `SA4E-331-CrossProjectIsolation.test.ts`) | ✅ 19 TCs — 5 hiện có + **8 vectors TS-1…TS-7 + TS-5b (E2E-API-06…13 — TDD v2.2 §7.6, C7 stage 1)** + **6 vectors TS-8…TS-13 (E2E-API-14…19 — TDD v2.3 §7.7, C7 stage 2 — unit-green DEV/SM oracle)** |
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
| **Regression** | Graph fallback Pega-pattern (`graph-fallback.test.ts`), SA4E-331 isolation, worker-findings gate, Wave 1 chunk/vector ingest path, **+ Lot 1 security-fix regression gate (TC-805 — 6 suite phải xanh trước Lot 2; TDD v2.2 §5.6.4/§7.6)** + **Lot 1.5 regression gate (TC-806 — suites cập nhật trusted `__projectId` + retarget crosssync/merge sang service layer + Lot 1 suites không regress; phải xanh trước Lot 2 — TDD v2.3 §5.6.4/§7.7)** | Yes |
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
- **Recall measurement (AC2.11):** recall@10 trên bộ 22 câu hỏi tiếng Việt paraphrase (gold labels trong `test-data/paraphrase-questions.csv`); baseline FTS-only ghi nhận làm đối chứng before/after (AC2.1); **ngưỡng đã SM approve 2026-12-19 (§10.3 — A16 closed):** recall@10 ≥ 0.80, recall@5 ≥ 0.60, delta vs baseline ≥ +0.40, ≤ 4 misses. **Corpus UAT official = SEED-A purpose-built (TDD v2.4 §5.8.3 — procedure §5.1, TC-709/BR16-IT-3):** 8 docs × 2 sections = 16 chunks / 8 entries dưới `proj-sa4e461-a` seeded qua guarded `kb:chunk:seed:uat` — khớp đúng question set + gold labels đã approved ⇒ A16 stays closed; trước v2.4 write-path không stamp `project_id` ⇒ VectorLeg trả 0 ⇒ gate không chạy được nghĩa lý (prerequisite đóng bởi stamp §5.8.1 — TC-708).
- **Tool-surface security vectors — layer 1 read-scope (AC2.6 — TDD v2.2 §7.6/C7 stage 1):** 8 vectors TS-1…TS-7 + **TS-5b** chạy qua **tool surface thật** (REST `POST /mcp/tools/call` cho TS-1…TS-7; **`/mcp` streamable-HTTP** cho TS-5b), không bypass route — verify FIX-461-01/02/03 + **SEC-461-08** (`_projectContext` forgery direct path + `/mcp` no-header — SECURITY-REVIEW v2.1 `11561ac2` §5.8 **CONFIRMED MAJOR ~CVSS 8.1, write-capable: `mem_ingest` poisoning + `mem_crud` delete qua `dispatcher.ts:73/77`**; = SA working ID SEC-W2-NEW-01). Service-level-only test sẽ PASS trong khi holes còn mở (SEC-461-02/461-08 không qua service layer — TDD §6.1) ⇒ vectors là **bắt buộc, không tùy chọn**; C7 không satisfied khi bất kỳ transport còn pass caller args chưa strip vào `withScopeContext` (REVIEW §8.1). Lot 1 ✅ **FIXED-VERIFIED** (Security v2.2 §8.2 re-verify PASS — SEC-461-01/02/03/08; commits `467fff2f`/`0988cd47`/`201635ca`).
- **Tool-surface security vectors — layer 2 WRITE/ADMIN family (AC2.6 — TDD v2.3 §7.7/C7 stage 2 — v1.3 mới):** 6 vectors **TS-8…TS-13** chạy qua tool surface thật (in-process real routes — pattern Lot 1; TS-12 cả 3 call paths; TS-13 runtime thật route + jwtAuth anonymous + OrchestrationModule dispatch) — verify FIX-461-04…08 + **SEC-461-09/10/11/12/13** (SECURITY-REVIEW v2.2 `d2843e3b` §5.9–§5.13): `kb_graph_add_node` cross-tenant WRITE reject `ISOLATION_VIOLATION` + trusted-only plant + fail-closed + collision oracle neutralized (`ENTRY_ID_CONFLICT` single generic code); `kb_graph_add_edge` endpoint validation (`ENDPOINT_NOT_FOUND` single code — within-victim fabrication blocked); community/pagerank/stats **0-foreign** + `PROJECT_CONTEXT_REQUIRED` ×3 + `top_n` clamp no dump-all; **Q7 REMOVE** — admin tools `kb_graph_merge`/`kb_graph_cross_sync`/`kb_graph_remove_cross` not-found trên cả 3 call paths + service methods giữ + `kb_graph_stats` scoped (behavior change global→scoped); `/api/tools/execute` nested deep-strip (runtime confirmation — SEC-461-13 static-trace → first dynamic exercise). Test automate thật đã commit: `kb-graph-lot15-{write,analytics,surface}.test.ts` (20 tests, harness `createLot15Harness`) — trạng thái **AUTOMATED-DEV-GREEN** (DEV + SM oracle re-run 2026-12-20: 20 files/144 tests PASS). **Lot ordering (TDD v2.3 §5.6.4 — 3 lot):** Lot 1 ✅ → **Lot 1.5 ✅ implement + tests xanh → Security re-verify (C7 stage 2 verdict)** → Lot 2 (hybrid search) — Lot 2 GraphLeg ride đúng family này (REVIEW §8.3 reason 3). AC2.6 evidence gộp cả 3 lot (3 legs + tool surface read **và write**).
- **Fail-closed verification:** Mọi path fail (model/dimension lệch, predicate thiếu/mâu thuẫn, filter malformed) phải produce error code cụ thể (`EMBEDDING_MODEL_MISMATCH`, `EMBEDDING_DIMENSION_MISMATCH`, `ISOLATION_VIOLATION`, `PROJECT_CONTEXT_REQUIRED`, `INVALID_FILTER`) + structured log — không bao giờ trả kết quả sai hoặc im lặng.
- **UAT-only writes:** Mọi write test target `sa4e_db_uat`; prod `sa4e_db` **ZERO-WRITE** (GOV-2); migration 020 apply UAT-only qua controlled CLI; version giữ `1.56.0`.
- **Traceability:** Mọi TC reference source requirement (AC2.x, BR-W2-x, IC-xx, FSD TC-xx) trong RTM.md.

### 2.4 Entry Criteria

| Level | Entry Criteria |
|-------|----------------|
| **Planning (lot này)** | BRD v2.0 + FSD v2.1 + TDD v2.0 + DISCREPANCY v2.0 hiện diện; SM lot brief giao quyền QA planning; **KHÔNG cần code** (TEST-REPORT deferred) |
| **PBT + UT** | Wave 2 DEV xong: package `engine/hybrid/` tồn tại (TDD §5.3: HybridSearchService, QueryEmbedGuard, legs/, HybridFilterPipeline, ContextPackager, DegradeHandler); unit tests của DEV pass; build sạch |
| **IT** | Migration 020 apply UAT-only qua `npm run kb:chunk:migrate:apply` + guards (TDD §4.5); test stack PostgreSQL lên qua `npm run db:test:up` (project `sa4e-test` — guardrail SA4E-335); seed corpus (Project A/B + paraphrase gold labels) sẵn sàng từ 5 CSVs; **UAT official gate (v2.4 — TDD §5.8.3):** SEED-A corpus seeded qua guarded `kb:chunk:seed:uat` sau khi DEV lot 2b land (stamp §5.8.1 + seed script + runner) — procedure + expected counts tại **§5.1** (TC-709); write-path stamp landed (BR16-IT-1/2 — TC-708) |
| **E2E-API** | Backend chạy trên build Wave 2; JWT auth operational (`KB_TOKEN_SECRET`, `CODE_INTEL_REQUIRE_AUTH`); tool definitions mới (description synced) load được qua `tools/list`; **vectors TS-1…TS-7 + TS-5b: Lot 1 (C7 stage 1) implement xong + regression gate TC-805 xanh ✅ (Security v2.2 re-verify PASS); vectors TS-8…TS-13: Lot 1.5 (C7 stage 2) implement xong ✅ (2026-12-20 — `d51755c0`/`b4d2e179`/`05a85617`; tests unit-green DEV + SM oracle) + regression gate TC-806 xanh + Security v2.3 re-verify PASS ✅ (`725f27b8` — C7 FULLY CLOSED; Lot 2 gate RELEASED)** |
| **SIT** | UAT environment stable; freshness verification points TDD §10.4 (1–6) reachable; recall threshold đã approve (§10.3 — SM 2026-12-19) |

### 2.5 Exit Criteria

| Level | Exit Criteria |
|-------|---------------|
| **PBT** | 100% properties pass across random seeds; không counter-example shrink-wrapped |
| **UT** | 100% unit tests pass; 0 failures |
| **IT** | All integration tests pass trên **cả 2 engines**; two-project isolation: **0 cross-tenant findings** (M4); migration 020 verified (idempotent, backfill đúng); dual-engine parity với tie tolerance documented |
| **E2E-API** | Tool surface tests pass; error codes match FSD §9.1 (`PROJECT_CONTEXT_REQUIRED`, `ISOLATION_VIOLATION`, `EMBEDDING_*_MISMATCH`) + **TDD v2.3 §5.4 codes mới (`ENTRY_ID_CONFLICT`, `ENDPOINT_NOT_FOUND`)**; description↔code diff = 0; **tool-surface vectors layer 1 TS-1…TS-7 + TS-5b pass (E2E-API-06…13): ISOLATION_VIOLATION reject / PROJECT_CONTEXT_REQUIRED refuse / strip semantics / `/mcp` no-header fail-closed / 0 foreign hits read+write — C7 stage 1 evidence ✅**; **vectors layer 2 TS-8…TS-13 pass (E2E-API-14…19): add_node reject + 0 plants / collision indistinguishable / endpoint refusal 0 edges / analytics 0-foreign + top_n clamp / admin not-found ×3 paths + 0 CROSS_TENANT rows / TS-13 runtime transcript (SCOPE_INJECTION_STRIPPED + PROJECT_CONTEXT_REQUIRED + 0 foreign hits) — C7 stage 2 test evidence; **Security v2.3 re-verify PASS `725f27b8` — FIXED-VERIFIED; C7 FULLY CLOSED** |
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
| 6 | Tenant isolation **3 legs + TOOL SURFACE TWO-LAYER** × 2 engines (two-project test tương đương SA4E-331 + vectors TS-1…TS-7 + TS-5b — layer 1 read-scope ✅ FIXED-VERIFIED; **TS-8…TS-13 — layer 2 WRITE/ADMIN family, Lot 1.5** tests unit-green + **Security v2.3 re-verify PASS `725f27b8` — FIXED-VERIFIED**) — đóng C4/B-20; **closure REQUIRES C7 two-stage** (TDD v2.3 §6.1/§6.7.1) | AC2.6 | MUST HAVE | BRD §1.4 C4; FSD §6.2, TC-01/TC-02, S-1…S-13; IC-01…IC-40; TDD v2.3 §5.6/§5.7/§6.1/§7.6/§7.7; SECURITY-REVIEW v2.2 §5.9–§5.13 | IT (2 engines) + E2E-API (incl. 14 vectors + TC-805/TC-806 gates) |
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
| **Project-B credentials trên UAT** *(v2.4 — SA disclose #2.iv)* | Cần cho **two-project UAT full run** (TC-709 step 6 — `--corpus isolation` 50+50 markers MAT-A/MAT-B theo `isolation-fixtures.csv` — isolation evidence trên data thật đầu tiên) | ⚠️ **Dependency — cần xác nhận tồn tại TRƯỚC two-project UAT run.** Recall gate single-project (TC-709 steps 2–5) KHÔNG phụ thuộc — không block gate chính thức |
| **UAT backup procedure** *(v2.4 — guardrail SA4E-335)* | `npm run db:uat:backup` trước mọi UAT seed/mutation → `KB_CHUNK_BACKUP_VERIFIED=1` (cùng `KB_CHUNK_ALLOW_WRITE=1` — primitive `checkWriteGuards` `cli-contract.ts`) | ✅ script có sẵn (`scripts/db/uat-db-backup.mjs`); seed script tái dụng guards + target assertion `sa4e_db_uat` (`KB_CHUNK_WRONG_DATABASE` refuse prod) |

---

## 5. Test Schedule

> ⚠️ Các phase execution **PENDING Wave 2 DEV** — ngày dưới đây là kế hoạch có điều kiện (sẽ chốt lại khi DEV xong). Lot planning hoàn thành 2026-12-19.

| Phase | Start Date | End Date | Duration | Milestone |
|-------|-----------|----------|----------|-----------|
| **Test Planning (lot này)** | 2026-12-19 | 2026-12-19 | 1 day | ✅ STP + STC + RTM + 5 CSVs created; BA review; SM gate |
| **Recall threshold agreement (A16)** | 2026-12-19 | 2026-12-19 | 0.5 day | ✅ **DONE — SM approve 2026-12-19** (§10.3: recall@10 ≥ 0.80, recall@5 ≥ 0.60, delta ≥ +0.40, ≤ 4 misses). A16 closed |
| **Lot 1.5 security fixes (C7 stage 2)** | 2026-12-20 | 2026-12-20 | 1 day | ✅ **DONE + VERIFIED** — DEV Lot 1.5 land: `d51755c0` (FIX-461-04/05/06/07 + governed-audit wiring) · `b4d2e179` (FIX-461-08 kb-api deep-strip) · `05a85617` (tests TS-8…TS-13 + suite updates); SM verify PASS: oracle re-run 20 files/144 tests PASS; **Security v2.3 re-verify ✅ PASS (`725f27b8` — REVIEW §8.4; oracle ĐỘC LẬP 22 files/132 tests; TS-13 runtime-confirmed; 6 deviations all CONFIRMED) ⇒ C7 FULLY CLOSED — Lot 2 gate RELEASED** |
| **Wave 2 DEV completion (prerequisite — Lot 2)** | — | — | — | DEV Phase 5 (TDD §5.3 — Lot 2 hybrid search + migration 020 UAT-only + carry-over compile-time hardening searchNodes §5.7.9) — **C7 stage 2 PASS ✅ (Security v2.3 `725f27b8`) ⇒ start gate RELEASED** (TDD v2.3 §5.6.4 sequencing 3 lot) — PENDING |
| **Test Data Prep** | T0 | T0+1 | 1 day | ✅ **DONE (Round A)** — SEED-A corpus seeded trên UAT (16 chunks/8 entries từ `paraphrase-questions.csv` content spec; manifest `seed-manifest-uat.json`); corpus KEPT |
| **UAT SEED-A seed + official recall gate run (TDD v2.4 §5.8.3)** | 2026-12-20 | 2026-12-20 | — | ✅ **DONE — PASS** (Round A: seed +8/+16/+16 stamped 100% + health no-drift; gate **PASS 4/4** — recall@10 1.000 ≥ 0.80 · recall@5 0.864 ≥ 0.60 · delta +1.000 ≥ +0.40 · 0 misses ≤ 4; verdict `ac2.11-verdict-2026-12-20.md`). **Gap:** two-project UAT leg **NOT RUN — R16** (test-stack K10 8/8 PASS); step 5 transport spot-check NOT RUN (không UAT server listener) |
| **PBT + UT** | T0+1 | T0+3 | 3 days | ⚠️ **PARTIAL** — suites xanh ở mức SM oracle (Lot 2: 53 files/356 PASS; Lot 2b: 39 files/219 PASS + 1 skip = live-UAT leg); PBT-01…03 execution chính thức chưa có evidence riêng |
| **IT (SQLite + PostgreSQL)** | T0+3 | T0+6 | 4 days | ⚠️ **PARTIAL** — K10 two-project test-stack **8/8 PASS** (2 engines, migration 020 — `qa-oracle-k10` log); dual-engine parity + paraphrase before/after formal executions còn lại (SM oracle Lot 2 green) |
| **E2E-API (tool surface)** | T0+6 | T0+8 | 3 days | ⚠️ **PARTIAL** — TS-12/TS-13 (E2E-API-18/19) in-process **7/7 PASS** (`qa-oracle-ts12-ts13` log); **gap:** deployed-server transcript (TDD §10.4 points 11–12) chưa sản xuất; E2E-API-01…17 formal executions còn lại (SM oracle Lot 1/1.5 green) |
| **Recall measurement (AC2.11)** | 2026-12-20 | 2026-12-20 | — | ✅ **DONE — PASS 4/4** — metrics file `ac2.11-recall-paraphrase-vi.metrics.txt` (runner-generated unmodified) + QA verdict |
| **SIT (Manual)** | T0+9 | T0+10 | 2 days | ⏳ **PENDING** — SIT-01 (log-sink visibility + freshness) + SIT-02 (formal threshold sign-off) chưa thực hiện; ngưỡng đã SM approve 2026-12-19, QA verdict ghi tại verdict file |
| **Defect Fix & Retest** | — | — | — | ✅ **0 Critical/Major defects mới (Round A)** — residuals là GAP (R16, server transcript, C8) không phải defect chức năng |
| **Go/No-Go Phase 6 + TEST-REPORT** | 2026-12-21 | 2026-12-21 | 1 day | ✅ **TEST-REPORT v1.0 đã tạo (Round B, 2026-12-21)** — verdict **CONDITIONAL** (GO cho phạm vi executed; close-out toàn phần chờ R16 + server transcript + C8 + BA/SM sign-off); DOCX/XLSX export + Jira attach thuộc SM |

**Milestones:**
- **S1**: ✅ STP + STC + RTM approved by SM + BA (lot planning — 2026-12-19)
- **S2**: ✅ Recall threshold SM approve 2026-12-19 (§10.3) — A16 closed
- **S3**: ✅ Wave 2 DEV xong (sequencing 3 lot — TDD v2.3 §5.6.4): Lot 1 ✅ FIXED-VERIFIED → **Lot 1.5 ✅ implement + tests unit-green (2026-12-20) + Security re-verify ✅ PASS (v2.3 `725f27b8`) — C7 FULLY CLOSED, Lot 2 gate RELEASED** → Lot 2 (hybrid) ✅ landed (SM oracle Lot 2: 53 files/356 PASS; Lot 2b: 39 files/219 PASS + 1 skip)
- **S4**: ⚠️ **PARTIAL** — isolation 3 legs × 2 engines **test-stack PASS 8/8** (Round A); **gap: two-project UAT leg NOT RUN (R16)** + deployed-server transcript + C4 sign-off — C4 vẫn OPEN
- **S5**: ✅/⚠️ **PARTIAL** — recall đạt ngưỡng **PASS 4/4** (Round A — AC2.11 evidence thật) + TEST-REPORT v1.0 tạo 2026-12-21; **gap: 10/11 AC còn PARTIAL (R16, server transcript, C8, formal executions còn lại)** — Go/No-Go verdict **CONDITIONAL** (TEST-REPORT §9)

### 5.1 UAT Official Run Procedure — SEED-A Corpus + Official Recall Gate (TDD v2.4 §5.8.3 — v1.4)

> **Bối cảnh (QA-execution prerequisite):** Migration 020 ĐÃ đổi schema contract (SM: BR-W2-16 trigger bởi 020) nhưng write-path production trước v2.4 KHÔNG stamp `project_id` cho vector rows mới ⇒ VectorLeg fail-closed trả 0 (F4) ⇒ official recall gate (§10.3, TC-705) không chạy được nghĩa lý. TDD v2.4 §5.8 đóng prerequisite: **(a)** write-path stamp §5.8.1 — fail-closed `KB_CHUNK_PROJECT_ID_MISSING`, stamp từ trusted ScopeContext (TC-708/BR16-IT-1/2); **(b)** reindex path DOCUMENTED §5.8.2 — primitives `needs_reindex`/`ModelSpaceGuard`/UPSERT có sẵn, Wave 2 KHÔNG build CLI driver, full pipeline = ticket riêng (TC-315 step 3/BR16-IT-4); **(c)** UAT corpus ingest SEED-A §5.8.3 (TC-709/BR16-IT-3). **DEV lot 2b đang implement song song** (stamp + seed script + recall runner + BR16-IT tests) — QA execution sau khi Lot 2 DEV xong.

**Corpus decision — SEED-A purpose-built (A16 stays CLOSED):** 8 docs (SEED-A-DOC01..DOC08) × đúng 2 heading sections = **16 chunks / 8 entries** dưới `proj-sa4e461-a` (+ optional Project-B isolation seed 50+50 markers MAT-A/MAT-B cho two-project leg). Content fully specified bởi `test-data/paraphrase-questions.csv` (`doc_key_terms` + `notes` + `target_source_file`) — **khớp đúng question set + gold labels đã approved** ⇒ thresholds §10.3 KHÔNG đổi, A16 stays closed. Candidates REJECT (TDD §5.8.3): `memory_audit` 70.991 (audit-log table — semantic pollution + không gold labels) · Wave 1 canonical 14.835 (SAI table — `knowledge_vectors` vs `knowledge_chunk_vector`; metric thuộc ANN benchmark) · `knowledge_entries` existing (không gold labels → re-author → **reopen A16**).

**Preconditions (bắt buộc trước khi seed):**

1. **DEV lot 2b land** — stamp §5.8.1 + seed script `kb:chunk:seed:uat` + runner `kb:recall:uat` + tests BR16-IT-1…4.
2. **Backup UAT trước** — `npm run db:uat:backup` (guardrail SA4E-335) → `KB_CHUNK_BACKUP_VERIFIED=1`.
3. **Guards env** — `KB_CHUNK_ALLOW_WRITE=1` (primitive `checkWriteGuards` `cli-contract.ts`) + target assertion `sa4e_db_uat` (`KB_CHUNK_WRONG_DATABASE` — refuse prod `sa4e_db` ZERO-WRITE).
4. **ONNX model hoạt động** — skip-guard probe modelId ≠ `HASH_BACKEND_MODEL` (hash space would poison the corpus + QueryEmbedGuard refuse queries).
5. **Project-B credentials trên UAT xác nhận tồn tại** (SA disclose #2.iv) — chỉ cần cho two-project leg (step 5); KHÔNG block single-project gate.

**Official run (QA chạy guarded scripts — ⛔ không probe/ghi DB ngoài procedure này):**

| # | Step | Expected result |
|---|------|-----------------|
| 1 | **Seed:** `KB_CHUNK_ALLOW_WRITE=1 KB_CHUNK_BACKUP_VERIFIED=1 npm run kb:chunk:seed:uat -- --corpus recall` (thêm `--corpus isolation` nếu chạy two-project) | Contract mỗi doc `held=false ∧ chunksCreated=2 ∧ vectorsWritten=2` — lệch ⇒ **abort LOUD** (fail-closed); manifest `seed-manifest-uat.json` → `documents/SA4E-461/evidence/` (gold label → entryId/chunkId thật); timeout guard 300s |
| 2 | **Verify counts:** kb-chunk-stats (project-scoped) + `GET /api/v1/kb/vector/health` | Delta: `knowledge_entries` **+8** · `knowledge_chunk` **+16** · `knowledge_chunk_vector` **+16** — toàn bộ stamped `project_id='proj-sa4e461-a'`, `needs_reindex=0`, model `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384-dim, `backend_kind='onnx'`; stats: `chunks=16 · chunk_vectors=16 · entries_with_chunks=8 · distinct_models=1 · dimension_mismatches=0 · needs_reindex=0 · orphan_vectors=0 · missing_metadata_fields=0` + health **`vector_rows_missing_project=0`**; corpus-wide health verify bằng **delta before/after seed project** (không filter project — không dùng absolute) |
| 3 | **Recall runner:** `npm run kb:recall:uat` — đọc `paraphrase-questions.csv` (22 câu chính thức) + seed manifest; hybrid qua `HybridSearchService` + `MemoryEngine` UAT adapter + baseline FTS-only | Metrics → `documents/SA4E-461/evidence/ac2.11-recall-paraphrase-vi.metrics.txt`; **regression proof BR16-IT-3:** VectorLeg pre-stamp = 0 → non-empty sau seed |
| 4 | **Thresholds (§10.3 — KHÔNG đổi):** runner in thresholds, **QA quyết pass/fail** | recall@10 ≥ 0.80 (≥ 18/22) ∧ recall@5 ≥ 0.60 (≥ 14/22) ∧ delta vs baseline ≥ +0.40 ∧ ≤ 4 misses; mỗi miss có analysis |
| 5 | **Two-project full run:** suite K10 (test stack — có sẵn, 2 engines) + leg UAT: `mem_search` context A → chỉ A; context B → disjoint; vectors TS-1…TS-13 không đổi | **Isolation evidence trên data thật đầu tiên** (corpus UAT non-empty); ⚠️ cần precondition 5 (Project-B credentials) |
| 6 | **Cleanup decision:** seeded rows additive; `--cleanup` theo manifest IDs HOẶC giữ corpus (**recommended** — recall corpus bền vững cho QA re-runs; UAT writable duy nhất) | Quyết định ghi vào TEST-REPORT; full restore = backup (nặng — ưu tiên targeted cleanup) |

Chi tiết đầy đủ + BR16-IT mapping + scheme decision: **STC TC-708/TC-709** (v1.4) + TC-315/TC-704 aligned §5.8.4.

> **✅ Execution outcome (Round A 2026-12-20 — v1.5, trung thực; chi tiết `documents/SA4E-461/TEST-REPORT.md` + `evidence/ac2.11-verdict-2026-12-20.md`):**
> - **Steps 1–4 PASS:** backup 3.37GB/896 toc (`uat-backup-2026-12-20.txt`) → seed +8/+16/+16 toàn bộ stamped `proj-sa4e461-a`, health before==after no-drift, manifest 16/16 labels unique (`uat-seed-recall-2026-12-20.log` + `seed-manifest-uat.json`) → recall gate **PASS 4/4** (recall@10 1.000 · recall@5 0.864 · baseline FTS-only 0.000 · delta +1.000 · 0 misses — `ac2.11-recall-paraphrase-vi.metrics.txt`; verdict QA: `ac2.11-verdict-2026-12-20.md`).
> - **Step 6 (two-project full run): PARTIAL — R16 residual.** Test-stack half (K10, 3 legs × 2 engines) **8/8 PASS**; UAT-level `mem_search` leg **NOT RUN** — không UAT-backed server listener (port 3000); `.env.uat` chỉ có `DATABASE_URL`/`DATABASE_ADAPTER`/`NODE_ENV`/`CODE_INTEL_PORT`/`CODE_INTEL_DATA_DIR` — **không JWT secret**; không token-mint script dưới `backend/scripts`; Project-B corpus UAT = 0/0/0. Không simulate. Quyết định provision-vs-accept thuộc SM/Deploy phase.
> - **Invocation quirk (quan trọng cho re-runs):** npm strips `--corpus` (seed log: `"recall" is being parsed as a normal command line argument` / `Unknown cli config "--corpus"`) — lệnh thực thi thật là `tsx scripts/kb-chunk-store/chunk-seed-uat.mjs recall` (default profile `recall` — run Round A đúng). **Isolation profile phải gọi trực tiếp:** `npx tsx scripts/kb-chunk-store/chunk-seed-uat.mjs --corpus isolation` (cùng guard chain); invocation qua npm sẽ fail-closed `KB_CHUNK_SEED_CONFLICT` (không corruption).
> - **Step 7 (cleanup decision): corpus KEPT** trên UAT (16 chunks/8 entries stamped) — recall corpus bền vững cho QA re-runs; cleanup khi cần: `npm run kb:chunk:seed:uat -- --cleanup` (cùng guards).
> - **Lưu ý health numbers:** pre-existing UAT **579 entries không `project_id`** (entries_total=34,638) — có sẵn từ trước, KHÔNG do seed; seed chỉ thêm 8 entries stamped.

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
| **R15** | Tool-surface holes khiến service-level isolation test PASS trong khi leak vẫn mở (TDD §6.1 two-layer). **Layer 1 (read-scope): SEC-461-01/02/03/08 — ✅ FIXED-VERIFIED** (Lot 1; Security v2.2 §8.2 re-verify PASS 2026-12-20). **Layer 2 (WRITE/ADMIN family): SEC-461-09/10/11/12/13** (Security v2.2 `d2843e3b` §5.9–§5.13 — add_node cross-tenant WRITE MAJOR + collision oracle; add_edge within-victim fabrication; analytics global; admin no-gate MAJOR; kb-api shallow strip) — **đã fix trong Lot 1.5** (`d51755c0`/`b4d2e179`; tests TS-8…TS-13 unit-green DEV + SM oracle 144 tests PASS 2026-12-20) **và Security v2.3 re-verify PASS (`725f27b8` — REVIEW §8.4; oracle ĐỘC LẬP 22 files/132 tests; TS-13 non-vacuous + runtime-confirmed; 6 deviations all CONFIRMED) ⇒ FIXED-VERIFIED** | Critical → **Low (đã mitigate — Security PASS)** | High (defects verified live 2026-12-19/20) → **closed: Security v2.3 PASS; C7 FULLY CLOSED** | Tool-surface vectors bắt buộc cả 2 layer: TS-1…TS-7 + TS-5b (E2E-API-06…13) + **TS-8…TS-13 (E2E-API-14…19 — test automate committed `05a85617`; Security v2.3 xác nhận non-vacuous)**; C7 two-stage gate blocks AC2.6/C4 closure + hybrid exposure (TDD v2.3 §6.7.1; ASSESSMENT v2.2 §2.3 — tests pass CHƯA đủ, cần Security re-verify → **v2.3: đã re-verify PASS**); sequencing 3 lot §5.6.4; regression gates TC-805 + TC-806; **residual: exposure gate còn nguyên — hybrid surface chỉ expose sau Lot 2 + C8 (production auth posture) + full two-project test + sign-off (AC2.6 overall PARTIAL — C4 OPEN)**; SEC-461-04: envelope RESTORED cho kb-graph family (D2 condition (a) satisfied — Lot 1.5 land ✅) — deferral STANDS conditional (D1 tracking mở + D2 standing revisit trigger) |
| **R16** | **Official UAT recall gate blocked vì dependency corpus/stamp (v2.4 — TDD §5.8):** (i) DEV lot 2b chưa land (stamp + seed script + runner); (ii) thiếu backup UAT trước seed; (iii) **Project-B credentials trên UAT không tồn tại** (SA disclose #2.iv) → two-project UAT leg không chạy được; (iv) seed contract drift (held/quarantined unexpectedly) | High (gate AC2.11 không chạy được nghĩa lý) | Medium | (i) TC-709/§5.1 precondition (1) — QA không chạy trước khi lot 2b land; (ii) backup bắt buộc `npm run db:uat:backup` + `KB_CHUNK_BACKUP_VERIFIED=1` (guardrail SA4E-335 — script từ chối nếu thiếu); (iii) **xác nhận Project-B credentials TRƯỚC two-project leg** — single-project gate không phụ thuộc nên không block gate chính thức; (iv) seed script abort LOUD theo contract `held=false ∧ chunksCreated=2 ∧ vectorsWritten=2` — không để corpus hỏng đi qua im lặng |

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
| Error codes (FSD §9.1 / TDD §5.4 / §5.8.1) | 13 | 13 (10 baseline + 2 Lot 1.5 + `KB_CHUNK_PROJECT_ID_MISSING` v2.4) | 100% |

**Tổng STC: 94 test cases** (v1.4 recount từ headings thực tế của tài liệu — bài học 83-vs-76) — 70 TC-numbered (TC-001…TC-806 + **TC-708/TC-709** — BR16-IT mapping TDD v2.4 §7.8) + 3 PBT + 19 E2E-API (gồm **8 tool-surface vectors layer 1 TS-1…TS-7 + TS-5b — TDD v2.2 §7.6/C7 stage 1** + **6 tool-surface vectors layer 2 TS-8…TS-13 — TDD v2.3 §7.7/C7 stage 2, E2E-API-14…19** — unit-green DEV/SM oracle + Security v2.3 re-verify PASS `725f27b8`) + 2 SIT. Automated = 92 (97.9% ≈ 98%), manual = 2. E2E-UI: N/A (no UI). Trạng thái tất cả: **PLANNED / NOT_RUN** đối với execution chính thức (TEST-REPORT deferred pending Lot 2 DEV); các vector TC Lot 1.5 ghi thêm trạng thái **AUTOMATED-DEV-GREEN** (test automate committed `05a85617` đã chạy xanh trong DEV full suite + SM oracle re-run 2026-12-20 + Security v2.3 re-verify PASS — FIXED-VERIFIED) — không phải execution chính thức, không simulate kết quả; TC-708 ghi **AUTOMATED pending DEV lot 2b land**; TC-709 ghi **execution-pending — UAT guarded procedure** (§5.1).

---

**End of STP.**


## Addendum — SA4E-459 Wave A: test scope for the hybrid setting

Setting `kbRag.hybridSearchEnabled` (backend admin config screen, Configuration → kbRag). Precedence env `KB_HYBRID_SEARCH_ENABLED` (1/true/0/false, locks the key) > admin value > default. Restart: not required. Shipped default: **off** — reason in [OPEN-DECISION-HYBRID-FLAG.md](OPEN-DECISION-HYBRID-FLAG.md), gate evidence in [evidence/hybrid-default-gate.md](evidence/hybrid-default-gate.md).

Levels: UT (resolver/store), IT-API (admin routes on real SQLite admin DB), IT (hybrid gate on SQLite), IT-PG (UAT database, isolated schema `sa4e_459_gate_<uuid>`, dropped after the run).


## Addendum 2026-12-24 — phạm vi và môi trường test đã chạy (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Môi trường: SQLite (in-memory) + PostgreSQL `sa4e_db_uat` trong schema tách biệt (`sa4e_pg_rt_*` / `sa4e_459_gate_*`), xóa CASCADE sau mỗi lần chạy; production `sa4e_db` không bị chạm.
- Lần chạy cuối (2026-12-24 23:27, HEAD `d4ea1cef`): 23 file, 118 test đạt, 0 lỗi, 0 skip.
- Bộ test chính: server/routes/__tests__/admin.config-kbrag.test.ts; admin.config-kbrag-search.test.ts; config/kb-rag/__tests__/kb-rag-resolver.test.ts; kb-rag-store.test.ts; engine/hybrid/__tests__/* (HybridDefaultGate, HybridDefaultGate.pg, HybridSearchService.chunk-schema, RecallParaphraseVi, QueryEmbedGuard, RrfFusion, ContextPackager, DegradeHandler); __tests__/SA4E-461-TwoProjectIsolation.test.ts (TC-01..06); orchestration ToolDescriptionSync.test.ts.


---

## Addendum SA4E-461-R3 — Verification of the hybrid default ON (2026-12-25, HEAD `dab57327`, branch SA4E-445)

**Scope.** Re-verify that `kbRag.hybridSearchEnabled` = ON by default does not break search, isolation, degrade paths or the admin/env configuration.
**Entry criteria.** `tsc --noEmit` clean; production DB untouched; no cloud/paid LLM (embedding = local ONNX `Xenova/paraphrase-multilingual-MiniLM-L12-v2`).
**Exit criteria.** Two consecutive full runs of the set below, both 0 failed / 0 skipped; perf sanity noted.
**Environment.** `TEST_PG_URL` is built at run time by `testdata/run-suites.ps1` from the local credential store but forced to database `sa4e_db_uat` (the script throws otherwise). PG suites use isolated schemas `sa4e_459_gate_<uuid>` / `sa4e_pg_rt_<uuid>`.
**Suite set (23 files).** See `testdata/suites.txt`. Groups: G1 four behaviour suites (ExplicitZeroResult, MemSearchScopeAndPending, SA4E-331-CrossProjectIsolation, IncludeWorkerFindings it+unit); G2 config (kb-rag-resolver, admin.config-kbrag, -b1, -b2, -b3, -search: admin override, env lock 409); G3 TwoProjectIsolation TC-01..06; G4 HybridDefaultGate (held exclusion, degrade) + .pg; G5 HybridSearchService, chunk-schema (legacy-DB degrade), QueryEmbedGuard, DegradeHandler, HybridSearch.fixes461 (wrong model/dimension); G6 PG parity (BR16 write-path stamp, GovernedChunkIngest idempotent, multimodal-web.parity, self-learning.parity).
**Risks.** ONNX cold load per vitest worker; leftover PG schemas on failed teardown.
**Flow.** ![test execution flow](diagrams/test-execution-flow-hybrid-default.png) Source: [drawio](diagrams/test-execution-flow-hybrid-default.drawio)
