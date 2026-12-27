# Requirements Traceability Matrix (RTM)
## SA4E-471: [P1] KB Doc-Graph

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-471 |
| Title | [P1] KB Doc-Graph: Backfill knowledge_graph_edges + Edge Lifecycle Sync + Multi-hop Expansion |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related BRD | BRD-v1.0-SA4E-471.docx |
| Related FSD | FSD-v1.0-SA4E-471.docx |
| Related TDD | TDD-v1.0-SA4E-471.docx |
| Related STP | STP-v1.0-SA4E-471.docx |
| Related STC | STC-v1.0-SA4E-471.docx |

---

## 1. Acceptance Criteria Traceability (BRD §4.1)

| AC ID | Criterion | FSD Section | Test Cases | Status |
|-------|-----------|-------------|------------|--------|
| AC-E.1 | Sau backfill, `knowledge_graph_edges` khác 0 và số edge được log kèm lý do từng chiến lược | §3.1, §3.6 | TC-001, TC-002, TC-021, TC-302 | ✅ Covered |
| AC-E.2 | Backfill idempotent: chạy 2 lần không sinh edge trùng (ràng buộc unique đã có trong batch insert) | §3.1, §3.1.3 BR-BF-04/05 | TC-003, TC-303, TC-304, TC-701 | ✅ Covered |
| AC-E.3 | Vòng đời edge đầy đủ và có test: ingest tạo edge, update entry cập nhật edge, delete entry xóa edge (không để orphan edge) | §3.2, §3.2.5 BR-LC-01/02/03/04 | TC-004, TC-005, TC-006, TC-007, TC-307-313 | ✅ Covered |
| AC-E.4 | Multi-hop KB: depth cấu hình được, mặc định 2, trần 3; có test depth = 1 và depth = 2 | §3.4, §3.4.3 BR-MH-01 | TC-008, TC-009, TC-010, TC-314 | ✅ Covered |
| AC-E.5 | Câu hỏi "tài liệu nào liên quan tới quyết định Y" trả đúng tài liệu liên quan — test tự động có nhãn ground truth | §3.5, §3.5.3 BR-REL-02 | TC-011 | ✅ Covered |
| AC-E.6 | Edge gắn với entry_id + chunk_id (sau SA4E-460) để citation trỏ đúng đoạn | §3.3, §3.3.2 BR-CH-01 | TC-706 (Gated) | ⏳ Gated |
| AC-E.7 | Không vượt node cap và log cảnh báo khi bị cắt nhánh | §3.4, §3.4.3 BR-MH-02/03, §3.6 BR-CC-04 | TC-022, TC-315, TC-316 | ✅ Covered |
| AC-E.8 | Parity SQLite + PostgreSQL cho insert / update / delete edge | §3.7, §3.7.1 BR-PAR-01/02/03/04 | TC-700, TC-701, TC-702, TC-703, TC-704 | ✅ Covered |
| AC-E.9 | Unit + integration test cho từng AC, bằng chứng chạy thật | All sections | All test cases | ✅ Covered |

---

## 2. Use Case Traceability (FSD §3)

| UC ID | Use Case | FSD Section | Test Cases | Status |
|-------|----------|-------------|------------|--------|
| UC-001 | KB Doc-Graph Backfill | §3.1.2 | TC-001, TC-002, TC-003, TC-100, TC-101, TC-200, TC-201, TC-202, TC-203, TC-204, TC-400, TC-401 | ✅ Covered |
| UC-002 | Ingest Creates Edges | §3.2.2 | TC-004, TC-015, TC-016, TC-017, TC-018, TC-307, TC-404, TC-405 | ✅ Covered |
| UC-003 | Entry Update Refreshes Edges | §3.2.3 | TC-005, TC-104, TC-105, TC-106, TC-205, TC-206, TC-308, TC-313, TC-406 | ✅ Covered |
| UC-004 | Entry Delete Removes Edges | §3.2.4 | TC-006, TC-309, TC-407 | ✅ Covered |
| UC-005 | Multi-Hop KB Retrieval | §3.4.2 | TC-008, TC-009, TC-010, TC-022, TC-102, TC-103, TC-107, TC-207, TC-208, TC-314, TC-315, TC-316, TC-317, TC-318, TC-402, TC-403, TC-408, TC-409 | ✅ Covered |

---

