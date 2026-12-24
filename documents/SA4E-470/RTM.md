# Requirements Traceability Matrix (RTM)
## SDLC-Agents-4-Enterprise — SA4E-470: Generalized CRAG for KB

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-470 |
| Title | [P1] CRAG tổng quát cho KB: Retrieval Evaluator + Query Rewrite + Fallback mở rộng (không chỉ Pega) |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related STP | STP-v1.0-SA4E-470.docx |
| Related STC | STC-v1.0-SA4E-470.docx |

---

## 1. Acceptance Criteria Traceability

| AC ID | Description | Source | Test Cases | Test Level | Status |
|-------|-------------|--------|------------|------------|--------|
| AC-D.1 | Evaluator có ngưỡng + log điểm | BRD §4, FSD §3.2 | PBT-01..04, UT-01..25, IT-01..06, IT-33, E2E-API-01..06, E2E-API-22 | PBT, UT, IT, E2E-API | ✅ Covered |
| AC-D.2 | Câu hỏi paraphrase ngoài Pega nhưng có trong KB → trả đúng kết quả (đo trước/sau) | BRD §4, FSD §3.1 | IT-01..06, IT-18, IT-19, IT-33, E2E-API-01..06, E2E-API-20..22 | IT, E2E-API | ✅ Covered |
| AC-D.3 | Ngoài phạm vi → lý do cụ thể + nguồn đã thử | BRD §4, FSD §3.1.4 | IT-06, IT-17, IT-34, E2E-API-06, E2E-API-09, E2E-API-23 | IT, E2E-API | ✅ Covered |
| AC-D.4 | Fallback chain đúng thứ tự + log nguồn | BRD §4, FSD §3.4 | PBT-07,08, UT-51..70, IT-03..05, IT-20..22, E2E-API-03..05, E2E-API-26 | PBT, UT, IT, E2E-API | ✅ Covered |
| AC-D.5 | Rewrite giới hạn vòng + budget | BRD §4, FSD §3.3 | PBT-05,06, UT-26..50, IT-02, IT-29,30, E2E-API-02, E2E-API-24 | PBT, UT, IT, E2E-API | ✅ Covered |
| AC-D.6 | Dưới ngưỡng → gắn nhãn "không đủ dữ liệu", không suy đoán | BRD §4, FSD §3.1 | IT-06, IT-17, IT-34, E2E-API-06, E2E-API-09, E2E-API-23 | IT, E2E-API | ✅ Covered |
| AC-D.7 | Composite score còn là tie-breaker | BRD §4, FSD §3.1.3 | UT-11, IT-13, E2E-API-18 | UT, IT, E2E-API | ✅ Covered |
| AC-D.8 | Unit + integration test từng nhánh | BRD §4, FSD §3.1 | All UT, IT, E2E-API test cases | UT, IT, E2E-API | ✅ Covered |
| AC-D.9 | Số đo tự động | BRD §4, FSD §3.1 | IT-33..38, E2E-API-22..27 | IT, E2E-API | ✅ Covered |

---

## 2. Use Case Traceability

| UC ID | Description | Source | Test Cases | Test Level | Status |
|-------|-------------|--------|------------|------------|--------|
| UC-CRAG-001 | Retrieval Evaluation & Corrective Loop (Main Flow) | FSD §3.1.2 | IT-01..07, IT-17, E2E-API-01..07, E2E-API-19 | IT, E2E-API | ✅ Covered |
| UC-CRAG-002 | Retrieval Evaluator (Sub-flow) | FSD §3.2.2 | UT-01..25, IT-01, IT-02, IT-31, IT-32, E2E-API-01 | UT, IT, E2E-API | ✅ Covered |
| UC-CRAG-003 | Query Rewriter (Sub-flow) | FSD §3.3.2 | UT-26..50, IT-02, IT-29..30, IT-31, IT-32, E2E-API-02 | UT, IT, E2E-API | ✅ Covered |
| UC-CRAG-004 | Fallback Chain (Terminal Flow) | FSD §3.4.2 | UT-51..70, IT-03..06, IT-20..22, IT-23..25, E2E-API-03..06 | UT, IT, E2E-API | ✅ Covered |

