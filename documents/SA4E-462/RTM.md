# Requirements Traceability Matrix (RTM) — SA4E-462 Wave 4

## Overview

| Field | Value |
|-------|-------|
| Ticket | SA4E-462 (issue id 14350) — [Phase 3] Generation Service: Prompt + Enough-Context Loop + Citations |
| Epic | SA4E-459 — KB RAG Pipeline (Wave 4) |
| Purpose | Ma trận traceability AC → BRD → FSD FR → TDD (TBD) → STC test cases → Reserved evidence — theo D44 wave dossier |
| Sources | BRD v1.0 §4.1 (AC verbatim), §2.4 (BR), §2.2 (UC), §4.2 (M), §4.4 (reserved test IDs); FSD v1.0 §2 (FR), §3.1.1 (error codes), §5 (BR enforcement points) |
| Status basis | **PLANNED — NOT RUN** — test planning phase; chưa có execution nào; TDD đang được tạo (một số cột TBD-TDD) |

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initial RTM — 9 AC, 12 BR, 5 UC, 9 FR, 4 error codes, 8 metrics; 100% planned coverage; reserved test IDs + evidence paths ký nhận từ BRD §4.4 |

---

## 1. Main RTM — AC → BRD → FSD FR → TDD → TC → Evidence

| AC | Verbatim source | BRD section | FSD FR | TDD design section | Test cases (STC) | Reserved test ID | Reserved evidence path | Status |
|----|----------------|-------------|--------|--------------------|------------------|------------------|------------------------|--------|
| **AC3.1** — Prompt đúng cấu trúc 3 phần; system prompt có ràng buộc chỉ-dựa-trên-context và quy tắc khi thiếu context | Jira 14350 (verbatim, fetch 2026-12-22) | BRD §4.1, §2.3 UC-W4-01, §2.4 BR-W4-01/02 | FR-W4-01 (§2.1) | TBD-TDD | TC-001, TC-301, TC-302, TC-211, TC-212, PBT-03 | T-AC3.1 | `evidence/ac3.1-prompt-3part-structure.test-report.txt` | PLANNED — NOT RUN |
| **AC3.2** — Cơ chế "đủ context?": thiếu → vòng lặp (memory/rerank/filters/query rewrite), đủ → answer; log từng vòng | Jira 14350 | BRD §4.1, §2.3 UC-W4-03, §2.4 BR-W4-03 | FR-W4-02 (§2.2), FR-W4-03 (§2.3) | TBD-TDD | TC-002, TC-003, TC-009, TC-101, TC-103, TC-104, TC-105, TC-206, TC-303, TC-312 | T-AC3.2 | `evidence/ac3.2-sufficiency-loop.log` | PLANNED — NOT RUN |
| **AC3.3** — Vòng lặp dừng theo giới hạn số vòng + token budget; không lặp vô hạn | Jira 14350 | BRD §4.1, §2.3 UC-W4-03, §2.4 BR-W4-04 | FR-W4-03 (§2.3) | TBD-TDD | TC-601, TC-602, TC-105, TC-215, TC-304, TC-305, TC-403, TC-404, TC-405, PBT-01 | T-AC3.3 | `evidence/ac3.3-loop-limit.test-report.txt` | PLANNED — NOT RUN |
| **AC3.4** — Answer kèm citations thật, ánh xạ được về file/page/chunk; citation không hợp lệ bị loại | Jira 14350 | BRD §4.1, §2.3 UC-W4-01, §2.4 BR-W4-05 | FR-W4-04 (§2.4), FR-W4-06 (§2.6) | TBD-TDD | TC-004, TC-208, TC-209, TC-210, TC-212, TC-306, TC-406, TC-701, TC-704, PBT-02 | T-AC3.4 | `evidence/ac3.4-citation-mapping.test-report.txt` | PLANNED — NOT RUN |
| **AC3.5** — citations table được ghi thật (không còn stub trả chuỗi tĩnh) | Jira 14350 | BRD §4.1, §2.3 UC-W4-01, §2.4 BR-W4-06 | FR-W4-06 (§2.6) | TBD-TDD | TC-005, TC-307, TC-314, TC-604, TC-702, TC-803, E2E-API-06 | T-AC3.5 | `evidence/ac3.5-citations-table-before-after.txt` | PLANNED — NOT RUN |
| **AC3.6** — Context thiếu → trả "không đủ dữ liệu" + lý do, không suy đoán | Jira 14350 | BRD §4.1, §2.3 UC-W4-02, §2.4 BR-W4-07 | FR-W4-05 (§2.5) | TBD-TDD | TC-006, TC-308, E2E-API-02, E2E-API-07 | T-AC3.6 | `evidence/ac3.6-refusal-reason.test-report.txt` | PLANNED — NOT RUN |
| **AC3.7** — /api/rag/*: implement thật + mount + status route, hoặc gỡ kèm test; test assert hành vi thật, không chỉ JWT | Jira 14350 | BRD §4.1, §2.3 UC-W4-04, §2.4 BR-W4-08 | FR-W4-07 (§2.7) | TBD-TDD (OI-02 Option A/B) | TC-007, TC-008‡, TC-309, TC-313, TC-315, TC-316 (Option B), E2E-API-01…05 | T-AC3.7 | `evidence/ac3.7-rag-route-behavior.test-report.txt` | PLANNED — NOT RUN |
| **AC3.8** — Không tạo helper/wrapper trùng lặp: 5 primitive được tái dùng | Jira 14350 | BRD §4.1, §2.3 UC-W4-05, §2.4 BR-W4-09 | FR-W4-08 (§2.8) | TBD-TDD | TC-310, TC-311 (BR-W4-10 companion), TC-603, TC-704 | T-AC3.8 | `evidence/ac3.8-reuse-review.md` | PLANNED — NOT RUN |
| **AC3.9** — Unit + integration + e2e test cho từng AC; bằng chứng chạy thật theo UG evidence policy | Jira 14350 | BRD §4.1, §4.3, §4.5 DoD | FR-W4-09 (§2.9) | TBD-TDD | TC-010, TC-705, E2E-API-08, SIT-01, SIT-02 (+ toàn bộ matrix là hiện thân) | T-AC3.9 | `evidence/ac3.9-test-matrix.txt` | PLANNED — NOT RUN |

‡ Conditional khi TDD chọn async (OI-07).

**AC coverage: 9/9 = 100% planned** — mỗi AC có ≥ 4 test case (trung bình ~7 TC/AC).

---

## 2. Business Rules Coverage — BR-W4-01…12 (BRD §2.4; FSD §5 enforcement points)

| Rule ID | Business rule | FSD enforcement point | Test cases | Status |
|---------|---------------|----------------------|------------|--------|
| BR-W4-01 | Prompt 3 phần bắt buộc; context là DATA sau delimiter (khung anti-hack cơ bản) | PromptBuilder.buildGenerationPrompt() | TC-001, TC-301, PBT-03 | PLANNED — NOT RUN |
| BR-W4-02 | System prompt chứa grounding constraint + refusal instruction + anti-hack framing | PromptBuilder.buildSystemPrompt() | TC-001, TC-302, PBT-03 | PLANNED — NOT RUN |
| BR-W4-03 | Sufficiency gate bắt buộc trước khi sinh answer; log từng vòng | GenerationService.generate() | TC-002, TC-003, TC-206, TC-303 | PLANNED — NOT RUN |
| BR-W4-04 | Loop dừng theo max_rounds + token_budget; giới hạn là config | LoopController.execute() | TC-601, TC-602, TC-105, TC-215, TC-304, TC-305, TC-403, TC-404, PBT-01 | PLANNED — NOT RUN |
| BR-W4-05 | Citation integrity — resolve về entry thật; fake bị loại + log | CitationAssembler.persistCitations() | TC-004, TC-208, TC-209, TC-306, TC-314, TC-406, PBT-02 | PLANNED — NOT RUN |
| BR-W4-06 | Bảng citations ghi row thật; stub chuỗi tĩnh bị cấm | CitationAssembler.persistCitations() | TC-005, TC-307, TC-314, TC-702, TC-803, E2E-API-06 | PLANNED — NOT RUN |
| BR-W4-07 | Context thiếu → refusal có lý do cụ thể; cấm suy đoán | GenerationService refusal branch | TC-006, TC-308, E2E-API-02, E2E-API-07 | PLANNED — NOT RUN |
| BR-W4-08 | /api/rag/* real hoặc removed; test assert hành vi thật | TDD decision → DEV → route tests | TC-007, TC-008‡, TC-309, TC-315, TC-316 | PLANNED — NOT RUN |
| BR-W4-09 | Không wrapper trùng lặp 5 primitive | Code review gate | TC-310, TC-603, TC-704 | PLANNED — NOT RUN |
| BR-W4-10 | Generator boundary chốt trong ARCHITECTURE.md/TECH-REF.md | TDD deliverable | TC-311 | PLANNED — NOT RUN |
| BR-W4-11 | Conversation history từ KnowledgeService thật | LoopController action memory | TC-009, TC-312 | PLANNED — NOT RUN |
| BR-W4-12 | Không weaken Wave 1'/2 controls; JWT mọi route mới | Existing auth middleware | TC-201, TC-313, TC-802, E2E-API-03 | PLANNED — NOT RUN |

**BR coverage: 12/12 = 100% planned.**

---

## 3. Use Cases Coverage — UC-W4-01…05 (BRD §2.2)

| UC | User story | Priority | FRs | Test cases | Status |
|----|-----------|----------|-----|------------|--------|
| UC-W4-01 | Grounded answer + real citations | MUST | FR-W4-01, FR-W4-04, FR-W4-06 | TC-001, TC-004, TC-005, TC-208, TC-306, TC-406, TC-702, PBT-02, E2E-API-01, E2E-API-06 | PLANNED — NOT RUN |
| UC-W4-02 | Honest refusal khi thiếu context | MUST | FR-W4-05 | TC-006, TC-308, E2E-API-02, E2E-API-07, SIT-02 (Q5/Q6) | PLANNED — NOT RUN |
| UC-W4-03 | Bounded retrieval refinement | MUST | FR-W4-02, FR-W4-03 | TC-002, TC-003, TC-009, TC-101…105, TC-601, TC-602, PBT-01 | PLANNED — NOT RUN |
| UC-W4-04 | Scaffold cleanup /api/rag/* | MUST | FR-W4-07 | TC-007, TC-008‡, TC-309, TC-315, TC-316, E2E-API-01…05 | PLANNED — NOT RUN |
| UC-W4-05 | Primitive reuse | MUST | FR-W4-08 | TC-310, TC-311, TC-603, TC-704 | PLANNED — NOT RUN |

**UC coverage: 5/5 = 100% planned.**

---

## 4. FR Coverage — FR-W4-01…09 (FSD §2)

| FR | Title | Source ACs | Test cases | Status |
|----|-------|-----------|------------|--------|
| FR-W4-01 | Three-Part Prompt Construction | AC3.1 | TC-001, TC-211, TC-212, TC-301, TC-302, PBT-03 | PLANNED — NOT RUN |
| FR-W4-02 | Context Sufficiency Evaluation | AC3.2 | TC-002, TC-206, TC-207, TC-303 | PLANNED — NOT RUN |
| FR-W4-03 | Bounded Enough-Context Loop | AC3.2, AC3.3 | TC-003, TC-009, TC-101…105, TC-214, TC-215, TC-304, TC-305, TC-403…405, TC-601, TC-602, PBT-01 | PLANNED — NOT RUN |
| FR-W4-04 | Grounded Answer Generation | AC3.1, AC3.4 | TC-004, TC-208, TC-210, TC-306, PBT-02 | PLANNED — NOT RUN |
| FR-W4-05 | Honest Refusal When Insufficient | AC3.6 | TC-006, TC-308, TC-214, E2E-API-02, E2E-API-07 | PLANNED — NOT RUN |
| FR-W4-06 | Real Citations Persistence | AC3.4, AC3.5 | TC-005, TC-209, TC-213, TC-307, TC-314, TC-406, TC-604, TC-702, TC-704, E2E-API-06 | PLANNED — NOT RUN |
| FR-W4-07 | Scaffold Cleanup /api/rag/* | AC3.7 | TC-007, TC-008‡, TC-309, TC-313, TC-315, TC-316, TC-801, E2E-API-01…05 | PLANNED — NOT RUN |
| FR-W4-08 | Primitive Reuse — No Duplication | AC3.8 | TC-310, TC-311, TC-603, TC-704 | PLANNED — NOT RUN |
| FR-W4-09 | Test Coverage & Real Evidence | AC3.9 | TC-010, TC-705, E2E-API-08, SIT-01, SIT-02 | PLANNED — NOT RUN |

**FR coverage: 9/9 = 100% planned.**

---
## 5. Error Codes Coverage — FSD §3.1.1

| Code | HTTP | Cause | Test cases | Status |
|------|------|-------|------------|--------|
| AUTH_FAILED | 401 | Invalid/missing JWT | TC-201, TC-313, E2E-API-03 | PLANNED — NOT RUN |
| INVALID_QUERY | 400 | Query empty, >2000 chars, malformed JSON | TC-202, TC-203, TC-204, TC-402, E2E-API-04 | PLANNED — NOT RUN |
| RAG_GENERATION_FAILED | 500 | LLM unavailable, DB error, internal failure | TC-205, TC-213, TC-605 | PLANNED — NOT RUN |
| LOOP_EXHAUSTED | 200 | Không phải error — trả refusal với reason | TC-006, TC-308, E2E-API-02, E2E-API-07, TC-601 | PLANNED — NOT RUN |

**Error codes coverage: 4/4 = 100% planned.**

---

## 6. Metrics Coverage — M1…M8 (BRD §4.2)

| Metric | Target | Measured by (TCs) | Status |
|--------|--------|-------------------|--------|
| M1 — AC pass rate | 9/9 | RTM §1 + TEST-REPORT verdict từng AC | PLANNED |
| M2 — Fabricated citations | 0 | PBT-02, TC-208, TC-306, E2E-API-06 | PLANNED |
| M3 — Citation mappability | 100% | TC-406, E2E-API-06 | PLANNED |
| M4 — Loop boundedness | 0 vượt giới hạn | PBT-01, TC-601, TC-602 | PLANNED |
| M5 — Refusal correctness | 0 suy đoán | TC-006, TC-308, E2E-API-02, E2E-API-07, SIT-02 (Q5/Q6) | PLANNED |
| M6 — Dead scaffold remaining | 0 | TC-309, TC-315, TC-316 | PLANNED |
| M7 — Duplicate helpers | 0 | TC-310, TC-603 | PLANNED |
| M8 — Test evidence coverage | 9/9 AC | Evidence audit trong TEST-REPORT §2 | PLANNED |

---

## 7. Entry Conditions / Open Items Disposition (trung thực — không phải AC)

| Item | Mô tả | Ảnh hưởng test | Disposition |
|------|-------|----------------|-------------|
| E3 / OI-01 | Generator boundary (extension vs service) | TC-311 evidence location; kiến trúc harness | ⏳ PENDING — chờ TDD; gate trước execution (STP EN-2) |
| OI-02 | Scaffold Option A/B | TC-007/008/309/315 active; TC-316 contingency | ⏳ PENDING — STC thiết kế cả 2 |
| OI-03 | Citations schema extension (chunk_id/page_heading) | TC-406/TC-604 assertions | ⏳ PENDING — test thiết kế không giả định cột mới |
| OI-04 / E4 | LLM provider mode trên UAT | E2E mode header; TC-205 | ⏳ PENDING — mode tường minh trong evidence |
| OI-06 | Loop config values mặc định | TC-304/305/403…405 constants | ⏳ PENDING — default FSD (3/4000) dùng làm baseline |
| OI-07 | Async path | TC-008/TC-706/E2E-API-05 conditional | ⏳ PENDING — conditional markers trong STC |
| E6 | Bộ câu hỏi mẫu DoD | SEED-Q (STP §4.3 + testdata) | 🟡 PROPOSED bởi QA — chờ SM confirm |
| TDD | TDD sign-off (EN-2) | Toàn bộ execution gate | ⏳ PENDING — đang tạo bởi SA Agent song song |

---

## 8. Summary

| Nhóm | Tổng | Covered | % |
|------|------|---------|---|
| Acceptance Criteria (AC3.1–AC3.9) | 9 | 9 | **100%** |
| Business Rules (BR-W4-01…12) | 12 | 12 | **100%** |
| Use Cases (UC-W4-01…05) | 5 | 5 | **100%** |
| Functional Requirements (FR-W4-01…09) | 9 | 9 | **100%** |
| Error Codes (FSD §3.1.1) | 4 | 4 | **100%** |
| Metrics (M1–M8) | 8 | 8 | **100%** |
| **Tổng test cases** | **79** | 77 automated (97%) + 2 manual SIT (3%) | — |

### RTM Notes

1. **Status = PLANNED — NOT RUN** cho toàn bộ dòng: đây là test planning artifact (Phase 4); execution là Phase 6. Cột "Reserved evidence path" là RESERVATION theo BRD §4.4 — path không có file thật KHÔNG tính là evidence.
2. **TBD-TDD:** các cột TDD sẽ được SM/QA liên kết cụ thể khi TDD sign-off; nếu TDD đổi contract (API shape, config values, Option A/B), STC/RTM được delta-update v1.1 — KHÔNG tự bịa nội dung TDD.
3. **Conditional TCs** (TC-008, TC-706, E2E-API-05, TC-316): chỉ execute khi điều kiện TDD tương ứng đúng; ngược lại BLOCKED-N/A với lý do.
4. **Misattribution guard (MISATTRIBUTION-W2-01):** mọi AC trong RTM này chỉ map từ Jira issue 14350 thật — không AC nào khác được gán nguồn SA4E-462.
5. **Wave constraints honored:** UAT-only execution; prod sa4e_db zero-write; version 1.56.0 freeze; không UI test (E2E-UI = 0).

---

*End of RTM — SA4E-462 v1.0 (2026-12-22). Companion: STP.md v1.0, STC.md v1.0, testdata/*.csv. Next: BA review gate → SM approval → TDD sign-off → Phase 6 execution cập nhật Status từng dòng kèm evidence thật.*

## Addendum 2026-12-24 — ma trận truy vết AC → test → kết quả (SA4E-459 Wave D, HEAD `d4ea1cef`)
| AC | Verdict | Code | Test | Ghi chú |
|---|---|---|---|---|
| AC3.1 Prompt 3 phần, chỉ dựa context | PASS | `M/generation/PromptBuilder.ts` | `tests/generation` UT | |
| AC3.2 "Đủ context?" + vòng lặp | PASS | `EnoughContextEvaluator.ts`, `EnoughContextLoop.ts`, `GenerationSeams.ts` | IT với LLM giả | |
| AC3.3 Dừng theo vòng + token | PASS | `EnoughContextLoop.ts` | UT loop | |
| AC3.4 Citation thật, loại citation sai | PASS | `CitationExtractor.ts` (`6886a3e0`) | `CitationExtractor` UT, `GenerationService.citations.it.test.ts` | |
| AC3.5 Bảng `citations` được ghi | PASS | `GenerationAnswerStage.ts` | `GenerationService.citations.it.test.ts` | |
| AC3.6 Thiếu context ⇒ "không đủ dữ liệu" | PASS | `GenerationAnswerStage.ts` | IT | |
| AC3.7 `/api/rag` stub | PASS | Đã gỡ (`c8a64403`) | grep 0 kết quả trong backend/extension/viewer | |
| AC3.8 Không helper trùng | PASS | `generation/types.ts` dùng `TokenBudgetManager` (`72b75e0b`) | `tests/generation` | |
| AC3.9 UT + IT + E2E + bằng chứng chạy thật | PARTIAL (giải thích) | — | UT/IT/E2E với LLM giả đạt (89 test) | Blocker: máy này không có LLM không-production (đã kiểm `LLM_*`, Ollama 11434). UG 462 giữ `[EVIDENCE REQUIRED]` có lý do. Bước làm: `user-actions.md` U-C1 |

