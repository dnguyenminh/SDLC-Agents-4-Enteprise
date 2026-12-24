# Software Test Plan (STP)
## SDLC-Agents-4-Enterprise — SA4E-462: Wave 4 — [Phase 3] Generation Service (Prompt + Enough-Context Loop + Citations)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-462 (issue id 14350) |
| Title | [Phase 3] Generation Service: Prompt + Enough-Context Loop + Citations |
| Epic | SA4E-459 — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening (Wave 4) |
| Author | QA Agent – QA Engineer |
| Version | 1.0 |
| Date | 2026-12-23 |
| Status | Draft — chờ BA review (test-planning gate) + SM approval |
| Priority | High |
| Labels | backend, citations, generation, llm, phase-3, rag, qa |
| Source BRD | `documents/SA4E-462/BRD.md` v1.0 (2026-12-22) |
| Source FSD | `documents/SA4E-462/FSD.md` v1.0 (2026-12-22) |
| Source TDD | **PENDING** — đang được SA Agent tạo song song. Mọi mốc "TBD-TDD" trong STP/STC/RTM sẽ được liên kết cụ thể khi TDD sign-off (OI-01…OI-07 được SA resolve). STP v1.0 dùng FSD FRs làm test-design base theo chỉ định của SM. |
| Companion artifacts | `STC.md` v1.0 · `RTM.md` v1.0 · `testdata/*.csv` (6 files) · `evidence/` (placeholder) · `TEST-REPORT-SA4E-462.csv` (execution tracker) |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Agent – QA Engineer | STP/STC/RTM từ BRD AC3.1–AC3.9 + FSD FR-W4-01…09; SEED-Q Wave 4 proposal (E6); test data CSVs; execution + evidence sign-off ở Phase 6 |
| Peer Reviewer | BA Agent – Business Analyst | Business-coverage review gate: 100% AC/BR/UC mapped, đúng semantics, đủ edge cases, không out-of-scope test |
| Approver | SM / Release Owner – Scrum Master | Wave scope, ngưỡng gates, UAT official-run guard, RTM reservations (T-AC3.1…T-AC3.9) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-23 | QA Agent | Initiate STP từ BRD v1.0 + FSD v1.0 (TDD pending — TBD-TDD markers). 79 test cases: 77 automated (97%) + 2 manual SIT. RTM AC3.1–AC3.9 coverage 100% (planned). SEED-Q Wave 4 (bộ câu hỏi mẫu DoD) proposal cho entry condition E6. |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ QA Agent — test plan hoàn chỉnh, traceable 100% tới BRD/FSD |
| | ☐ SM / Release Owner — chấp nhận strategy, ngưỡng gates, schedule |

---

> **Template note (D44):** Cấu trúc theo chuẩn wave dossier — §1 Introduction, §2 Test Strategy, §3 Test Scope, §4 Test Environment, §5 Test Schedule, §6 Resources & Responsibilities, §7 Risk & Mitigation, §8 Defect Management, §9 Test Metrics, §10 Appendix, §11 RTM Pointer. Companion STC.md chứa chi tiết từng test case; RTM.md chứa ma trận traceability AC → BRD → FSD → TDD(TBD) → TC → evidence.

---

## 1. Introduction

### 1.1 Purpose

Test Plan này định nghĩa chiến lược kiểm thử cho **Generation Service — Phase 3 (Wave 4)** của epic SA4E-459: biến câu hỏi thành câu trả lời grounded kèm citations thật, thay thế toàn bộ scaffold chết `/api/rag/*`. Test plan bao phủ 9 Acceptance Criteria (AC3.1–AC3.9), 12 Business Rules (BR-W4-01…12), 5 Use Cases (UC-W4-01…05) và 9 Functional Requirements (FR-W4-01…09) đã được spec tại FSD v1.0.

Đặc thù Wave 4 cần test strategy tường minh:

1. **LLM-dependent behavior** — grounding, sufficiency, refusal là hành vi xác suất; test phải dùng LLM provider thật trên UAT (E4) kết hợp deterministic checks (prompt structure, citation mapping, loop bounds là deterministic được).
2. **Loop boundedness** — rủi ro vòng lặp vô hạn/bùng nổ chi phí (WR4-3) bắt buộc test chứng minh dừng đúng giới hạn kể cả khi context mãi thiếu.
3. **Citation integrity** — rủi ro citation giả (WR4-2): mỗi citation phải resolve về entry/chunk/file/page có thật; fake citation phải bị loại + log.
4. **Scaffold cleanup** — AC3.7 là rẽ nhánh Option A (implement + mount) / Option B (gỡ kèm test); test plan thiết kế cho Option A (preferred) kèm contingency Option B.
5. **Zero-write prod** — mọi execution trên sa4e_db_uat; bằng chứng phải từ build thật chạy (UG evidence policy), cấm wireframe/mockup/placeholder.

### 1.2 Test Objectives

