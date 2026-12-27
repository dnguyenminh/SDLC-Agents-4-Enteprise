# Requirements Traceability Matrix (RTM)
## SDLC-Agents-4-Enterprise — SA4E-468: [P0] KB Enrichment Backlog Drain + Corpus Visibility Audit

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-468 |
| Title | [P0] KB Enrichment Backlog Drain + Corpus Visibility Audit (WORKER_FINDING 83%) |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related STP | STP-v1.0-SA4E-468.docx |
| Related STC | STC-v1.0-SA4E-468.docx |

---

## 1. Jira Acceptance Criteria → Test Cases

| AC ID | Description (Verbatim from Jira) | Source | Test Cases | Status |
|-------|----------------------------------|--------|------------|--------|
| **AC-B.1** | "Có báo cáo phân loại lỗi của 15.372 failed CODE_ENRICHMENT trước khi xử lý: nhóm lỗi, số lượng, ví dụ đại diện." | Jira, BRD §4.1 | UT-01..05, PBT-07, IT-01, IT-22, E2E-API-13 | ✅ Covered |
| **AC-B.2** | "failed CODE_ENRICHMENT về 0 sau khi sửa root cause; _không_ xử lý bằng cách xóa dòng failed để làm xanh số liệu." | Jira, BRD §4.1 | UT-16..22, PBT-01..03, IT-02, E2E-API-12 | ⚠️ Mechanism only |
| **AC-B.3** | "pending task về 0 hoặc dưới ngưỡng thống nhất với SM, kèm log drain." | Jira, BRD §4.1 | IT-11..15, E2E-API-06..09, SIT-02 | ✅ (Threshold Designed) |
| **AC-B.4** | "Drain idempotent: chạy lại không tạo task trùng, không sinh enrichment trùng lặp." | Jira, BRD §4.1 | UT-23, UT-24, IT-05, IT-06, IT-07, IT-08, E2E-API-10, E2E-API-11, SIT-03 | ✅ Covered |
| **AC-B.5** | "Task lỗi đi vào dead-letter có lý do + số lần retry, và có metric đếm theo nhóm lỗi." | Jira, BRD §4.1 | UT-06, UT-07, UT-27, UT-47, IT-03, IT-04, IT-09, IT-10, SIT-02 | ✅ Covered |
| **AC-B.6** | "Audit corpus visibility: báo cáo tỷ lệ entry searchable theo type; test chứng minh yêu cầu type filter trả đúng WORKER_FINDING và không lẫn session khác." | Jira, BRD §4.1 | IT-16..20, IT-21, E2E-API-01..04, SIT-09 | ✅ Covered |
| **AC-B.7** | "Metric CLI hoặc endpoint chạy được trên DB thật, trả pending / failed theo task_type và entries theo type." | Jira, BRD §4.1 | UT-33..35, IT-21, IT-22, E2E-API-05, E2E-API-13, E2E-API-14 | ✅ CLI only |
| **AC-B.8** | "Có test cho dedupe, backoff / dead-letter và visibility filter." | Jira, BRD §4.1 | All test cases in STC | ✅ Covered |
| **AC-B.9** | "Bằng chứng: log drain + ảnh chụp metric trước / sau, lưu tại documents/KB-RAG-PIPELINE/evidence/phase-0-backlog/" | Jira, BRD §4.1 | SIT-02, SIT-11 | ⚠️ Path deviation |
| **AC-B.10** | "Có tùy chọn tường minh để bật WORKER_FINDING trong mem_search (ví dụ cờ include_worker_findings); mặc định giữ nguyên hành vi hiện tại; client cũ không truyền cờ → kết quả không đổi (tương thích ngược)." | Jira, BRD §4.1 | UT-09..15, IT-16, IT-17, E2E-API-01, E2E-API-02 | ✅ Covered |
| **AC-B.11** | "Khi bật cờ: trả đúng WORKER_FINDING và _không_ rò rỉ entry của session khác (giữ session isolation hiện có); có test chứng minh bằng dữ liệu nhiều session." | Jira, BRD §4.1 | UT-12, UT-14, UT-15, IT-18, IT-19, IT-20, E2E-API-03, E2E-API-04, SIT-05 | ✅ Covered |
| **AC-B.12** | "Có số đo impact trước / sau khi bật cờ (recall, noise ratio, latency p95) trên tập truy vấn thật; báo cáo kèm khuyến nghị có/không nên bật mặc định — lưu tại documents/KB-RAG-PIPELINE/evidence/phase-0-backlog/" | Jira, BRD §4.1 | — | ❌ Deferred |