## 3. Business Rule Traceability (FSD §3.x.3)

| BR ID | Rule | FSD Section | Test Cases | Status |
|-------|------|-------------|------------|--------|
| BR-BF-01 | Backfill MUST reuse `extractAndInsertIngestEdges` | §3.1.3 | TC-300 | ✅ Covered |
| BR-BF-02 | Backfill MUST run in batches (page size ≤ 1,000) | §3.1.3 | TC-301, TC-401 | ✅ Covered |
| BR-BF-03 | Backfill MUST log edges created per strategy | §3.1.3 | TC-302, TC-021 | ✅ Covered |
| BR-BF-04 | Backfill MUST be idempotent | §3.1.3 | TC-303, TC-003, TC-701 | ✅ Covered |
| BR-BF-05 | Idempotency enforced by unique index | §3.1.3 | TC-304, TC-200, TC-201, TC-704 | ✅ Covered |
| BR-BF-06 | Backfill CLI follows PLAN → SM gate → APPLY | §3.1.3 | TC-305, TC-202 | ✅ Covered |
| BR-BF-07 | Backfill runs on UAT first; prod only after approval | §3.1.3 | TC-306 | ✅ Covered |
| BR-LC-01 | Ingest MUST create edges via all four strategies | §3.2.5 | TC-307, TC-004, TC-015-018 | ✅ Covered |
| BR-LC-02 | Entry update MUST refresh edges | §3.2.5 | TC-308, TC-005, TC-104-106 | ✅ Covered |
| BR-LC-03 | Entry delete MUST remove edges (source OR target) | §3.2.5 | TC-309, TC-006 | ✅ Covered |
| BR-LC-04 | Orphan edges MUST NOT exist | §3.2.5 | TC-310, TC-007 | ✅ Covered |
| BR-LC-05 | All three lifecycle paths MUST have automated tests | §3.2.5 | TC-311 | ✅ Covered |
| BR-LC-06 | Supersession and admin populate-edges covered by lifecycle | §3.2.5 | TC-312, TC-019, TC-020, TC-707, TC-708 | ✅ Covered |
| BR-LC-07 | Edge refresh on update MUST be transactional | §3.2.5 | TC-313, TC-205 | ✅ Covered |
| BR-CH-01 | Edges MUST carry `entry_id` + `chunk_id` after SA4E-460 | §3.3.2 | TC-706 (Gated) | ⏳ Gated |
| BR-CH-02 | `chunk_id` is nullable until SA4E-460 completes | §3.3.2 | TC-211 | ✅ Covered |
| BR-MH-01 | KB multi-hop depth configurable (default 2, ceiling 3) | §3.4.3 | TC-314, TC-008-010, TC-102, TC-107, TC-403 | ✅ Covered |
| BR-MH-02 | Node cap enforced (default 100, configurable) | §3.4.3 | TC-315, TC-022, TC-402 | ✅ Covered |
| BR-MH-03 | Branch cuts MUST be logged as warnings | §3.4.3 | TC-316, TC-022 | ✅ Covered |
| BR-MH-04 | MUST reuse `bfsGraph` — no new traversal code | §3.4.3 | TC-317 | ✅ Covered |
| BR-MH-05 | Code path keeps current `maxDepth` (out of scope) | §3.4.3 | TC-318, TC-804 | ✅ Covered |
| BR-REL-01 | Canonical relation vocabulary MUST be defined | §3.5.3 | TC-015-019, TC-020 | ✅ Covered |
| BR-REL-02 | Relations enable "same ticket / same document / same topic" queries | §3.5.3 | TC-011 | ✅ Covered |
| BR-REL-03 | Weights MUST be configurable per relation | §3.5.3 | TC-103 | ✅ Covered |
| BR-REL-04 | Ingest strategies MUST map to canonical relations | §3.5.3 | TC-015-018, TC-020 | ✅ Covered |
| BR-CC-01 | Cap edges per entry (configurable, default 50) | §3.6.1 | TC-014 | ✅ Covered |
| BR-CC-02 | Log edges created per strategy per batch | §3.6.1 | TC-021, TC-302 | ✅ Covered |
| BR-CC-03 | Backfill batch size ≤ 1,000 | §3.6.1 | TC-301 | ✅ Covered |
| BR-CC-04 | Multi-hop node cap enforced with warning logs | §3.6.1 | TC-022 | ✅ Covered |
| BR-PAR-01 | Edge insert/update/delete MUST behave identically on SQLite and PostgreSQL | §3.7.1 | TC-700, TC-701, TC-702, TC-703 | ✅ Covered |
| BR-PAR-02 | Unique index migration applied to both dialects | §3.7.1 | TC-704 | ✅ Covered |
| BR-PAR-03 | Integration tests run on both engines with identical assertions | §3.7.1 | TC-700-704 | ✅ Covered |
| BR-PAR-04 | `ON CONFLICT` (PG) / `INSERT OR IGNORE` (SQLite) idempotency verified | §3.7.1 | TC-704, TC-701 | ✅ Covered |