---

## 3. Business Rule Traceability

### 3.1 CRAG Core Rules

| BR ID | Description | Source | Test Cases | Test Level | Status |
|-------|-------------|--------|------------|------------|--------|
| BR-CRAG-01 | Evaluator threshold configurable; default 0.65 | FSD §3.1.3 | UT-10..12, IT-14, E2E-API-12 | UT, IT, E2E-API | ✅ Covered |
| BR-CRAG-02 | Max rewrite rounds = 3; token budget = 500 | FSD §3.1.3 | UT-29,30,40,41, IT-29,30, E2E-API-13,14 | UT, IT, E2E-API | ✅ Covered |
| BR-CRAG-03 | Fallback activates on score < threshold (not only zero hits) | FSD §3.1.3 | IT-03..06, E2E-API-03..06 | IT, E2E-API | ✅ Covered |
| BR-CRAG-04 | Fallback chain order FIXED: KB semantic → code_search → kb_graph_query | FSD §3.1.3 | PBT-07, UT-58, IT-03..05 | PBT, UT, IT | ✅ Covered |
| BR-CRAG-05 | Every not-found returns structured response (reason + sources) | FSD §3.1.3 | UT-54, IT-06, IT-17, E2E-API-06,09 | UT, IT, E2E-API | ✅ Covered |
| BR-CRAG-06 | Composite score remains tie-breaker | FSD §3.1.3 | PBT-11, UT-11, IT-13, E2E-API-18 | PBT, UT, IT, E2E-API | ✅ Covered |
| BR-CRAG-07 | All CRAG decisions auditable with actor attribution | FSD §3.1.3 | UT-09,17,18,35,36,38,48,65,69, IT-11, IT-12, E2E-API-16,17 | UT, IT, E2E-API | ✅ Covered |
| BR-CRAG-08 | No PII in rewrite variants, evaluator logs, fallback logs | FSD §3.1.3 | UT-16,36,50,68, IT-12, E2E-API-16 | UT, IT, E2E-API | ✅ Covered |
| BR-CRAG-09 | Fail-closed project/scope isolation on every CRAG leg | FSD §3.1.3 | UT-17,35,65,77,78, IT-08..10, IT-26, E2E-API-08,19 | UT, IT, E2E-API | ✅ Covered |
| BR-CRAG-10 | H6 flag gates entire corrective path | FSD §3.1.3 | IT-07, E2E-API-07 | IT, E2E-API | ✅ Covered |

### 3.2 Retrieval Evaluator Rules

| BR ID | Description | Source | Test Cases | Test Level | Status |
|-------|-------------|--------|------------|------------|--------|
| BR-EVAL-01 | Heuristic formula: 0.6*cosSim + 0.2*rankBonus + 0.2*diversity | FSD §3.2.3 | PBT-01..04, UT-01..04, UT-21..25 | PBT, UT | ✅ Covered |
| BR-EVAL-02 | Default threshold = 0.65 (configurable) | FSD §3.2.3 | UT-10..12, IT-14 | UT, IT | ✅ Covered |
| BR-EVAL-03 | LLM grader OPTIONAL; heuristic default | FSD §3.2.3 | UT-05..08, IT-31, IT-32 | UT, IT | ✅ Covered |
| BR-EVAL-04 | LLM grader: 2s timeout, 200 token budget | FSD §3.2.3 | UT-06..08, IT-31, IT-32 | UT, IT | ✅ Covered |
| BR-EVAL-05 | Every evaluation logs structured audit event | FSD §3.2.3 | UT-09,13, IT-11, E2E-API-17 | UT, IT, E2E-API | ✅ Covered |
| BR-EVAL-06 | No PII in evaluator logs; query hashed | FSD §3.2.3 | UT-16, IT-12, E2E-API-16 | UT, IT, E2E-API | ✅ Covered |