---

## 2. TDD Extension Acceptance Criteria → Test Cases

| AC ID | Description (TDD v1.1+ §7.4.5) | Source | Test Cases | Status |
|-------|--------------------------------|--------|------------|--------|
| **AC-B.13** | The dedupe is real, not just indexed — live duplicates resolved, live rows carry a hash, and the partial unique index actually blocks a duplicate. Sub-criteria: B.13.1 `duplicateLiveTasks = 0`; B.13.2 scope residual 0 (or explained); B.13.3 deliberate duplicate INSERT fails with real 23505; B.13.4 evidence is real UAT data; B.13.5 row count invariant | TDD §7.4.5, BRD §4.2 | UT-45, UT-46, PBT-06, PBT-08, IT-05..08, E2E-API-10, E2E-API-11, SIT-03 | ✅ Covered |

---

## 3. Functional Requirements → Test Cases

| FR ID | Title | FSD Section | Test Cases | Coverage |
|-------|-------|-------------|------------|----------|
| **FR-468-01** | Error Classification Report | §3.1 | UT-01..05, PBT-07, IT-01, IT-22, E2E-API-13 | ✅ |
| **FR-468-02** | Context Overflow Root-Cause Fix | §3.2 | UT-16..22, PBT-01..03, IT-02, E2E-API-12 | ✅ |
| **FR-468-03** | Dead-Letter Semantics | §3.3 | UT-27, UT-28, UT-46, IT-03, IT-04, SIT-02, SIT-03 | ✅ |
| **FR-468-04** | Real Dedupe | §3.4 | UT-23, UT-24, UT-25, UT-45, PBT-06, PBT-08, IT-05..08, E2E-API-10, E2E-API-11, SIT-03 | ✅ |
| **FR-468-05** | Exponential Backoff + Metrics | §3.5 | UT-06, UT-07, UT-26, UT-47, PBT-04, PBT-05, IT-09, IT-10, SIT-02 | ✅ |
| **FR-468-06** | Bounded Drain Runner | §3.6 | UT-29..32, UT-36..39, UT-43, UT-44, IT-11..15, IT-25..28, E2E-API-06..09, E2E-API-15..18, SIT-02, SIT-06, SIT-07 | ✅ |
| **FR-468-07** | Corpus Visibility Flag | §3.7 | UT-09..15, UT-48, UT-49, PBT-07, IT-16..20, E2E-API-01..04, SIT-05, SIT-09 | ✅ |
| **FR-468-08** | Metrics CLI | §3.8 | UT-33, UT-34, UT-35, UT-50, IT-21, IT-22, E2E-API-05, E2E-API-13, E2E-API-14 | ✅ |

---

## 4. Business Rules → Test Cases

| BR ID | Rule | FSD Section | Test Cases | Coverage |
|-------|------|-------------|------------|----------|
| **BR-468-01** | Never destroy evidence — no DELETE against pending_tasks | §3.4.3 | UT-27, UT-28, UT-46, IT-03, IT-04, IT-08, SIT-02, SIT-03 | ✅ |
| **BR-468-02** | Classify before you act | §3.1.3 | UT-01..05, IT-01, IT-22, E2E-API-13 | ✅ |
| **BR-468-03** | Fix root cause, not symptom | §3.2.3 | UT-16..22, PBT-01..03, IT-02 | ✅ |
| **BR-468-04** | Backward compatible by default | §3.7.3 | UT-13, IT-16, E2E-API-01 | ✅ |
| **BR-468-05** | Fail closed on isolation | §3.7.3 | UT-12, UT-14, UT-15, UT-19, UT-20, IT-18..20, E2E-API-03, E2E-API-04, SIT-05 | ✅ |
| **BR-468-06** | Bounded everything | §3.6.3 | UT-29..32, UT-36..39, IT-11..15, IT-17, E2E-API-17, E2E-API-18, SIT-02 | ✅ |
| **BR-468-07** | Measure, then set threshold | §3.7.3 | UT-50, IT-21, SIT-09 | ✅ |
| **BR-468-08** | Safe-by-default CLI | §3.6.3 | UT-36..39, IT-25..27, E2E-API-07, E2E-API-08, SIT-06, SIT-07 | ✅ |
| **BR-468-09** | UAT-first | §3.6.3 | SIT-01..04, SIT-07 | ✅ |
| **BR-468-10** | Queue ownership discipline | §3.6.3 | UT-43, UT-44, IT-15, IT-28 | ✅ |

