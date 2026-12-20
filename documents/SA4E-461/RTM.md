# Requirements Traceability Matrix (RTM) — SA4E-461 Wave 2

## Overview

RTM này truy vết mọi requirement của BRD v2.0, FSD v2.1 và TDD v2.3 sang test case trong `documents/SA4E-461/STC.md`. **Toàn bộ 11 Acceptance Criteria (AC2.1–AC2.11), 16 Business Rules (BR-W2-01–16), 5 User Stories (UC-W2-01–05), 55 ICT rows (IC-01…IC-55), 13 security enforcement (S-1…S-13) và 12 error codes (10 FSD/TDD v2.2 + 2 mới TDD v2.3 §5.4 Lot 1.5) đều có ≥ 1 test case.** v2.1: thêm traceability **C7 security-fix gate** tại §8bis. v2.2 (sync Security v2.1 `11561ac2` + TDD v2.2 `99402e50`): C7 gate → **SEC-461-01/02/03 + SEC-461-08 (CONFIRMED MAJOR — = SEC-W2-NEW-01) → vectors TS-1…TS-7 + TS-5b = E2E-API-06…13 + TC-805**. **v1.3 (sync Security v2.2 `d2843e3b` + TDD v2.3 `c2c030af` + DEV Lot 1.5 landed `d51755c0`/`b4d2e179`/`05a85617` + Security v2.3 `725f27b8`):** §8bis → **C7 TWO-STAGE — FULLY CLOSED** — stage 1 ✅ CLOSED-VERIFIED (Security v2.2); stage 2 = **SEC-461-09/10/11/12/13 (kb-graph WRITE/ADMIN family) → vectors TS-8…TS-13 = E2E-API-14…19 + TC-806** (tests committed unit-green DEV + SM oracle 2026-12-20 + **Security v2.3 re-verify PASS — FIXED-VERIFIED; Lot 2 start gate RELEASED**); AC2.6 = **two-layer** verdict (cả 2 layers FIXED-VERIFIED; overall PARTIAL cho tới vector leg Lot 2 + full two-project test + sign-off — C4 OPEN).

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-19 | QA Agent | Init — baseline 76 TC (TDD v2.0). |
| 1.1 | 2026-12-19 | QA Agent | §8bis C7 traceability theo TDD v2.1 (`c603aa4d`): SEC-461-01/02/03 + SEC-W2-NEW-01 (pending confirm) → E2E-API-06…12 (TS-1…TS-7) + TC-805. 84 TC. |
| 1.2 | 2026-12-19 | QA Agent | Sync **Security v2.1 (`11561ac2`)** + **TDD v2.2 (`99402e50`)**: §8bis row SEC-W2-NEW-01 → **SEC-461-08 CONFIRMED MAJOR (~CVSS 8.1, write-capable — `mem_ingest`/`mem_crud` qua `dispatcher.ts:73/77`)**; + row **TS-5b → E2E-API-13** (`/mcp` no-header fail-closed); TS-7 wording (scope keys at any depth inert); TDD reference v2.1 → v2.2; C7 gate Lot 1 += mcpServer.ts edge strip + TS-5b. 85 TC. |
| 1.3 | 2026-12-20 | QA Agent | Sync **Security v2.2 (`d2843e3b`)** + **TDD v2.3 (`c2c030af`)** + **DEV Lot 1.5 (`d51755c0`/`b4d2e179`/`05a85617`)**: §8bis → **C7 two-stage** (stage 1 ✅ CLOSED-VERIFIED; stage 2 SEC-461-09/10/11/12/13 rows mới → E2E-API-14…19 + TC-806, design/implementation evidence = 3 Lot 1.5 commits); main RTM AC2.6 row → **two-layer** (+ §5.7/§7.7 + vectors layer 2); AC2.11 += TS-8…TS-13; §7 error codes += `ENTRY_ID_CONFLICT`/`ENDPOINT_NOT_FOUND` (TDD v2.3 §5.4); §8 C4 row update (closure requires Lot 1 + Lot 1.5 + full vectors + Security re-verify); Q7 REMOVE traceability (E2E-API-18: 3 call paths not-found + service methods giữ + stats scoped). 85 → **92 TC** (recount: 68 TC-numbered + 3 PBT + 19 E2E-API + 2 SIT). |
| 1.3 (cont.) | 2026-12-20 | QA Agent | Status update theo **Security v2.3 (`725f27b8` — REVIEW+ASSESSMENT, commit landed ngay sau bản v1.3)**: C7 stage 2 re-verify **PASS** — SEC-461-09/10/11/12/13 → **FIXED-VERIFIED** (REVIEW §8.4); Security oracle ĐỘC LẬP 22 files/132 tests PASS; TS-13 non-vacuous + runtime-confirmed; governed-audit wiring verified (deviation-3 CLOSED); 6 deviations dispositioned all CONFIRMED; **C7 FULLY CLOSED (stage 1 + stage 2) — Lot 2 start gate RELEASED**; SEC-461-04 envelope RESTORED (D2 condition (a) satisfied — deferral STANDS conditional). §8bis + Summary + AC2.6 row + Note 10 sync. AC2.6 overall vẫn PARTIAL (vector leg Lot 2 + full two-project test + sign-off — C4 OPEN). Không đổi TC ID/coverage — chỉ sync verdict references. |

> ⛔ **TRẠNG THÁI: PLANNING ONLY.** Lot 2 (hybrid search) DEV chưa implement → **0/92 test case đã executed** (execution chính thức). Cột "Status" dưới đây là trạng thái PLANNING (mọi TC = PLANNED/NOT_RUN) — **ngoại lệ v1.3:** các vector TC Lot 1.5 (E2E-API-14…19 + TC-806) đã có test automate committed unit-green (DEV full suite + SM oracle re-run 2026-12-20) — ghi **AUTOMATED-DEV-GREEN**, không phải execution chính thức; **Security v2.3 re-verify PASS (`725f27b8`) — SEC-461-09/10/11/12/13 FIXED-VERIFIED; C7 FULLY CLOSED; Lot 2 start gate RELEASED**. Cột "Reserved evidence path" là **RESERVATION** theo BRD v2.0 §10.1 — path reserved mà không có file thật không tính là evidence. TEST-REPORT deferred pending Lot 2 DEV.
>
> **Ghi chú BR-W2 numbering:** BR-W2-01…16 có thẩm quyền (nghĩa v2.0) tại **BRD v2.0 §2.4**. FSD §7.1 giữ numbering v1.x như lịch sử thiết kế con predicate isolation — mapping old→new: BRD v2.0 §11.3(d). RTM này dùng nghĩa **BRD v2.0**.

---

## 1. Main RTM — AC → BRD → FSD ICT → TDD → TC → Evidence