### 3.3 Query Rewriter Rules

| BR ID | Description | Source | Test Cases | Test Level | Status |
|-------|-------------|--------|------------|------------|--------|
| BR-REWRITE-01 | Max rewrite rounds = 3 (configurable) | FSD §3.3.3 | PBT-05, UT-29,40, IT-30, E2E-API-13 | PBT, UT, IT, E2E-API | ✅ Covered |
| BR-REWRITE-02 | Total token budget = 500 (configurable) | FSD §3.3.3 | PBT-06, UT-30,37,41, IT-29, E2E-API-14 | PBT, UT, IT, E2E-API | ✅ Covered |
| BR-REWRITE-03 | Heuristic strategies: R1=synonym, R2=decomposition, R3=generalization | FSD §3.3.3 | UT-26..28,39,42..44 | UT | ✅ Covered |
| BR-REWRITE-04 | LLM rewrite OPTIONAL; heuristic default | FSD §3.3.3 | UT-32..34, IT-31, IT-32 | UT, IT | ✅ Covered |
| BR-REWRITE-05 | Every rewrite variant re-binds project predicate | FSD §3.3.3 | UT-35,77,78, IT-09 | UT, IT | ✅ Covered |
| BR-REWRITE-06 | No PII in rewrite variants/logs | FSD §3.3.3 | UT-36, IT-12, E2E-API-16 | UT, IT, E2E-API | ✅ Covered |
| BR-REWRITE-07 | Rewrite events auditable with actor attribution | FSD §3.3.3 | UT-38,48, IT-11, E2E-API-17 | UT, IT, E2E-API | ✅ Covered |

### 3.4 Fallback Chain Rules

| BR ID | Description | Source | Test Cases | Test Level | Status |
|-------|-------------|--------|------------|------------|--------|
| BR-FALLBACK-01 | Fallback order FIXED: KB semantic → code_search → kb_graph_query | FSD §3.4.3 | PBT-07, UT-58 | PBT, UT | ✅ Covered |
| BR-FALLBACK-02 | First leg with results wins; subsequent NOT attempted | FSD §3.4.3 | PBT-07, UT-51..53 | PBT, UT | ✅ Covered |
| BR-FALLBACK-03 | KB Graph Query removes Pega-only gate (generalized) | FSD §3.4.3 | UT-63, IT-18, IT-22, E2E-API-20 | UT, IT, E2E-API | ✅ Covered |
| BR-FALLBACK-04 | Every leg logs: leg, attempted, resultsFound, sourceUsed, error | FSD §3.4.3 | UT-51..57,66, IT-11 | UT, IT | ✅ Covered |
| BR-FALLBACK-05 | Fallback results carry matchType: vector_fallback\|code_fallback\|graph_fallback | FSD §3.4.3 | UT-59, IT-20..22 | UT, IT | ✅ Covered |
| BR-FALLBACK-06 | Structured refusal includes: reason, sourcesTried[], evaluatorScore, rewriteTrace, fallbackTrace | FSD §3.4.3 | PBT-08, UT-54,60, IT-06, E2E-API-06 | PBT, UT, IT, E2E-API | ✅ Covered |
| BR-FALLBACK-07 | Fail-closed project/scope isolation on EVERY fallback leg | FSD §3.4.3 | UT-65, IT-10 | UT, IT | ✅ Covered |
| BR-FALLBACK-08 | No PII in fallback logs | FSD §3.4.3 | UT-68, IT-12, E2E-API-16 | UT, IT, E2E-API | ✅ Covered |
| BR-FALLBACK-09 | Fallback events auditable with actor attribution | FSD §3.4.3 | UT-66,67,69, IT-11, E2E-API-17 | UT, IT, E2E-API | ✅ Covered |

---

## 4. Data Specification Traceability