---

## 5. Use Cases → Test Cases

| UC ID | Title | FSD Section | Test Cases | Coverage |
|-------|-------|-------------|------------|----------|
| **UC-468-01** | Error Classification Report | §3.1.2 | UT-01..05, PBT-07, IT-01, IT-22, E2E-API-13 | ✅ |
| **UC-468-02** | Context Overflow Root-Cause Fix | §3.2.2 | UT-16..22, PBT-01..03, IT-02, E2E-API-12 | ✅ |
| **UC-468-03** | Dead-Letter Semantics | §3.3.2 | UT-27, UT-28, UT-46, IT-03, IT-04, SIT-02, SIT-03 | ✅ |
| **UC-468-04** | Real Dedupe | §3.4.2 | UT-23, UT-24, UT-25, UT-45, PBT-06, PBT-08, IT-05..08, E2E-API-10, E2E-API-11, SIT-03 | ✅ |
| **UC-468-05** | Exponential Backoff + Metrics | §3.5.2 | UT-06, UT-07, UT-26, UT-47, PBT-04, PBT-05, IT-09, IT-10, SIT-02 | ✅ |
| **UC-468-06** | Bounded Drain Runner | §3.6.2 | UT-29..32, UT-36..39, UT-43, UT-44, IT-11..15, IT-25..28, E2E-API-06..09, E2E-API-15..18, SIT-02, SIT-06, SIT-07 | ✅ |
| **UC-468-07** | Corpus Visibility Flag | §3.7.2 | UT-09..15, UT-48, UT-49, PBT-07, IT-16..20, E2E-API-01..04, SIT-05, SIT-09 | ✅ |
| **UC-468-08** | Metrics CLI | §3.8.2 | UT-33, UT-34, UT-35, UT-50, IT-21, IT-22, E2E-API-05, E2E-API-13, E2E-API-14 | ✅ |

---

## 6. User Stories → Test Cases

| US ID | Story | Priority | Test Cases | Coverage |
|-------|-------|----------|------------|----------|
| **US-468-1** | As a platform operator, I want every failed enrichment task classified and observable | MUST HAVE | UT-01..05, IT-01, IT-22, E2E-API-13 | ✅ |
| **US-468-2** | As a KB consumer, I want an explicit opt-in to reach the WORKER_FINDING corpus | SHOULD HAVE | UT-09..15, IT-16..20, E2E-API-01..04, SIT-05, SIT-09 | ✅ |
| **US-468-3** | As a platform operator, I want duplicate protection applied to real data | MUST HAVE | UT-23..25, IT-05..08, E2E-API-10, E2E-API-11, SIT-03 | ✅ |
| **US-468-4** | As a platform operator, I want a metrics surface reporting pending/failed by task_type | MUST HAVE | UT-33..35, IT-21, IT-22, E2E-API-05, E2E-API-13, E2E-API-14 | ✅ |
| **US-468-5** | As an operator, I want a safe, bounded, replayable drain procedure | MUST HAVE | UT-29..32, IT-11..15, E2E-API-06..09, SIT-02, SIT-06, SIT-07 | ✅ |

---

## 7. Error Codes / Exception Flows → Test Cases

