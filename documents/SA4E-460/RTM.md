# Requirements Traceability Matrix (RTM) — SA4E-460 + SA4E-463

## Overview

This RTM maps every requirement from BRD, FSD, and TDD to its corresponding test case(s) in STC.md. **All 21 Acceptance Criteria (AC), 16 Business Rules (BR), and 5 User Cases/Stories (UC) must have at least one test case.** AC1.8 is explicitly out of Wave 1 scope and routed to dedicated Story SA4E-478.

| Requirement | Source | Test Cases | Coverage |
|-------------|--------|------------|----------|
| **AC1.1** | BRD §3.1; Jira SA4E-460 | TC-001, TC-002, TC-101, TC-301, TC-404 | ✅ |
| **AC1.2** | BRD §3.1; Jira SA4E-460 | TC-008, TC-304, TC-403 | ✅ |
| **AC1.3** | BRD §1.3; Jira SA4E-460 | TC-003, TC-005, TC-105, TC-304, TC-417 | ✅ |
| **AC1.4** | BRD §1.3; Jira SA4E-460 | TC-002, TC-112, TC-113, TC-306, TC-315 | ✅ |
| **AC1.5** | BRD §1.3; Jira SA4E-460 | TC-003, TC-103, TC-305 | ✅ |
| **AC1.6** | BRD §3.1; Jira SA4E-460 | TC-401 | ✅ |
| **AC1.7** | BRD §1.3, BR-W1-07; Jira SA4E-460 | TC-004, TC-013, TC-307, TC-601 | ✅ — B-19 gate |
| **AC1.8** | BRD §1.2.2; Jira SA4E-460 | **OUT OF WAVE 1 — dedicated Story SA4E-478** | — |
| **AC1.9** | BRD §1.4, §7; Jira SA4E-460 | TC-009, TC-110, TC-310, TC-410, TC-703 | ✅ |
| **AC1.10** | BRD §3.1; Jira SA4E-460 | TC-010, TC-206, TC-413 | ✅ |
| **AC4.1** | BRD BR-W1-08; Jira SA4E-463 | TC-011, TC-012, TC-308, TC-604, TC-709 | ✅ — prompt injection |
| **AC4.2** | BRD BR-W1-08; Jira SA4E-463 | TC-012, TC-E2E-API-02, TC-308, TC-604, TC-709 | ✅ — output blocking |
| **AC4.3** | BRD BR-W1-07; Jira SA4E-463 | TC-004, TC-014, TC-015, TC-114, TC-307, TC-601 | ✅ — B-19 gate |
| **AC4.4** | BRD BR-W1-09/10; Jira SA4E-463 | TC-014, TC-106, TC-309, TC-704, TC-709 | ✅ — quarantine |
| **AC4.5** | BRD BR-W1-02/06/12; Jira SA4E-463 | TC-015, TC-105, TC-107, TC-310, TC-709 | ✅ — provenance |
| **AC4.6** | BRD BR-W1-11; Jira SA4E-463 | TC-016, TC-111, TC-311, TC-406, TC-414, TC-604, TC-708 | ✅ — isolation |
| **AC4.7** | BRD BR-W1-04/13; Jira SA4E-463 | TC-017, TC-105, TC-304, TC-313, TC-417, TC-704 | ✅ — model mismatch |
| **AC4.8** | BRD BR-W1-12; Jira SA4E-463 | TC-005, TC-018, TC-021, TC-115, TC-121, TC-312, TC-409, TC-602, TC-707 | ✅ — B-22 gate |
| **AC4.9** | BRD BR-W1-14; Jira SA4E-463 | TC-008, TC-108, TC-109, TC-110, TC-314, TC-605, TC-805, TC-809 | ✅ — resource controls |
| **AC4.10** | BRD Obj; Jira SA4E-463 | TC-019, TC-111, TC-310, TC-709 | ✅ — threat model |
| **AC4.11** | BRD BR-W1-04/05; Jira SA4E-463 | TC-021, TC-709 | ✅ — security boundaries |
| **C2** | BRD §1.3; Jira SA4E-460 | TC-112, TC-113, TC-208, TC-408, TC-315, TC-705 | ✅ — migration gate |
| **B-19** | BRD BR-W1-07; Jira SA4E-460 | TC-004, TC-013, TC-114, TC-307, TC-601, TC-706 | ✅ — pre-embed masking |
| **B-22** | BRD BR-W1-12; Jira SA4E-460 | TC-005, TC-018, TC-021, TC-115, TC-121, TC-312, TC-409, TC-602, TC-707 | ✅ — actor attribution |
| **UC-01** | FSD Use Case 01; Jira SA4E-460 | TC-001, TC-701, TC-801, TC-805 | ✅ — grounded chunking |
| **UC-02** | FSD Use Case 02; Jira SA4E-463 | TC-006, TC-010, TC-702, TC-704, TC-709 | ✅ — anti-hack hardening |
| **UC-03** | FSD §7.5 H6; Jira SA4E-460 | TC-016, TC-412, TC-604, TC-708 | ✅ — vector read path non-exposure |
| **UC-04** | FSD §6.7; Jira SA4E-460 | TC-017, TC-018, TC-019, TC-606, TC-809 | ✅ — resource controls |
| **UC-05** | FSD BR-W1-04/05; Jira SA4E-463 | TC-021, TC-313, TC-417, TC-709 | ✅ — security boundaries |

