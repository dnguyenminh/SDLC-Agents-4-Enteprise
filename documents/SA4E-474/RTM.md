# Requirements Traceability Matrix (RTM)

## SDLC-Agents-4-Enterprise — SA4E-474: [P2] Self-Learning Loop

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-474 |
| Title | [P2] Self-Learning Loop: Bật citations + quality_scores + kb_promotion_queue (cơ chế tự học) |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related STP | STP-v1-SA4E-474.docx |
| Related STC | STC-v1-SA4E-474.docx |
| Related FSD | FSD-v1.1-SA4E-474.docx |
| Related BRD | BRD-v1-SA4E-474.docx |

---

## 1. User Stories → Test Cases

| User Story | Description | Priority | Test Cases | Coverage |
|------------|-------------|----------|------------|----------|
| **US-1** | As a KB consumer, I want every generated answer to carry citations that map to the actual chunk/file/page used, so that I can verify the answer and audit its provenance | MUST HAVE | TC-001, TC-100, TC-101, TC-102, TC-300, TC-301, TC-400, TC-401, TC-408, TC-412, TC-415 | ✅ 11/11 |
| **US-2** | As a KB curator, I want each entry to receive a quality score computed from real usage signals (faithfulness, token coverage, outcome, confidence), so that quality is visible and comparable | MUST HAVE | TC-002, TC-013, TC-014, TC-015, TC-016, TC-103, TC-104, TC-110, TC-111, TC-305, TC-306, TC-307, TC-308, TC-309, TC-310, TC-402, TC-403, TC-404, TC-409, TC-411, TC-413 | ✅ 21/21 |
| **US-3** | As a KB curator, I want qualifying entries to enter a promotion queue that I review (approve/reject), so that scope upgrades stay under human curation | MUST HAVE | TC-003, TC-004, TC-005, TC-105, TC-106, TC-107, TC-311, TC-312, TC-313, TC-314, TC-315, TC-316, TC-317, TC-318, TC-319, TC-405, TC-406, TC-407, TC-500, TC-501, TC-502 | ✅ 21/21 |
| **US-4** | As a KB curator, I want rejected candidates to respect a cooldown and junk candidates to be filtered, so that my review queue stays clean | SHOULD HAVE | TC-005, TC-017, TC-316, TC-312, TC-317 | ✅ 5/5 |
| **US-5** | As the system, I want outcome feedback (mem_outcome) to adjust quality scores and the composite ranking, so that frequently useful entries surface and poor ones sink | MUST HAVE | TC-006, TC-018, TC-108, TC-210, TC-321, TC-322, TC-323, TC-324 | ✅ 8/8 |
| **US-6** | As an operator, I want loop metrics (citations recorded, entries scored, promotion candidates, promote rate) queryable from admin/CLI, so that the loop's health is observable | SHOULD HAVE | TC-007, TC-209, TC-504, TC-505 | ✅ 4/4 |
| **US-7** | As a security owner, I want no PII/secret to leak into citations, scores, queue reasons or logs, so that the loop cannot become a leak vector | MUST HAVE | TC-008, TC-009, TC-010, TC-011, TC-109, TC-302, TC-320, TC-609 | ✅ 8/8 |
| **US-8** | As a maintainer, I want the write and review paths to behave identically on SQLite and PostgreSQL, so that local and prod deployments stay in parity | MUST HAVE | TC-611, TC-612 | ✅ 2/2 |
| **US-9** | As QA, I want unit + integration tests with real-run evidence for every AC, so that the loop is proven, not assumed | MUST HAVE | All test cases (evidence in phase-2-self-learning/) | ✅ 114/114 |

---

## 2. Acceptance Criteria → Test Cases