| Error Code | Description | FSD Reference | Test Cases | Coverage |
|------------|-------------|---------------|------------|----------|
| `context_overflow` | OpenAI 400: prompt exceeds context window | §3.2.2 EF-1, §3.5.6 | UT-01, UT-16..22, IT-02, E2E-API-15, E2E-API-16 | ✅ |
| `symbol_not_found` | Symbol no longer exists in codebase | §3.1.2 EF-1 | UT-02 | ✅ |
| `network` | Transient network failure (ECONNREFUSED, etc.) | §3.1.2, §3.5.6 | UT-03, IT-10 | ✅ |
| `provider_5xx` | LLM provider 5xx error | §3.1.2 | UT-03 | ✅ |
| `timeout` | Request timeout | §3.1.2 | UT-03 | ✅ |
| `invalid_utf8` | Invalid UTF-8 in source | §3.1.2 | UT-04 | ✅ |
| `unclassified` | Catch-all for unknown errors | §3.1.2 EF-2 | UT-05 | ✅ |
| `DEAD_LETTER_COLUMN_MISSING` | Migration 003 not applied | §3.3.6, TDD §7.3 | UT-28, IT-04 | ✅ |
| `KB_BACKLOG_FIX_NOT_DEPLOYED` | Old estimator version detected | TDD §5.4 | — | ⚠️ CLI check |
| `KB_BACKLOG_MODE_CONFLICT` | Read-only command receives APPLY | §3.6.6 | UT-37, IT-27 | ✅ |
| `KB_BACKLOG_PROD_REFUSED` | Prod target without 3 conditions | §3.6.6 | UT-38, IT-26, E2E-API-08, SIT-07 | ✅ |
| `DUPLICATE_TASK` | Race condition on dedupe key (23505) | §3.4.6, TDD §7.4 | UT-24, IT-06, E2E-API-11 | ✅ |
| `INVALID_WORKER_FINDINGS_REQUEST` | Flag on without valid prefix | §3.7.6 | UT-12, UT-19, UT-20, IT-19, IT-20, E2E-API-03 | ✅ |

---

## 8. Non-Functional Requirements → Test Cases

| NFR ID | Requirement | TDD Section | Test Cases | Coverage |
|--------|-------------|-------------|------------|----------|
| **NFR-1** | `mem_search` p95 < 100ms (no flag) | §8.3 | SIT-10 | ✅ |
| **NFR-2** | `mem_search` p95 increase < 50ms (with flag) | §8.3 | SIT-10 | ✅ |
| **NFR-3** | Task claim p95 < 20ms | §8.3 | SIT-10 | ✅ |
| **NFR-4** | Drain batch (100 tasks) PLAN < 30s, APPLY < 60s | §8.3 | SIT-10 | ✅ |
| **NFR-5** | Metrics CLI < 5s on UAT | §8.3 | SIT-10 | ✅ |
| **NFR-6** | Backoff computation < 1ms | §8.3 | UT-06, PBT-04 | ✅ |
| **NFR-7** | Dual-engine DDL idempotent (PG + SQLite) | §1.5, §4.3 | IT-23, IT-24 | ✅ |
| **NFR-8** | Session isolation preserved | §2.1, R9 constraint 2 | IT-18, E2E-API-04, SIT-05 | ✅ |
| **NFR-9** | Prod guard: 3 conditions for APPLY | C-10, BR-468-08 | UT-36..39, IT-25..27, E2E-API-07, E2E-API-08, SIT-06, SIT-07 | ✅ |

---

## 9. Coverage Summary

| Category | Total Items | Covered | Coverage % | Notes |
|----------|-------------|---------|------------|-------|
| Jira Acceptance Criteria (AC-B.1 to 12) | 12 | 10 | 83.3% | AC-B.2 mechanism only, AC-B.9 path deviation, AC-B.12 deferred |
| TDD Extension (AC-B.13) | 1 | 1 | 100% | |
| Functional Requirements (FR-468-01 to 08) | 8 | 8 | 100% | |
| Business Rules (BR-468-01 to 10) | 10 | 10 | 100% | |
| Use Cases (UC-468-01 to 08) | 8 | 8 | 100% | |
| User Stories (US-468-1 to 5) | 5 | 5 | 100% | |
| Error Codes | 14 | 13 | 92.9% | `KB_BACKLOG_FIX_NOT_DEPLOYED` CLI-only |
| Non-Functional Requirements | 9 | 9 | 100% | |
| **Overall** | **67** | **64** | **95.5%** | |

---

## 10. Test Case Count by Level