| Data Element | Source | Test Cases | Test Level | Status |
|--------------|--------|------------|------------|--------|
| SearchRequest (query, projectId, options) | FSD §3.1.4 | IT-26, E2E-API-19 | IT, E2E-API | ✅ Covered |
| EvaluatorDecision (score, verdict, threshold, mode) | FSD §4.2 | UT-01..25, IT-01..06, E2E-API-01..06 | UT, IT, E2E-API | ✅ Covered |
| RewriteRound (round, originalQueryHash, rewrittenQueryHash, tokenCost, strategy) | FSD §4.2 | UT-26..50, IT-02, E2E-API-02 | UT, IT, E2E-API | ✅ Covered |
| FallbackLeg (leg, attempted, resultsFound, sourceUsed, error, matchType) | FSD §4.2 | UT-51..70, IT-03..05, E2E-API-03..05 | UT, IT, E2E-API | ✅ Covered |
| StructuredRefusal (reason, sourcesTried, evaluatorScore, rewriteRounds, fallbackLegsAttempted) | FSD §4.2 | UT-54, IT-06, IT-17, E2E-API-06 | UT, IT, E2E-API | ✅ Covered |
| SearchResult Extended (compositeScore, matchType, contributing, cragTrace) | FSD §4.2 | IT-13, IT-15, E2E-API-10,18 | IT, E2E-API | ✅ Covered |

---

## 5. Integration Specification Traceability

| Integration | Source | Test Cases | Test Level | Status |
|-------------|--------|------------|------------|--------|
| HybridSearchService → CRAG (RRF fused results) | FSD §5.1 | IT-01..06, IT-23, IT-41 | IT | ✅ Covered |
| CRAG → code_search / search_symbols (MCP) | FSD §5.2 | UT-62, IT-21, IT-24, E2E-API-04 | UT, IT, E2E-API | ✅ Covered |
| CRAG → kb_graph_query (MCP, generalized) | FSD §5.3 | UT-63,64, IT-22, IT-25, E2E-API-05,20 | UT, IT, E2E-API | ✅ Covered |
| CRAG → Governed Audit (B-22) | FSD §5.4 | UT-09,17,18,35,36,38,48,65,66,67,69, IT-11, IT-12, E2E-API-16,17 | UT, IT, E2E-API | ✅ Covered |

---

## 6. Non-Functional Requirement Traceability

| NFR ID | Description | Source | Test Cases | Test Level | Status |
|--------|-------------|--------|------------|------------|--------|
| M-470.1 | Evaluation coverage: 100% searches log evaluator score | BRD §2 | IT-33, E2E-API-22 | IT, E2E-API | ✅ Covered |
| M-470.2 | Before/after correctness on eval set (≥30 VN questions) | BRD §2 | IT-33, E2E-API-22 | IT, E2E-API | ✅ Covered |
| M-470.3 | Silent-empty rate = 0 | BRD §2 | IT-34, E2E-API-23 | IT, E2E-API | ✅ Covered |
| M-470.4 | Loop boundedness: max rounds ≤ 3, 0 budget violations | BRD §2 | IT-35, E2E-API-24 | IT, E2E-API | ✅ Covered |
| M-470.5 | Latency overhead: p95 added latency ≤ threshold | BRD §2 | IT-36, E2E-API-25 | IT, E2E-API | ✅ Covered |
| M-470.6 | Fallback observability: 100% sourceUsed logged | BRD §2 | IT-37, E2E-API-26 | IT, E2E-API | ✅ Covered |
| M-470.7 | Isolation/code-path regression: 0 failed/skipped | BRD §2 | IT-38, E2E-API-27 | IT, E2E-API | ✅ Covered |
| Constraint K3 | Fail-closed isolation on every CRAG leg | BRD §3.4 | UT-17,35,65,77,78, IT-08..10, IT-26, E2E-API-08,19 | UT, IT, E2E-API | ✅ Covered |
| Constraint K4 | Bounded loops; LLM optional; no unbounded burst | BRD §3.4 | UT-29,30,40,41, UT-05..08,32..34, IT-29..32 | UT, IT | ✅ Covered |
| Constraint K5 | H6 non-exposure; CRAG behind hybrid flag | BRD §3.4 | IT-07, E2E-API-07 | IT, E2E-API | ✅ Covered |
| Constraint K6 | B-19: No PII/secrets in logs/embeddings | BRD §3.4 | UT-16,36,50,68, IT-12, E2E-API-16 | UT, IT, E2E-API | ✅ Covered |
| Constraint K7 | B-22: Actor-attributed audit for CRAG decisions | BRD §3.4 | UT-09,17,18,35,36,38,48,65,66,67,69, IT-11, E2E-API-17 | UT, IT, E2E-API | ✅ Covered |
| Constraint K11 | Output contract change governed; structured envelope | BRD §3.4 | IT-17, IT-39, E2E-API-06,09,28 | IT, E2E-API | ✅ Covered |

