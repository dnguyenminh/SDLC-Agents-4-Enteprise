# Requirements Traceability Matrix (RTM) — SA4E-461 Wave 2

## Overview

RTM này truy vết mọi requirement của BRD v2.0, FSD v2.1 và TDD v2.0 sang test case trong `documents/SA4E-461/STC.md`. **Toàn bộ 11 Acceptance Criteria (AC2.1–AC2.11), 16 Business Rules (BR-W2-01–16), 5 User Stories (UC-W2-01–05), 55 ICT rows (IC-01…IC-55), 13 security enforcement (S-1…S-13) và 10 error codes đều có ≥ 1 test case.**

> ⛔ **TRẠNG THÁI: PLANNING ONLY.** Wave 2 DEV chưa implement → **0/76 test case đã executed**. Cột "Status" dưới đây là trạng thái PLANNING (mọi TC = PLANNED/NOT_RUN). Cột "Reserved evidence path" là **RESERVATION** theo BRD v2.0 §10.1 — path reserved mà không có file thật không tính là evidence. TEST-REPORT deferred pending Wave 2 DEV.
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
| **AC2.6** — Tenant isolation: entry project khác không xuất hiện qua BM25/vector/graph (tương đương SA4E-331-CrossProjectIsolation) | Jira 14349 | BRD §3.1, §2.3 UC-W2-02, §2.4 BR-W2-01, §1.4 C4, §1.5.2 | **IC-01…IC-40 (sub-design)** + IC-43/IC-44; S-1…S-13; FSD §6.1, §6.2, R-01…R-16, migration 020; §10.1 TC-01/TC-02 | TDD §5.2 (3-leg enforcement), §6.1, §4 (migration 020), §2.3 K9/K10 | TC-007, TC-008, TC-207, TC-208, TC-307, TC-308, TC-405, TC-602, TC-704, E2E-API-05 | T-AC2.6 | `documents/SA4E-461/evidence/ac2.6-tenant-isolation-3legs.test-report.txt` | PLANNED — NOT RUN |
| **AC2.7** — Mô tả tool mem_search khớp 100%; kb_graph_query có ranking; find_tools áp dụng threshold | Jira 14349 | BRD §3.1, §2.3 UC-W2-05, §2.4 BR-W2-10/11 | IC-49, IC-50, IC-51; FSD §10.1 TC-17 | TDD §5.1.4 (ranking), §5.1.8 (description + threshold) | TC-009, TC-310, E2E-API-03, E2E-API-04 | T-AC2.7 | `documents/SA4E-461/evidence/ac2.7-tool-description-sync.test-report.txt` | PLANNED — NOT RUN |
| **AC2.8** — Zero-result do thiếu project context phải trả lỗi rõ ràng, không phải chuỗi rỗng | Jira 14349 | BRD §3.1, §2.3 UC-W2-05, §2.4 BR-W2-09 | IC-52 (+ IC-46 fail-closed); FSD §10.1 TC-19, §9.1 | TDD §5.1.9 (PROJECT_CONTEXT_REQUIRED) | TC-101, TC-209, TC-309, E2E-API-02 | T-AC2.8 | `documents/SA4E-461/evidence/ac2.8-explicit-zero-result.test-report.txt` | PLANNED — NOT RUN |
| **AC2.9** — Parity dual-engine SQLite + PostgreSQL cho cả BM25 + vector leg | Jira 14349 | BRD §3.1, §2.3 UC-W2-03, §2.4 BR-W2-12 | IC-53 (+ IC-13, IC-14 isolation test); FSD §10.1 TC-01/TC-02/TC-15, §8.4 COM-1 | TDD §5.1.3 (BM25 engine dispatch), §5.1.10 (curated-helpers parity), §7.4 | TC-008, TC-105, TC-311, TC-702, TC-703 | T-AC2.9 | `documents/SA4E-461/evidence/ac2.9-dual-engine-parity.test-report.txt` | PLANNED — NOT RUN |
| **AC2.10** — Vector leg lỗi → degrade sang lexical-only KÈM LOG (không silent) | Jira 14349 | BRD §3.1, §2.4 BR-W2-08 | IC-55; FSD §6.5, §10.1 TC-16, §9.1 | TDD §5.1.12 (DegradeHandler), §7.5 | TC-104, TC-210, TC-211, TC-308, TC-605, SIT-01 | T-AC2.10 | `documents/SA4E-461/evidence/ac2.10-vector-degrade-log.log` | PLANNED — NOT RUN |
| **AC2.11** — Unit + integration test cho từng AC; đo recall trên bộ câu hỏi tiếng Việt paraphrase | Jira 14349 | BRD §3.1, §8 M2 | Test-per-AC obligation; FSD §10.1 (toàn bộ TC set), §1.6 A16, §8.3 M5 | TDD §7 toàn bộ (per-AC matrix), §7.3 (recall design) | TC-705, TC-706, SIT-02 (+ toàn bộ TC 001…804/PBT/E2E-API là hiện thân "unit+integration cho từng AC") | T-AC2.11 | `documents/SA4E-461/evidence/ac2.11-recall-paraphrase-vi.metrics.txt` | PLANNED — NOT RUN |