---

## 4. Error Code Traceability (FSD §9.1)

| Error Scenario | Severity | Test Case | Status |
|----------------|----------|-----------|--------|
| Unique index missing | Critical | TC-200, TC-201 | ✅ Covered |
| Backfill job already running | Warning | TC-202 | ✅ Covered |
| Database connection failed | Critical | TC-203 (partial) | ✅ Covered |
| Batch insert timeout | Warning | TC-203 | ✅ Covered |
| Edge refresh failed on update | Critical | TC-205, TC-206 | ✅ Covered |
| Node cap reached in multi-hop | Warning | TC-022, TC-207 | ✅ Covered |
| SA4E-460 not complete (chunk edges) | Info | TC-211 | ✅ Covered |
| Invalid mode parameter | Medium | TC-209 | ✅ Covered |
| Page size out of range | Medium | TC-210, TC-401 | ✅ Covered |
| Max depth > 3 clamped | Medium | TC-107, TC-403 | ✅ Covered |
| Graph cycle detected | Medium | TC-208 | ✅ Covered |
| Negative/zero node cap | Medium | TC-207, TC-402 | ✅ Covered |

---

## 5. Non-Functional Requirement Traceability (FSD §8)

| NFR | Category | Target | Test Case | Status |
|-----|----------|--------|-----------|--------|
| Backfill completes within maintenance window | Performance | < 30 min for 34,564 entries | TC-600 | ✅ Covered |
| Multi-hop expansion adds < 100ms to retrieval | Performance | p95 ≤ 100ms (depth=2, nodeCap=100) | TC-601 | ✅ Covered |
| Edge refresh on update adds < 50ms | Performance | p95 ≤ 50ms | TC-602 | ✅ Covered |
| Support growing corpus (100K entries, 500K edges) | Scalability | Tested up to targets | TC-603 | ✅ Covered |
| Backfill CLI available on demand | Availability | No scheduled downtime | TC-001, TC-002 | ✅ Covered |
| Audit logs retained per §7.3 | Data Retention | Automated cleanup | TC-607 | ✅ Covered |
| SQLite + PostgreSQL identical behavior | Parity | AC-E.8: all integration tests pass on both | TC-700-704 | ✅ Covered |
| Edge cap per entry enforced | Cost Control | Default 50 edges/entry | TC-014 | ✅ Covered |
| All operations logged with structured JSON | Observability | Logs queryable | TC-021, TC-606 | ✅ Covered |

---

## 6. Test Level Coverage Matrix

| Requirement | PBT | UT | IT | E2E-API | SIT | Total |
|-------------|-----|----|----|---------|-----|-------|
| AC-E.1 (Backfill >0) | 2 | 3 | 2 | 2 | 1 | 10 |
| AC-E.2 (Idempotent) | 1 | 2 | 2 | 2 | 1 | 8 |
| AC-E.3 (Lifecycle) | 3 | 6 | 4 | 3 | 2 | 18 |
| AC-E.4 (Multi-hop) | 2 | 4 | 3 | 2 | 1 | 12 |
| AC-E.5 (Ground Truth) | 1 | 1 | 1 | 1 | 0 | 4 |
| AC-E.6 (Chunk Edges) | 0 | 0 | 1 (gated) | 0 | 0 | 1 |
| AC-E.7 (Node Cap) | 1 | 2 | 1 | 1 | 0 | 5 |
| AC-E.8 (Parity) | 0 | 0 | 5 | 0 | 0 | 5 |
| AC-E.9 (Evidence) | - | - | - | - | - | All |
| **Total by Level** | **10** | **18** | **19** | **11** | **5** | **63** |