---

## 7. Error Code Traceability

| Error Code | Description | Source | Test Cases | Test Level | Status |
|------------|-------------|--------|------------|------------|--------|
| NOT_ENOUGH_DATA | All CRAG legs exhausted; structured refusal | FSD §3.1.6, TDD §5.2.4 | IT-06, IT-17, IT-34, E2E-API-06,09,23 | IT, E2E-API | ✅ Covered |
| PROJECT_CONTEXT_REQUIRED | Missing/invalid projectId (IC-52 gate) | FSD §3.1.6, TDD §5.2.5 | IT-26, E2E-API-19 | IT, E2E-API | ✅ Covered |
| LLM_TIMEOUT | LLM grader/rewrite timeout → fallback to heuristic | FSD §3.2.2 EF-1, §3.3.2 EF-1 | UT-06,07,33,34 | UT | ✅ Covered |
| LLM_RATE_LIMITED | LLM rate limited → fallback to heuristic | FSD §3.2.2 EF-2 | UT-07 | UT | ✅ Covered |

---

## 8. Configuration Traceability

| Config Key | Env Var | Default | Test Cases | Test Level | Status |
|------------|---------|---------|------------|------------|--------|
| crag.evaluator.threshold | CRAG_EVALUATOR_THRESHOLD | 0.65 | UT-10..12, UT-71,72, IT-14, E2E-API-12 | UT, IT, E2E-API | ✅ Covered |
| crag.evaluator.mode | CRAG_EVALUATOR_MODE | heuristic | UT-05..08, UT-71,72, IT-31,32 | UT, IT | ✅ Covered |
| crag.rewrite.maxRounds | CRAG_REWRITE_MAX_ROUNDS | 3 | UT-29,40, UT-71,72, IT-30, E2E-API-13 | UT, IT, E2E-API | ✅ Covered |
| crag.rewrite.tokenBudget | CRAG_REWRITE_TOKEN_BUDGET | 500 | UT-30,37,41, UT-71,72, IT-29, E2E-API-14 | UT, IT, E2E-API | ✅ Covered |
| crag.fallback.enabled | CRAG_FALLBACK_ENABLED | true | UT-71,72, IT-14, E2E-API-15 | UT, IT, E2E-API | ✅ Covered |
| isHybridSearchEnabled() | KB_HYBRID_SEARCH_ENABLED | 0 (H6 dark) | IT-07, E2E-API-07 | IT, E2E-API | ✅ Covered |

---

## 9. Coverage Summary

| Category | Total Requirements | Covered | Coverage % |
|----------|-------------------|---------|------------|
| Acceptance Criteria | 9 | 9 | 100% |
| Use Cases | 4 | 4 | 100% |
| Business Rules (Core) | 10 | 10 | 100% |
| Business Rules (Evaluator) | 6 | 6 | 100% |
| Business Rules (Rewriter) | 7 | 7 | 100% |
| Business Rules (Fallback) | 9 | 9 | 100% |
| Data Specifications | 6 | 6 | 100% |
| Integration Specifications | 4 | 4 | 100% |
| Non-Functional Requirements | 14 | 14 | 100% |
| Error Codes | 4 | 4 | 100% |
| Configuration Keys | 6 | 6 | 100% |
| **Overall** | **79** | **79** | **100%** |