| AC ID | Description | Source | Test Cases | Status |
|-------|-------------|--------|------------|--------|
| **AC-H.1** | Sau một phiên hỏi đáp thật, bảng `citations` có dòng và mỗi citation trỏ đúng chunk/file/trang; không có citation không tồn tại | BRD §4.1, Jira | TC-001, TC-300, TC-301 | ✅ |
| **AC-H.2** | Bảng `quality_scores` có dòng sau khi có câu trả lời được chấm; điểm tính từ tín hiệu thật (không hằng số) | BRD §4.1, Jira | TC-002, TC-310 | ✅ |
| **AC-H.3** | Bảng `kb_promotion_queue` có ứng viên hợp lệ; quy trình approve/reject hoạt động và cập nhật scope entry (test tự động) | BRD §4.1, Jira | TC-003, TC-004, TC-005 | ✅ |
| **AC-H.4** | Entry bị reject không bị đề xuất lại trong cooldown; ứng viên rác không vào queue | BRD §4.1, Jira | TC-005, TC-316, TC-312 | ✅ |
| **AC-H.5** | Outcome feedback (`mem_outcome`) thực sự thay đổi điểm chất lượng và điểm đó ảnh hưởng ranking — test chứng minh trước/sau | BRD §4.1, Jira | TC-006, TC-323 | ✅ |
| **AC-H.6** | Metric đếm: citation ghi, entry có điểm, ứng viên promotion, tỷ lệ promote; truy vấn được từ admin hoặc CLI | BRD §4.1, Jira | TC-007 | ✅ |
| **AC-H.7** | Không rò rỉ PII/secret vào bảng citation, quality score hay promotion reason | BRD §4.1, Jira | TC-008, TC-009, TC-010, TC-011, TC-609 | ✅ |
| **AC-H.8** | Test parity SQLite + PostgreSQL cho luồng ghi và duyệt | BRD §4.1, Jira | TC-611, TC-612 | ✅ |
| **AC-H.9** | Unit + integration test cho từng AC, bằng chứng chạy thật | BRD §4.1, Jira | All 114 test cases | ✅ |

---

## 3. Use Cases → Test Cases

| Use Case | Description | FSD Section | Test Cases | Coverage |
|----------|-------------|-------------|------------|----------|
| **UC-001** | Citation Recording | §3.1 | TC-001, TC-100, TC-101, TC-102, TC-200, TC-201, TC-300, TC-301, TC-302, TC-303, TC-304, TC-400, TC-401, TC-408, TC-412, TC-415 | ✅ 16/16 |
| **UC-002** | Quality Scoring | §3.2 | TC-002, TC-013, TC-014, TC-015, TC-016, TC-103, TC-104, TC-110, TC-111, TC-202, TC-203, TC-305, TC-306, TC-307, TC-308, TC-309, TC-310, TC-402, TC-403, TC-404, TC-409, TC-411, TC-413 | ✅ 23/23 |
| **UC-003** | Promotion Queue & Admin Review | §3.3 | TC-003, TC-004, TC-005, TC-105, TC-106, TC-107, TC-204, TC-205, TC-206, TC-207, TC-208, TC-311, TC-312, TC-313, TC-314, TC-315, TC-316, TC-317, TC-318, TC-319, TC-320, TC-405, TC-406, TC-407, TC-410, TC-500, TC-501, TC-502, TC-503 | ✅ 29/29 |
| **UC-004** | Feedback Loop & Ranking Integration | §3.4 | TC-006, TC-018, TC-108, TC-210, TC-321, TC-322, TC-323, TC-324 | ✅ 8/8 |
| **UC-005** | Loop Metrics & Observability | §3.5 | TC-007, TC-209, TC-504, TC-505 | ✅ 4/4 |
| **UC-006** | PII/Secret Protection in Loop | §3.6 | TC-008, TC-009, TC-010, TC-011, TC-109, TC-302, TC-320, TC-609 | ✅ 8/8 |

---

## 4. Business Rules → Test Cases