| AC | Verbatim source | BRD section | FSD ICT / scenario | TDD design section | Test cases (STC) | Reserved test ID | Reserved evidence path | Status |
|----|----------------|-------------|--------------------|--------------------|------------------|------------------|------------------------|--------|
| **AC2.1** — mem_search trả kết quả khi câu hỏi PARAPHRASE, test tự động trước/sau | Jira 14349 (verbatim file, fetch 2026-12-19) | BRD §3.1, §2.3 UC-W2-01, §1.1 O1 | IC-42, IC-45; FSD §10.1 TC-12; §6.3 | TDD §5.1.2 (vector leg), §5.1.5 (RRF), §7.2 (AC2.1 row) | TC-001, TC-010, TC-701, E2E-API-01 | T-AC2.1 | `documents/SA4E-461/evidence/ac2.1-paraphrase-before-after.test-report.txt` | PLANNED — NOT RUN |
| **AC2.2** — Query vector cùng model lúc index; lệch model/dimension → fail-closed kèm log | Jira 14349 | BRD §3.1, §2.4 BR-W2-02, §1.1 item 1/O2 | IC-41 (+IC-42 skip-vector-hỏng); FSD §10.1 TC-18, §9.1 | TDD §5.1.1 (QueryEmbedGuard), §5.4 | TC-002, TC-106, TC-201, TC-202, TC-203, TC-204, TC-301, TC-403, PBT-01 | T-AC2.2 | `documents/SA4E-461/evidence/ac2.2-model-guard-fail-closed.log` | PLANNED — NOT RUN |
| **AC2.3** — Ranking hợp nhất RRF từ BM25+vector+graph; filters vẫn fail-closed | Jira 14349 | BRD §3.1, §2.1 step 6-7, §2.4 BR-W2-03/04/05 | IC-43, IC-44, IC-45, IC-46 (+ IC-01…IC-06 sub-design); S-11/S-12/S-13; FSD §10.1 TC-01/TC-02 (isolation facets) | TDD §5.1.3–§5.1.6 (legs + fusion + filters), §5.2 | TC-003, TC-004, TC-205, TC-302, TC-303, TC-304, TC-404, PBT-02 | T-AC2.3 | `documents/SA4E-461/evidence/ac2.3-rrf-ranking-filters.test-report.txt` | PLANNED — NOT RUN |
| **AC2.4** — Filter-before-paging: page vẫn đủ dữ liệu (test chống starve) | Jira 14349 | BRD §3.1, §2.1 step 8, §2.4 BR-W2-06 | IC-47; FSD §10.1 TC-14 | TDD §5.1.6 point 4 (OVERFETCH pattern) | TC-005, TC-305, TC-401, TC-402, PBT-03 | T-AC2.4 | `documents/SA4E-461/evidence/ac2.4-filter-before-paging.test-report.txt` | PLANNED — NOT RUN |
| **AC2.5** — Context packaging theo token budget; mỗi đoạn có nhãn nguồn | Jira 14349 | BRD §3.1, §2.3 UC-W2-04, §2.4 BR-W2-07 | IC-48; FSD §6.4, §10.1 (packaging evidence) | TDD §5.1.7 (ContextPackager + labels + manifest) | TC-006, TC-102, TC-206, TC-306 | T-AC2.5 | `documents/SA4E-461/evidence/ac2.5-context-packaging-source-labels.test-report.txt` | PLANNED — NOT RUN |
| **AC2.6** — Tenant isolation: entry project khác không xuất hiện qua BM25/vector/graph (tương đương SA4E-331-CrossProjectIsolation) + **TOOL SURFACE TWO-LAYER (v1.3: layer 1 read-scope vectors TS-1…TS-7 + TS-5b ✅ FIXED-VERIFIED Lot 1; layer 2 WRITE/ADMIN family vectors TS-8…TS-13 Lot 1.5 — tests unit-green + **Security v2.3 re-verify PASS `725f27b8` — FIXED-VERIFIED**; C7 two-stage FULLY CLOSED; AC2.6 closure cuối vẫn cần full two-project test + sign-off — C4 OPEN)** | Jira 14349 | BRD §3.1, §2.3 UC-W2-02, §2.4 BR-W2-01, §1.4 C4, §1.5.2 | **IC-01…IC-40 (sub-design)** + IC-43/IC-44; S-1…S-13; FSD §6.1, §6.2, R-01…R-16, migration 020; §10.1 TC-01/TC-02 | TDD v2.3 §5.2 (3-leg enforcement), **§5.6 (FIX-461-01/02/03 — v2.2 point 4: `/mcp` edge strip — Lot 1 ✅), §5.7 (FIX-461-04…08 + §5.7.6 audit wiring + §5.7.7 Q7 REMOVE — Lot 1.5), §6.1 (3 legs + tool surface — 5 enforcement points two-layer), §6.7.1 (C7 two-stage), §7.6 (TS-1…TS-7 + TS-5b), §7.7 (TS-8…TS-13)**, §4 (migration 020), §2.3 K9/K10 | TC-007, TC-008, TC-207, TC-208, TC-307, TC-308, TC-405, TC-602, TC-704, E2E-API-05, **E2E-API-06…E2E-API-13 (TS-1…TS-7 + TS-5b — layer 1), E2E-API-14…E2E-API-19 (TS-8…TS-13 — layer 2), TC-805 (Lot 1 gate), TC-806 (Lot 1.5 gate)** | T-AC2.6 | `documents/SA4E-461/evidence/ac2.6-tenant-isolation-3legs.test-report.txt` (gộp 3 legs + tool surface) + `.../ac2.6-lot1.5-write-admin-vectors.test-report.txt` (RESERVATION — vectors layer 2, QA note TDD §7.7) | PLANNED — NOT RUN (layer 1 Lot 1 FIXED-VERIFIED ✅; layer 2 Lot 1.5 FIXED-VERIFIED ✅ Security v2.3 `725f27b8`; AC2.6 overall PARTIAL — vector leg Lot 2 + full two-project test + sign-off; C4 OPEN) |
| **AC2.7** — Mô tả tool mem_search khớp 100%; kb_graph_query có ranking; find_tools áp dụng threshold | Jira 14349 | BRD §3.1, §2.3 UC-W2-05, §2.4 BR-W2-10/11 | IC-49, IC-50, IC-51; FSD §10.1 TC-17 | TDD §5.1.4 (ranking), §5.1.8 (description + threshold) | TC-009, TC-310, E2E-API-03, E2E-API-04 | T-AC2.7 | `documents/SA4E-461/evidence/ac2.7-tool-description-sync.test-report.txt` | PLANNED — NOT RUN |
| **AC2.8** — Zero-result do thiếu project context phải trả lỗi rõ ràng, không phải chuỗi rỗng | Jira 14349 | BRD §3.1, §2.3 UC-W2-05, §2.4 BR-W2-09 | IC-52 (+ IC-46 fail-closed); FSD §10.1 TC-19, §9.1 | TDD §5.1.9 (PROJECT_CONTEXT_REQUIRED) | TC-101, TC-209, TC-309, E2E-API-02 | T-AC2.8 | `documents/SA4E-461/evidence/ac2.8-explicit-zero-result.test-report.txt` | PLANNED — NOT RUN |
| **AC2.9** — Parity dual-engine SQLite + PostgreSQL cho cả BM25 + vector leg | Jira 14349 | BRD §3.1, §2.3 UC-W2-03, §2.4 BR-W2-12 | IC-53 (+ IC-13, IC-14 isolation test); FSD §10.1 TC-01/TC-02/TC-15, §8.4 COM-1 | TDD §5.1.3 (BM25 engine dispatch), §5.1.10 (curated-helpers parity), §7.4 | TC-008, TC-105, TC-311, TC-702, TC-703 | T-AC2.9 | `documents/SA4E-461/evidence/ac2.9-dual-engine-parity.test-report.txt` | PLANNED — NOT RUN |
| **AC2.10** — Vector leg lỗi → degrade sang lexical-only KÈM LOG (không silent) | Jira 14349 | BRD §3.1, §2.4 BR-W2-08 | IC-55; FSD §6.5, §10.1 TC-16, §9.1 | TDD §5.1.12 (DegradeHandler), §7.5 | TC-104, TC-210, TC-211, TC-308, TC-605, SIT-01 | T-AC2.10 | `documents/SA4E-461/evidence/ac2.10-vector-degrade-log.log` | PLANNED — NOT RUN |
| **AC2.11** — Unit + integration test cho từng AC; đo recall trên bộ câu hỏi tiếng Việt paraphrase | Jira 14349 | BRD §3.1, §8 M2 | Test-per-AC obligation; FSD §10.1 (toàn bộ TC set), §1.6 A16, §8.3 M5 | TDD v2.3 §7 toàn bộ (per-AC matrix), §7.3 (recall design), **§7.6 + §7.7 (tool-surface vectors TS-1…TS-7 + TS-5b + TS-8…TS-13 — C7 stage 2 obligation)** | TC-705, TC-706, SIT-02 (+ toàn bộ TC 001…806/PBT/E2E-API là hiện thân "unit+integration cho từng AC") | T-AC2.11 | `documents/SA4E-461/evidence/ac2.11-recall-paraphrase-vi.metrics.txt` | PLANNED — NOT RUN |

**AC coverage: 11/11 = 100%** — mỗi AC có ≥ 4 test case (trung bình ~6 TC/AC).

---

## 2. Business Rules Coverage — BR-W2-01…16 (nghĩa BRD v2.0 §2.4)