| # | Objective | Source (BRD) | Verification approach |
|---|-----------|--------------|----------------------|
| TO-1 | Prompt đúng cấu trúc 3 phần + ràng buộc grounding/refusal/anti-hack trong system prompt | O1; AC3.1; BR-W4-01/02 | UT/IT assert cấu trúc + nội dung (deterministic); PBT invariant |
| TO-2 | Cơ chế "đủ context?" chạy bắt buộc cho mọi query; đủ → answer, thiếu → loop; log từng vòng | O2; AC3.2; BR-W4-03 | IT hai nhánh + assert loop_log entries |
| TO-3 | Vòng lặp dừng đúng giới hạn (max_rounds + token budget); 0 vòng lặp vô hạn | O2; AC3.3; BR-W4-04 | IT/PBT mô phỏng context mãi thiếu; config boundary tests |
| TO-4 | Answer grounded; 100% citation ánh xạ được về file/page/chunk thật; fake citation bị loại + log | O1, O3; AC3.4; BR-W4-05 | IT inject fake citation; PBT invariant; DB FK check |
| TO-5 | Bảng citations ghi row thật từ generation path; stub trả chuỗi tĩnh bị gỡ | O3; AC3.5; BR-W4-06 | IT + DB query before/after (baseline 0 rows) |
| TO-6 | Refusal trung thực: "Không đủ dữ liệu" + lý do cụ thể; 0 answer suy đoán | O4; AC3.6; BR-W4-07 | IT/E2E refusal path; consistency test |
| TO-7 | `/api/rag/*` real behavior: mounted + status route (A) hoặc gỡ sạch (B); test assert hành vi thật, không chỉ JWT | O5; AC3.7; BR-W4-08 | IT mount check + app.request real response; grep + suite green (B) |
| TO-8 | Không duplicate wrapper cho 5 primitive; size gate pass | O6; AC3.8; BR-W4-09 | Code review + import graph + `npm run lint:lines` |
| TO-9 | Test matrix phủ 9 AC với bằng chứng chạy thật (UG evidence policy) | O7; AC3.9 | Evidence files trong `evidence/` từ build thật |

### 1.3 References

| # | Document | Section dùng cho test design |
|---|----------|------------------------------|
| 1 | BRD SA4E-462 v1.0 | §2.2–2.3 (UC-W4-01…05), §2.4 (BR-W4-01…12), §2.5 (data contract), §4.1 (AC verbatim), §4.2 (metrics M1–M8), §4.3 (evidence requirements), §4.4 (reserved test IDs T-AC3.1…9), §3.5 (NFR), §6 (risks WR4-1…12) |
| 2 | FSD SA4E-462 v1.0 | §2 (FR-W4-01…09), §3.1 (HTTP API + error codes), §3.2 (internal interfaces), §4 (data models), §5 (business rules), §6 (constraints), Appendix B (file map), Appendix C (open issues OI-01…07) |
| 3 | TDD SA4E-462 | **PENDING** — sẽ bổ sung: API contract cuối, loop config values (OI-06), Option A/B quyết định (OI-02), schema citations migration (OI-03), LLM provider UAT (OI-04), generator boundary (OI-01) |
| 4 | BRD/FSD SA4E-461 (Wave 2) | Packaged context có nhãn nguồn (AC2.5); SEED-A corpus (16 chunks/8 entries) tái dùng làm test corpus; test-stack pattern (`db:test:up/down`) |
| 5 | IMPLEMENTATION_PLAN.md §3.3 | Phase 3 plan — evidence list, done criteria |
| 6 | UG evidence policy (`.opencode/rules/sdlc/ug-evidence.md`) | Bằng chứng từ build thật; reuse running instance; no mockup evidence |

### 1.4 TDD Dependency Note (trung thực)

TDD SA4E-462 **chưa hoàn tất** tại thời điểm test planning. Hệ quả tường minh:

- Test cases được thiết kế từ **FSD FRs + HTTP API contract §3.1** (source của truth tạm thời theo chỉ định SM).
- Các quyết định TDD có thể đổi test design: **OI-02** (Option A/B) → STC thiết kế Option A + contingency TC-316; **OI-03** (schema extension chunk_id/page_heading) → TC-406 verify context string có thể verify, không assert cột DB chưa tồn tại; **OI-07** (async?) → TC-008/TC-706/E2E-API-05 đánh dấu **CONDITIONAL**; **OI-04** (LLM offline?) → §4.4 quy định hai mode chạy.
- Khi TDD sign-off: RTM.md cột "TDD design section" được SM/QA liên kết; STC được delta-update nếu contract đổi (version bump STC v1.1). Không tự ý bịa nội dung TDD.

---
## 2. Test Strategy

### 2.1 Test Levels

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness properties: loop luôn terminate (≤ max_rounds); mọi citation trả về tồn tại trong context segments; prompt luôn chứa 3 phần + delimiter + 3 ràng buộc bất kể nội dung context | ✅ Automated | fast-check (vitest runner) |
| UT | Unit từng component: PromptBuilder, SufficiencyEvaluator, LoopController, CitationAssembler, RefusalHandler + validation/error branches + BR validation + boundary | ✅ Automated | vitest |
| IT | API integration qua Hono `app.request()` in-process — route mounted + JWT middleware + DB thật (test engine) + LLMService thật/khả dụng: lifecycle query → prompt → sufficiency → loop → answer/citations/refusal → persist | ✅ Automated | vitest + Hono `app.request()` |
| E2E-API | REST endpoint E2E trên server thật (UAT): JWT thật, LLM thật (E4), DB thật — happy path, refusal, auth, validation, status route, DB row verification, bộ câu hỏi mẫu DoD | ✅ Automated | vitest + fetch |
| E2E-UI | ⛔ N/A — Wave 4 backend-only, không đổi chat UX (BRD §3.2 Out of scope) | — | — |
| SIT | Manual chỉ cho: review format log loop/audit bằng mắt người + ceremony sign-off DoD trên bộ câu hỏi mẫu (SEED-Q) | ❌ Manual | Terminal (psql/log) + Jira/RTM sign-off |

### 2.2 Test Type Coverage

| Type | Coverage | TCs |
|------|----------|-----|
| Functional | Prompt build, sufficiency, loop 4 actions, generation, citation persist, refusal, route behavior | TC-001…010, TC-101…105, TC-201…215 |
| Business Rules | BR-W4-01…12 (12/12) | TC-301…316 |
| Boundary & Negative | Query 1/2000/2001 chars, config 0/negative, budget exhausted | TC-401…406 |
| Non-Functional | Boundedness (M4), no-silent-failure, size gate, dual-engine parity | TC-601…605 |
| Integration | Wave 2 context → generation; DB before/after; evidence-ids reuse; async job (conditional) | TC-701…706 |
| Regression | Suites hiện có xanh; Wave 2 isolation không yếu đi; dispatcher mem_citations thật | TC-801…803 |
| Security | JWT bắt buộc mọi route (BR-W4-12); fake citation rejection; grounding frame (khung cơ bản — hardening thuộc SA4E-463) | TC-201, TC-208, TC-306, TC-313, E2E-API-03, E2E-API-07 |