---

## 10. Test Execution Status Tracking

| Test ID | Test Title | Level | Planned | Executed | Passed | Failed | Blocked | Evidence Path |
|---------|------------|-------|---------|----------|--------|--------|---------|---------------|
| PBT-01 | Heuristic Score Bounds | PBT | ✅ | | | | | |
| PBT-02 | Heuristic Score Monotonicity — Cosine | PBT | ✅ | | | | | |
| PBT-03 | Heuristic Score Monotonicity — Rank | PBT | ✅ | | | | | |
| PBT-04 | Heuristic Score Monotonicity — Diversity | PBT | ✅ | | | | | |
| PBT-05 | Rewrite Round Bound Enforcement | PBT | ✅ | | | | | |
| PBT-06 | Rewrite Token Budget Enforcement | PBT | ✅ | | | | | |
| PBT-07 | Fallback Chain Order Preservation | PBT | ✅ | | | | | |
| PBT-08 | Fallback Exhaustion → Structured Refusal | PBT | ✅ | | | | | |
| PBT-09 | Query Hash Consistency | PBT | ✅ | | | | | |
| PBT-10 | Project Predicate Re-binding | PBT | ✅ | | | | | |
| PBT-11 | Composite Score Unchanged | PBT | ✅ | | | | | |
| PBT-12 | Empty Results → Immediate FAIL | PBT | ✅ | | | | | |
| UT-01..25 | Retrieval Evaluator Unit Tests | UT | ✅ | | | | | |
| UT-26..50 | Query Rewriter Unit Tests | UT | ✅ | | | | | |
| UT-51..70 | Fallback Chain Unit Tests | UT | ✅ | | | | | |
| UT-71..85 | Config & Utilities Unit Tests | UT | ✅ | | | | | |
| IT-01..42 | Integration Tests | IT | ✅ | | | | | |
| E2E-API-01..28 | E2E-API Tests | E2E-API | ✅ | | | | | |
| E2E-UI-01..08 | E2E-UI Tests | E2E-UI | ✅ | | | | | |
| SIT-01..15 | Manual Exploratory Tests | SIT | ✅ | | | | | |

---

*End of RTM — SA4E-470 v1.0 (Draft).*

## Addendum 2026-12-24 — ma trận truy vết AC → test → kết quả (SA4E-459 Wave D, HEAD `d4ea1cef`)
| AC | Verdict | Code | Test | Ghi chú |
|---|---|---|---|---|
| D.1 Ngưỡng + log điểm | PASS | `M/crag/*`, `kbRag.cragThreshold` | `crag-branches.test.ts` "D.1" | |
| D.2 Paraphrase ngoài Pega trước/sau | PASS | `QueryRewriter.ts` | `crag-search.it.test.ts`, `crag-eval.test.ts`, `evidence/crag-eval.md` | |
| D.3 / D.6 Ngoài scope ⇒ "không đủ dữ liệu" + lý do + nguồn | PASS | `crag-search.ts` | `crag-branches.test.ts` "D.3/D.6"; lời gọi thật (UG §3) | |
| D.4 Thứ tự fallback + log nguồn | PASS | `FallbackChain.ts` | "D.4" tests | |
| D.5 Giới hạn vòng + budget | PASS | | "D.5" | |
| D.6 lỗi thật không bị che (B1-1) | PASS | `crag-search.ts` (`c45834f4`) | "B1-1" unit + IT | |
| D.7 Tie-breaker | PASS | | "D.7" | |
| D.8 UT + IT mỗi nhánh + PG | PASS | | `crag-pg.test.ts` (PG) | |
| D.9 Số đo bằng harness | PASS | `npm run kb:crag:eval` | `crag-eval.test.ts` | |