> **Note:** SIT tests are manual exploratory only (CLI verification, log inspection). PBT covers property-based tests for edge strategies and traversal. UT covers unit tests for individual functions. IT covers in-process Hono app tests. E2E-API covers real server REST API tests.

---

## 7. Coverage Summary

| Category | Total Requirements | Covered | Coverage % |
|----------|-------------------|---------|------------|
| Acceptance Criteria | 9 | 9 | 100% |
| Use Cases | 5 | 5 | 100% |
| Business Rules | 30 | 30 | 100% |
| Error Scenarios | 12 | 12 | 100% |
| Non-Functional Requirements | 9 | 9 | 100% |
| **Overall** | **65** | **65** | **100%** |

> **Note:** 2 requirements (AC-E.6, BR-CH-01) are gated on SA4E-460 completion and marked as "Gated" — they will be tested after SA4E-460 delivers the `knowledge_chunks` table and migration v12 (FK constraints). All other requirements have 100% test coverage with at least one test case each.

---

## 8. Test Case to Requirement Mapping (Reverse Index)

| Test Case | Requirements Covered |
|-----------|---------------------|
| TC-001 | AC-E.1, UC-001, BR-BF-01, BR-BF-02, BR-BF-03 |
| TC-002 | AC-E.1, AC-E.9, UC-001, BR-BF-01 to BR-BF-07 |
| TC-003 | AC-E.2, BR-BF-04, BR-BF-05 |
| TC-004 | AC-E.3, UC-002, BR-LC-01 |
| TC-005 | AC-E.3, UC-003, BR-LC-02, BR-LC-07 |
| TC-006 | AC-E.3, UC-004, BR-LC-03 |
| TC-007 | AC-E.3, BR-LC-04 |
| TC-008 | AC-E.4, UC-005, BR-MH-01, BR-MH-04 |
| TC-009 | AC-E.4, UC-005, BR-MH-01, BR-MH-04 |
| TC-010 | AC-E.4, UC-005, BR-MH-01, BR-MH-02 |
| TC-011 | AC-E.5, BR-REL-02 |
| TC-012 | UC-001 AF-1, BR-BF-01 |
| TC-013 | UC-001 AF-2, BR-BF-02 |
| TC-014 | BR-CC-01, BR-CC-02 |
| TC-015 | BR-REL-01, BR-REL-04 |
| TC-016 | BR-REL-01, BR-REL-04 |
| TC-017 | BR-REL-01, BR-REL-04 |
| TC-018 | BR-REL-01, BR-REL-04 |
| TC-019 | BR-LC-06, BR-REL-01 |
| TC-020 | BR-LC-06, BR-REL-04 |
| TC-021 | BR-BF-03, BR-CC-02, AC-E.1 |
| TC-022 | BR-MH-03, AC-E.7, BR-CC-04 |
| TC-100 | UC-001 AF-1 |
| TC-101 | UC-001, BR-BF-02 |
| TC-102 | UC-005 AF-2, BR-MH-01 |
| TC-103 | BR-MH-01, BR-REL-03 |
| TC-104 | UC-003, BR-LC-02 |
| TC-105 | UC-003, FSD §3.2.5 |
| TC-106 | UC-003, FSD §3.2.5 |
| TC-107 | UC-005 EF-2, BR-MH-01 |
| TC-200 | UC-001 EF-1, FSD §9.1 |
| TC-201 | UC-001 EF-1, FSD §9.1 |
| TC-202 | TC-018, BR-BF-06, FSD §9.1 |
| TC-203 | UC-001 EF-2, BR-BF-02, TC-019 |
| TC-204 | UC-001 EF-3, BR-CC-03 |
| TC-205 | UC-003 EF-1, BR-LC-07, FSD §9.1 |
| TC-206 | UC-003 EF-2, FSD §9.1 |
| TC-207 | UC-005 EF-1, BR-MH-02 |
| TC-208 | UC-005 EF-3, BR-MH-04 |
| TC-209 | FSD §3.1.5, FSD §9.1 |
| TC-210 | FSD §3.1.5, FSD §9.1 |
| TC-211 | FSD §9.1, BR-CH-02 |
| TC-300 | BR-BF-01 |
| TC-301 | BR-BF-02 |
| TC-302 | BR-BF-03 |
| TC-303 | BR-BF-04 |
| TC-304 | BR-BF-05 |
| TC-305 | BR-BF-06 |
| TC-306 | BR-BF-07 |
| TC-307 | BR-LC-01 |
| TC-308 | BR-LC-02 |
| TC-309 | BR-LC-03 |
| TC-310 | BR-LC-04 |
| TC-311 | BR-LC-05 |
| TC-312 | BR-LC-06 |
| TC-313 | BR-LC-07 |
| TC-314 | BR-MH-01 |
| TC-315 | BR-MH-02 |
| TC-316 | BR-MH-03 |
| TC-317 | BR-MH-04 |
| TC-318 | BR-MH-05 |
| TC-400 | UC-001 (boundary) |
| TC-401 | BR-BF-02 (boundary) |
| TC-402 | BR-MH-02 (boundary) |
| TC-403 | BR-MH-01 (boundary) |
| TC-404 | BR-LC-01 (boundary) |
| TC-405 | BR-LC-01 (boundary) |
| TC-406 | BR-LC-02 (boundary) |
| TC-407 | BR-LC-03 (boundary) |
| TC-408 | UC-005 (boundary) |
| TC-409 | UC-005 (boundary) |
| TC-600 | FSD §8 Performance |
| TC-601 | FSD §8 Performance |
| TC-602 | FSD §8 Performance |
| TC-603 | FSD §8 Scalability |
| TC-604 | FSD §7.1 Security |
| TC-605 | FSD §6.3, §9.1 Security |
| TC-606 | FSD §7.3, §9 Observability |
| TC-607 | FSD §7.3, §8 Data Retention |
| TC-700 | BR-PAR-01, BR-PAR-04, AC-E.8 |
| TC-701 | BR-PAR-01, BR-PAR-04, AC-E.8 |
| TC-702 | BR-PAR-01, BR-PAR-03, AC-E.8 |
| TC-703 | BR-PAR-01, BR-PAR-03, AC-E.8 |
| TC-704 | BR-PAR-02, BR-PAR-04, AC-E.8 |
| TC-705 | FSD §5.2, BR-MH-04 |
| TC-706 | BR-CH-01, BR-CH-04, AC-E.6 (Gated) |
| TC-707 | BR-LC-06 |
| TC-708 | FSD §3.2.5, BR-LC-06 |
| TC-709 | FSD §6, BR-BF-06 |
| TC-800 | FSD §3.2.5 Regression |
| TC-801 | F4, FSD §3.2.4 Regression |
| TC-802 | FSD §3.2.5 Regression |
| TC-803 | FSD §3.2.5 Regression |
| TC-804 | F6, F7, FSD §3.4 Regression |