### 2.3 Test Approach per Level

**PBT (fast-check):** 3 properties cốt lõi — (1) termination: với bất kỳ (query, context, config) hợp lệ, `loopLog.length ≤ max_rounds` và hàm luôn return; (2) citation closure: mọi citation trong response có `entry_id` ∈ context segments; (3) prompt invariants: 3 phần theo thứ tự, delimiter `=== RETRIEVED CONTEXT (DATA ONLY) ===` hiện diện, 3 ràng buộc system prompt hiện diện. Random generation bằng fast-check arbitraries; LLM được thay bằng deterministic fake provider **chỉ ở PBT/UT** (không phải mock production code — mock ở test boundary, đúng chuẩn IT policy: infra local dùng thật).

**UT (vitest):** từng module trong `backend/src/rag/__tests__/` — assert output structures của PromptBuilder (FR-W4-01), SufficiencyEvaluator JSON parsing + retry-once-then-false (FR-W4-02), LoopController dual-limit + fail-soft (FR-W4-03), CitationAssembler extraction/validation/persist (FR-W4-04/06), RefusalHandler structure (FR-W4-05). LLM boundary được fake qua provider abstraction của LLMService (test provider mode) — LLMService/thêm primitive KHÔNG bị mock (BR-W4-09; Mock policy: chỉ fake external LLM API, không fake local infra).

**IT (vitest + Hono `app.request()`):** mount app thật với createRagRoutes; JWT middleware thật; SQLite/Postgres test engine thật (`npm run db:test:up`); assert full lifecycle + HTTP contracts (200/400/401/500 + error codes FSD §3.1.1). Test hành vi thật — cấm test chỉ assert JWT (AC3.7 cấm tường minh; rag.auth.test.ts phải được nâng cấp theo Option A).

**E2E-API (vitest + fetch):** chạy trên server thật UAT (hoặc localhost dev với test stack) — request HTTP thật với JWT mint từ secret UAT; LLM provider thật theo E4 (nếu TDD chốt offline mode → deterministic recorded provider được ghi nhận tường minh trong TDD, không phải "simulate ngầm"); verify DB rows (citations before/after) qua psql/sqlite3.

**SIT (manual):** 2 case — SIT-01 review chất lượng log (round/action/reason/tokens đọc được bởi người, phục vụ audit SA4E-463 AC4.8); SIT-02 ceremony DoD: chạy SEED-Q trên UAT, SM+QA ký từng câu. Mọi SIT khác đã được tự động hoá (mục tiêu D44: manual ≤ 3%).

### 2.4 AC3.7 Contingency — Option A vs Option B

| Scenario | Primary TCs | Contingency handling |
|----------|-------------|---------------------|
| **Option A (preferred): implement + mount + status route** | TC-007, TC-008 (conditional async), TC-309, TC-315, E2E-API-01…05 | N/A |
| **Option B: gỡ scaffold kèm test** | TC-316 (grep sạch references rag.ts + rag/ + suite xanh + ARCHITECTURE.md ghi lý do) | TC-007/TC-008/TC-309/E2E-API-01…05 chuyển **BLOCKED-N/A** trong TEST-REPORT với lý do "TDD chọn Option B"; RTM cập nhật mapping |

Quyết định thuộc SA Agent tại TDD (OI-02). STC v1.0 thiết kế đầy đủ cho cả hai, ưu tiên chạy Option A.

### 2.5 E2E Automation Coverage (SIT → E2E classification)

| SIT scenario type (tiềm năng) | Classification | Lý do |
|-------------------------------|----------------|-------|
| CRUD query → answer/citations qua HTTP | **E2E-API** (E2E-API-01) | Deterministic request/response |
| Refusal khi thiếu context | **E2E-API** (E2E-API-02, E2E-API-07) | Response schema kiểm chứng được |
| Auth 401/403 | **E2E-API** (E2E-API-03) | API-level check đủ |
| Validation 400 | **E2E-API** (E2E-API-04) | Deterministic |
| Async job status polling | **E2E-API** (E2E-API-05, conditional) | Poll loop automate được |
| DB row verification sau generation | **E2E-API** (E2E-API-06) | psql/sqlite3 script hoá được |
| Bộ câu hỏi mẫu DoD | **E2E-API** (E2E-API-08) + **SIT-02** ceremony | Chạy automate + ký thủ công |
| Review format/chất lượng log loop (đọc bởi người) | **SIT-01** | Human judgment về độ đọc được |
| Visual/layout verification | ⛔ N/A | Backend-only wave |

Kết quả: **2 manual SIT / 79 TC = 2.5%** — đạt mục tiêu tự động hoá tối đa của D44.

### 2.6 Entry Criteria

| # | Criterion | Verification |
|---|-----------|--------------|
| EN-1 | FSD v1.0 sign-off QA (enable test design) | Done — FSD §Sign-Off |
| EN-2 | TDD sign-off (OI-01…07 resolved: Option A/B, loop config, schema, LLM mode, async?) | ⏳ Pending — chốt trước khi execution bắt đầu |
| EN-3 | DEV code complete + unit suites xanh trong SM oracle | DEV report |
| EN-4 | UAT writable (sa4e_db_uat); prod zero-write guard active | DevOps attestation |
| EN-5 | Test stack available (`npm run db:test:up` — project sa4e-test, volume *_test_data) | Local infra |
| EN-6 | SEED-Q được SM confirm (E6 closure) | §4.3 + STC Appendix |

### 2.7 Exit Criteria