| BR | Rule (tóm tắt) | Source AC | Test cases | Status |
|----|----------------|-----------|------------|--------|
| BR-W2-01 | Tenant isolation trên cả 3 legs (predicate mọi leg, không chỉ vector) + tool surface **two-layer** (v2.1/C7 stage 1 read-scope + v1.3/C7 stage 2 WRITE/ADMIN family) | AC2.6 | TC-007, TC-008, TC-307, E2E-API-06…E2E-API-12 (tool surface layer 1 — §8bis) + **E2E-API-14…E2E-API-19 (layer 2 write/admin — Lot 1.5)** + TC-805/TC-806 | PLANNED (layer 1 FIXED-VERIFIED; layer 2 unit-green awaiting re-verify) |
| BR-W2-02 | Fail-closed khi lệch model/dimension: reject + log, không trả điểm sai | AC2.2 | TC-201, TC-202, TC-203, TC-204, TC-301, PBT-01 | PLANNED |
| BR-W2-03 | Fail-closed filters: thiếu/mâu thuẫn project context → reject rõ ràng; không partial | AC2.3, AC2.8 | TC-205, TC-207, TC-208, TC-304 | PLANNED |
| BR-W2-04 | RRF_K=60 governed constant, không chỉnh per-request | AC2.3 | TC-004, TC-302, PBT-02 | PLANNED |
| BR-W2-05 | Giữ composite score KB (Temporal/Confidence/Superseded/Outcome) alongside RRF | AC2.3 | TC-004, TC-303 | PLANNED |
| BR-W2-06 | Filter-before-paging chống starve | AC2.4 | TC-005, TC-305, TC-401, TC-402, PBT-03 | PLANNED |
| BR-W2-07 | Nhãn nguồn trên từng đoạn context (file + page/heading + chunk id) | AC2.5 | TC-006, TC-102, TC-206, TC-306 | PLANNED |
| BR-W2-08 | Degrade kèm log: vector leg lỗi → lexical-only + bắt buộc log | AC2.10 | TC-104, TC-210, TC-211, TC-308 | PLANNED |
| BR-W2-09 | Explicit zero-result: thiếu project context → lỗi rõ ràng | AC2.8 | TC-101, TC-209, TC-309 | PLANNED |
| BR-W2-10 | Tool description sync: mô tả khớp 100% hành vi code | AC2.7 | TC-009, TC-310 | PLANNED |
| BR-W2-11 | kb_graph_query có ranking + find_tools áp dụng threshold | AC2.7 | TC-009, TC-010 (graph facets), TC-310, E2E-API-03, E2E-API-04 | PLANNED |
| BR-W2-12 | Dual-engine parity: BM25+vector legs tương đương; lỗi engine-specific không nuốt | AC2.9 | TC-105, TC-311, TC-702, TC-703 | PLANNED |
| BR-W2-13 | Brute-force MVP + ghi nhận giới hạn O(n) (pgvector/ANN ngoài scope) | Scope 2 | TC-312, TC-603, TC-604 | PLANNED |
| BR-W2-14 | Audit attribution (B-22): entry/chunk + project + non-null actor | Wave 1 legacy | TC-010, TC-212, TC-313, TC-601 | PLANNED |
| BR-W2-15 | Admin cross-project exception — design decision, **KHÔNG implement Wave 2** (mọi cross-project: 403); Lot 1.5 Q7 REMOVE càng siết: admin tools (merge/cross_sync/remove_cross) **bị xóa khỏi tool surface** | Design decision (v1.x AC1.11) + TDD v2.3 §5.7.7 (Q7) | TC-208, TC-314, **E2E-API-18 (TS-12 — admin not-found cả 3 call paths + 0 CROSS_TENANT rows)** | PLANNED (E2E-API-18 unit-green) |
| BR-W2-16 | Reindex on schema change (SA ownership; migration 020 ledger discipline) | Design decision (v1.x AC1.15) | TC-315, TC-704 | PLANNED |

**BR coverage: 16/16 = 100%.**

---

## 3. User Stories Coverage — UC-W2-01…05 (BRD §2.2)

| UC | Story | Priority | Test cases | Status |
|----|-------|----------|------------|--------|
| UC-W2-01 | KB consumer: paraphrase search trả kết quả liên quan | MUST HAVE | TC-001, TC-010, TC-701, TC-705, E2E-API-01 | PLANNED |
| UC-W2-02 | Security reviewer: isolation guarantee trên toàn search path | MUST HAVE | TC-007, TC-008, TC-207, TC-208, TC-307, TC-602, E2E-API-05 | PLANNED |
| UC-W2-03 | QA engineer: dual-engine parity + explicit degrade test | MUST HAVE | TC-105, TC-210, TC-211, TC-311, TC-702, TC-703 | PLANNED |
| UC-W2-04 | Admin/ops: provenance truy vết được cho Phase 3 citations | SHOULD HAVE | TC-006, TC-102, TC-206, TC-306 | PLANNED |
| UC-W2-05 | Developer: tool descriptions khớp code 100% | MUST HAVE | TC-009, TC-209, TC-310, E2E-API-02, E2E-API-03, E2E-API-04 | PLANNED |

**UC coverage: 5/5 = 100%.**

---

## 4. FSD Test Scenarios Coverage — FSD §10.1 TC-01…TC-19 → STC TCs

| FSD scenario | Mô tả | STC test cases | Ghi chú |
|--------------|-------|----------------|---------|
| TC-01 | Two-project isolation — SQLite (3 legs) | TC-007 (+TC-307, TC-602) | C4 gate |
| TC-02 | Two-project isolation — PostgreSQL (3 legs) | TC-008 (+TC-307, TC-602) | C4 gate + AC2.9 |
| TC-03 | Predicate injection — ANN path | TC-307 (step 1), TC-208 | IC-01/IC-02/IC-05 |
| TC-04 | Predicate injection — entries/scope | TC-307 (step 2), TC-405 | IC-03/IC-06; DISC-H1/M4 |
| TC-05 | Fail-closed — thiếu project context | TC-207, TC-304 | IC-04/IC-21/IC-22 |
| TC-06 | Route guard — jwtAuth coverage | TC-802 (step 2), E2E-API-05 (step 1) | IC-07/IC-08 |
| TC-07 | Exemption narrowing `/api/v1/enrich` | — | **CARRY** (C5/B-21 → enrich backlog ticket; KHÔNG phải gate Wave 2 — BRD §1.4) |
| TC-08 | Cross-project denial (403 mọi trường hợp) | TC-208, TC-314 | DISC-M2: không admin exception |
| TC-09 | Quarantine review authorization | TC-802 (step 3) | Wave 1 route — regression, không phải scope hybrid mới |
| TC-10 | Freshness verification (F-01…F-05) | SIT-01, TC-606 | TDD §10.4 points |
| TC-11 | Envelope format | TC-104 (step 3), TC-209, E2E-API-05 (step 4) | IC-36…IC-40 |
| TC-12 | Paraphrase before/after | TC-001, TC-010, TC-701, E2E-API-01 | AC2.1 |
| TC-13 | Recall paraphrase tiếng Việt | TC-705, SIT-02 | AC2.11; A16 threshold pending |
| TC-14 | Anti-starvation filter-before-paging | TC-005, TC-401, TC-402, PBT-03 | AC2.4 |
| TC-15 | Dual-engine parity BM25+vector | TC-702, TC-703, TC-311 | AC2.9 |
| TC-16 | Degrade vector leg → lexical-only KÈM LOG | TC-210, TC-211, TC-104, SIT-01 | AC2.10 |
| TC-17 | Tool-description sync diff=0 | TC-009, TC-310, E2E-API-03, E2E-API-04 | AC2.7 |
| TC-18 | Model/dimension guard fail-closed | TC-201…TC-204, TC-403, PBT-01 | AC2.2 |
| TC-19 | Explicit zero-result | TC-209, TC-101, TC-309, E2E-API-02 | AC2.8 |

**FSD scenario coverage: 17/17 applicability = 100%** (TC-07 CARRY có lý do chính sách; TC-09 handled qua regression).

---

## 5. ICT Coverage — IC-01…IC-55 (grouped mapping)