| Test Level | Count | Automated | Manual |
|------------|-------|-----------|--------|
| PBT (Property-Based) | 8 | 8 | 0 |
| UT (Unit Tests) | 52 | 52 | 0 |
| IT (Integration Tests) | 28 | 28 | 0 |
| E2E-API | 18 | 18 | 0 |
| E2E-UI | 0 | 0 | 0 |
| SIT (Manual) | 12 | 0 | 12 |
| **Total** | **118** | **106 (89.8%)** | **12 (10.2%)** |

---

## 11. Open Items & Deviations

| Item | Description | Impact | Resolution |
|------|-------------|--------|------------|
| AC-B.2 | Signed at mechanism level only — worker UAT not run | Cannot claim "14,886 entries re-enriched" | Documented in BRD §4.4, TDD sign-off conditions |
| AC-B.9 | Evidence path deviation (D-2) — `evidence/phase-0-backlog/` not created | Evidence at `documents/KB-RAG-PIPELINE/evidence/` instead | Documented in BRD §7.1, RUN-LOG |
| AC-B.12 | Impact measurement deferred — no recall/noise/p95 numbers | Default-on of flag stays closed | R9 constraint 3; requires worker UAT + live MCP |
| O-1 / C2 | Migration 009 applied via boot path to prod | Governance finding (SEC-467-01 MAJOR) | Corrective action C2 = Wave 1 entry condition |

---

*End of RTM — SA4E-468 v1.0 (2026-12-22)*

## Addendum 2026-12-24 — ma trận truy vết AC → test → kết quả (SA4E-459 Wave D, HEAD `d4ea1cef`)
| AC | Verdict | Code | Test | Ghi chú |
|---|---|---|---|---|
| B.1 Phân loại 15.372 failed trước khi xử lý | PASS | `M/task-queue/backlog-drain.ts` (plan) | drain tests; `evidence/phase-0-backlog/drain-plan-uat-read-only.log` | |
| B.2 failed CODE_ENRICHMENT về 0 không xóa dòng | PARTIAL (giải thích) | requeue/dead-letter | drain/requeue tests | Blocker: ghi dữ liệu UAT/production — U-C3, P-8..P-10 |
| B.3 pending dưới ngưỡng + log drain | PARTIAL (giải thích) | `backlog-metrics-thresholds.ts` | drain tests | Blocker như B.2; ngưỡng Q-1 chờ SM duyệt |
| B.4 Drain idempotent, không trùng | PASS | `PendingTaskRepositoryClaims.ts`, index `idx_pending_tasks_dedupe` | `009-…dedupe.test.ts`, `PendingTaskRepository.dedupe.test.ts` (create() hai lần, `5fe2a9c2`), `backlog-drain.test.ts` | |
| B.5 Dead-letter + metric | PASS | `dead-letter.ts` | `dead-letter*.test.ts`, `DialectHelper.pg.it` D34 (PG) | |
| B.6 Tỷ lệ searchable theo type | PASS | `M/task-queue/corpus-metrics.ts` | `corpus-metrics.test.ts`; UAT `metrics-uat-read-only.json` (searchableRatio 0,1577) | |
| B.7 Metric CLI trên DB thật | PASS | `scripts/kb-backlog/backlog-metrics.mjs` | UAT read-only run (`metrics-uat-read-only.json`, có `entriesByType`) | |
| B.8 Test dedupe/backoff/visibility | PASS | | 268 test của 468 | |
| B.9 Log drain + metric trước/sau | PARTIAL (giải thích) | | "Trước" có trên UAT | Blocker: "sau" cần một lần APPLY trên UAT — U-C3 |
| B.10 / B.11 Cờ `include_worker_findings` | PASS | `search-filters.ts`, `search-filter-sql.ts` | `IncludeWorkerFindings.{unit,it}`, `WorkerFindingFilters.it` | |
| B.12 Đo impact trước/sau cờ | PARTIAL (giải thích) | | | Blocker: cần bộ câu hỏi có nhãn (worker finding nào là đúng) do PO cung cấp — P-11. Không phải lỗi code |
| B.13 (TDD) Dedupe thật trên DB | PARTIAL (giải thích) | index 009 | probe tests SQLite thật | UAT đang có `duplicateLiveTasks = 1` vì migration 009 chưa áp; áp 009 là thao tác ghi dữ liệu — P-10 |