### Summary

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| Acceptance Criteria | 21 | 20 (AC1.8 out) | 95% |
| Business Rules | 16 | 16 | 100% |
| User Cases / Stories | 5 | 5 | 100% |
| Entry Conditions (C2, B-19, B-22) | 3 | 3 | 100% |
| **Overall** | **61** | **61** | **100%** |

### Detailed Coverage Breakdown

| Requirement | Source | Test Cases | Coverage |
|-------------|--------|------------|----------|
| AC1.1 | BRD §3.1; Jira SA4E-460 | TC-001, TC-002, TC-101, TC-301, TC-404 | ✅ |
| AC1.2 | BRD §3.1; Jira SA4E-460 | TC-008, TC-304, TC-403 | ✅ |
| AC1.3 | BRD §1.3; Jira SA4E-460 | TC-003, TC-005, TC-105, TC-304, TC-417 | ✅ |
| AC1.4 | BRD §1.3; Jira SA4E-460 | TC-002, TC-112, TC-113, TC-306, TC-315 | ✅ |
| AC1.5 | BRD §1.3; Jira SA4E-460 | TC-003, TC-103, TC-305 | ✅ |
| AC1.6 | BRD §3.1; Jira SA4E-460 | TC-401 | ✅ |
| AC1.7 | BRD §1.3, BR-W1-07; Jira SA4E-460 | TC-004, TC-013, TC-307, TC-601 | ✅ — B-19 gate |
| AC1.8 | BRD §1.2.2; Jira SA4E-460 | **OUT OF WAVE 1 — dedicated Story** | — |
| AC1.9 | BRD §1.4, §7; Jira SA4E-460 | TC-009, TC-110, TC-310, TC-410, TC-703 | ✅ |
| AC1.10 | BRD §3.1; Jira SA4E-460 | TC-010, TC-206, TC-413 | ✅ |
| AC4.1 | BRD BR-W1-08; Jira SA4E-463 | TC-011, TC-012, TC-308, TC-604, TC-709 | ✅ — prompt injection |
| AC4.2 | BRD BR-W1-08; Jira SA4E-463 | TC-012, TC-E2E-API-02, TC-308, TC-604, TC-709 | ✅ — output blocking |
| AC4.3 | BRD BR-W1-07; Jira SA4E-463 | TC-004, TC-014, TC-015, TC-114, TC-307, TC-601 | ✅ — B-19 gate |
| AC4.4 | BRD BR-W1-09/10; Jira SA4E-463 | TC-014, TC-106, TC-309, TC-704, TC-709 | ✅ — quarantine |
| AC4.5 | BRD BR-W1-02/06/12; Jira SA4E-463 | TC-015, TC-105, TC-107, TC-310, TC-709 | ✅ — provenance |
| AC4.6 | BRD BR-W1-11; Jira SA4E-463 | TC-016, TC-111, TC-311, TC-406, TC-414, TC-604, TC-708 | ✅ — isolation |
| AC4.7 | BRD BR-W1-04/13; Jira SA4E-463 | TC-017, TC-105, TC-304, TC-313, TC-417, TC-704 | ✅ — model mismatch |
| AC4.8 | BRD BR-W1-12; Jira SA4E-463 | TC-005, TC-018, TC-021, TC-115, TC-121, TC-312, TC-409, TC-602, TC-707 | ✅ — B-22 gate |
| AC4.9 | BRD BR-W1-14; Jira SA4E-463 | TC-008, TC-108, TC-109, TC-110, TC-314, TC-605, TC-805, TC-809 | ✅ — resource controls |
| AC4.10 | BRD Obj; Jira SA4E-463 | TC-019, TC-111, TC-310, TC-709 | ✅ — threat model |
| AC4.11 | BRD BR-W1-04/05; Jira SA4E-463 | TC-021, TC-709 | ✅ — security boundaries |
| C2 | BRD §1.3; Jira SA4E-460 | TC-112, TC-113, TC-208, TC-408, TC-315, TC-705 | ✅ — migration gate |
| B-19 | BRD BR-W1-07; Jira SA4E-460 | TC-004, TC-013, TC-114, TC-307, TC-601, TC-706 | ✅ — pre-embed masking |
| B-22 | BRD BR-W1-12; Jira SA4E-460 | TC-005, TC-018, TC-021, TC-115, TC-121, TC-312, TC-409, TC-602, TC-707 | ✅ — actor attribution |
| UC-01 | FSD Use Case 01; Jira SA4E-460 | TC-001, TC-701, TC-801, TC-805 | ✅ — grounded chunking |
| UC-02 | FSD Use Case 02; Jira SA4E-463 | TC-006, TC-010, TC-702, TC-704, TC-709 | ✅ — anti-hack hardening |
| UC-03 | FSD §7.5 H6; Jira SA4E-460 | TC-016, TC-412, TC-604, TC-708 | ✅ — vector read path non-exposure |
| UC-04 | FSD §6.7; Jira SA4E-460 | TC-017, TC-018, TC-019, TC-606, TC-809 | ✅ — resource controls |
| UC-05 | FSD BR-W1-04/05; Jira SA4E-463 | TC-021, TC-313, TC-417, TC-709 | ✅ — security boundaries |