| ICT group | Rows | Test cases |
|-----------|------|------------|
| Predicate injection — vector leg | IC-01, IC-02, IC-05, IC-30 | TC-307, TC-208, TC-007/TC-008 |
| Predicate injection — entries/scope | IC-03, IC-06, IC-16, IC-28, IC-22 | TC-307, TC-405, TC-804 |
| Fail-closed context | IC-04, IC-21, IC-34, IC-12 | TC-207, TC-208, TC-406 |
| Route auth + guards | IC-07, IC-08, IC-09 (CARRY), IC-10 (không implement) | TC-802, E2E-API-05, TC-314 |
| Audit + migration guards | IC-11, IC-17, IC-18, IC-19, IC-20 | TC-212, TC-313, TC-315, TC-704 |
| Two-project test + schema | IC-13, IC-14, IC-15, IC-29 | TC-007, TC-008, TC-704 |
| KB routes (stats/health/quarantine/audit) | IC-23…IC-27, IC-39, IC-40 | TC-802 (regression), E2E-API-05 |
| Tool isolation | IC-31, IC-32, IC-35 | TC-010, TC-802, TC-804 |
| Envelope format | IC-36, IC-37, IC-38 | TC-104, E2E-API-05 |
| Query embed guard | IC-41 | TC-002, TC-201…TC-204, TC-403, PBT-01 |
| Vector leg | IC-42 | TC-003, TC-106, TC-001 |
| BM25 leg | IC-43 | TC-307, TC-702, TC-010 |
| Graph leg | IC-44, IC-50, IC-54 | TC-009, TC-103, TC-307, TC-801 |
| RRF fusion | IC-45 | TC-004, TC-302, TC-303, PBT-02 |
| Filters + paging | IC-46, IC-47 | TC-005, TC-205, TC-304, TC-305, TC-401, TC-402, TC-404, PBT-03 |
| Context packaging | IC-48 | TC-006, TC-102, TC-206, TC-306 |
| Tool description + threshold | IC-49, IC-51 | TC-310, E2E-API-04 |
| Explicit zero-result | IC-52 | TC-101, TC-209, TC-309, E2E-API-02 |
| Curated-context parity | IC-53 | TC-703, TC-105, TC-311 |
| Degrade handler | IC-55 | TC-104, TC-105, TC-210, TC-211, TC-308, TC-605 |

**ICT coverage: 55/55 rows = 100%** (IC-09/IC-10 có disposition chính sách: CARRY / không implement — được verify bằng negative test TC-314).

---

## 6. Security Enforcement Coverage — S-1…S-13 (FSD §7.1)

| S | Enforcement | Test cases |
|---|-------------|------------|
| S-1 | project_id predicate injection (vector read path) | TC-307, TC-007/TC-008 |
| S-2 | scope predicate injection (IsolationLayer delegation) | TC-307, TC-405 |
| S-3 | Fail-closed missing JWT (401) | TC-207 (step 4), TC-802 |
| S-4 | Fail-closed missing project context (PROJECT_CONTEXT_REQUIRED / 403) | TC-207, TC-209, TC-405, E2E-API-07 (TS-2 — kb_graph_query tool path) + **Lot 1.5 write/analytics: E2E-API-14 TS-8c, E2E-API-16 TS-10e, E2E-API-17 TS-11d, E2E-API-19 TS-13** |
| S-5 | Fail-closed project context mismatch | TC-208, TC-304, E2E-API-06 (TS-1 — kb_graph_query reject) + **E2E-API-14 TS-8a (add_node mismatch → ISOLATION_VIOLATION)** |
| S-6 | Fail-closed entry ngoài scope/project | TC-208, TC-304 + **E2E-API-16 TS-10 (add_edge endpoint ngoài scope → ENDPOINT_NOT_FOUND, 0 edges)** |
| S-7 | Audit logging every read (VECTOR_READ attribution) | TC-313, TC-601, TC-010 |
| S-8 | Admin cross-project — NOT IMPLEMENTED Wave 2 (mọi cross-project 403) | TC-208, TC-314 |
| S-9 | No partial results on predicate fail | TC-208, TC-304 |
| S-10 | Error message format (không reveal internal) | TC-406, TC-208 |
| S-11 | BM25 leg project filter fail-closed | TC-307, TC-007/TC-008, TC-308 |
| S-12 | Graph leg project filter fail-closed | TC-307, TC-009, TC-007/TC-008, TC-308, E2E-API-06, E2E-API-11 (TS-6 — fallback threaded projectId) + **E2E-API-17 TS-11 (community/pagerank/stats 0-foreign — analytics scoped, Lot 1.5)** |
| S-13 | RRF fusion không trộn cross-project (filter-trước-fuse) | TC-303 (step 3), TC-307, TC-007/TC-008 |

**S coverage: 13/13 = 100%.**

---

## 7. Error Codes Coverage (FSD §9.1 / TDD §5.4)