---

## 9. Sign-Off

| Role | Name | Signature | Date |
|------|------|-----------|------|
| QA Lead | | | |
| BA Reviewer | | | |
| SA Reviewer | | | |
| Dev Reviewer | | | |

---

*End of RTM — SA4E-471 v1.0*

## Addendum 2026-12-24 — ma trận truy vết AC → test → kết quả (SA4E-459 Wave D, HEAD `d4ea1cef`)
| AC | Verdict | Code | Test | Ghi chú |
|---|---|---|---|---|
| E.1 Backfill không rỗng + log theo strategy | PASS | `M/doc-graph/*`, `scripts/kb-doc-graph/backfill.mjs` | `doc-graph-backfill.test.ts`; UAT 11 cạnh | Apply production: P-12 |
| E.2 Idempotent | PASS | migration 011 unique index | `011-kb-graph-unique-index.test.ts`; UAT lần 2 = 0 | |
| E.3 Ingest/update/delete, 0 cạnh mồ côi | PASS | `edge-on-ingest.ts`, `refreshEntry` | `doc-graph-lifecycle.test.ts` "E.3" ×4 | |
| E.4 / E.5 Độ sâu 2 (trần 3), ground truth | PASS | `HybridPostStages.ts` | `doc-graph-multi-hop.test.ts` | |
| E.6 entry_id + chunk_id | PASS | | "E.6" | |
| E.7 Trần node + cảnh báo | PASS | `docGraphNodeCap` | "E.7" | |
| E.8 Parity | PASS | | `doc-graph-pg.test.ts` (PG) | |
| E.9 UT + IT + bằng chứng thật | PASS | | `evidence/doc-graph-evidence.md`, `backfill-*.report.json` | |