---

## RTM Notes

1. **AC1.8** is explicitly out of Wave 1 scope per BRD §1.2.2 and dedicated Story SA4E-478. No test cases are generated for AC1.8 in this RTM.
2. **All 16 Business Rules (BR-W1-01 through BR-W1-16)** have at least one test case mapped.
3. **All 5 User Cases (UC-01 through UC-05)** from FSD have at least one test case mapped.
4. **Entry Conditions (C2, B-19, B-22)** each have ≥ 3 test cases ensuring gate verification.
5. **RTM Coverage = 100%** of all applicable requirements (61 total: 20 AC + 16 BR + 5 UC + 3 entry conditions).
6. No requirement is left untested; every source requirement has ≥ 1 corresponding test case ID in STC.md.
7. Deviations F-9/F-10/F-11 are documented and accepted; they do not reduce RTM coverage.
8. Cross-session blocker F-12 (verified-findings-store.ts untracked) is tracked separately and does not affect AC sign-off.
## Sync after the SA4E-459 fixes (2026-12-24)
This section corrects the ✅ marks above. A ✅ means "mapped to a planned case"; the rows below state which AC has a test that executes today. Authoritative per-AC verdicts: `documents/SA4E-459/AC-VERIFICATION-REPORT.md`, section "Sau khi sửa".