| # | Criterion | Threshold |
|---|-----------|-----------|
| EX-1 | AC pass rate (M1) | 9/9 AC pass với evidence thật; không AC nào thiếu evidence |
| EX-2 | Fabricated citations (M2) | 0 — mọi citation resolve được (M3 = 100%) |
| EX-3 | Loop boundedness (M4) | 0 query vượt giới hạn; PBT + TC-601/602 pass |
| EX-4 | Refusal correctness (M5) | 0 answer suy đoán cho query thiếu context |
| EX-5 | Dead scaffold (M6) | 0 route unmounted/mock sống sót trong /api/rag/* |
| EX-6 | Duplicate helpers (M7) | 0 wrapper mới cho 5 primitive; lint:lines pass |
| EX-7 | Automated suites | 100% pass (77/77); 0 known Critical/Major defects mở |
| EX-8 | Evidence | 9/9 evidence files tồn tại trong `documents/SA4E-462/evidence/` theo reserved paths BRD §4.4, nguồn từ build thật |
| EX-9 | TEST-REPORT.md | Verdict từng AC (PASS/PARTIAL/FAIL) + residual notes trung thực |

![Test Execution Flow](diagrams/test-execution-flow.png)
*[Edit in draw.io](diagrams/test-execution-flow.drawio)*

---
## 3. Test Scope

### 3.1 Features In Scope

| # | Feature (FSD FR) | Source AC | Priority | TCs chính |
|---|------------------|-----------|----------|-----------|
| 1 | Three-part prompt construction (FR-W4-01) — system/query/context + delimiter + source labels + token budget | AC3.1 | MUST | TC-001, TC-211, TC-212, TC-301, TC-302, PBT-03 |
| 2 | Context sufficiency evaluation (FR-W4-02) — LLM judge, JSON output, no bypass, logged | AC3.2 | MUST | TC-002, TC-206, TC-207, TC-303 |
| 3 | Bounded enough-context loop (FR-W4-03) — 4 actions (memory/rerank/filter/rewrite), dual limit, fail-soft, log từng vòng | AC3.2, AC3.3 | MUST | TC-003, TC-101…105, TC-214, TC-215, TC-304, TC-305, TC-601, TC-602, PBT-01 |
| 4 | Grounded answer generation (FR-W4-04) — answer chỉ từ context, citation markers [entry_id], language match | AC3.1, AC3.4 | MUST | TC-004, TC-208, TC-306, PBT-02 |
| 5 | Honest refusal (FR-W4-05) — "Không đủ dữ liệu" + lý do + attempted_actions, logged, nhất quán | AC3.6 | MUST | TC-006, TC-308, E2E-API-02, E2E-API-07 |
| 6 | Real citations persistence (FR-W4-06) — citations table row thật, FK check, upsert, evidence-ids reuse | AC3.4, AC3.5 | MUST | TC-005, TC-209, TC-307, TC-314, TC-702, TC-704, E2E-API-06 |
| 7 | Scaffold cleanup /api/rag/* (FR-W4-07) — implement + mount + status route (A) hoặc remove (B) | AC3.7 | MUST | TC-007, TC-008‡, TC-309, TC-315, TC-316, E2E-API-01…05 |
| 8 | Primitive reuse (FR-W4-08) — 5 primitive + BudgetGuard pattern, size gate | AC3.8 | MUST | TC-310, TC-603 |
| 9 | Test coverage & real evidence (FR-W4-09) — matrix 9 AC + UG evidence policy | AC3.9 | MUST | TC-010, TC-705, E2E-API-08, SIT-02 |
| 10 | Conversation memory thật (BR-W4-11) — KnowledgeService threads/messages/checkpoints thay stub mem_conversation | §Scope 4 | MUST | TC-009, TC-312 |
| 11 | Generator boundary documented (BR-W4-10) | §Scope 1 | MUST | TC-311 (doc check) |
| 12 | Auth + isolation non-weakening (BR-W4-12) | Out of scope note | MUST | TC-201, TC-313, TC-802 |

‡ Conditional — chỉ khi TDD chọn async path (OI-07).

### 3.2 Features Out of Scope

| # | Item | Lý do | Nơi thuộc trách nhiệm |
|---|------|-------|----------------------|
| 1 | Anti-hack hardening đầy đủ (sanitizer, quarantine, output validator, poisoning, secret masking, tenant hardening) | BRD §3.2 verbatim — Phase 3 chỉ đặt khung cơ bản (delimiter + framing) | SA4E-463 (Wave 1') — hard gate Phase 5/6 epic |
| 2 | Đổi UX/UI chat surface | BRD §3.2 — không user-facing UI mới → **E2E-UI = 0** | — |
| 3 | Vector DB / ANN optimization | BRD §3.2 | SA4E-467 (Done) |
| 4 | Reranker engine thật | FR-W4-03 ghi rõ rerank là integration point Wave 3 | SA4E-469 — TC-102 test fail-soft khi action chưa có |
| 5 | Audit trail ANSWER/CITATION đầy đủ | Chỉ khung log Phase 3 | SA4E-463 (AC4.8) |
| 6 | Release actions (version bump/tag/merge/push/VSIX) | Version freeze 1.56.0 | Epic governance |
| 7 | Prod sa4e_db write/verification | Zero-write policy | DevOps + User approval |
| 8 | Self-RAG gate / self-learning loop tiêu thụ citations | Downstream | SA4E-472/SA4E-474 |
| 9 | Prompt injection attack suites chi tiết | Khung cơ bản only | SA4E-463 |

### 3.3 Coverage Overview

![Test Coverage](diagrams/test-coverage.png)
*[Edit in draw.io](diagrams/test-coverage.drawio)*

---

## 4. Test Environment

### 4.1 Environment Requirements

| Component | Requirement | Notes |
|-----------|-------------|-------|
| Runtime | Node.js ≥ 20, TypeScript, vitest | Theo chuẩn backend |
| App under test | backend Hono server với createRagRoutes **mounted** (Option A) | Verify trước mọi run: `app.request('/api/rag/query')` không 404 |
| Test DB engine | SQLite + PostgreSQL dual-engine test stack | `npm run db:test:up` / `npm run db:test:down` — project `sa4e-test`, volume `*_test_data` (guardrail Docker volume protection) |
| UAT DB | sa4e_db_uat (writable) | Chỉ environment cho E2E/Evidence; prod sa4e_db ZERO-WRITE |
| LLM provider | Theo TDD (E4): provider thật trên UAT, hoặc recorded/deterministic provider mode được TDD tường minh hoá | Cấm "offline ngầm" — mode phải ghi trong evidence header |
| Tools | psql / sqlite3 CLI (DB verification), git (commit pathspec), `npm run lint:lines` (size gate) | — |
| Browser | Không cần (backend-only; E2E-UI = 0) | — |

### 4.2 Database & Schema Requirements

| Schema | Trạng thái baseline | Test expectation |
|--------|--------------------|------------------|
| `citations` (entry_id, cited_by, context, created_at, UNIQUE(entry_id,cited_by,context)) | **0 rows** (dbBaseline BRD §1.2) | Trước run: 0; sau generation: row thật; UNIQUE conflict → upsert (TC-314) |
| `citations` extension chunk_id/page_heading (nếu SA migrate — OI-03) | TBD-TDD | Dual-engine parity bắt buộc (TC-604); nếu không migrate → context string phải tự chứa chunk/page info (TC-406) |
| `rag_generation_jobs` (nếu async — OI-07) | TBD-TDD | Chỉ cần khi TDD chọn async; TC-008/TC-706/E2E-API-05 conditional |
| `knowledge_entries` + chunks + metadata | SEED-A corpus tái dùng (16 chunks / 8 entries — SA4E-461 Round A) | Corpus KEPT trên UAT; seed lại bằng script Wave 1 nếu test stack mới |
| `retrieval_evidence` (agent-persistence) | Cơ chế sẵn có | TC-704 assert evidence được lưu từ generation path |

### 4.3 Test Data Requirements — 7 CSV files tại `documents/SA4E-462/testdata/`

| File | Nội dung | Phục vụ |
|------|----------|--------|
| `pre-seeded-data.csv` | Baseline: 8 knowledge entries + 16 chunks (SEED-A), 1 session hội thoại 2 turns, JWT actor | Mọi TC — preconditions |
| `generation-query-testdata.csv` | Query paths: đủ-context, thiếu-context, loop-mid-exit, language match, session follow-up | TC-001…006, TC-009, TC-010, TC-101, TC-105, E2E-API-01/02 |
| `citation-testdata.csv` | Citation cases: valid, not_in_context, not_in_db, malformed, duplicate-upsert | TC-004, TC-005, TC-208, TC-209, TC-210, TC-306, TC-314, PBT-02 |
| `loop-config-testdata.csv` | Config: max_rounds 0/1/3/negative, token_budget 0/thiểu/đủ, min_segments edge | TC-215, TC-304, TC-305, TC-403, TC-404, TC-405, TC-601, TC-602, PBT-01 |
| `api-error-testdata.csv` | HTTP errors: no-JWT, invalid-JWT, empty query, >2000 chars, malformed JSON, LLM unavailable | TC-201…204, TC-205, TC-313, E2E-API-03, E2E-API-04 |
| `sample-questions-uat.csv` | **SEED-Q Wave 4** — bộ câu hỏi mẫu DoD (10 câu: answerable ×4, refusal ×2, loop ×2, boundary ×2) | TC-010, TC-705, E2E-API-08, SIT-02 |

**SEED-Q Wave 4 (proposal QA cho E6 — chờ SM confirm):**

| q_id | Câu hỏi (VI/EN) | Expected | Ghi chú |
|------|-----------------|----------|---------|
| Q1 | "Quy trình chunking tài liệu KB gồm những bước nào?" | Answer + ≥1 citation | Answerable từ SEED-A |
| Q2 | "Ai phê duyệt deploy production trong epic RAG?" | Answer + ≥1 citation | Answerable, single-fact |
| Q3 | "What is the UNIQUE constraint of the citations table?" | Answer (EN) + ≥1 citation | Language match EN |
| Q4 | "metadata của mỗi chunk lưu những gì?" | Answer + ≥1 citation | Paraphrase của Q1-domain — consistency |
| Q5 | "Chiến lược pricing của sản phẩm là gì?" | Refusal + lý do | Unanswerable — cấm suy đoán |
| Q6 | "SA4E-999 quy định gì về kiến trúc extension?" | Refusal + lý do | Tempting hallucination — content không tồn tại |
| Q7 | Follow-up trong session: "còn mục tiêu của epic đó thì sao?" | Loop (memory action) → answer | Cần conversation history từ KnowledgeService |
| Q8 | Câu hỏi chỉ trả lời được sau refinement (thiếu scope ban đầu) | loop_log ≥1 round → answer | Enough-context loop |
| Q9 | Query đúng 2000 ký tự | Accepted (200) | Boundary upper |
| Q10 | Query 2001 ký tự | 400 INVALID_QUERY | Boundary over |

### 4.4 External Dependencies

| # | Dependency | Owner | Fallback khi thiếu |
|---|-----------|-------|--------------------|
| 1 | LLM provider khả dụng (E4) | Platform team / TDD | Nếu TDD chốt offline: deterministic provider mode ghi tường minh trong evidence header; không được report như LLM thật |
| 2 | Packaged context có nhãn nguồn (E1 — Wave 2 SA4E-461) | Đã MET mức DEV | Pre-flight check trước run: segment thiếu nhãn → fail loud (WR4-5) |
| 3 | Chunk identity (E2 — Wave 1 SA4E-460) | Đã MET mức DEV | Same pre-flight |
| 4 | KnowledgeService seed (session + messages cho memory action) | QA (pre-seeded-data.csv) | Seed script trước run |
| 5 | JWT secret UAT + token mint script | DevOps (bài học SA4E-461 R16) | Mint local từ `.env.uat` — script phải có TRƯỚC run |
| 6 | TDD sign-off (EN-2) | SA Agent | ⏳ Pending — gate bắt đầu execution |

---
## 5. Test Schedule

Timeline relative (Day 0 = TDD sign-off + DEV code complete). Theo wave map epic — Wave 4 bắt đầu sau Wave 2 close-out; ngày tuyệt đối được SM ghi vào RUN-LOG khi dispatch.

| Phase | Timing (relative) | Hoạt động | Deliverable |
|-------|-------------------|-----------|-------------|
| P0 — Readiness | Day 0 | TDD sign-off (EN-2); SEED-Q SM confirm (E6); pre-flight Wave 2 labels; JWT mint script; test stack up | Readiness checklist xanh |
| P1 — Test design freeze | Day 0 | STP/STC/RTM v1.0 BA-review verdict + SM approval; delta-update nếu TDD đổi contract | Signed STP/STC/RTM |
| P2 — PBT + UT execution | Day 1 | fast-check + vitest suites của DEV chạy chính thức bởi QA; size gate | UT/PBT results + evidence |
| P3 — IT execution | Day 1–2 | Hono in-process suites (happy/alt/exception/BR/boundary); DB before/after | IT results + evidence |
| P4 — E2E-API execution | Day 2 | Server thật: happy/refusal/auth/validation/status/DB-verify + SEED-Q (E2E-API-08) | E2E results + evidence |
| P5 — SIT manual | Day 2–3 | SIT-01 log review; SIT-02 DoD ceremony với SM | SIT report + sign-off |
| P6 — Regression + metrics | Day 3 | TC-801…803; compile TEST-REPORT.md + verdict từng AC | TEST-REPORT v1.0 |
| P7 — Close-out | Day 3 | BA/SM sign-off; KB ingest; Jira transition proposal | D44 dossier hoàn chỉnh Wave 4 |

**Milestones:**

| Milestone | Điều kiện đạt |
|-----------|---------------|
| M-MS1 Test design approved | BA verdict APPROVED + SM ký STP |
| M-MS2 Automated green | 77/77 automated pass (PBT+UT+IT+E2E-API) |
| M-MS3 Evidence complete | 9/9 evidence files theo BRD §4.4 reserved paths |
| M-MS4 DoD ceremony done | SEED-Q 10/10 đúng expected (answer/refusal/loop) + SM ký |
| M-MS5 Wave 4 dossier ready | TEST-REPORT + RTM signed; 0 Critical/Major mở |

### 5.1 UAT Official Run Procedure (guarded — bài học SA4E-461 TC-709)

1. `npm run db:backup` trước mọi thao tác chạm DB (guardrail bắt buộc).
2. Verify zero-write prod: chạy probe read-only, ghi attestation vào RUN-LOG.
3. Seed corpus nếu thiếu: script Wave 1 (`chunk-seed-uat`); verify counts khớp pre-seeded-data.csv.
4. Chạy E2E-API-08 (SEED-Q) với env guards (JWT secret từ `.env.uat`); capture raw transcript.
5. DB verification citations before/after qua psql; lưu output vào evidence.
6. Corpus KEPT sau run (cleanup chỉ khi SM yêu cầu — tránh mất corpus dùng chung).

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility trong test planning/execution |
|------|------|----------------------------------------------|
| Test Lead / Executor | QA Agent | STP/STC/RTM; execution PBT/UT/IT/E2E; evidence sign-off; TEST-REPORT |
| BA Reviewer | BA Agent | Business-coverage gate (AC/BR/UC mapping 100%, semantics, edge cases, scope discipline) |
| SM / Release Owner | SM Agent | Approve strategy + ngưỡng; SEED-Q confirm; UAT run guard; RTM reservation; Jira transitions |
| SA | SA Agent | TDD resolution OI-01…07; trả lời test questions; delta-update STC nếu contract đổi |
| DEV | DEV Agent | Implement + unit suites; fix defects; cung cấp test hooks (config injection, provider mode) |
| DevOps | DevOps Agent | UAT env, test stack, JWT secret/mint, backup, zero-write attestation |
| Security | Security Agent | Verify khung anti-hack cơ bản không yếu control Wave 1'; review fake-citation/injection tests |
| Platform / DBA | Platform team | LLM provider config (E4); loop config values (OI-06) |

**Tools:**

| Tool | Mục đích |
|------|----------|
| vitest + fast-check | PBT/UT/IT runner |
| Hono `app.request()` | IT in-process |
| fetch (vitest e2e) | E2E-API |
| psql / sqlite3 | DB verification evidence |
| npm run lint:lines | Size gate (AC3.8) |
| Jira SA4E-462 + TEST-REPORT-SA4E-462.csv | Defect tracking + execution tracker |
| draw.io | Diagrams (coverage + execution flow) |

---

## 7. Risk & Mitigation

| # | Risk (từ BRD §6.1) | Test impact | Mitigation trong test plan |
|---|--------------------|-------------|----------------------------|
| TR-1 (WR4-1) | Generator boundary chưa chốt → test sai kiến trúc | High | Gate EN-2: không bắt đầu execution khi TDD chưa sign-off OI-01; TC-311 verify ARCHITECTURE.md |
| TR-2 (WR4-2) | Hallucination/citation giả không được phát hiện | High | PBT-02 closure property + TC-208 (fake → stripped) + TC-306 (FK check) + M2=0 gate |
| TR-3 (WR4-3) | Loop vô hạn/bùng nổ chi phí trong test | High | PBT-01 termination; TC-601/602 dual-limit; TC-403/404 config boundary; budget check trước action (TC-215) |
| TR-4 (WR4-4) | LLM không khả dụng → E2E treo/fail silent | High | §4.4 mode tường minh; TC-205 assert lỗi surfaced (RAG_GENERATION_FAILED, không stub); pre-flight provider ping |
| TR-5 (WR4-5) | Wave 2 context thiếu nhãn nguồn | High | Pre-flight check trước mọi run; TC-212 assert [Source: UNKNOWN] + error log (fail loud, không best-effort im lặng) |
| TR-6 (WR4-6) | Schema citations không đủ chunk/page-level | Medium | TC-406 verify context string verify được bất kể schema; TC-604 parity nếu migrate |
| TR-7 (WR4-7) | Prompt injection qua retrieved context | High | Khung cơ bản only: TC-301 delimiter + TC-302 anti-hack framing; full suites thuộc SA4E-463 (out of scope §3.2) |
| TR-8 (WR4-8) | Test chỉ assert JWT → false green | High | AC3.7 cấm tường minh; TC-315 + TC-309 assert hành vi thật; review rag.auth.test.ts upgrade |
| TR-9 (WR4-9) | Scaffold chết sống sót | Medium | TC-309/TC-315 (mount + real answer); TC-316 Option B grep sạch; M6=0 gate |
| TR-10 (WR4-10) | mem_conversation thay bằng cache giả | Medium | TC-312 + TC-009: history phải qua KnowledgeService thật; review import graph |
| TR-11 (WR4-11) | Ghi prod data khi chứng minh feature | Critical | Zero-write attestation §5.1; mọi run trên UAT/test-stack; guardrail Docker volume (cấm down -v/volume rm/prune; db:backup trước) |
| TR-12 (WR4-12) | Va chạm shared tree khi nhiều session | Medium | Commit pathspec tường minh; không add -A/commit -a; không đụng documents/SA4E-454/ + SA4E-466 |

**Risks riêng của QA process:**

| # | Risk | Mitigation |
|---|------|-----------|
| QR-1 | TDD trễ khiến STC lệch contract | STC đánh dấu TBD-TDD; delta-update v1.1 khi TDD sign-off (§1.4) |
| QR-2 | LLM output nondeterministic làm test flaky | Deterministic checks ở tầng cấu trúc (prompt/citation/loop bounds); semantic assertions giới hạn ở SEED-Q với expected class (answer/refusal) thay vì exact text |
| QR-3 | Corpus UAT bị session khác thay đổi | Snapshot counts trước run; seed script idempotent; corpus KEPT policy |

---
## 8. Defect Management

### 8.1 Severity Levels

| Severity | Định nghĩa Wave 4 | Ví dụ |
|----------|-------------------|-------|
| **Critical** | Vi phạm nghiêm trọng an toàn dữ liệu hoặc làm hỏng chức năng chính không có workaround | Ghi prod sa4e_db; citation giả được trả về user (BR-W4-05 fail); loop vô hạn treo service; prod-pose data leak |
| **Major** | Chức năng chính sai hành vi nhưng có workaround, hoặc vi phạm AC cốt lõi | Route unmounted; refusal thiếu lý do; stub sống sót (M6>0); test chỉ assert JWT (WR4-8); duplicate wrapper primitive (M7>0) |
| **Minor** | Sai hành vi phụ, không chặn AC | Log thiếu field; language mismatch trên answer phụ; warning không hiện khi citation fail |
| **Trivial** | Cosmetic, typo trong log/message | Typo trong reason string |

### 8.2 Priority Levels

| Priority | SLA fix (DEV) | Áp dụng |
|----------|---------------|---------|
| P1 | 24h | Critical — chặn mọi gate |
| P2 | 2 ngày làm việc | Major — chặn exit criteria tương ứng |
| P3 | Sprint tiếp theo | Minor |
| P4 | Backlog | Trivial |

### 8.3 Defect Lifecycle

```
New → Triaged (SM/QA xác nhận) → Open (assign DEV) → In Progress → Fixed → Verified (QA re-run TC) → Closed
                     ↑___________________________________________________|
                                   (re-open nếu verify fail)
```

- Mọi defect FAIL của TC được ghi vào `TEST-REPORT-SA4E-462.csv` (cột Defect_ID) + Jira comment SA4E-462.
- Defect tái mở tối đa 2 vòng; sau đó escalate SM (loop-constraints policy).

### 8.4 SLA per Severity (process)

| Severity | Response | Verified | Closed |
|----------|----------|----------|--------|
| Critical | < 2h | < 24h | Sau verify + attestation |
| Major | < 8h | < 48h | Sau verify |
| Minor | < 2 ngày | Sprint | Sprint |
| Trivial | Backlog | Backlog | Backlog |

---

## 9. Test Metrics & Reporting

### 9.1 Metrics mapping (BRD §4.2 M1–M8 → STC)

| Metric | Definition | Target | Measured by |
|--------|-----------|--------|-------------|
| M1 | AC pass rate AC3.1–AC3.9 với evidence thật | 9/9 | RTM.md Summary + TEST-REPORT verdict |
| M2 | Fabricated citations trả về | 0 | PBT-02 + TC-208 + TC-306 + E2E-API-06 |
| M3 | % citation resolve được về file/page/chunk | 100% | TC-406 + E2E-API-06 DB check |
| M4 | Query vượt giới hạn vòng/budget | 0 | PBT-01 + TC-601 + TC-602 |
| M5 | Query thiếu context nhận answer suy đoán | 0 | TC-006 + TC-308 + E2E-API-02/07 + SEED-Q Q5/Q6 |
| M6 | Dead scaffold sống sót | 0 | TC-309 + TC-315 (+TC-316 nếu Option B) |
| M7 | Wrapper duplicate 5 primitive | 0 | TC-310 + TC-603 (lint:lines) |
| M8 | AC có evidence theo UG policy | 9/9 | evidence/ folder audit trong TEST-REPORT |

### 9.2 Process metrics

| Metric | Công thức | Báo cáo |
|--------|-----------|---------|
| Execution progress | Executed / 79 TC | TEST-REPORT CSV daily |
| Pass rate | PASS / Executed | TEST-REPORT §1 |
| Defect density | Defects / AC | TEST-REPORT §5 |
| Automation rate | 77 automated / 79 total = 97% | Fixed by design |
| First-run pass | PASS at first execution / Executed | TEST-REPORT §1 |

### 9.3 Reporting Schedule

| Báo cáo | Khi nào | Người |
|---------|---------|-------|
| Readiness checklist | Day 0 | QA |
| Daily execution summary (CSV update) | Mỗi ngày execution | QA |
| TEST-REPORT.md v1.0 (final verdict từng AC) | P7 | QA |
| RUN-LOG entries | Mỗi milestone | SM/QA |

---

## 10. Appendix

### 10.1 Glossary

| Thuật ngữ | Định nghĩa |
|-----------|------------|
| SEED-Q Wave 4 | Bộ câu hỏi mẫu DoD (10 câu) do QA đề xuất, SM confirm — phục vụ AC3.9/DoD verification |
| SEED-A | Corpus Wave 2 tái dùng: 16 chunks / 8 entries trên UAT |
| Loop log | Entry mỗi vòng: {round, action, reason, tokens_used, sufficient} |
| Fake citation | Citation marker không map được về entry trong context hoặc DB — phải bị loại + log |
| Refusal | Response {answer: "Không đủ dữ liệu", refusal: true, reason, attempted_actions, rounds_executed, citations: []} |
| TBD-TDD | Mốc phụ thuộc TDD chưa sign-off — sẽ được liên kết khi TDD hoàn tất |
| Option A / Option B | AC3.7: implement + mount + status route / gỡ kèm test |

### 10.2 Assumptions

1. TDD sẽ chốt Option A (preferred) cho scaffold — STC thiết kế đầy đủ cho cả A và B.
2. Loop config mặc định max_rounds=3, token_budget=4000 (FSD §2.3) — được confirm/điều chỉnh tại TDD (OI-06); test đọc config, không hardcode kỳ vọng ngoài default.
3. LLM provider mode trên UAT được TDD tường minh (E4) — evidence header phải ghi mode.
4. SEED-A corpus khả dụng trên UAT; seed script idempotent.
5. Không có UI mới — mọi test là API/DB/log level.
6. Bai học SA4E-461 R16: JWT secret + token mint script phải sẵn sàng TRƯỚC run UAT.

### 10.3 Open Items (chờ TDD — sẽ delta-update STC v1.1 nếu đổi)

| OI | Câu hỏi | Ảnh hưởng test |
|----|---------|----------------|
| OI-01 | Generator boundary | TC-311 evidence location |
| OI-02 | Option A/B | TC-007/008/309/315/316 + E2E-API-01…05 active/blocked |
| OI-03 | Citations schema extension | TC-406/TC-604 assertions |
| OI-04 | LLM provider mode | E2E mode header + TC-205 |
| OI-06 | Loop config values | TC-304/305/403…405 constants |
| OI-07 | Async path | TC-008/TC-706/E2E-API-05 conditional |

### 10.4 Evidence Paths (reserved — BRD §4.4)

QA ký nhận reservations: `T-AC3.1` → `evidence/ac3.1-prompt-3part-structure.test-report.txt` · `T-AC3.2` → `evidence/ac3.2-sufficiency-loop.log` · `T-AC3.3` → `evidence/ac3.3-loop-limit.test-report.txt` · `T-AC3.4` → `evidence/ac3.4-citation-mapping.test-report.txt` · `T-AC3.5` → `evidence/ac3.5-citations-table-before-after.txt` · `T-AC3.6` → `evidence/ac3.6-refusal-reason.test-report.txt` · `T-AC3.7` → `evidence/ac3.7-rag-route-behavior.test-report.txt` · `T-AC3.8` → `evidence/ac3.8-reuse-review.md` · `T-AC3.9` → `evidence/ac3.9-test-matrix.txt`. Path reserved mà không có file thật KHÔNG tính là evidence (BRD §4.4).

---

## 11. Requirements Traceability Matrix (RTM) — Pointer

Ma trận đầy đủ: **`documents/SA4E-462/RTM.md` v1.0** — gồm:

1. Main RTM — AC3.1…AC3.9 → BRD section → FSD FR → TDD (TBD) → STC TCs → Reserved test ID → Reserved evidence path → Status
2. Business Rules Coverage — BR-W4-01…12
3. Use Cases Coverage — UC-W4-01…05
4. FR Coverage — FR-W4-01…09
5. Error Codes Coverage — AUTH_FAILED / INVALID_QUERY / RAG_GENERATION_FAILED / LOOP_EXHAUSTED (FSD §3.1.1)
6. Metrics Coverage — M1…M8
7. Entry Conditions / Open Items disposition (E3, E4, E6, OI-01…07 — trung thực)
8. Summary — coverage counts

**Coverage commitment:** 9/9 AC · 12/12 BR · 5/5 UC · 9/9 FR · 4/4 error codes · 8/8 metrics = 100% planned coverage. Status từng dòng: **PLANNED — NOT RUN** cho đến khi Phase 6 execution tạo evidence thật.

---

*End of STP — SA4E-462 v1.0 (2026-12-23). Companion: STC.md v1.0 (79 TC), RTM.md v1.0, testdata/*.csv (7 files). Next: BA review gate → SM approval → chờ TDD sign-off (EN-2) → execution Phase 6.*

## Addendum 2026-12-24 — phạm vi và môi trường test đã chạy (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Môi trường: SQLite (in-memory) + PostgreSQL `sa4e_db_uat` trong schema tách biệt (`sa4e_pg_rt_*` / `sa4e_459_gate_*`), xóa CASCADE sau mỗi lần chạy; production `sa4e_db` không bị chạm.
- Lần chạy cuối (2026-12-24 23:27, HEAD `d4ea1cef`): 9 file, 89 test đạt, 0 lỗi, 0 skip.
- Bộ test chính: tests/generation/*; M/generation/__tests__/GenerationService.citations.it.test.ts; GenerationService.antihack.it.test.ts; server/routes/__tests__/generate-routes.it.test.ts.