**AC coverage: 11/11 = 100%** — mỗi AC có ≥ 4 test case (trung bình ~6 TC/AC).

---

## 2. Business Rules Coverage — BR-W2-01…16 (nghĩa BRD v2.0 §2.4)

| BR | Rule (tóm tắt) | Source AC | Test cases | Status |
|----|----------------|-----------|------------|--------|
| BR-W2-01 | Tenant isolation trên cả 3 legs (predicate mọi leg, không chỉ vector) | AC2.6 | TC-007, TC-008, TC-307 | PLANNED |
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
| BR-W2-15 | Admin cross-project exception — design decision, **KHÔNG implement Wave 2** (mọi cross-project: 403) | Design decision (v1.x AC1.11) | TC-208, TC-314 | PLANNED |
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
| S-4 | Fail-closed missing project context (PROJECT_CONTEXT_REQUIRED / 403) | TC-207, TC-209, TC-405 |
| S-5 | Fail-closed project context mismatch | TC-208, TC-304 |
| S-6 | Fail-closed entry ngoài scope/project | TC-208, TC-304 |
| S-7 | Audit logging every read (VECTOR_READ attribution) | TC-313, TC-601, TC-010 |
| S-8 | Admin cross-project — NOT IMPLEMENTED Wave 2 (mọi cross-project 403) | TC-208, TC-314 |
| S-9 | No partial results on predicate fail | TC-208, TC-304 |
| S-10 | Error message format (không reveal internal) | TC-406, TC-208 |
| S-11 | BM25 leg project filter fail-closed | TC-307, TC-007/TC-008, TC-308 |
| S-12 | Graph leg project filter fail-closed | TC-307, TC-009, TC-007/TC-008, TC-308 |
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
| (degrade — không phải error) | vector leg lỗi → lexical-only + log | TC-104, TC-210, TC-211 |

**Error codes coverage: 10/10 + degrade path = 100%.**

---

## 8. Entry Conditions / Carry Items (không phải AC — disposition trung thực)

| Item | Disposition | Test treatment |
|------|-------------|----------------|
| **C4 / B-20** (vector read path predicate + two-project test) | **ĐÓNG qua AC2.6** — evidence thật + reviewer ký trước khi gate close | TC-007, TC-008, TC-602 (aggregate M4) — C4 closure dossier |
| **C5 / B-21** (`/api/v1/enrich` exemption) | **CARRY** → enrich backlog ticket; KHÔNG phải gate Wave 2 | Không test trong Wave 2 (STP §3.2 O6) — ghi nhận trung thực BRD §1.5.3 |
| **BR-W2-15** (admin cross-project) | Design decision — **KHÔNG implement Wave 2** (DISC-M2) | TC-314 (negative verification: không tồn tại đường dẫn admin) |
| **Web ingest** | Ngoài scope — story SA4E-478 | Không test (STP §3.2 O4) |
| **pgvector/ANN** | Ngoài scope — brute-force MVP | TC-312, TC-604 (ghi nhận giới hạn O(n)) |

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
| Error codes | 10 | 10 | **100%** |
| **Overall** | **122** | **122** | **100%** |

## RTM Notes

1. **Mọi AC (11/11) có ≥ 4 test case** — không requirement nào chưa test (ở mức planning).
2. **Trạng thái thực thi: 0/76 executed.** Toàn bộ TC = PLANNED/NOT_RUN — Wave 2 DEV chưa implement; TEST-REPORT **DEFERRED**. Không kết quả nào được simulate trong RTM/STC/STP.
3. **Evidence paths là RESERVATIONS** (BRD v2.0 §10.1): path reserved mà không có file thật không tính là evidence. Status chỉ chuyển SIGNED khi evidence hiện diện, test pass, và reviewer liên quan ký.
4. **Vocabulary isolation (DISC-M4):** mọi TC isolation dùng project context qua header `X-Project-Id` / claim `pid` → `ProjectContext`; scope = scope clauses WORKSPACE/PROJECT/SHARED. Không dùng "JWT claim project_id/scope/role" (không tồn tại).
5. **Admin cross-project (DISC-M2):** không có test nào giả định admin exception hoạt động — TC-314 verify NGƯỢC (đường dẫn không tồn tại; mọi cross-project 403).
6. **Recall threshold (A16):** chưa chốt — đề xuất tham khảo STP §10.3 (recall@10 ≥ 0.80); SM/QA chốt trước execution (SIT-02). RTM không claim ngưỡng đã thống nhất.
7. **BR-W2 numbering duality:** RTM dùng nghĩa BRD v2.0 §2.4 (có thẩm quyền). FSD §7.1 giữ nghĩa v1.x làm lịch sử sub-design — mapping BRD v2.0 §11.3(d).
8. **Cross-references:** STP.md (§2 strategy, §10.3 recall proposal) · STC.md (76 TC details) · BRD v2.0 §10.1 (reserved IDs) · FSD v2.0 §A.2 (AC→ICT mapping) · TDD v2.0 §9 (design traceability).

---

**End of RTM.**