| Business Rule | Description | FSD Section | Test Cases | Coverage |
|---------------|-------------|-------------|------------|----------|
| **BR-CIT-01** | Citations only written for evidenceIds that resolve to real chunk/file/page via retrieval_evidence | §3.1.3 | TC-300 | ✅ |
| **BR-CIT-02** | No citation written if source cannot be mapped (fabrication prevention) | §3.1.3 | TC-301 | ✅ |
| **BR-CIT-03** | Citation context must be PII/secret-free (masked via Wave-1' primitives) | §3.1.3 | TC-302 | ✅ |
| **BR-CIT-04** | Citation recording is async and non-blocking (fire-and-forget) | §3.1.3 | TC-303 | ✅ |
| **BR-CIT-05** | UNIQUE constraint on (entry_id, cited_by, context) prevents duplicates | §3.1.3 | TC-304 | ✅ |
| **BR-QS-01** | Quality score computed from 4 real signals: faithfulness, token_coverage, outcome, confidence | §3.2.3 | TC-305 | ✅ |
| **BR-QS-02** | Weights: faithfulness 30%, token_coverage 25%, outcome 25%, confidence 20% | §3.2.3 | TC-306 | ✅ |
| **BR-QS-03** | Outcome dimension updated exclusively via mem_outcome (success=100, partial=50, fail=0) | §3.2.3 | TC-307 | ✅ |
| **BR-QS-04** | total_score range 0-100; dimensions JSON stores raw values per dimension | §3.2.3 | TC-308 | ✅ |
| **BR-QS-05** | Denormalized knowledge_entries.quality_score kept in sync for promotion rules | §3.2.3 | TC-309 | ✅ |
| **BR-QS-06** | Scores must vary with signals — constant score is a defect | §3.2.3 | TC-310 | ✅ |
| **BR-PQ-01** | Promotion criteria: citations≥2 (+30), access_count≥5 (+25), quality_score≥70 (+25), cross-agent_cites≥2 (+20) | §3.3.3 | TC-311 | ✅ |
| **BR-PQ-02** | minCriteriaMet = 2 (at least 2 criteria must be met) | §3.3.3 | TC-312 | ✅ |
| **BR-PQ-03** | minQualityScore = 70 (threshold for quality criterion) | §3.3.3 | TC-313 | ✅ |
| **BR-PQ-04** | minAgeHours = 24 (entry age before eligible) | §3.3.3 | TC-314 | ✅ |
| **BR-PQ-05** | autoApproveToProject = false (governance — human review mandatory) | §3.3.3 | TC-315 | ✅ |
| **BR-PQ-06** | REJECTED entries excluded from scan while cooldown_until > now | §3.3.3 | TC-316 | ✅ |
| **BR-PQ-07** | PENDING/APPROVED entries excluded from scan | §3.3.3 | TC-317 | ✅ |
| **BR-PQ-08** | Approve raises entry scope to target_tier (USER → PROJECT) | §3.3.3 | TC-318 | ✅ |
| **BR-PQ-09** | Reject sets cooldown_until; default cooldown 30 days | §3.3.3 | TC-319 | ✅ |
| **BR-PQ-10** | Promotion reason & review_comment must be PII-free (masked) | §3.3.3 | TC-320 | ✅ |
| **BR-FL-01** | mem_outcome must change quality_score which must change composite ranking | §3.4.3 | TC-321 | ✅ |
| **BR-FL-02** | Composite Scorer must consume knowledge_entries.quality_score as ranking factor | §3.4.3 | TC-322 | ✅ |
| **BR-FL-03** | Before/after test must prove ranking change | §3.4.3 | TC-323 | ✅ |
| **BR-FL-04** | Ranking change must be measurable (position delta) | §3.4.3 | TC-324 | ✅ |
| **BR-MET-01** | Four metrics exposed: citations_recorded, entries_scored, promotion_candidates, promote_rate | §3.5.3 | TC-007 | ✅ |
| **BR-MET-02** | Metrics queryable from admin UI and CLI | §3.5.3 | TC-007, TC-504 | ✅ |
| **BR-MET-03** | promote_rate = approved_count / (approved_count + rejected_count) | §3.5.3 | TC-007 | ✅ |
| **BR-MET-04** | Metrics reflect current DB state (real-time, not cached > 5 min) | §3.5.3 | TC-007 | ✅ |
| **BR-PII-01** | All loop writes pass through masking primitives | §3.6.3 | TC-008, TC-009, TC-010, TC-011 | ✅ |
| **BR-PII-02** | PII types: email, phone, SSN, credit card, address, name | §3.6.3 | TC-609 | ✅ |
| **BR-PII-03** | Secret types: API keys, passwords, tokens, private keys | §3.6.3 | TC-609 | ✅ |
| **BR-PII-04** | Masked format: [REDACTED:<TYPE>] (e.g. [REDACTED:EMAIL]) | §3.6.3 | TC-609 | ✅ |
| **BR-PII-05** | Masking is best-effort; failure to mask logs warning but doesn't block write | §3.6.3 | TC-109 | ✅ |

---

## 5. Error Codes → Test Cases

| Error Code | HTTP Status | Description | Test Cases | Coverage |
|------------|-------------|-------------|------------|----------|
| **VALIDATION_ERROR** | 400 | Invalid request body / field validation failed | TC-200, TC-201, TC-202, TC-203, TC-207, TC-208, TC-400, TC-401, TC-402, TC-403, TC-404, TC-405, TC-406, TC-407, TC-408, TC-409 | ✅ 16/16 |
| **ENTRY_NOT_FOUND** | 404 | Knowledge entry not found | TC-200, TC-202 | ✅ 2/2 |
| **PROMOTION_NOT_FOUND** | 404 | Promotion candidate not found | TC-206 | ✅ 1/1 |
| **UNAUTHORIZED** | 401 | Authentication required | TC-204, TC-205, TC-209 | ✅ 3/3 |
| **FORBIDDEN** | 403 | Insufficient permissions (role not KB Curator/Admin) | TC-205 | ✅ 1/1 |
| **NOT_PENDING** | 409 | Only PENDING candidates can be reviewed | TC-206 | ✅ 1/1 |
| **ENTRY_ARCHIVED** | 409 | Entry is archived; cannot promote | TC-107 | ✅ 1/1 |
| **INTERNAL_ERROR** | 500 | DB error / internal failure | TC-201, TC-210 | ✅ 2/2 |

---

## 6. Non-Functional Requirements → Test Cases

| NFR ID | Description | TDD Section | Test Cases | Coverage |
|--------|-------------|-------------|------------|----------|
| **NFR-1** | Citation recording latency p95 < 500ms | §8.3 | TC-600 | ✅ |
| **NFR-2** | Quality scoring latency p95 < 1000ms | §8.3 | TC-601 | ✅ |
| **NFR-3** | Outcome feedback latency p95 < 200ms | §8.3 | TC-602 | ✅ |
| **NFR-4** | Promotion scanner full scan < 30s | §8.3 | TC-603 | ✅ |
| **NFR-5** | Admin queue list API p95 < 200ms | §8.3 | TC-604 | ✅ |
| **NFR-6** | Loop metrics API p95 < 100ms | §8.3 | TC-605 | ✅ |
| **NFR-7** | Answer API latency impact < 50ms | §8.3 | TC-606 | ✅ |
| **NFR-8** | SQLite/PostgreSQL parity on write paths | §4.4, K4 | TC-611 | ✅ |
| **NFR-9** | SQLite/PostgreSQL parity on review paths | §4.4, K4 | TC-612 | ✅ |
| **NFR-10** | Admin endpoints require JWT + KB Curator role | §7.1, §7.2 | TC-607 | ✅ |
| **NFR-11** | Internal endpoints not exposed externally | §7.1 | TC-608 | ✅ |
| **NFR-12** | Zero PII/secret leakage in all loop artifacts | §7.3, K7 | TC-609 | ✅ |
| **NFR-13** | SQL injection prevention via parameterized queries | §7.4 | TC-610 | ✅ |
| **NFR-14** | Concurrent citation recording (50 parallel) | §8.3 | TC-415 | ✅ |
| **NFR-15** | Quality scoring large answer (50K chars) < 1000ms | §8.3 | TC-413 | ✅ |

---

## 7. Coverage Summary

| Category | Total Requirements | Covered by Tests | Coverage % |
|----------|-------------------|------------------|------------|
| User Stories | 9 | 9 | 100% |
| Acceptance Criteria | 9 | 9 | 100% |
| Use Cases | 6 | 6 | 100% |
| Business Rules | 35 | 35 | 100% |
| Error Codes | 8 | 8 | 100% |
| Non-Functional Requirements | 15 | 15 | 100% |
| **Overall** | **82** | **82** | **100%** |

---

## 8. Test Case Distribution by Level

| Test Level | Test Case IDs | Count | Automation |
|------------|---------------|-------|------------|
| **PBT** | PBT-001 to PBT-008 | 8 | ✅ fast-check |
| **UT** | UT-001 to UT-042 | 42 | ✅ vitest |
| **IT** | IT-001 to IT-028 | 28 | ✅ vitest + Hono app.request() |
| **E2E-API** | E2E-API-001 to E2E-API-018 | 18 | ✅ vitest + fetch |
| **E2E-UI** | E2E-UI-001 to E2E-UI-012 | 12 | ✅ Playwright |
| **SIT** | SIT-001 to SIT-006 | 6 | ❌ Manual |
| **Total** | | **114** | **108 automated (95%)** |

---

## 9. Test Data Files Reference

| CSV File | Test Cases Using | Rows |
|----------|------------------|------|
| `pre-seeded-knowledge-entries.csv` | All test cases | 35 |
| `citation-testdata.csv` | TC-001, TC-008, TC-100, TC-101, TC-102, TC-200, TC-201, TC-300, TC-301, TC-302, TC-303, TC-304, TC-400, TC-401, TC-408, TC-412, TC-415 | 20 |
| `quality-scoring-testdata.csv` | TC-002, TC-013, TC-014, TC-015, TC-016, TC-103, TC-104, TC-110, TC-111, TC-305-310, TC-402, TC-403, TC-404, TC-409, TC-411, TC-413 | 34 |
| `promotion-queue-testdata.csv` | TC-003, TC-105, TC-106, TC-311-317, TC-603 | 20 |
| `admin-review-testdata.csv` | TC-004, TC-005, TC-107, TC-206, TC-207, TC-208, TC-319, TC-320, TC-406 | 20 |
| `pii-secret-samples.csv` | TC-008, TC-009, TC-010, TC-011, TC-109, TC-302, TC-320, TC-609 | 20 |
| `parity-testdata.csv` | TC-611, TC-612 | 18 |
| `performance-testdata.csv` | TC-600-606, TC-413-415 | 12 |

---

## 10. Evidence Requirements (per AC-H.9)

All test executions must produce evidence stored at:
`documents/KB-RAG-PIPELINE/evidence/phase-2-self-learning/`

| Test Level | Evidence Type | Storage Path |
|------------|---------------|--------------|
| PBT | Property test output logs | `evidence/pbt/` |
| UT | Unit test run logs + coverage | `evidence/ut/` |
| IT | Integration test logs + DB state | `evidence/it/` |
| E2E-API | API response captures + DB verification | `evidence/e2e-api/` |
| E2E-UI | Playwright screenshots + traces | `evidence/e2e-ui/` |
| SIT | Manual test notes + screenshots | `evidence/sit/` |
| Parity | SQLite vs PostgreSQL comparison | `evidence/parity/` |
| Performance | Benchmark results + latency percentiles | `evidence/performance/` |

---

*End of RTM — SA4E-474 v1.0 (QA Agent, 2026-12-22). Ready for BA Review Gate.*

## Addendum 2026-12-24 — ma trận truy vết AC → test → kết quả (SA4E-459 Wave D, HEAD `d4ea1cef`)
| AC | Verdict | Code | Test | Ghi chú |
|---|---|---|---|---|
| H.1 Citation thật, citation giả không ghi | PASS | `M/self-learning/*`, `GenerationAnswerStage.ts` | `self-learning.integration.test.ts` | |
| H.2 Điểm thay đổi theo tín hiệu | PASS | `QualityScoreWriter.ts` | `self-learning.unit.test.ts` | |
| H.3 Ứng viên vào hàng chờ, duyệt USER→PROJECT | PASS | `promotion/scan-queue.ts` | integration + `admin.self-learning.test.ts` | |
| H.4 Cooldown + rác | PASS | | integration, `ScopePromotionService.test.ts` | |
| H.5 `mem_outcome` đổi điểm và thứ hạng | PASS | `OutcomeStrategy`, `CompositeScorer.prime` | integration | |
| H.6 Bốn bộ đếm qua API/CLI | PASS | `GET /api/admin/kb/self-learning/stats`, `kb:selflearning:stats` | route test; ảnh thật trang KB Quality (UG 474) | |
| H.7 Không PII | PASS | | masking test | |
| H.8 Parity | PASS | | `self-learning.parity.test.ts` (PG) | |
| H.9 Bằng chứng | PASS | | `evidence/ac-test-map.md` | LLM giả; luồng không cần LLM thật để ghi bảng |