| Error code | Where | Test cases |
|------------|-------|------------|
| `UNAUTHORIZED` (401) | jwt-auth missing/invalid JWT | TC-207, TC-802 |
| `ISOLATION_VIOLATION` (403) | mọi predicate failure | TC-207, TC-208, TC-304, TC-406, E2E-API-05 |
| `PROJECT_CONTEXT_REQUIRED` | thiếu project context (tool path) | TC-101, TC-209, TC-309, E2E-API-02 |
| `EMBEDDING_MODEL_MISMATCH` | guard model/hash-fallback | TC-201, TC-203, TC-204, PBT-01 |
| `EMBEDDING_DIMENSION_MISMATCH` | guard dimension | TC-202, TC-403, PBT-01 |
| `INVALID_FILTER` | filter params malformed | TC-205 |
| `KB_CHUNK_PROD_NOT_ALLOWED` | prod write guard | TC-606, TC-704 |
| `KB_CHUNK_SCHEMA_MISMATCH` | schema drift (020) | TC-704, TC-315 |
| `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | boot mutation | TC-315, TC-704 |
| `KB_AUDIT_WRITE_FAILED` | audit sink fail → abort | TC-212, TC-601 |
| `ENTRY_ID_CONFLICT` *(TDD v2.3 §5.4 — Lot 1.5)* | `kb_graph_add_node`: entry_id đã tồn tại (own-vs-foreign cùng code — không oracle) (§5.7.1) | E2E-API-15 (TS-9), E2E-API-14 (TS-8 — audit row), TC-806 |
| `ENDPOINT_NOT_FOUND` *(TDD v2.3 §5.4 — Lot 1.5)* | `kb_graph_add_edge`: endpoint không resolve trong project caller (foreign-vs-dangling cùng code — không oracle) (§5.7.2) | E2E-API-16 (TS-10), TC-806 |
| (degrade — không phải error) | vector leg lỗi → lexical-only + log | TC-104, TC-210, TC-211 |

**Error codes coverage: 12/12 (10 FSD/TDD v2.2 + 2 Lot 1.5 codes mới) + degrade path = 100%.** Log events/governed audit operations kèm theo Lot 1.5 (§10.5 TDD): `GRAPH_WRITE_REJECTED` + rows `GRAPH_WRITE`/`GRAPH_SCOPE_VIOLATION` — asserted trong E2E-API-14/15/16/17/19 (harness `createLot15Harness` — real `GovernedAuditWriter`).

---

## 8. Entry Conditions / Carry Items (không phải AC — disposition trung thực)

| Item | Disposition | Test treatment |
|------|-------------|----------------|
| **C4 / B-20** (vector read path predicate + two-project test) | **ĐÓNG qua AC2.6 — nhưng REQUIRES C7 two-stage satisfied trước (TDD v2.3 §6.1/§6.7.1)**: Lot 1 ✅ (TS-1…TS-7 + TS-5b + regression suite — FIXED-VERIFIED) + **Lot 1.5 (TS-8…TS-13 + regression suite — implement + tests unit-green 2026-12-20 + Security v2.3 re-verify PASS `725f27b8`)** + reviewer ký — "C7 as a whole closes only when Lot 1.5 tests pass AND Security re-verifies" (ASSESSMENT v2.2 §2.3 → **v2.3: cả hai điều kiện thoả — C7 FULLY CLOSED**). **C4 vẫn OPEN** — closure cuối cần two-project test pass trên cả 3 legs × 2 engines × full vector set (TS-1…TS-7 + TS-5b + TS-8…TS-13) + sign-off (vector leg = Lot 2 work) | TC-007, TC-008, TC-602 (aggregate M4) + E2E-API-06…13, TC-805 (§8bis — stage 1) + **E2E-API-14…19, TC-806 (§8bis — stage 2)** — C4 closure dossier |
| **C5 / B-21** (`/api/v1/enrich` exemption) | **CARRY** → enrich backlog ticket; KHÔNG phải gate Wave 2 | Không test trong Wave 2 (STP §3.2 O6) — ghi nhận trung thực BRD §1.5.3 |
| **BR-W2-15** (admin cross-project) | Design decision — **KHÔNG implement Wave 2** (DISC-M2) | TC-314 (negative verification: không tồn tại đường dẫn admin) |
| **Web ingest** | Ngoài scope — story SA4E-478 | Không test (STP §3.2 O4) |
| **pgvector/ANN** | Ngoài scope — brute-force MVP | TC-312, TC-604 (ghi nhận giới hạn O(n)) |

---

## 8bis. C7 Security-Fix Gate Traceability — TWO-STAGE (TDD v2.3 — sync 2026-12-20; Lot 1.5 landed)

> Nguồn: TDD v2.3 §5.6 (fix design Lot 1 — FIX-461-01/02/03 + v2.2 point 4 `/mcp` edge strip) + **§5.7 (fix design Lot 1.5 — FIX-461-04…08: SEC-461-09/10/11/12/13 kb-graph WRITE/ADMIN family + §5.7.6 governed-audit wiring + §5.7.7 Q7 REMOVE decision + §5.7.8 Q8 posture-independence)**, §6.1 (AC2.6 two-layer — 5 enforcement points), §6.7.1 (**C7 two-stage gate**), §7.6 (vectors TS-1…TS-7 + TS-5b) + **§7.7 (vectors TS-8…TS-13)**. SECURITY-REVIEW v2.2 (`d2843e3b`) §5.1–§5.3 + §5.8 + **§5.9–§5.13 (5 findings mới)** + §8.2 (**Lot 1 re-verify PASS — 4 deviations dispositioned**) + §8.3 (C7 widening rationale + sequencing 3 lot); SECURITY-ASSESSMENT v2.2 §2.1–§2.3 (C7 two-stage) + §5.2 Q7/Q8. **Stage 1 (Lot 1): ✅ CLOSED-VERIFIED** — SEC-461-01/02/03/08 FIXED-VERIFIED từ committed code (`467fff2f`/`0988cd47`/`201635ca`; Security re-verify PASS; SM oracle re-run 122 + 29 tests PASS cited). **Stage 2 (Lot 1.5): ✅ CLOSED — implement + tests unit-green (2026-12-20 — `d51755c0`/`b4d2e179`/`05a85617`; SM oracle re-run 20 files/144 tests PASS) + Security v2.3 re-verify PASS (`725f27b8` — REVIEW §8.4: SEC-461-09/10/11/12/13 FIXED-VERIFIED; Security oracle ĐỘC LẬP 22 files/132 tests PASS; TS-13 non-vacuous + runtime-confirmed; governed-audit wiring verified — deviation-3 CLOSED; 6 SM-approved DEV deviations dispositioned all CONFIRMED)**. "C7 as a whole closes only when Lot 1.5 tests pass AND Security re-verifies" (ASSESSMENT v2.2 §2.3) → **v2.3: cả hai điều kiện thoả — C7 FULLY CLOSED (stage 1 + stage 2) — Lot 2 start gate RELEASED**. **C7 blocks AC2.6/C4 closure + hybrid surface exposure**; **C7 KHÔNG satisfied khi bất kỳ transport còn pass caller args chưa strip vào `withScopeContext`** (REVIEW §8.1) — enumeration giờ đủ **3 paths**: `tools.ts:121` + `mcpServer.ts:79` + `kb-api.ts` (Lot 1.5 deep-strip). **SEC-461-04 D2 TRIGGERED** (REVIEW §5.4 v2.2): premise "within own tenant" FALSE cho kb-graph family — deferral standing conditional trên Lot 1.5 land ✅ + D1 tracking mở; Lot 1.5 slip qua exposure → full unfreeze. **v2.3 (`725f27b8`): envelope RESTORED cho kb-graph family — D2 condition (a) satisfied (Lot 1.5 landed); deferral STANDS conditional (D1 tracking mở + D2 standing revisit trigger + D3 controls mạnh hơn qua governed audit).**

| Finding / Gate | Severity | Source | Fix design | Test cases (STC) | Reserved evidence | Status |
|----------------|----------|--------|------------|------------------|-------------------|--------|
| **SEC-461-01** — `kb_graph_query` tin caller arg `project_id` (`kb-graph-handlers.ts:16`: caller arg thắng trusted stamp; cả hai undefined ⇒ không filter) | MAJOR (live) | SECURITY-REVIEW v2.0 §5.1; SM verify TRUE 2026-12-19 | FIX-461-01 (TDD §5.6.1 — trusted stamp duy nhất + reject mismatch fail-closed + refuse thiếu context + `searchNodes` projectId REQUIRED + edge filtering) | **E2E-API-06 (TS-1)**, **E2E-API-07 (TS-2)**, TC-805 | `documents/SA4E-461/evidence/ac2.6-tenant-isolation-3legs.test-report.txt` (RESERVATION) | **FIXED-VERIFIED** (Security v2.2 §8.2 — C7 stage 1 PASS; commits `467fff2f`/`0988cd47`/`201635ca`; SM oracle 122+29 PASS cited); formal STC execution pending TEST-REPORT |
| **SEC-461-02** — nested scope-injection: `propagateScope` inner-wins (`OrchestrationModule.ts:176-181`) + strip shallow/top-level-only (`tools.ts:120`, `tools-scope.ts:33-35`) + `_projectContext` không trong reserved list (`tools-scope.ts:13`) | MAJOR (live) | SECURITY-REVIEW v2.0 §5.2; SM verify TRUE 2026-12-19 | FIX-461-02 (TDD §5.6.2 — deep strip mọi nesting level + mở rộng reserved list + outer-wins) | **E2E-API-08 (TS-3)**, **E2E-API-09 (TS-4)**, **E2E-API-12 (TS-7)**, TC-805 | (same as above — RESERVATION) | **FIXED-VERIFIED** (Security v2.2 §8.2 — C7 stage 1 PASS); formal STC execution pending TEST-REPORT |
| **SEC-461-03** — graph fallback không có project filter (`graph-fallback.ts:78-81` không projectId param) + neighbour global scan (`:136-148`) | MINOR (conditional) | SECURITY-REVIEW v2.0 §5.3 | FIX-461-03 (TDD §5.6.3 — thread projectId required + id-batched project-scoped neighbour `getNodesByEntryIds`) | **E2E-API-11 (TS-6)**, TC-801, TC-805 | (same as above — RESERVATION) | **FIXED-VERIFIED** (Security v2.2 §8.2 — C7 stage 1 PASS); formal STC execution pending TEST-REPORT |
| **SEC-461-08** *(= SA working ID **SEC-W2-NEW-01**, TDD §5.6.2)* — top-level `_projectContext` forgery trên **direct path** (`POST /mcp/tools/call`): key không trong `RESERVED_SCOPE_KEYS` (`tools-scope.ts:13`) + `withScopeContext` PREFERRED nó (`ToolHandlerDecorators.ts:47-49`) ⇒ cross-tenant read **VÀ write/delete** — **impact rộng hơn read-only: cùng forgery reach `mem_ingest` (KB poisoning) + `mem_crud` (delete cross-tenant) qua `dispatcher.ts:73/77`**. **Secondary vector (v2.1/v2.2):** `/mcp` streamable-HTTP **thiếu `X-Project-Id`** — `mcp-endpoint.ts:20-21` ⇒ `projectContext = undefined` ⇒ nhánh raw-args `mcpServer.ts:86` (không strip, không stamp) | **MAJOR (CONFIRMED ~CVSS 8.1 — write-capable)** | **SECURITY-REVIEW v2.1 (`11561ac2`) §5.8 + ASSESSMENT v2.1 §2.3/§3 — CONFIRMED**; SA finding v2.1 (TDD §5.6.2); SM code-verified TRUE + **Security independently code-verified TRUE 2026-12-19** | FIX-461-02 (reserved list mở rộng `_projectContext` + deep strip tại edge + outer-wins — cả Option A/B của SECURITY-REVIEW đều HOLE với key này, TDD §5.6.2) + **v2.2 point 4: edge strip thứ 2 tại `mcpServer.ts` CallTool TRƯỚC nhánh `projectContext` tại `:79`** (đóng residual `/mcp` transport loophole — REVIEW §5.8 point 4 / §8.1) | **E2E-API-10 (TS-5** — regression `mem_search`/`mem_get`/**`mem_ingest` (write)**/`mem_crud` read+write+delete), **E2E-API-13 (TS-5b** — `/mcp` no-header ⇒ scope rỗng ⇒ fail-closed, 0 cross-tenant read/write), TC-805 suite 5 | (same as above — RESERVATION) | **FIXED-VERIFIED** (Security v2.2 §8.2 — C7 stage 1 PASS; fix FIX-461-02 + v2.2 point 4 landed `467fff2f`/`0988cd47`/`201635ca`); formal STC execution pending TEST-REPORT |
| **SEC-461-09** *(v2.2 mới — pre-existing; SM vector #1)* — `kb_graph_add_node` **cross-tenant WRITE**: handler không gọi `checkGraphScope`, `project_id` caller-controlled (`kb-graph-handlers.ts:67-80` L72 `args.project_id \|\| ''`); schema vẫn expose `project_id`; ⇒ plant node vào project bất kỳ (graph poisoning) + **`entry_id` collision oracle** (`nodes.ts:118-121` trả node sẵn có — probe existence + metadata mọi project) + auto-plant edges + class `project_id=''` | **MAJOR (≈7.8)** | SECURITY-REVIEW v2.2 (`d2843e3b`) §5.9; SM-flagged vector #1; Security re-verified mọi anchor 2026-12-20 | **FIX-461-04** (TDD §5.7.1 — trusted-stamp binding `checkGraphScope` + REMOVE `project_id` schema + collision neutralization 2 lớp: handler pre-check project-scoped + service post-INSERT ownership verify; **single generic `ENTRY_ID_CONFLICT`** — không oracle; residual conflict-vs-success signal disclosed) — commit `d51755c0` | **E2E-API-14 (TS-8** — 3 tests: mismatch reject `ISOLATION_VIOLATION` + 0 plants / trusted-only plant + `GRAPH_WRITE` audit / fail-closed `PROJECT_CONTEXT_REQUIRED`**)**, **E2E-API-15 (TS-9** — collision indistinguishable own-vs-foreign, no metadata**)**, TC-806; harness `kb-graph-lot15-write.test.ts` (`05a85617`) | Automated-now: test file committed `05a85617` + SM oracle re-run 2026-12-20 (144 tests PASS). Reserved: `.../ac2.6-lot1.5-write-admin-vectors.test-report.txt` (RESERVATION) | **FIXED-VERIFIED** (Security v2.3 `725f27b8` §8.4 re-verify PASS — FIXED-VERIFIED; unit-green DEV + SM oracle + Security oracle ĐỘC LẬP 22 files/132 tests 2026-12-20); formal STC execution pending TEST-REPORT |
| **SEC-461-10** *(v2.2 mới — pre-existing; SM vector #2)* — `kb_graph_add_edge` writes edges **no project validation on either endpoint** (`kb-graph-handlers.ts:82-97`; raw INSERT `service/index.ts:111-116`; `graph_edges` không có `project_id`) ⇒ cross-project edges (invisible read nhưng poison analytics/merge) + **within-victim fabrication** (edge 2 endpoint cùng project B sống qua read filter của chính B — case sắc nhất) + dangling accepted | **MINOR (≈5.4)** | SECURITY-REVIEW v2.2 §5.10; SM-flagged vector #2 | **FIX-461-05** (TDD §5.7.2 — endpoint resolution project-scoped TRƯỚC INSERT qua `getNodesByEntryIds`; **single generic `ENDPOINT_NOT_FOUND`** — deviation có chủ đích: tách codes = existence oracle, SM approved 2026-12-20; self-loop refuse cùng path) — commit `d51755c0` | **E2E-API-16 (TS-10** — cross-project + within-victim fabrication + dangling refuse `ENDPOINT_NOT_FOUND` 0 edges / legitimate path works / no-context fail-closed / self-loop note**)**, TC-806; harness `kb-graph-lot15-write.test.ts` (`05a85617`) | Automated-now: test file committed `05a85617` + SM oracle. Reserved: `.../ac2.6-lot1.5-write-admin-vectors.test-report.txt` (RESERVATION) | **FIXED-VERIFIED** (Security v2.3 `725f27b8` §8.4 re-verify PASS — FIXED-VERIFIED; unit-green DEV + SM oracle + Security oracle ĐỘC LẬP 22 files/132 tests 2026-12-20); formal STC execution pending TEST-REPORT |
| **SEC-461-11** *(v2.2 mới — pre-existing; SM vector #3)* — `kb_graph_community` + `kb_graph_pagerank` (+ `kb_graph_stats`) **global reads không scope** (`analytics.ts:7-11` `loadAllEdges` không WHERE; PageRank global node SELECT trả label+type mọi tenant; `getGraphStats` COUNT(*) toàn cục) ⇒ cross-tenant structural disclosure (cluster membership/entry_ids/top-N labels+types/global aggregates) trên corpus 135,125 nodes / 7 projects; amplifier cho SEC-461-09/10 poisoning | **MINOR (≈5.3)** | SECURITY-REVIEW v2.2 §5.11; SM-flagged vector #3 (stats: Security note thêm — SM không flag) | **FIX-461-06** (TDD §5.7.3 — **scope-first**: helper `loadEdgesWithinProject` + `getScopedGraphStats`; analytics `projectId` REQUIRED; XÓA `loadAllEdges` + `getGraphStats` global; **`kb_graph_stats` chuyển admin family → scoped query family** — Q7 behavior change global→scoped; `top_n` clamp [1,500] no dump-all) — commit `d51755c0` | **E2E-API-17 (TS-11** — 0-foreign community/pagerank/stats + `PROJECT_CONTEXT_REQUIRED` ×3 + top_n clamp + schema description sync; support service-level `GraphService.analytics.test.ts` 10 tests**)**, TC-806; harness `kb-graph-lot15-analytics.test.ts` (`05a85617`) | Automated-now: test files committed `05a85617` + SM oracle. Reserved: `.../ac2.6-lot1.5-write-admin-vectors.test-report.txt` (RESERVATION) | **FIXED-VERIFIED** (Security v2.3 `725f27b8` §8.4 re-verify PASS — FIXED-VERIFIED; unit-green DEV + SM oracle + Security oracle ĐỘC LẬP 22 files/132 tests 2026-12-20); formal STC execution pending TEST-REPORT |
| **SEC-461-12** *(v2.2 mới — pre-existing; SM vector #4)* — admin handlers `kb_graph_merge`/`kb_graph_cross_sync`/`kb_graph_remove_cross` (+stats) **registered ungated cùng tool map** (`KBGraphModule.ts:50-55`; `registerAdminHandlers` không logger/db/scope) ⇒ cross-project full-node dump no-LIMIT + CROSS_TENANT edge **creation** + **deletion** bởi bất kỳ authenticated caller; không role claim (DISC-M2), không permission check, không audit; reachability verified cả 3 call paths; unlisted-yet-callable (SEC-461-04 compound) — **D2 trigger cho SEC-461-04** | **MAJOR (≈8.1)** | SECURITY-REVIEW v2.2 §5.12; SM-flagged vector #4; reachability VERIFIED cả 3 paths | **FIX-461-07 + Q7 decision = REMOVE** (TDD §5.7.4 + §5.7.7 — SM approved 2026-12-20: remove 3 admin tools defs+handlers; **service methods giữ** trên facade cho future RBAC admin-route ticket (`admin/kb-graph.ts` pattern); KHÔNG permission-gate/env-flag gate — fail-closed by construction; `kb_graph_stats` ngoại lệ chuyển scoped; retarget crosssync/merge tests sang service layer — no orphan) — commit `d51755c0` | **E2E-API-18 (TS-12** — definitions exclude + **cả 3 call paths not-found** (REST 404 `TOOL_NOT_FOUND` / `/api/tools/execute` 404 `NOT_FOUND` / `/mcp` CallTool isError "Unknown tool") + facade methods giữ + 0 CROSS_TENANT rows touchable**)**, TC-806; harness `kb-graph-lot15-surface.test.ts` (`05a85617`) + retargeted `KBGraphModule.crosssync/merge.test.ts`. **Execution-pending:** running-server verification (TDD §10.4 point 11) | Automated-now: test files committed `05a85617` + SM oracle. Reserved: `.../ac2.6-lot1.5-write-admin-vectors.test-report.txt` (RESERVATION) | **FIXED-VERIFIED** (Security v2.3 `725f27b8` §8.4 re-verify PASS — FIXED-VERIFIED; unit-green DEV + SM oracle + Security oracle ĐỘC LẬP 22 files/132 tests 2026-12-20); formal STC execution pending TEST-REPORT |
| **SEC-461-13** *(v2.2 mới — **Security-found** trong Lot 1 re-verification; pre-existing; conditional)* — `/api/tools/execute` **third transport** dùng shallow `stampScope` (`kb-api.ts:149-164,180-194` — nested args không bị đụng; `__projectId` chỉ stamp `if (ctx.projectId)`) ⇒ nested scope-injection (`execute_dynamic_tool` → `kb_graph_query` forged `__projectId`) sống sót khi trusted `ctx.projectId` rỗng (session token / JWT không `pid` / anonymous không header); mem tools fail-closed (`_projectContext` trusted preferred); top-level direct variant KHÔNG mở; **static-trace verified — chưa runtime-exercise** | **MINOR (≈4.8)** | SECURITY-REVIEW v2.2 §5.13 (found by Security); ASSESSMENT v2.2 §2.2 | **FIX-461-08** (TDD §5.7.5 — `stripReservedKeys` TRƯỚC `stampScope` tại `/api/tools/execute` — cùng contract strip-before-stamp như 2 transport còn lại; **runtime confirmation bắt buộc** §5.7.5 point 2; fix posture-independent — Q8 §5.7.8) — commit `b4d2e179` | **E2E-API-19 (TS-13** — RUNTIME: real Hono route + real jwtAuth anonymous + real OrchestrationModule dispatch; nested forged `__projectId` stripped ⇒ `PROJECT_CONTEXT_REQUIRED` + 0 foreign hits + `SCOPE_INJECTION_STRIPPED` (B-16 no value log) + audit row; **first dynamic exercise của vector này****)**, TC-806; harness `kb-graph-lot15-surface.test.ts` (`05a85617`). **Execution-pending:** running-server transcript đầy đủ (TDD §10.4 point 12) | Automated-now: test file committed `05a85617` + SM oracle. Reserved: `.../ac2.6-lot1.5-write-admin-vectors.test-report.txt` (RESERVATION) | **FIXED-VERIFIED** (Security v2.3 `725f27b8` §8.4 re-verify PASS — **TS-13 non-vacuous + runtime-confirmed**: real Hono route + real jwtAuth anonymous + real OrchestrationModule dispatch, first dynamic exercise; Security oracle ĐỘC LẬP 22 files/132 tests 2026-12-20); formal STC execution pending TEST-REPORT |
| **C7 gate — TWO-STAGE** (TDD v2.3 §6.7.1) — security-fix lots phải satisfied **trước khi expose hybrid search surface**; blocks AC2.6/C4 closure + Lot 2 start | BLOCKING gate | SECURITY-ASSESSMENT v2.2 §2.3 (**C7 re-scoped two-stage: stage 1 Lot 1 + stage 2 Lot 1.5**); TDD v2.3 §6.7.1 + §5.6.4 (sequencing 3 lot: Lot 1 → Lot 1.5 → Security re-verify → Lot 2) | **Stage 1 (Lot 1):** FIX-461-01/02/03 (**FIX-461-02 gồm v2.2 point 4 — `mcpServer.ts` edge strip**) + vectors TS-1…TS-7 + TS-5b + regression suite 6 files. **Stage 2 (Lot 1.5):** FIX-461-04…08 + §5.7.6 governed-audit wiring + vectors TS-8…TS-13 + regression suite mở rộng (suites cập nhật + Lot 1 suites không regress) | **Stage 1:** E2E-API-06…13 + TC-805. **Stage 2:** **E2E-API-14…19 + TC-806** (regression: KBGraphModule.handlers updated / crosssync+merge retargeted / GraphService.analytics tách file / 6 suite Lot 1) | Lot 1 evidence (RESERVATION — gộp `ac2.6-tenant-isolation-3legs.test-report.txt`; automated-now: Security v2.2 §8.2 re-verify). Lot 1.5 evidence: automated-now = test files committed `05a85617` + SM oracle re-run 2026-12-20; reserved = `ac2.6-lot1.5-write-admin-vectors.test-report.txt` (RESERVATION) | **Stage 1: ✅ CLOSED-VERIFIED** (Security v2.2 §8.2 PASS). **Stage 2: ✅ CLOSED** — implement + tests unit-green (2026-12-20) + **Security v2.3 re-verify PASS (`725f27b8` — REVIEW §8.4; oracle ĐỘC LẬP 22 files/132 tests PASS; TS-13 non-vacuous + runtime-confirmed; governed-audit wiring verified; DEV deviations — RUN-LOG §15 disclose — dispositioned all CONFIRMED)**. **C7 FULLY CLOSED (stage 1 + stage 2) — Lot 2 start gate RELEASED**; AC2.6/C4 closure cuối vẫn cần full two-project test + sign-off (C4 OPEN); hybrid exposure gated trên C8 + Lot 2 completion |

**Regression suite bắt buộc — Lot 1 (TC-805 — paths verified tồn tại 2026-12-19):** `backend/src/modules/kb-graph/**/__tests__/` · `backend/src/modules/memory/__tests__/graph-fallback.test.ts` · `backend/src/modules/orchestration/__tests__/Orchestration.dynamic.it.test.ts` · `backend/src/server/routes/__tests__/tools-execute-scope.test.ts` · `backend/src/server/__tests__/mcpServer.calltool.it.test.ts` · `backend/src/tool-router/__tests__/ToolHandlerDecorators.test.ts`.

**Regression suite mở rộng — Lot 1.5 (TC-806 — TDD v2.3 §7.7; suites committed `05a85617`, SM oracle re-run 2026-12-20):** suites cập nhật `KBGraphModule.handlers.test.ts` (11 tests — trusted `__projectId` required) · `KBGraphModule.crosssync.test.ts` (3) + `KBGraphModule.merge.test.ts` (4) — **retargeted sang GraphService facade** (tools REMOVE — Q7; TDD §5.7.4 point 4 no orphan/failing tests) · `service/__tests__/GraphService.analytics.test.ts` (10 — scoped analytics + stats; tách từ `GraphService.test.ts` vì 200-line gate) · vector suites `kb-graph-lot15-{write,analytics,surface}.test.ts` (20 tests) · fixture `KBGraphModule.fixtures.ts` (`createLot15Harness`). Lot 1 suites (TC-805) không regress. Gate verdict: **PASS ⇒ điều kiện "Lot 1.5 tests pass" của C7 stage 2 thoả** — nhưng C7 stage 2 chỉ CLOSED khi **Security re-verify** xong (verdict gate cuối).

---

## Summary

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| Acceptance Criteria (AC2.1–AC2.11) | 11 | 11 | **100%** |
| Business Rules (BR-W2-01–16) | 16 | 16 | **100%** |
| User Stories (UC-W2-01–05) | 5 | 5 | **100%** |
| FSD test scenarios (applicability) | 17 | 17 | **100%** |
| ICT rows (IC-01…IC-55) | 55 | 55 | **100%** |
| Security enforcement (S-1…S-13) | 13 | 13 | **100%** |
| Error codes (10 baseline + 2 Lot 1.5 codes mới) | 12 | 12 | **100%** |
| **Overall (recount v1.3 — tổng trực tiếp các hàng trên)** | **129** | **129** | **100%** |

> ⚠️ **Recount minh bạch (v1.3 — bài học 83-vs-76):** trước v1.3, Overall ghi 122 trong khi tổng các hàng là 127 (11+16+5+17+55+13+10) — sai số học có sẵn từ các bản trước, không ai phát hiện. v1.3 recount lại trực tiếp từ hàng: 11+16+5+17+55+13+**12** = **129**. Số requirements baseline BRD/FSD không đổi — chỉ sửa phép cộng + fold 2 error codes Lot 1.5 vào bảng.
| C7 security-fix findings (TDD v2.3 — §8bis, theo dõi riêng) | **9** (stage 1: SEC-461-01/02/03 + SEC-461-08 ✅ FIXED-VERIFIED Security v2.2; stage 2: SEC-461-09/10/11/12/13 ✅ **FIXED-VERIFIED Security v2.3 `725f27b8`** — Lot 1.5 implement + tests unit-green + re-verify PASS) | 9 — **tất cả FIXED-VERIFIED; C7 FULLY CLOSED** | **100%** |

> Ghi chú: 9 C7 findings theo dõi riêng trong §8bis — không nằm trong baseline 129 requirements (BRD/FSD/TDD v2.0); chúng là security-fix items của TDD v2.1/v2.2/v2.3 (SECURITY-REVIEW v2.1 `11561ac2` + v2.2 `d2843e3b` + SM/Security code-verification). Vector coverage: **TS-1…TS-7 + TS-5b** (stage 1 — `/mcp` no-header) + **TS-8…TS-13** (stage 2 — WRITE/ADMIN family, TDD v2.3 §7.7). Error codes baseline 10 → **12** (+ `ENTRY_ID_CONFLICT`/`ENDPOINT_NOT_FOUND` — TDD v2.3 §5.4 Lot 1.5; đã fold vào §7).

## RTM Notes

1. **Mọi AC (11/11) có ≥ 4 test case** — không requirement nào chưa test (ở mức planning).
2. **Trạng thái thực thi: 0/92 official executions.** Toàn bộ TC = PLANNED/NOT_RUN — Lot 2 (hybrid search) DEV chưa implement; TEST-REPORT **DEFERRED**. Không kết quả nào được simulate trong RTM/STC/STP. **Ngoại lệ v1.3 (an toàn code, không phải execution):** vector TC Lot 1.5 (E2E-API-14…19 + TC-806) đã có test automate committed (`05a85617`) chạy xanh trong DEV full suite + SM oracle re-run (20 files/144 tests PASS, 2026-12-20) — trạng thái **AUTOMATED-DEV-GREEN**; evidence chính thức (transcript + TEST-REPORT) vẫn thuộc sau; **Security v2.3 re-verify PASS (`725f27b8`) — SEC-461-09/10/11/12/13 FIXED-VERIFIED; C7 FULLY CLOSED; Lot 2 start gate RELEASED**.
3. **Evidence paths là RESERVATIONS** (BRD v2.0 §10.1): path reserved mà không có file thật không tính là evidence. Status chỉ chuyển SIGNED khi evidence hiện diện, test pass, và reviewer liên quan ký.
4. **Vocabulary isolation (DISC-M4):** mọi TC isolation dùng project context qua header `X-Project-Id` / claim `pid` → `ProjectContext`; scope = scope clauses WORKSPACE/PROJECT/SHARED. Không dùng "JWT claim project_id/scope/role" (không tồn tại).
5. **Admin cross-project (DISC-M2):** không có test nào giả định admin exception hoạt động — TC-314 verify NGƯỢC (đường dẫn không tồn tại; mọi cross-project 403).
6. **Recall threshold (A16):** ✅ **SM approve 2026-12-19** (STP §10.3 — A16 closed): recall@10 ≥ 0.80, recall@5 ≥ 0.60, delta vs FTS-only baseline ≥ +0.40, ≤ 4 misses. Formal sign-off tại SIT-02 khi execution; ngưỡng ghi lại vào TEST-REPORT.
7. **BR-W2 numbering duality:** RTM dùng nghĩa BRD v2.0 §2.4 (có thẩm quyền). FSD §7.1 giữ nghĩa v1.x làm lịch sử sub-design — mapping BRD v2.0 §11.3(d).
8. **Cross-references:** STP.md v1.3 (§2 strategy, §10.3 recall threshold — SM approved 2026-12-19, KHÔNG đổi) · STC.md v1.3 (92 TC details — incl. E2E-API-06…13 + TC-805 + **E2E-API-14…19 + TC-806**) · BRD v2.0 §10.1 (reserved IDs) · FSD v2.0 §A.2 (AC→ICT mapping) · TDD v2.3 §5.6/§5.7/§6.7.1/§7.6/§7.7/§9 (design traceability + C7 two-stage gate).
9. **C7 / tool-surface traceability (v2.2 sync):** AC2.6 scope mở rộng theo TDD v2.2 §6.1 — tenant isolation closure **REQUIRES C7**: vectors TS-1…TS-7 + **TS-5b** (E2E-API-06…13 — chạy qua tool surface thật: REST `POST /mcp/tools/call` cho TS-1…TS-7; **`/mcp` streamable-HTTP** cho TS-5b) + regression gate TC-805 (6 suite phải xanh trước Lot 2 — FIX-461-02 chạm shared scope chain). **SEC-461-08** (TS-5 / E2E-API-10 — `_projectContext` forgery direct path + TS-5b / E2E-API-13 — `/mcp` no-header): = SA working ID SEC-W2-NEW-01 (SA finding v2.1), SM code-verified TRUE + **Security v2.1 (`11561ac2`) CONFIRMED MAJOR (~CVSS 8.1 — write-capable: `mem_ingest` poisoning + `mem_crud` delete qua `dispatcher.ts:73/77`)** 2026-12-19 — TC đã sync trong STC theo TDD v2.2 design (§5.6.2 point 4/§7.6), không còn pending. Evidence: single reserved path `ac2.6-tenant-isolation-3legs.test-report.txt` (QA quyết định theo TDD §7.6 — TDD cho phép tách `ac2.6-tool-surface-vectors.test-report.txt` nếu cần tại execution). Chi tiết: §8bis.
10. **C7 stage 2 / Lot 1.5 traceability (v1.3 sync — TDD v2.3 §5.7/§7.7 + Security v2.2 `d2843e3b` + DEV landed `d51755c0`/`b4d2e179`/`05a85617`):** AC2.6 verdict **two-layer** — layer 1 (read-scope) FIXED-VERIFIED; **layer 2 (WRITE/ADMIN family)**: SEC-461-09/10/11/12/13 → vectors **TS-8…TS-13 = E2E-API-14…19 + TC-806** (chi tiết §8bis rows mới). Test automate thật đã commit: `kb-graph-lot15-{write,analytics,surface}.test.ts` (20 tests, harness `createLot15Harness` — real SqliteAdapter + handlers + GovernedAuditWriter) + suites cập nhật (handlers 11 / crosssync+merge retargeted 7 / GraphService.analytics 10). Trạng thái **AUTOMATED-DEV-GREEN** (DEV + SM oracle re-run 2026-12-20: 20 files/144 tests PASS) — **KHÔNG phải execution chính thức**; **Security v2.3 re-verify PASS (`725f27b8` — REVIEW §8.4: SEC-461-09/10/11/12/13 FIXED-VERIFIED; Security oracle ĐỘC LẬP 22 files/132 tests PASS; TS-13 non-vacuous + runtime-confirmed; 6 deviations all CONFIRMED) ⇒ C7 FULLY CLOSED — Lot 2 start gate RELEASED**. **Q7 REMOVE** verify đầy đủ: admin tools not-found trên cả 3 call paths (E2E-API-18 b1/b2/b3) + service methods giữ (18c) + stats scoped behavior change (E2E-API-17 step 3). **Execution-pending legs:** TS-12 running-server verification (TDD §10.4 point 11) + TS-13 running-server runtime transcript (TDD §10.4 point 12). Evidence reserved: `ac2.6-lot1.5-write-admin-vectors.test-report.txt`. Lot 2 carry-over conditions: TDD §5.7.9 (deviation-1 compile-time hardening OPEN; deviation-3 đóng bởi Lot 1.5 audit wiring — Security v2.3 verified CLOSED). SEC-461-04: envelope RESTORED (D2 condition (a) satisfied — deferral STANDS conditional: D1 open + D2 standing trigger).

---

**End of RTM.**