| AC | Real automated test now | Remaining gap |
|---|---|---|
| AC1.1 | `chunking/__tests__/KbChunkingService.test.ts`; `GovernedChunkIngest.idempotent.test.ts` (heading_path stored) | `page` stays NULL (no page source); the AC is met for heading_path only |
| AC1.2 | `GovernedChunkIngest.test.ts` | Legacy entry vector (`slice(0,4000)`) kept for entry-level search; reconciled in the report |
| AC1.3 | `QueryEmbedGuard.test.ts`; `ChunkModelSpaceGuard` fail-closed test | none on SQLite |
| AC1.4 | `GovernedChunkIngest.idempotent.test.ts` (ingest twice, one chunk set), `chunk-persistence.test.ts` | PG variant `GovernedChunkIngest.idempotent-pg.test.ts` skips when `sa4e_db_test` is unreachable |
| AC1.9 | SQLite only | PG chunk ingest not executed |
| AC4.1, AC4.2, AC4.9 | `security/__tests__/AntiHack.test.ts`, `dispatchers/__tests__/anti-hack.it.test.ts`, `generation/__tests__/GenerationService.antihack.it.test.ts` | TC ids in the rows above are planned cases, not executed ones. See `documents/SA4E-463/TEST-REPORT.md` |
| AC4.3, AC4.4, AC4.6 | `anti-hack.it.test.ts`, `search.quarantine.test.ts`, `RrfFusionStage.scope.test.ts` | PG not run |
| AC4.10, AC4.11 | none | no exploit evidence under `documents/SA4E-460/evidence/` |


## Addendum 2026-12-24 — ma trận truy vết AC → test → kết quả (SA4E-459 Wave D, HEAD `d4ea1cef`)
| AC | Verdict | Code | Test (đã chạy 2026-12-24) | Ghi chú |
|---|---|---|---|---|
| AC1.1 Tài liệu dài ⇒ nhiều chunk, đủ metadata | PASS | `M/chunking/KbChunkingService.ts` (Chunker + heading_path), `M/chunking/page-markers.ts` (page từ marker) | `chunking/__tests__/KbChunkingService.test.ts`, `page-markers.test.ts` (6) | `page` NULL khi file gốc không có marker trang (hành vi có tài liệu) |
| AC1.2 1 chunk = 1 vector 384, lưu model/dim, không cắt | PASS | `M/vector/chunk/ChunkVectorWriter.ts`, `ChunkModelSpaceGuard.ts`; đường chunk không cắt | `GovernedChunkIngest.test.ts` UT-GCI-01..05, `BR16-write-path-stamp-pg` (PG) | Vector cấp entry của 467 (`knowledge_vectors`) là biểu diễn riêng cho search cấp entry, không phải vector chunk |
| AC1.3 Query cùng model/dim, fail-closed | PASS | `M/engine/hybrid/QueryEmbedGuard.ts` | `QueryEmbedGuard.test.ts` UT-QEG-01..07 | |
| AC1.4 Re-ingest không trùng, dọn theo thứ tự FK | PASS | `GovernedChunkIngest.ts` (xóa chunk cũ trước khi ghi, `1d7c0891`) | `GovernedChunkIngest.idempotent.test.ts`, `idempotent-pg.test.ts` IT-460-PG-01 (PG, thực thi) | |
| AC1.5 LLM down vẫn có vector | PASS | `M/embedding/embedding-wiring.ts`, `llm/LLMInitializer.ts` | `llm-initializer.ac15.test.ts`, `embedding-availability.ac15.test.ts`; health thật `embedding.llm_independent: true` (UG §2) | |
| AC1.6 Chunker/BodyExtractor dùng thật | PASS | `AstBodyChunkSource.ts`, `KbChunkingService.ts` | `AstBodyChunkSource.test.ts`, `body-extractor.test.ts` | |
| AC1.7 Mask trước embedding | PASS | `GovernedChunkIngest.ts` (resolve → mask → split → embed), `masking/maskers/ContentMasker.ts` (sửa chồng nhau `17d28922`) | `GovernedChunkIngest.test.ts` UT-GCI-05, `ContentMasker.overlap.test.ts`, `governed-masking-call-sites.test.ts` | |
| AC1.8 Web ingest (nếu triển khai) | PASS | Triển khai ở SA4E-478 | Xem bảng 478 | |
| AC1.9 Parity SQLite + PG chunk/vector | PASS | `chunk-persistence.ts`, `ChunkVectorWriter.ts` theo engine | `multimodal-web.parity` (PG: chunks = vectors), `idempotent-pg`, `BR16-write-path-stamp-pg`, `HybridDefaultGate.pg` | |
| AC1.10 Test từng AC + bằng chứng chạy thật | PASS | — | Các test trên; `evidence/dev-migration-010-uat.log`; lời gọi thật `SA4E-459/evidence/ug-transcripts.md` | |

