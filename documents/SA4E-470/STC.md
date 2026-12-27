# Software Test Cases (STC)
## SDLC-Agents-4-Enterprise — SA4E-470: Generalized CRAG for KB — Retrieval Evaluator + Query Rewrite + Extended Fallback (Not Pega-Only)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-470 |
| Title | [P1] CRAG tổng quát cho KB: Retrieval Evaluator + Query Rewrite + Fallback mở rộng (không chỉ Pega) |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related STP | STP-v1.0-SA4E-470.docx |
| Related FSD | FSD-v1.0-SA4E-470.docx |
| Related TDD | TDD-v1.0-SA4E-470.docx |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initiate document — auto-generated from FSD use cases and business rules |

---

## Test Case Summary

| Category | ID Range | Count | Priority |
|----------|----------|-------|----------|
| Property-Based Testing | PBT-01 to PBT-12 | 12 | High |
| Unit Testing — Retrieval Evaluator | UT-01 to UT-25 | 25 | High |
| Unit Testing — Query Rewriter | UT-26 to UT-50 | 25 | High |
| Unit Testing — Fallback Chain | UT-51 to UT-70 | 20 | High |
| Unit Testing — Config & Utilities | UT-71 to UT-85 | 15 | High |
| Integration Testing | IT-01 to IT-42 | 42 | High |
| E2E-API Testing | E2E-API-01 to E2E-API-28 | 28 | High |
| E2E-UI Testing | E2E-UI-01 to E2E-UI-08 | 8 | Medium |
| SIT (Manual Exploratory) | SIT-01 to SIT-15 | 15 | Medium |

---

## 1. Property-Based Testing (PBT)

### PBT-01: Heuristic Score Bounds

| Field | Value |
|-------|-------|
| **ID** | PBT-01 |
| **Priority** | High |
| **Type** | Property-Based (fast-check) |
| **Requirement** | BR-EVAL-01 |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.pbt.test.ts` |

**Property**: For any valid query and non-empty fusedResults, `heuristicScore(query, fusedResults)` returns a number in range [0, 1].

**Test Data**: fast-check generates random queries (1-500 chars) and random FusedResult arrays (1-20 results with random embeddings, matchTypes, ranks).

**Expected**: Score is always finite, 0 ≤ score ≤ 1.

---

### PBT-02: Heuristic Score Monotonicity — Cosine Similarity

| Field | Value |
|-------|-------|
| **ID** | PBT-02 |
| **Priority** | High |
| **Type** | Property-Based (fast-check) |
| **Requirement** | BR-EVAL-01 |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.pbt.test.ts` |

**Property**: When query embedding equals result centroid, cosine similarity = 1.0 → score ≥ 0.6 (since 0.6 * 1.0 + 0.2 * rankBonus + 0.2 * diversity ≥ 0.6).

**Test Data**: fast-check generates query embedding and result centroid that are identical.

**Expected**: `heuristicScore ≥ 0.6`.

---

### PBT-03: Heuristic Score Monotonicity — Rank Bonus

| Field | Value |
|-------|-------|
| **ID** | PBT-03 |
| **Priority** | Medium |
| **Type** | Property-Based (fast-check) |
| **Requirement** | BR-EVAL-01 |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.pbt.test.ts` |

**Property**: For fixed cosine similarity and diversity, score increases as rankPosition decreases (better rank → higher rankBonus).

**Test Data**: fast-check varies rankPosition from 1 to N while keeping other factors constant.

**Expected**: Score at rankPosition=1 ≥ score at rankPosition=N.

---

### PBT-04: Heuristic Score Monotonicity — MatchType Diversity

| Field | Value |
|-------|-------|
| **ID** | PBT-04 |
| **Priority** | Medium |
| **Type** | Property-Based (fast-check) |
| **Requirement** | BR-EVAL-01 |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.pbt.test.ts` |

**Property**: For fixed cosine similarity and rank, score increases as unique matchTypes / totalResults increases.

**Test Data**: fast-check varies matchType distribution from all-same to all-different.

**Expected**: Score with all-different ≥ score with all-same.

---

### PBT-05: Rewrite Round Bound Enforcement

| Field | Value |
|-------|-------|
| **ID** | PBT-05 |
| **Priority** | High |
| **Type** | Property-Based (fast-check) |
| **Requirement** | BR-REWRITE-01 |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.pbt.test.ts` |

**Property**: For any input, `rewriteQuery` never executes more than `maxRounds` rounds.

**Test Data**: fast-check generates random `maxRounds` (1-10), `tokenBudget` (100-2000), and query strings.

**Expected**: Number of rewrite rounds ≤ `maxRounds`.

---

### PBT-06: Rewrite Token Budget Enforcement

| Field | Value |
|-------|-------|
| **ID** | PBT-06 |
| **Priority** | High |
| **Type** | Property-Based (fast-check) |
| **Requirement** | BR-REWRITE-02 |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.pbt.test.ts` |

**Property**: Total token cost across all rounds never exceeds `tokenBudget`.

**Test Data**: fast-check generates random tokenBudget (100-2000) and strategies that produce varying token costs.

**Expected**: Sum of tokenCost across all rounds ≤ `tokenBudget`.

---

### PBT-07: Fallback Chain Order Preservation

| Field | Value |
|-------|-------|
| **ID** | PBT-07 |
| **Priority** | High |
| **Type** | Property-Based (fast-check) |
| **Requirement** | BR-FALLBACK-01, BR-FALLBACK-02 |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.pbt.test.ts` |

**Property**: Fallback legs are attempted in fixed order: kb_semantic → code_search → kb_graph_query. If leg N returns results, leg N+1 is never attempted.

**Test Data**: fast-check generates random result counts for each leg (0-10).

**Expected**: Legs attempted in order; first leg with results > 0 wins; subsequent legs not attempted.

---

### PBT-08: Fallback Chain Exhaustion → Structured Refusal

| Field | Value |
|-------|-------|
| **ID** | PBT-08 |
| **Priority** | High |
| **Type** | Property-Based (fast-check) |
| **Requirement** | BR-FALLBACK-06, BR-CRAG-05 |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.pbt.test.ts` |

**Property**: When all three fallback legs return 0 results (or error), output is StructuredRefusal with all fields populated.

**Test Data**: fast-check generates scenarios where all legs return empty/error.

**Expected**: `success=false`; `reason` contains "Không đủ dữ liệu"; `sourcesTried` includes all 3 legs + hybrid_rrf + rewrite rounds; `evaluatorScore`, `threshold`, `rewriteTrace`, `fallbackTrace` all present.

---

### PBT-09: Query Hash Consistency (B-19 Masking)

| Field | Value |
|-------|-------|
| **ID** | PBT-09 |
| **Priority** | High |
| **Type** | Property-Based (fast-check) |
| **Requirement** | BR-EVAL-06, BR-REWRITE-06, BR-FALLBACK-08 |
| **File** | `backend/src/modules/memory/search/__tests__/masking.pbt.test.ts` |

**Property**: `hashQuery(query)` returns deterministic 16-char hex string; identical queries produce identical hashes; different queries (with high probability) produce different hashes.

**Test Data**: fast-check generates random queries including PII patterns (emails, phones, IDs).

**Expected**: Hash is 16 hex chars; deterministic; no raw query in audit logs.

---

### PBT-10: Project Predicate Re-binding (Fail-Closed)

| Field | Value |
|-------|-------|
| **ID** | PBT-10 |
| **Priority** | Critical |
| **Type** | Property-Based (fast-check) |
| **Requirement** | BR-CRAG-09, BR-REWRITE-05, BR-FALLBACK-07 |
| **File** | `backend/src/modules/memory/search/__tests__/isolation.pbt.test.ts` |

**Property**: Every rewritten query variant and every fallback leg execution includes the projectId predicate.

**Test Data**: fast-check generates random projectIds and queries.

**Expected**: All re-searched queries and fallback calls contain project scope binding.

---

### PBT-11: Composite Score Unchanged by CRAG

| Field | Value |
|-------|-------|
| **ID** | PBT-11 |
| **Priority** | High |
| **Type** | Property-Based (fast-check) |
| **Requirement** | BR-CRAG-06 |
| **File** | `backend/src/modules/memory/search/__tests__/composite-scorer.pbt.test.ts` |

**Property**: CRAG does not modify compositeScore calculation; results from fallback legs receive compositeScore from CompositeScorer same as hybrid results.

**Test Data**: fast-check generates results from different sources (hybrid, fallback legs).

**Expected**: compositeScore computed identically regardless of source; tie-breaker preserved.

---

### PBT-12: Empty Fused Results → Immediate FAIL

| Field | Value |
|-------|-------|
| **ID** | PBT-12 |
| **Priority** | High |
| **Type** | Property-Based (fast-check) |
| **Requirement** | BR-EVAL-01 (EF-3) |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.pbt.test.ts` |

**Property**: When `fusedResults.length === 0`, evaluator returns `score=0, verdict=FAIL` immediately without embedding computation.

**Test Data**: fast-check generates empty result arrays.

**Expected**: score=0, verdict=FAIL, mode='heuristic-empty', no embedding call.

---

## 2. Unit Testing — Retrieval Evaluator (UT-01 to UT-25)

### UT-01: Heuristic Evaluator — Happy Path PASS

| Field | Value |
|-------|-------|
| **ID** | UT-01 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | UC-CRAG-002, BR-EVAL-01, BR-EVAL-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_heuristic_pass()` |

**Preconditions**: 
- HybridSearchService returns 5 fused results with high cosine similarity (0.85)
- Threshold = 0.65 (default)
- Mode = heuristic

**Test Steps**:
1. Call `evaluateRetrieval({ query: "tìm hiểu Rule-Obj-Flow", fusedResults: highQualityResults, threshold: 0.65, mode: 'heuristic' })`
2. Verify response

**Expected Result**:
- `score ≥ 0.65`
- `verdict = 'PASS'`
- `threshold = 0.65`
- `mode = 'heuristic'`
- Audit log event `crag.evaluator` with `verdict: 'PASS'`

---

### UT-02: Heuristic Evaluator — Happy Path FAIL

| Field | Value |
|-------|-------|
| **ID** | UT-02 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | UC-CRAG-002, BR-EVAL-01, BR-EVAL-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_heuristic_fail()` |

**Preconditions**: 
- HybridSearchService returns 5 fused results with low cosine similarity (0.3)
- Threshold = 0.65 (default)
- Mode = heuristic

**Test Steps**:
1. Call `evaluateRetrieval({ query: "câu hỏi ngoài phạm vi", fusedResults: lowQualityResults, threshold: 0.65, mode: 'heuristic' })`
2. Verify response

**Expected Result**:
- `score < 0.65`
- `verdict = 'FAIL'`
- `threshold = 0.65`
- `mode = 'heuristic'`
- Audit log event `crag.evaluator` with `verdict: 'FAIL'`

---

### UT-03: Heuristic Evaluator — Empty Results Immediate FAIL

| Field | Value |
|-------|-------|
| **ID** | UT-03 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | UC-CRAG-002 EF-3, BR-EVAL-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_empty_results()` |

**Preconditions**: 
- fusedResults = []

**Test Steps**:
1. Call `evaluateRetrieval({ query: "any query", fusedResults: [], threshold: 0.65, mode: 'heuristic' })`
2. Verify response

**Expected Result**:
- `score = 0`
- `verdict = 'FAIL'`
- `mode = 'heuristic-empty'`
- No embedding service called

---

### UT-04: Heuristic Evaluator — Score Components Verification

| Field | Value |
|-------|-------|
| **ID** | UT-04 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-EVAL-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_score_breakdown()` |

**Preconditions**: 
- Results with known embeddings allowing manual score calculation
- Cosine similarity = 0.8, rankPosition = 1/5, matchType diversity = 3/5

**Test Steps**:
1. Call `heuristicScore(query, results)` directly
2. Verify: 0.6*0.8 + 0.2*(1-1/5) + 0.2*(3/5) = 0.48 + 0.16 + 0.12 = 0.76

**Expected Result**: Score = 0.76 (±0.001 floating point)

---

### UT-05: LLM Grader — Success Path

| Field | Value |
|-------|-------|
| **ID** | UT-05 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | UC-CRAG-002 AF-2, BR-EVAL-03, BR-EVAL-04 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_llm_grader_success()` |

**Preconditions**: 
- Mode = 'llm'
- Mock LLM returns score 0.78
- Threshold = 0.65

**Test Steps**:
1. Call `evaluateRetrieval({ query, fusedResults, threshold: 0.65, mode: 'llm' })`
2. Verify response

**Expected Result**:
- `score = 0.78`
- `verdict = 'PASS'`
- `mode = 'llm'`
- Audit log `mode: 'llm'`

---

### UT-06: LLM Grader — Timeout Fallback to Heuristic

| Field | Value |
|-------|-------|
| **ID** | UT-06 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | UC-CRAG-002 EF-1, BR-EVAL-04 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_llm_timeout_fallback()` |

**Preconditions**: 
- Mode = 'llm'
- Mock LLM hangs > 2s
- Threshold = 0.65

**Test Steps**:
1. Call `evaluateRetrieval({ query, fusedResults, threshold: 0.65, mode: 'llm' })`
2. Verify fallback to heuristic

**Expected Result**:
- `mode = 'heuristic-fallback'`
- Score computed via heuristic
- Audit log `mode: 'heuristic-fallback'`
- No error thrown

---

### UT-07: LLM Grader — Rate Limited Fallback to Heuristic

| Field | Value |
|-------|-------|
| **ID** | UT-07 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | UC-CRAG-002 EF-2, BR-EVAL-04 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_llm_rate_limited_fallback()` |

**Preconditions**: 
- Mode = 'llm'
- Mock LLM throws 429 error
- Threshold = 0.65

**Test Steps**:
1. Call `evaluateRetrieval({ query, fusedResults, threshold: 0.65, mode: 'llm' })`
2. Verify fallback to heuristic

**Expected Result**:
- `mode = 'heuristic-fallback'`
- Score computed via heuristic
- Audit log `mode: 'heuristic-fallback'`

---

### UT-08: LLM Grader — Token Budget Enforcement

| Field | Value |
|-------|-------|
| **ID** | UT-08 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-EVAL-04 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_llm_token_budget()` |

**Preconditions**: 
- Mode = 'llm'
- LLM response would exceed 200 tokens
- Token budget = 200

**Test Steps**:
1. Call `evaluateRetrieval` with LLM mode
2. Verify token counting / truncation

**Expected Result**: LLM call respects token budget; if exceeded, falls back to heuristic

---

### UT-09: Evaluator Audit Log — Structured Event

| Field | Value |
|-------|-------|
| **ID** | UT-09 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-EVAL-05, BR-CRAG-07, Constraint K7 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_audit_log()` |

**Preconditions**: 
- Mock audit logger
- Query = "test query with PII: nguyen.van.a@company.com"
- ProjectId = "proj-123"

**Test Steps**:
1. Call `evaluateRetrieval({ query, fusedResults, threshold: 0.65 })`
2. Verify audit log call

**Expected Result**:
- `auditLog('crag.evaluator', {...})` called
- `queryHash` = SHA-256(query).slice(0,16) — no raw query
- `actor` = current actor (from context)
- `projectId = 'proj-123'`
- `score`, `verdict`, `threshold`, `mode`, `resultCount`, `timestamp` all present

---

### UT-10: Evaluator — Custom Threshold

| Field | Value |
|-------|-------|
| **ID** | UT-10 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-CRAG-01, BR-EVAL-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_custom_threshold()` |

**Preconditions**: 
- Threshold = 0.8 (higher than default)
- Score = 0.75

**Test Steps**:
1. Call `evaluateRetrieval({ query, fusedResults, threshold: 0.8 })`
2. Verify verdict

**Expected Result**: `verdict = 'FAIL'` (0.75 < 0.8)

---

### UT-11: Evaluator — Threshold 0.0 (Always PASS)

| Field | Value |
|-------|-------|
| **ID** | UT-11 |
| **Priority** | Medium |
| **Type** | Unit |
| **Requirement** | BR-EVAL-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_threshold_zero()` |

**Preconditions**: 
- Threshold = 0.0
- Any score ≥ 0

**Test Steps**:
1. Call `evaluateRetrieval({ query, fusedResults, threshold: 0.0 })`
2. Verify verdict

**Expected Result**: `verdict = 'PASS'` (score ≥ 0 always)

---

### UT-12: Evaluator — Threshold 1.0 (Almost Never PASS)

| Field | Value |
|-------|-------|
| **ID** | UT-12 |
| **Priority** | Medium |
| **Type** | Unit |
| **Requirement** | BR-EVAL-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_threshold_one()` |

**Preconditions**: 
- Threshold = 1.0
- Score < 1.0 (typical)

**Test Steps**:
1. Call `evaluateRetrieval({ query, fusedResults, threshold: 1.0 })`
2. Verify verdict

**Expected Result**: `verdict = 'FAIL'` (score < 1.0 typically)

---

### UT-13: Evaluator — Result Count Logging

| Field | Value |
|-------|-------|
| **ID** | UT-13 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-EVAL-05 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_result_count_logged()` |

**Preconditions**: 
- 10 fused results

**Test Steps**:
1. Call evaluator
2. Check audit log `resultCount`

**Expected Result**: `resultCount = 10`

---

### UT-14: Evaluator — Mode Parameter Propagation

| Field | Value |
|-------|-------|
| **ID** | UT-14 |
| **Priority** | Medium |
| **Type** | Unit |
| **Requirement** | BR-EVAL-03 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_mode_propagation()` |

**Preconditions**: 
- Mode = 'llm' but LLM fails → heuristic-fallback

**Test Steps**:
1. Call evaluator with mode='llm'
2. Verify response mode

**Expected Result**: `mode = 'heuristic-fallback'` (actual mode used)

---

### UT-15: Evaluator — Breakdown Object (Debug)

| Field | Value |
|-------|-------|
| **ID** | UT-15 |
| **Priority** | Medium |
| **Type** | Unit |
| **Requirement** | BR-EVAL-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_breakdown()` |

**Preconditions**: 
- Results with known embeddings

**Test Steps**:
1. Call evaluator with heuristic mode
2. Check `breakdown` in output (if exposed)

**Expected Result**: `breakdown` contains `cosineSimilarity`, `rankBonus`, `matchTypeDiversity` with correct values

---

### UT-16: Evaluator — Query Hash in Audit (B-19)

| Field | Value |
|-------|-------|
| **ID** | UT-16 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-EVAL-06, Constraint K6 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_query_hashed()` |

**Preconditions**: 
- Query contains PII: "nguyen.van.a@company.com phone: 0901234567"

**Test Steps**:
1. Call evaluator
2. Check audit log `queryHash`

**Expected Result**: `queryHash` is 16-char hex; raw query NOT in audit log

---

### UT-17: Evaluator — Project ID in Audit

| Field | Value |
|-------|-------|
| **ID** | UT-17 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-CRAG-09, Constraint K3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_project_id_in_audit()` |

**Preconditions**: 
- ProjectId = "proj-abc-123"

**Test Steps**:
1. Call evaluator
2. Check audit log `projectId`

**Expected Result**: `projectId = 'proj-abc-123'`

---

### UT-18: Evaluator — Actor Attribution in Audit (B-22)

| Field | Value |
|-------|-------|
| **ID** | UT-18 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-EVAL-05, Constraint K7 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_actor_attribution()` |

**Preconditions**: 
- Request context has actor = "explicit", actorId = "user-123"

**Test Steps**:
1. Call evaluator
2. Check audit log `actor`

**Expected Result**: `actor` contains `actorType: 'explicit'`, `actorId: 'user-123'`

---

### UT-19: Evaluator — Concurrent Calls Isolation

| Field | Value |
|-------|-------|
| **ID** | UT-19 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | Constraint K3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_concurrent_isolation()` |

**Preconditions**: 
- 10 concurrent evaluator calls with different projectIds

**Test Steps**:
1. Execute 10 parallel `evaluateRetrieval` calls
2. Verify each gets correct project-scoped results

**Expected Result**: No cross-contamination; each call uses its own projectId

---

### UT-20: Evaluator — Embedding Cache Hit

| Field | Value |
|-------|-------|
| **ID** | UT-20 |
| **Priority** | Medium |
| **Type** | Unit |
| **Requirement** | BR-EVAL-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_embedding_cache()` |

**Preconditions**: 
- Same query evaluated twice
- EmbeddingService has cache

**Test Steps**:
1. Call evaluator twice with same query
2. Verify embeddingService.embedQuery called once

**Expected Result**: Second call uses cached embedding

---

### UT-21: Evaluator — Cosine Similarity Calculation

| Field | Value |
|-------|-------|
| **ID** | UT-21 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-EVAL-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_cosine_similarity()` |

**Preconditions**: 
- Query embedding = [1, 0, 0...], Centroid = [1, 0, 0...] (identical)

**Test Steps**:
1. Call `cosineSimilarity(queryEmb, centroid)`
2. Verify result

**Expected Result**: `cosSim = 1.0`

---

### UT-22: Evaluator — Cosine Similarity Orthogonal

| Field | Value |
|-------|-------|
| **ID** | UT-22 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-EVAL-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_cosine_similarity_orthogonal()` |

**Preconditions**: 
- Query embedding = [1, 0, 0...], Centroid = [0, 1, 0...] (orthogonal)

**Test Steps**:
1. Call `cosineSimilarity(queryEmb, centroid)`
2. Verify result

**Expected Result**: `cosSim = 0.0`

---

### UT-23: Evaluator — Centroid Computation

| Field | Value |
|-------|-------|
| **ID** | UT-23 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-EVAL-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_centroid_computation()` |

**Preconditions**: 
- 3 result embeddings: [1,0], [0,1], [1,1] (normalized)

**Test Steps**:
1. Call `computeCentroid(embeddings)`
2. Verify result

**Expected Result**: Centroid = mean of embeddings, normalized

---

### UT-24: Evaluator — Rank Bonus Calculation

| Field | Value |
|-------|-------|
| **ID** | UT-24 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-EVAL-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_rank_bonus()` |

**Preconditions**: 
- Results with rankPosition 1, 2, 3, 4, 5

**Test Steps**:
1. Calculate rankBonus for each
2. Verify formula: 1 - rankPosition/maxRank

**Expected Result**: rankBonus = [0.8, 0.6, 0.4, 0.2, 0.0] for maxRank=5

---

### UT-25: Evaluator — MatchType Diversity Calculation

| Field | Value |
|-------|-------|
| **ID** | UT-25 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-EVAL-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/retrieval-evaluator.test.ts` |
| **Test Function** | `evaluateRetrieval_matchtype_diversity()` |

**Preconditions**: 
- Results with matchTypes: ['vector', 'vector', 'bm25', 'graph', 'hybrid']

**Test Steps**:
1. Calculate diversity = uniqueMatchTypes / totalResults
2. Verify

**Expected Result**: diversity = 4/5 = 0.8

---

## 3. Unit Testing — Query Rewriter (UT-26 to UT-50)

### UT-26: Rewriter — Round 1 Synonym Expansion (Vietnamese)

| Field | Value |
|-------|-------|
| **ID** | UT-26 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | UC-CRAG-003, BR-REWRITE-03 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_round1_synonym_expansion()` |

**Preconditions**: 
- originalQuery = "cách tạo flow Pega"
- rewriteRound = 1
- strategy = 'heuristic'
- tokenBudget = 500
- maxRounds = 3

**Test Steps**:
1. Call `rewriteQuery({ originalQuery, rewriteRound: 1, tokenBudget: 500, maxRounds: 3, strategy: 'heuristic' })`
2. Verify rewritten query contains synonyms

**Expected Result**:
- `rewrittenQuery` includes Vietnamese synonyms (e.g., "tạo mới" → "khởi tạo", "flow" → "quy trình")
- `tokenCost > 0`
- `exhausted = false`
- `strategyUsed = 'synonym_expansion'`
- Audit log `crag.rewrite` with round=1, strategy='synonym_expansion'

---

### UT-27: Rewriter — Round 2 Query Decomposition

| Field | Value |
|-------|-------|
| **ID** | UT-27 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | UC-CRAG-003, BR-REWRITE-03 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_round2_query_decomposition()` |

**Preconditions**: 
- originalQuery = "cách tạo flow và rule Pega"
- rewriteRound = 2
- previousVariants = ["khởi tạo quy trình Pega"]

**Test Steps**:
1. Call `rewriteQuery({ originalQuery, rewriteRound: 2, tokenBudget: 500, maxRounds: 3, strategy: 'heuristic', previousVariants })`
2. Verify decomposed query

**Expected Result**:
- `rewrittenQuery` splits multi-intent (e.g., "tạo flow Pega" OR "tạo rule Pega")
- `strategyUsed = 'query_decomposition'`
- No duplicate with previousVariants

---

### UT-28: Rewriter — Round 3 Hypernym Generalization

| Field | Value |
|-------|-------|
| **ID** | UT-28 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | UC-CRAG-003, BR-REWRITE-03 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_round3_hypernym_generalization()` |

**Preconditions**: 
- originalQuery = "Rule-Obj-Flow cụ thể"
- rewriteRound = 3
- previousVariants = [...]

**Test Steps**:
1. Call `rewriteQuery({ originalQuery, rewriteRound: 3, tokenBudget: 500, maxRounds: 3, strategy: 'heuristic', previousVariants })`
2. Verify generalized query

**Expected Result**:
- `rewrittenQuery` replaces specifics with categories (e.g., "Rule-Obj-Flow" → "Pega rule type")
- `strategyUsed = 'hypernym_generalization'`

---

### UT-29: Rewriter — Max Rounds Exhausted

| Field | Value |
|-------|-------|
| **ID** | UT-29 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_max_rounds_exhausted()` |

**Preconditions**: 
- rewriteRound = 4
- maxRounds = 3

**Test Steps**:
1. Call `rewriteQuery({ originalQuery, rewriteRound: 4, tokenBudget: 500, maxRounds: 3 })`
2. Verify exhausted

**Expected Result**:
- `rewrittenQuery = ''`
- `exhausted = true`
- `strategyUsed = 'max_rounds_exceeded'`

---

### UT-30: Rewriter — Token Budget Exceeded

| Field | Value |
|-------|-------|
| **ID** | UT-30 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_token_budget_exceeded()` |

**Preconditions**: 
- tokenBudget = 0 (or very small)
- maxRounds = 3

**Test Steps**:
1. Call `rewriteQuery({ originalQuery, rewriteRound: 1, tokenBudget: 0, maxRounds: 3 })`
2. Verify exhausted

**Expected Result**:
- `rewrittenQuery = ''`
- `exhausted = true`
- `strategyUsed = 'token_budget_exceeded'`

---

### UT-31: Rewriter — Duplicate Variant Detection

| Field | Value |
|-------|-------|
| **ID** | UT-31 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | UC-CRAG-003 AF-3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_duplicate_detection()` |

**Preconditions**: 
- Heuristic strategy produces same variant as previous round

**Test Steps**:
1. Call `rewriteQuery` with previousVariants containing the variant that would be generated
2. Verify skip to next strategy or exhaust

**Expected Result**: Duplicate skipped; next strategy tried or round exhausted

---

### UT-32: Rewriter — LLM Rewrite Success

| Field | Value |
|-------|-------|
| **ID** | UT-32 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | UC-CRAG-003 AF-1, BR-REWRITE-04 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_llm_success()` |

**Preconditions**: 
- strategy = 'llm'
- Mock LLM returns valid variant

**Test Steps**:
1. Call `rewriteQuery({ ..., strategy: 'llm' })`
2. Verify LLM variant used

**Expected Result**:
- `rewrittenQuery` = LLM output
- `strategyUsed = 'llm'`
- Audit log `strategy: 'llm'`

---

### UT-33: Rewriter — LLM Timeout Fallback to Heuristic

| Field | Value |
|-------|-------|
| **ID** | UT-33 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | UC-CRAG-003 EF-1, BR-REWRITE-04 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_llm_timeout_fallback()` |

**Preconditions**: 
- strategy = 'llm'
- Mock LLM hangs > 1s

**Test Steps**:
1. Call `rewriteQuery({ ..., strategy: 'llm' })`
2. Verify fallback to heuristic

**Expected Result**:
- `strategyUsed = 'heuristic-fallback'`
- Heuristic variant returned
- No error thrown

---

### UT-34: Rewriter — LLM Failure Fallback to Heuristic

| Field | Value |
|-------|-------|
| **ID** | UT-34 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | UC-CRAG-003 EF-1, BR-REWRITE-04 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_llm_failure_fallback()` |

**Preconditions**: 
- strategy = 'llm'
- Mock LLM throws error

**Test Steps**:
1. Call `rewriteQuery({ ..., strategy: 'llm' })`
2. Verify fallback to heuristic

**Expected Result**:
- `strategyUsed = 'heuristic-fallback'`
- Heuristic variant returned

---

### UT-35: Rewriter — Project Predicate Re-binding (K3)

| Field | Value |
|-------|-------|
| **ID** | UT-35 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-05, Constraint K3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_project_predicate_rebind()` |

**Preconditions**: 
- ProjectId = "proj-xyz"
- Rewritten query = "tạo flow Pega"

**Test Steps**:
1. Call `rewriteQuery`
2. Verify returned query includes project scope

**Expected Result**: Returned `rewrittenQuery` contains project predicate binding (e.g., "tạo flow Pega project:proj-xyz")

---

### UT-36: Rewriter — PII Masking in Audit (B-19)

| Field | Value |
|-------|-------|
| **ID** | UT-36 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-06, Constraint K6 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_pii_masking_audit()` |

**Preconditions**: 
- originalQuery = "user nguyen.van.a@company.com tạo flow"
- Rewritten query contains PII

**Test Steps**:
1. Call `rewriteQuery`
2. Check audit log `originalQueryHash` and `rewrittenQueryHash`

**Expected Result**: Both hashes are 16-char hex; no raw PII in audit log

---

### UT-37: Rewriter — Token Cost Estimation

| Field | Value |
|-------|-------|
| **ID** | UT-37 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_token_cost()` |

**Preconditions**: 
- Rewritten query = "tạo mới Rule-Obj-Flow trong Pega platform"

**Test Steps**:
1. Call `estimateTokens(rewrittenQuery)`
2. Verify reasonable estimate

**Expected Result**: `tokenCost` ≈ wordCount * 1.3 (or configured estimation method)

---

### UT-38: Rewriter — Audit Log Structure

| Field | Value |
|-------|-------|
| **ID** | UT-38 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-07, Constraint K7 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_audit_log()` |

**Preconditions**: 
- Mock audit logger
- round = 2, originalQuery = "query", rewrittenQuery = "variant"

**Test Steps**:
1. Call `rewriteQuery`
2. Verify audit log call

**Expected Result**: `auditLog('crag.rewrite', { actor, round: 2, originalQueryHash, rewrittenQueryHash, tokenCost, strategy, projectId, timestamp })`

---

### UT-39: Rewriter — Strategy Round Mapping

| Field | Value |
|-------|-------|
| **ID** | UT-39 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-03 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_strategy_round_mapping()` |

**Preconditions**: 
- Round 1 → synonym_expansion
- Round 2 → query_decomposition  
- Round 3 → hypernym_generalization
- Round 4+ → cycles back to hypernym_generalization

**Test Steps**:
1. Call rewriteQuery for rounds 1-5
2. Verify strategyUsed

**Expected Result**: Strategies follow the defined round mapping

---

### UT-40: Rewriter — Configurable Max Rounds

| Field | Value |
|-------|-------|
| **ID** | UT-40 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_configurable_max_rounds()` |

**Preconditions**: 
- maxRounds = 5 (non-default)

**Test Steps**:
1. Call rewriteQuery up to round 5
2. Verify exhaustion at round 6

**Expected Result**: Exhausted at round 6 (maxRounds + 1)

---

### UT-41: Rewriter — Configurable Token Budget

| Field | Value |
|-------|-------|
| **ID** | UT-41 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_configurable_token_budget()` |

**Preconditions**: 
- tokenBudget = 200 (non-default)
- Each round costs ~100 tokens

**Test Steps**:
1. Call rewriteQuery for rounds until budget exceeded
2. Verify exhaustion

**Expected Result**: Exhausted after ~2 rounds (budget / costPerRound)

---

### UT-42: Rewriter — Vietnamese Synonym Dictionary

| Field | Value |
|-------|-------|
| **ID** | UT-42 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-03, OI-470.4 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_vietnamese_synonyms()` |

**Preconditions**: 
- Query = "tìm hiểu về Rule-Obj-Flow"
- Synonym dict: "tìm hiểu" → "tìm kiếm", "tìm hiểu"; "Rule-Obj-Flow" → "flow rule", "quy trình Pega"

**Test Steps**:
1. Call round 1 rewrite
2. Verify synonym expansion

**Expected Result**: Output contains at least one synonym from dictionary

---

### UT-43: Rewriter — Query Decomposition Logic

| Field | Value |
|-------|-------|
| **ID** | UT-43 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-03 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_decomposition_logic()` |

**Preconditions**: 
- Query = "cách tạo flow và cách tạo rule"

**Test Steps**:
1. Call round 2 rewrite
2. Verify decomposition

**Expected Result**: Output splits into sub-questions or uses OR logic

---

### UT-44: Rewriter — Hypernym Generalization Logic

| Field | Value |
|-------|-------|
| **ID** | UT-44 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-03 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_generalization_logic()` |

**Preconditions**: 
- Query = "Rule-Obj-Flow Rule-Obj-Activity Rule-Obj-DecisionTable"

**Test Steps**:
1. Call round 3 rewrite
2. Verify generalization

**Expected Result**: Output uses category "Pega rule type" or "Rule-Obj-*"

---

### UT-45: Rewriter — Empty Query Handling

| Field | Value |
|-------|-------|
| **ID** | UT-45 |
| **Priority** | Medium |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_empty_query()` |

**Preconditions**: 
- originalQuery = "" (empty — should be caught by validation but test robustness)

**Test Steps**:
1. Call rewriteQuery
2. Verify handling

**Expected Result**: Returns empty/exhausted gracefully; no crash

---

### UT-46: Rewriter — Very Long Query (500 chars)

| Field | Value |
|-------|-------|
| **ID** | UT-46 |
| **Priority** | Medium |
| **Type** | Unit |
| **Requirement** | FSD §3.1.4 validation |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_long_query()` |

**Preconditions**: 
- originalQuery = "a".repeat(500)

**Test Steps**:
1. Call rewriteQuery
2. Verify handling

**Expected Result**: Handles gracefully; token estimation works

---

### UT-47: Rewriter — Concurrent Rewrites Isolation

| Field | Value |
|-------|-------|
| **ID** | UT-47 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | Constraint K3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_concurrent_isolation()` |

**Preconditions**: 
- 10 concurrent rewrites with different projectIds

**Test Steps**:
1. Execute parallel rewrites
2. Verify project predicate binding per project

**Expected Result**: No cross-contamination

---

### UT-48: Rewriter — Actor Attribution in Audit (B-22)

| Field | Value |
|-------|-------|
| **ID** | UT-48 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-07, Constraint K7 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_actor_attribution()` |

**Preconditions**: 
- Request context: actor = "session", actorId = "sess-456"

**Test Steps**:
1. Call rewriteQuery
2. Check audit log actor

**Expected Result**: `actorType: 'session'`, `actorId: 'sess-456'`

---

### UT-49: Rewriter — Previous Variants Parameter

| Field | Value |
|-------|-------|
| **ID** | UT-49 |
| **Priority** | Medium |
| **Type** | Unit |
| **Requirement** | UC-CRAG-003 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_previous_variants()` |

**Preconditions**: 
- previousVariants = ["variant1", "variant2"]

**Test Steps**:
1. Call rewriteQuery with previousVariants
2. Verify duplicate detection uses this array

**Expected Result**: New variant not in previousVariants

---

### UT-50: Rewriter — Estimate Tokens Edge Cases

| Field | Value |
|-------|-------|
| **ID** | UT-50 |
| **Priority** | Medium |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/query-rewriter.test.ts` |
| **Test Function** | `rewriteQuery_estimate_tokens_edge_cases()` |

**Preconditions**: 
- Empty string, string with only spaces, string with special chars, Unicode

**Test Steps**:
1. Call `estimateTokens` on each
2. Verify no errors, reasonable outputs

**Expected Result**: All return non-negative integers; no crashes

---

## 4. Unit Testing — Fallback Chain (UT-51 to UT-70)

### UT-51: Fallback Chain — Leg 1 KB Semantic Success

| Field | Value |
|-------|-------|
| **ID** | UT-51 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | UC-CRAG-004, BR-FALLBACK-01, BR-FALLBACK-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_leg1_success()` |

**Preconditions**: 
- Mock `vectorSimilaritySearch` returns 3 results
- Leg 2 and 3 not called

**Test Steps**:
1. Call `executeFallbackChain({ query, projectId, rewriteTrace, evaluatorScore: 0.3, threshold: 0.65 })`
2. Verify results returned

**Expected Result**:
- Returns 3 results with `matchType = 'vector_fallback'`
- `fallbackTrace[0].leg = 'kb_semantic'`, `attempted = true`, `resultsFound = 3`, `sourceUsed = true`
- Leg 2 and 3 NOT attempted
- Audit log `crag.fallback` with `sourceUsed: true`

---

### UT-52: Fallback Chain — Leg 1 Empty → Leg 2 Code Search Success

| Field | Value |
|-------|-------|
| **ID** | UT-52 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | UC-CRAG-004, BR-FALLBACK-01, BR-FALLBACK-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_leg2_success()` |

**Preconditions**: 
- Mock `vectorSimilaritySearch` returns 0 results
- Mock `codeSearchFallback` returns 2 results
- Leg 3 not called

**Test Steps**:
1. Call `executeFallbackChain`
2. Verify results from code_search

**Expected Result**:
- Returns 2 results with `matchType = 'code_fallback'`
- `fallbackTrace[0]`: kb_semantic, resultsFound=0, sourceUsed=false
- `fallbackTrace[1]`: code_search, resultsFound=2, sourceUsed=true
- Leg 3 NOT attempted

---

### UT-53: Fallback Chain — Leg 1,2 Empty → Leg 3 KB Graph Success

| Field | Value |
|-------|-------|
| **ID** | UT-53 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | UC-CRAG-004, BR-FALLBACK-01, BR-FALLBACK-02, BR-FALLBACK-03 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_leg3_success()` |

**Preconditions**: 
- Mock `vectorSimilaritySearch` returns 0
- Mock `codeSearchFallback` returns 0
- Mock `graphQueryFallback` returns 1 result (generalized, NO Pega gate)

**Test Steps**:
1. Call `executeFallbackChain`
2. Verify results from kb_graph_query

**Expected Result**:
- Returns 1 result with `matchType = 'graph_fallback'`
- `fallbackTrace[2]`: kb_graph_query, resultsFound=1, sourceUsed=true
- NO isPegaQuery check performed (generalized)

---

### UT-54: Fallback Chain — All Legs Exhausted → Structured Refusal

| Field | Value |
|-------|-------|
| **ID** | UT-54 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | UC-CRAG-004, BR-FALLBACK-06, BR-CRAG-05 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_all_exhausted()` |

**Preconditions**: 
- All three mocks return 0 results
- rewriteTrace = [{round:1, ...}, {round:2, ...}, {round:3, ...}]
- evaluatorScore = 0.28, threshold = 0.65

**Test Steps**:
1. Call `executeFallbackChain`
2. Verify structured refusal

**Expected Result**:
- Returns `StructuredRefusal` with `success: false`
- `reason` contains "Không đủ dữ liệu liên quan. Đã thử: hybrid_rrf, rewrite_round_1, rewrite_round_2, rewrite_round_3, kb_semantic, code_search, kb_graph_query. Lý do: evaluator score 0.280 < threshold 0.650, rewrite exhausted (3 rounds), fallback chain exhausted."
- `sourcesTried` = ['hybrid_rrf', 'rewrite_round_1', 'rewrite_round_2', 'rewrite_round_3', 'kb_semantic', 'code_search', 'kb_graph_query']
- `fallbackTrace` has 3 entries, all `sourceUsed: false`
- Audit log `crag.refusal` with all fields

---

### UT-55: Fallback Chain — Leg 1 Error → Continue to Leg 2

| Field | Value |
|-------|-------|
| **ID** | UT-55 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | UC-CRAG-004 EF-1 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_leg1_error_continues()` |

**Preconditions**: 
- `vectorSimilaritySearch` throws error
- `codeSearchFallback` returns 2 results

**Test Steps**:
1. Call `executeFallbackChain`
2. Verify continues to leg 2

**Expected Result**:
- `fallbackTrace[0].error = true`, `resultsFound = 0`
- Returns results from leg 2 with `matchType = 'code_fallback'`
- Audit log `crag.fallback.error` for leg 1

---

### UT-56: Fallback Chain — Leg 2 Error → Continue to Leg 3

| Field | Value |
|-------|-------|
| **ID** | UT-56 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | UC-CRAG-004 EF-2 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_leg2_error_continues()` |

**Preconditions**: 
- `vectorSimilaritySearch` returns 0
- `codeSearchFallback` throws error
- `graphQueryFallback` returns 1 result

**Test Steps**:
1. Call `executeFallbackChain`
2. Verify continues to leg 3

**Expected Result**: Returns results from leg 3; error logged for leg 2

---

### UT-57: Fallback Chain — Leg 3 Error → Structured Refusal

| Field | Value |
|-------|-------|
| **ID** | UT-57 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | UC-CRAG-004 EF-3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_leg3_error_refusal()` |

**Preconditions**: 
- Leg 1: 0 results
- Leg 2: 0 results
- Leg 3: throws error

**Test Steps**:
1. Call `executeFallbackChain`
2. Verify structured refusal

**Expected Result**: Structured refusal with `fallbackTrace[2].error = true`

---

### UT-58: Fallback Chain — Fixed Order Enforcement

| Field | Value |
|-------|-------|
| **ID** | UT-58 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-FALLBACK-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_fixed_order()` |

**Preconditions**: 
- All legs would return results if called

**Test Steps**:
1. Call `executeFallbackChain`
2. Verify only leg 1 attempted

**Expected Result**: Only leg 1 (kb_semantic) attempted; legs 2,3 not called

---

### UT-59: Fallback Chain — matchType Labels

| Field | Value |
|-------|-------|
| **ID** | UT-59 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-FALLBACK-05 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_matchtype_labels()` |

**Preconditions**: 
- Each leg returns results when called alone

**Test Steps**:
1. Test each leg individually
2. Verify matchType on returned results

**Expected Result**:
- Leg 1 results: `matchType = 'vector_fallback'`
- Leg 2 results: `matchType = 'code_fallback'`
- Leg 3 results: `matchType = 'graph_fallback'`

---

### UT-60: Fallback Chain — sourcesTried Includes Rewrite Trace

| Field | Value |
|-------|-------|
| **ID** | UT-60 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-FALLBACK-06 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_sources_tried_includes_rewrite()` |

**Preconditions**: 
- rewriteTrace with 2 rounds
- All fallback legs exhausted

**Test Steps**:
1. Call `executeFallbackChain`
2. Check `sourcesTried` in refusal

**Expected Result**: `sourcesTried` includes 'hybrid_rrf', 'rewrite_round_1', 'rewrite_round_2', 'kb_semantic', 'code_search', 'kb_graph_query'

---

### UT-61: Fallback Chain — KB Semantic Uses Pure Vector (No RRF)

| Field | Value |
|-------|-------|
| **ID** | UT-61 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | FSD §3.4.3, TDD §3.4.3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_kb_semantic_pure_vector()` |

**Preconditions**: 
- Mock VectorLeg directly (bypass HybridSearchService RRF)

**Test Steps**:
1. Call leg 1 executor directly
2. Verify it uses vector similarity only

**Expected Result**: Calls VectorLeg or equivalent pure vector search, not HybridSearchService

---

### UT-62: Fallback Chain — Code Search Calls Both Tools

| Field | Value |
|-------|-------|
| **ID** | UT-62 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | FSD §3.4.3, TDD §3.4.3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_code_search_both_tools()` |

**Preconditions**: 
- Mock dispatcher for `code_search` and `search_symbols`

**Test Steps**:
1. Call leg 2 executor
2. Verify both tools called

**Expected Result**: Both `code_search` and `search_symbols` invoked with project-scoped query

---

### UT-63: Fallback Chain — KB Graph Query Generalized (No Pega Gate)

| Field | Value |
|-------|-------|
| **ID** | UT-63 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-FALLBACK-03, BRD Appendix B B-3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_graph_query_no_pega_gate()` |

**Preconditions**: 
- Query = "non-Pega question" (does not match PEGA_PATTERNS)
- Mock `kb_graph_query` tool

**Test Steps**:
1. Call leg 3 executor `graphQueryFallback`
2. Verify tool called without isPegaQuery check

**Expected Result**: `kb_graph_query` called for non-Pega query; no Pega pattern matching

---

### UT-64: Fallback Chain — KB Graph Query 1-Hop Expansion

| Field | Value |
|-------|-------|
| **ID** | UT-64 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | FSD §3.4.3, TDD §3.4.3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_graph_query_1_hop()` |

**Preconditions**: 
- Mock `kbGraphLabelSearch` returns labels
- Mock `kbGraphExpand` with depth=1

**Test Steps**:
1. Call `graphQueryFallback`
2. Verify expansion depth

**Expected Result**: `kbGraphExpand` called with `depth = 1`

---

### UT-65: Fallback Chain — Project Scope on All Legs (K3)

| Field | Value |
|-------|-------|
| **ID** | UT-65 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-FALLBACK-07, Constraint K3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_project_scope_all_legs()` |

**Preconditions**: 
- ProjectId = "proj-isolation-test"
- Mock all three leg executors

**Test Steps**:
1. Call `executeFallbackChain`
2. Verify each leg receives projectId

**Expected Result**: All three executors called with `projectId = 'proj-isolation-test'`

---

### UT-66: Fallback Chain — Audit Log Per Leg

| Field | Value |
|-------|-------|
| **ID** | UT-66 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-FALLBACK-09, Constraint K7 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_audit_per_leg()` |

**Preconditions**: 
- Mock audit logger
- Leg 1 returns results (stops chain)

**Test Steps**:
1. Call `executeFallbackChain`
2. Verify audit calls

**Expected Result**: 
- `auditLog('crag.fallback', { leg: 'kb_semantic', sourceUsed: true, ... })` called once
- Leg 2,3 audit NOT called (not attempted)

---

### UT-67: Fallback Chain — Refusal Audit Log

| Field | Value |
|-------|-------|
| **ID** | UT-67 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-CRAG-05, Constraint K7 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_refusal_audit()` |

**Preconditions**: 
- All legs exhausted
- Mock audit logger

**Test Steps**:
1. Call `executeFallbackChain`
2. Verify `crag.refusal` audit

**Expected Result**: `auditLog('crag.refusal', { reason, sourcesTried, evaluatorScore, threshold, rewriteRounds, fallbackLegsAttempted, ... })`

---

### UT-68: Fallback Chain — PII Masking in Fallback Logs (B-19)

| Field | Value |
|-------|-------|
| **ID** | UT-68 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-FALLBACK-08, Constraint K6 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_pii_masking()` |

**Preconditions**: 
- Query contains PII: "user@example.com password: secret123"
- Mock audit logger

**Test Steps**:
1. Call `executeFallbackChain`
2. Check all audit log `queryHash` fields

**Expected Result**: All `queryHash` are 16-char hex; no raw PII in any audit log

---

### UT-69: Fallback Chain — Actor Attribution (B-22)

| Field | Value |
|-------|-------|
| **ID** | UT-69 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | BR-FALLBACK-09, Constraint K7 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_actor_attribution()` |

**Preconditions**: 
- Request context: actor = "explicit", actorId = "admin-001"

**Test Steps**:
1. Call `executeFallbackChain`
2. Check audit log actor fields

**Expected Result**: All audit events include `actorType: 'explicit'`, `actorId: 'admin-001'`

---

### UT-70: Fallback Chain — Result CRAG Trace Attachment

| Field | Value |
|-------|-------|
| **ID** | UT-70 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | FSD §3.1.4 Output Data |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/fallback-chain.test.ts` |
| **Test Function** | `executeFallbackChain_crag_trace_on_results()` |

**Preconditions**: 
- Leg 2 returns results

**Test Steps**:
1. Call `executeFallbackChain`
2. Check returned results for `cragTrace`

**Expected Result**: Each result has `cragTrace: { evaluatorScore, rewriteTrace, fallbackTrace: [...] }`

---

## 5. Unit Testing — Config & Utilities (UT-71 to UT-85)

### UT-71: CRAG Config — Default Values

| Field | Value |
|-------|-------|
| **ID** | UT-71 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | TDD §4.3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/config.test.ts` |
| **Test Function** | `cragConfig_defaults()` |

**Preconditions**: 
- No env vars set

**Test Steps**:
1. Load CRAG config
2. Verify defaults

**Expected Result**:
- `evaluator.threshold = 0.65`
- `evaluator.mode = 'heuristic'`
- `rewrite.maxRounds = 3`
- `rewrite.tokenBudget = 500`
- `fallback.enabled = true`
- `hybridSearchEnabled = false` (H6 dark)

---

### UT-72: CRAG Config — Env Var Overrides

| Field | Value |
|-------|-------|
| **ID** | UT-72 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | TDD §4.3, TDD §7.1 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/config.test.ts` |
| **Test Function** | `cragConfig_env_overrides()` |

**Preconditions**: 
- Set env vars: `CRAG_EVALUATOR_THRESHOLD=0.8`, `CRAG_REWRITE_MAX_ROUNDS=5`, `CRAG_REWRITE_TOKEN_BUDGET=1000`, `CRAG_FALLBACK_ENABLED=false`, `KB_HYBRID_SEARCH_ENABLED=1`

**Test Steps**:
1. Load CRAG config
2. Verify overrides

**Expected Result**: All env vars correctly parsed and applied

---

### UT-73: CRAG Config — Validation

| Field | Value |
|-------|-------|
| **ID** | UT-73 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | TDD §4.3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/config.test.ts` |
| **Test Function** | `cragConfig_validation()` |

**Preconditions**: 
- Invalid env vars: threshold=1.5, maxRounds=0, tokenBudget=-100

**Test Steps**:
1. Load CRAG config
2. Verify validation/clamping

**Expected Result**: Invalid values clamped or defaulted; no crash

---

### UT-74: Hash Query — Deterministic

| Field | Value |
|-------|-------|
| **ID** | UT-74 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | B-19, Constraint K6 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/hash.test.ts` |
| **Test Function** | `hashQuery_deterministic()` |

**Preconditions**: 
- Query = "test query"

**Test Steps**:
1. Call `hashQuery(query)` 10 times
2. Verify all outputs identical

**Expected Result**: All 10 calls return same 16-char hex string

---

### UT-75: Hash Query — Different Queries Different Hashes

| Field | Value |
|-------|-------|
| **ID** | UT-75 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | B-19, Constraint K6 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/hash.test.ts` |
| **Test Function** | `hashQuery_different()` |

**Preconditions**: 
- Query1 = "query one", Query2 = "query two"

**Test Steps**:
1. Call `hashQuery` on both
2. Verify different

**Expected Result**: Different hashes (collision probability negligible)

---

### UT-76: Hash Query — Length and Format

| Field | Value |
|-------|-------|
| **ID** | UT-76 |
| **Priority** | Medium |
| **Type** | Unit |
| **Requirement** | B-19 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/hash.test.ts` |
| **Test Function** | `hashQuery_format()` |

**Preconditions**: 
- Various queries

**Test Steps**:
1. Call `hashQuery` on each
2. Verify format

**Expected Result**: Always 16 chars, lowercase hex [0-9a-f]

---

### UT-77: Bind Project Predicate — Adds Scope

| Field | Value |
|-------|-------|
| **ID** | UT-77 |
| **Priority** | Critical |
| **Type** | Unit |
| **Requirement** | Constraint K3, BR-REWRITE-05, BR-FALLBACK-07 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/isolation.test.ts` |
| **Test Function** | `bindProjectPredicate_adds_scope()` |

**Preconditions**: 
- Query = "tìm flow Pega", projectId = "proj-123"

**Test Steps**:
1. Call `bindProjectPredicate(query, projectId)`
2. Verify output

**Expected Result**: Output contains project scope binding

---

### UT-78: Bind Project Predicate — Idempotent

| Field | Value |
|-------|-------|
| **ID** | UT-78 |
| **Priority** | Medium |
| **Type** | Unit |
| **Requirement** | Constraint K3 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/isolation.test.ts` |
| **Test Function** | `bindProjectPredicate_idempotent()` |

**Preconditions**: 
- Query already has project predicate

**Test Steps**:
1. Call `bindProjectPredicate` twice
2. Verify no duplicate predicates

**Expected Result**: Second call doesn't add duplicate predicate

---

### UT-79: Estimate Tokens — Basic

| Field | Value |
|-------|-------|
| **ID** | UT-79 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/tokens.test.ts` |
| **Test Function** | `estimateTokens_basic()` |

**Preconditions**: 
- Text = "hello world" (2 words ~ 2-3 tokens)

**Test Steps**:
1. Call `estimateTokens(text)`
2. Verify reasonable

**Expected Result**: Returns positive integer ~2-4

---

### UT-80: Estimate Tokens — Vietnamese

| Field | Value |
|-------|-------|
| **ID** | UT-80 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/tokens.test.ts` |
| **Test Function** | `estimateTokens_vietnamese()` |

**Preconditions**: 
- Text = "tìm hiểu về Rule-Obj-Flow trong Pega"

**Test Steps**:
1. Call `estimateTokens(text)`
2. Verify reasonable

**Expected Result**: Returns positive integer (Vietnamese may have different tokenization)

---

### UT-81: Estimate Tokens — Empty String

| Field | Value |
|-------|-------|
| **ID** | UT-81 |
| **Priority** | Medium |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-02 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/tokens.test.ts` |
| **Test Function** | `estimateTokens_empty()` |

**Preconditions**: 
- Text = ""

**Test Steps**:
1. Call `estimateTokens("")`
2. Verify

**Expected Result**: Returns 0

---

### UT-82: Cosine Similarity — Identical Vectors

| Field | Value |
|-------|-------|
| **ID** | UT-82 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-EVAL-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/similarity.test.ts` |
| **Test Function** | `cosineSimilarity_identical()` |

**Preconditions**: 
- vec1 = vec2 = normalized vector

**Test Steps**:
1. Call `cosineSimilarity(vec1, vec2)`
2. Verify

**Expected Result**: 1.0

---

### UT-83: Cosine Similarity — Opposite Vectors

| Field | Value |
|-------|-------|
| **ID** | UT-83 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-EVAL-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/similarity.test.ts` |
| **Test Function** | `cosineSimilarity_opposite()` |

**Preconditions**: 
- vec1 = -vec2 (normalized)

**Test Steps**:
1. Call `cosineSimilarity(vec1, vec2)`
2. Verify

**Expected Result**: -1.0

---

### UT-84: Compute Centroid — Multiple Vectors

| Field | Value |
|-------|-------|
| **ID** | UT-84 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-EVAL-01 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/similarity.test.ts` |
| **Test Function** | `computeCentroid_multiple()` |

**Preconditions**: 
- 3 vectors: [1,0], [0,1], [1,1] (normalized)

**Test Steps**:
1. Call `computeCentroid(vectors)`
2. Verify

**Expected Result**: Mean of vectors, normalized

---

### UT-85: Expand Synonyms — Vietnamese Dictionary

| Field | Value |
|-------|-------|
| **ID** | UT-85 |
| **Priority** | High |
| **Type** | Unit |
| **Requirement** | BR-REWRITE-03, OI-470.4 |
| **Level** | UT |
| **File** | `backend/src/modules/memory/search/__tests__/synonyms.test.ts` |
| **Test Function** | `expandSynonyms_vietnamese()` |

**Preconditions**: 
- Query = "tìm hiểu cách tạo flow"
- Synonym dict loaded

**Test Steps**:
1. Call `expandSynonyms(query)`
2. Verify expansion

**Expected Result**: Output contains synonyms like "tìm kiếm", "khởi tạo", "quy trình"

---

## 6. Integration Testing (IT-01 to IT-42)

### IT-01: CRAG Full Loop — Evaluator PASS on First Try

| Field | Value |
|-------|-------|
| **ID** | IT-01 |
| **Priority** | Critical |
| **Type** | Integration (in-process Hono) |
| **Requirement** | UC-CRAG-001, AC-D.1, AC-D.2 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_full_loop_evaluator_pass_first()` |

**Preconditions**: 
- UAT DB seeded with relevant KB entries
- H6 flag = ON
- Query matches indexed content well

**Test Steps**:
1. Call `mem_search` via dispatcher with query "tìm hiểu Rule-Obj-Flow"
2. Verify response

**Expected Result**:
- `success = true`
- Results returned
- `evaluatorScore ≥ 0.65`
- `evaluatorVerdict = 'PASS'`
- `rewriteTrace = []`
- `fallbackTrace = []`
- Audit: `crag.evaluator` with PASS

---

### IT-02: CRAG Full Loop — Evaluator FAIL → Rewrite → PASS

| Field | Value |
|-------|-------|
| **ID** | IT-02 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | UC-CRAG-001, AC-D.1, AC-D.2, AC-D.5 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_full_loop_rewrite_pass()` |

**Preconditions**: 
- Query = "cach tao flow pega" (paraphrase, lower initial relevance)
- Rewrite round 1 produces "tạo mới Rule-Obj-Flow trong Pega" which scores PASS

**Test Steps**:
1. Call `mem_search` with paraphrase query
2. Verify rewrite occurred and PASS

**Expected Result**:
- `success = true`
- `evaluatorScore` (first) < 0.65 → FAIL
- `rewriteTrace` length = 1
- `rewriteTrace[0].rewrittenQuery` = variant
- `rewriteTrace[0].evaluatorScore` ≥ 0.65 → PASS
- `fallbackTrace = []`
- Audit: `crag.evaluator` (FAIL), `crag.rewrite` (round 1), `crag.evaluator` (PASS)

---

### IT-03: CRAG Full Loop — Rewrite Exhausted → Fallback Leg 1 Wins

| Field | Value |
|-------|-------|
| **ID** | IT-03 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | UC-CRAG-001, UC-CRAG-004, AC-D.4, AC-D.5 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_full_loop_fallback_leg1()` |

**Preconditions**: 
- Query with very low relevance even after rewrites
- KB semantic search (pure vector) finds results

**Test Steps**:
1. Call `mem_search`
2. Verify fallback chain executes

**Expected Result**:
- `success = true`
- `evaluatorScore` < threshold after all rewrites
- `rewriteTrace` length = 3 (maxRounds)
- `fallbackTrace[0].leg = 'kb_semantic'`, `sourceUsed = true`
- `fallbackTrace[1], [2]` not attempted
- Results have `matchType = 'vector_fallback'`
- Audit: evaluator FAIL ×4, rewrite ×3, fallback leg1 success

---

### IT-04: CRAG Full Loop — Fallback Leg 2 Wins (Code Search)

| Field | Value |
|-------|-------|
| **ID** | IT-04 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | UC-CRAG-004, AC-D.4 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_full_loop_fallback_leg2_code_search()` |

**Preconditions**: 
- Query about code: "hàm validateInput trong TypeScript"
- KB semantic returns 0
- code_search + search_symbols return results

**Test Steps**:
1. Call `mem_search`
2. Verify code search fallback

**Expected Result**:
- `success = true`
- `fallbackTrace[0]`: kb_semantic, resultsFound=0
- `fallbackTrace[1]`: code_search, resultsFound>0, sourceUsed=true
- `fallbackTrace[2]` not attempted
- Results `matchType = 'code_fallback'`

---

### IT-05: CRAG Full Loop — Fallback Leg 3 Wins (KB Graph Query)

| Field | Value |
|-------|-------|
| **ID** | IT-05 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | UC-CRAG-004, AC-D.4, BR-FALLBACK-03 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_full_loop_fallback_leg3_graph()` |

**Preconditions**: 
- Query: "liên quan đến Rule-Obj-Activity" (non-Pega paraphrase)
- KB semantic: 0, Code search: 0
- kb_graph_query (generalized) returns results

**Test Steps**:
1. Call `mem_search`
3. Verify graph fallback works for non-Pega

**Expected Result**:
- `success = true`
- `fallbackTrace[2]`: kb_graph_query, sourceUsed=true
- `matchType = 'graph_fallback'`
- NO Pega gate check performed

---

### IT-06: CRAG Full Loop — All Exhausted → Structured Refusal

| Field | Value |
|-------|-------|
| **ID** | IT-06 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | UC-CRAG-001, AC-D.3, AC-D.6, BR-CRAG-05 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_full_loop_all_exhausted_refusal()` |

**Preconditions**: 
- Query completely out of scope: "thời tiết hôm nay tại Hà Nội"
- All legs return 0

**Test Steps**:
1. Call `mem_search`
2. Verify structured refusal

**Expected Result**:
- `success = false`
- `error.code = 'NOT_ENOUGH_DATA'`
- `error.message` contains "Không đủ dữ liệu liên quan. Đã thử: hybrid_rrf, rewrite_round_1, rewrite_round_2, rewrite_round_3, kb_semantic, code_search, kb_graph_query. Lý do: evaluator score X.XXX < threshold 0.650, rewrite exhausted (3 rounds), fallback chain exhausted."
- Audit: `crag.refusal` with full trace

---

### IT-07: CRAG — H6 Flag OFF (Legacy Path)

| Field | Value |
|-------|-------|
| **ID** | IT-07 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | UC-CRAG-001 AF-1, Constraint K5, BR-CRAG-10 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_h6_flag_off_legacy()` |

**Preconditions**: 
- `KB_HYBRID_SEARCH_ENABLED = 0`
- Legacy search path active

**Test Steps**:
1. Call `mem_search`
2. Verify CRAG still evaluates legacy results

**Expected Result**:
- CRAG evaluator runs on legacy results
- Rewrite/fallback logic applies identically
- Response format same (structured)

---

### IT-08: CRAG — Project Isolation (Fail-Closed) on Hybrid Path

| Field | Value |
|-------|-------|
| **ID** | IT-08 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | Constraint K3, BR-CRAG-09 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_project_isolation_hybrid()` |

**Preconditions**: 
- Two projects: proj-A (has "Rule-Obj-Flow" docs), proj-B (no such docs)
- Query = "Rule-Obj-Flow" with projectId = proj-B

**Test Steps**:
1. Call `mem_search` with proj-B
2. Verify no cross-tenant results

**Expected Result**: 
- No results from proj-A returned
- Evaluator scores proj-B results (likely FAIL)
- Fallback/rewrite scoped to proj-B
- Structured refusal if all exhausted

---

### IT-09: CRAG — Project Isolation on Rewrite Re-search

| Field | Value |
|-------|-------|
| **ID** | IT-09 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | Constraint K3, BR-REWRITE-05 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_project_isolation_rewrite()` |

**Preconditions**: 
- Rewrite generates variant
- Re-search with variant must bind projectId

**Test Steps**:
1. Trigger rewrite (evaluator FAIL)
2. Verify re-search uses projectId

**Expected Result**: All re-search calls include projectId predicate

---

### IT-10: CRAG — Project Isolation on Fallback Legs

| Field | Value |
|-------|-------|
| **ID** | IT-10 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | Constraint K3, BR-FALLBACK-07 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_project_isolation_fallback()` |

**Preconditions**: 
- Fallback triggered
- Each leg must receive projectId

**Test Steps**:
1. Trigger fallback chain
2. Verify all three legs receive projectId

**Expected Result**: vectorSimilaritySearch, codeSearchFallback, graphQueryFallback all called with projectId

---

### IT-11: CRAG — Audit Log All Decision Points

| Field | Value |
|-------|-------|
| **ID** | IT-11 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | Constraint K7, BR-CRAG-07, BR-EVAL-05, BR-REWRITE-07, BR-FALLBACK-09 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_audit_all_decisions()` |

**Preconditions**: 
- Full CRAG loop with rewrite + fallback
- Mock/inspect audit table

**Test Steps**:
1. Call `mem_search` triggering full loop
2. Query `memory_audit` table for CRAG operations

**Expected Result**: 
- `crag.evaluator` events (initial + after each rewrite)
- `crag.rewrite` events (each round)
- `crag.fallback` events (each leg attempted)
- `crag.refusal` if exhausted
- All have `actor`, `projectId`, `queryHash`, `timestamp`

---

### IT-12: CRAG — PII Masking in All Logs (B-19)

| Field | Value |
|-------|-------|
| **ID** | IT-12 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | Constraint K6, BR-CRAG-08, BR-EVAL-06, BR-REWRITE-06, BR-FALLBACK-08 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_pii_masking_all_logs()` |

**Preconditions**: 
- Query with PII: "user nguyen.van.a@company.com phone 0901234567 tạo flow"
- Full CRAG loop

**Test Steps**:
1. Call `mem_search`
2. Check all audit logs and response metadata

**Expected Result**: 
- No raw email/phone in any audit log
- `queryHash` in all events
- Response `rewriteTrace` contains hashes, not raw queries (if includeMetadata)

---

### IT-13: CRAG — Composite Score Tie-Breaker Preserved

| Field | Value |
|-------|-------|
| **ID** | IT-13 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | AC-D.7, BR-CRAG-06, Constraint K6 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_composite_score_preserved()` |

**Preconditions**: 
- Results from hybrid and fallback legs
- Known compositeScore ordering

**Test Steps**:
1. Call `mem_search` returning hybrid results
2. Call `mem_search` triggering fallback leg results
2. Verify compositeScore on all results

**Expected Result**: 
- All results have `compositeScore` field
- Same CompositeScorer logic applied regardless of source
- Ranking within same fusedScore uses compositeScore as tie-breaker

---

### IT-14: CRAG — Configuration Propagation

| Field | Value |
|-------|-------|
| **ID** | IT-14 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | TDD §4.3, TDD §7.1 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_config_propagation()` |

**Preconditions**: 
- Set env: `CRAG_EVALUATOR_THRESHOLD=0.8`, `CRAG_REWRITE_MAX_ROUNDS=2`

**Test Steps**:
1. Call `mem_search` with low-relevance query
2. Verify config used

**Expected Result**: 
- Threshold 0.8 used (not default 0.65)
- Max 2 rewrite rounds (not default 3)

---

### IT-15: CRAG — IncludeMetadata Response Format

| Field | Value |
|-------|-------|
| **ID** | IT-15 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §3.1.4, TDD §5.2 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_include_metadata()` |

**Preconditions**: 
- Query with `includeMetadata: true`

**Test Steps**:
1. Call `mem_search` with `includeMetadata: true`
2. Verify response structure

**Expected Result**: 
- Response includes `evaluatorScore`, `evaluatorVerdict`, `evaluatorThreshold`, `rewriteTrace`, `fallbackTrace`
- Each result includes `cragTrace`

---

### IT-16: CRAG — ExcludeMetadata Response Format

| Field | Value |
|-------|-------|
| **ID** | IT-16 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | FSD §3.1.4 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_exclude_metadata()` |

**Preconditions**: 
- Query with `includeMetadata: false` (default)

**Test Steps**:
1. Call `mem_search` without includeMetadata
2. Verify response structure

**Expected Result**: 
- Response has `success`, `data.results`, `data.packaged`
- No `evaluatorScore`, `rewriteTrace`, `fallbackTrace` in response
- Results don't have `cragTrace`

---

### IT-17: CRAG — Legacy Path Structured Refusal (No Silent Empty)

| Field | Value |
|-------|-------|
| **ID** | IT-17 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | AC-D.3, AC-D.6, BR-CRAG-05, BRD Appendix B B-2 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_legacy_no_silent_empty()` |

**Preconditions**: 
- H6 OFF (legacy path)
- Query with zero legacy results

**Test Steps**:
1. Call `mem_search`
2. Verify structured refusal

**Expected Result**: 
- `success = false`
- `error.code = 'NOT_ENOUGH_DATA'`
- `error.message` contains reason + sources tried
- NO bare "No knowledge found for..." string

---

### IT-18: CRAG — Non-Pega Query Fallback Works (Gate Removal)

| Field | Value |
|-------|-------|
| **ID** | IT-18 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | AC-D.2, BR-FALLBACK-03, BRD Appendix B B-1, B-3 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_non_pega_fallback_works()` |

**Preconditions**: 
- Query = "tìm hiểu về design pattern" (non-Pega, no PEGA_PATTERNS match)
- Zero hybrid results
- Graph has relevant nodes

**Test Steps**:
1. Call `mem_search`
2. Verify fallback chain reaches kb_graph_query

**Expected Result**: 
- `fallbackTrace` includes `kb_graph_query` with `attempted: true`
- Graph fallback NOT blocked by isPegaQuery

---

### IT-19: CRAG — Pega Query Still Works (Regression)

| Field | Value |
|-------|-------|
| **ID** | IT-19 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | AC-D.2, BRD Appendix B B-1 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_pega_query_regression()` |

**Preconditions**: 
- Query = "Rule-Obj-Flow definition" (matches PEGA_PATTERNS)
- Graph has relevant Pega nodes

**Test Steps**:
1. Call `mem_search`
2. Verify graph fallback works

**Expected Result**: 
- Fallback chain reaches kb_graph_query
- Results returned
- No regression on Pega queries

---

### IT-20: CRAG — VectorSimilaritySearch Pure Vector (No RRF)

| Field | Value |
|-------|-------|
| **ID** | IT-20 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §3.4.3, TDD §3.4.3 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_vector_similarity_pure()` |

**Preconditions**: 
- Fallback leg 1 triggered
- Mock/inspect VectorLeg directly

**Test Steps**:
1. Trigger fallback leg 1
2. Verify it bypasses RRF fusion

**Expected Result**: Calls VectorLeg directly; no BM25/Graph legs; no RRF fusion

---

### IT-21: CRAG — CodeSearchFallback Calls Both MCP Tools

| Field | Value |
|-------|-------|
| **ID** | IT-21 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §3.4.3, TDD §3.4.3, TDD §5.2 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_code_search_both_tools()` |

**Preconditions**: 
- Fallback leg 2 triggered
- Mock dispatcher for code_search and search_symbols

**Test Steps**:
1. Trigger fallback leg 2
2. Verify both tools called

**Expected Result**: Both `code_search` and `search_symbols` invoked with project-scoped query

---

### IT-22: CRAG — KBGraphQueryFallback 1-Hop Expansion

| Field | Value |
|-------|-------|
| **ID** | IT-22 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §3.4.3, TDD §3.4.3 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_graph_query_1_hop()` |

**Preconditions**: 
- Fallback leg 3 triggered
- Graph has labels + edges

**Test Steps**:
1. Trigger fallback leg 3
2. Verify expansion depth

**Expected Result**: Label search + 1-hop expansion executed

---

### IT-23: CRAG — Error Handling HybridService Throws

| Field | Value |
|-------|-------|
| **ID** | IT-23 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | UC-CRAG-001 EF-2, FSD §5.1 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_hybrid_service_error()` |

**Preconditions**: 
- HybridSearchService throws (vector DB unavailable)

**Test Steps**:
1. Call `mem_search`
2. Verify fallback chain executes

**Expected Result**: 
- Error logged
- Fallback chain starts at leg 1 (KB semantic, which may use same DB)
- If all legs fail → structured refusal

---

### IT-24: CRAG — Error Handling Code Intel Unavailable

| Field | Value |
|-------|-------|
| **ID** | IT-24 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | UC-CRAG-004 EF-2, FSD §5.2 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_code_intel_unavailable()` |

**Preconditions**: 
- code_intel MCP tools unavailable
- Fallback leg 2 triggered

**Test Steps**:
1. Trigger fallback leg 2
2. Verify continues to leg 3

**Expected Result**: 
- Leg 2 error logged (`crag.fallback.error`)
- Leg 3 attempted

---

### IT-25: CRAG — Error Handling Graph Query Fails

| Field | Value |
|-------|-------|
| **ID** | IT-25 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | UC-CRAG-004 EF-3, FSD §5.3 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_graph_query_fails()` |

**Preconditions**: 
- Graph DB unavailable
- Fallback leg 3 triggered

**Test Steps**:
1. Trigger fallback leg 3
2. Verify structured refusal

**Expected Result**: 
- Leg 3 error logged
- Structured refusal returned

---

### IT-26: CRAG — IC-52 Project Context Required Gate

| Field | Value |
|-------|-------|
| **ID** | IT-26 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | UC-CRAG-001 EF-4, FSD §3.1.6, Constraint K3 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_ic52_project_context_required()` |

**Preconditions**: 
- Call `mem_search` without projectId or invalid projectId

**Test Steps**:
1. Call `mem_search({ query: "test", projectId: "" })`
2. Verify immediate refusal

**Expected Result**: 
- `success = false`
- `error.code = 'PROJECT_CONTEXT_REQUIRED'`
- `error.message = "Yêu cầu ngữ cảnh dự án (projectId) để tìm kiếm"`
- NO CRAG evaluation performed (fail-closed)

---

### IT-27: CRAG — Concurrent Requests Isolation

| Field | Value |
|-------|-------|
| **ID** | IT-27 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | Constraint K3 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_concurrent_requests_isolation()` |

**Preconditions**: 
- 20 concurrent `mem_search` calls with different projectIds

**Test Steps**:
1. Execute concurrent requests
2. Verify isolation

**Expected Result**: 
- No cross-project data leakage
- Each request's audit logs have correct projectId
- No race conditions in rewrite/fallback state

---

### IT-28: CRAG — Embedding Service Integration

| Field | Value |
|-------|-------|
| **ID** | IT-28 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | BR-EVAL-01, TDD §5.4.1 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_embedding_service_integration()` |

**Preconditions**: 
- EmbeddingService available (ONNX or hash fallback)

**Test Steps**:
1. Call `mem_search` requiring evaluator
2. Verify embedding used

**Expected Result**: 
- Query embedded for evaluator
- Result embeddings used for centroid
- Cache works for repeated queries

---

### IT-29: CRAG — Rewrite Round Token Budget Enforcement

| Field | Value |
|-------|-------|
| **ID** | IT-29 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | BR-REWRITE-02, UC-CRAG-003 EF-3 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_rewrite_token_budget_enforcement()` |

**Preconditions**: 
- `CRAG_REWRITE_TOKEN_BUDGET = 100` (very low)
- Query requires multiple rewrites

**Test Steps**:
1. Call `mem_search` triggering rewrites
2. Verify budget enforced

**Expected Result**: 
- Rewrite stops when tokenBudget exhausted
- `rewriteTrace` last entry has `exhausted: true` or `tokenBudgetExceeded: true`
- Falls back to fallback chain

---

### IT-30: CRAG — Rewrite Max Rounds Enforcement

| Field | Value |
|-------|-------|
| **ID** | IT-30 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | BR-REWRITE-01 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_rewrite_max_rounds_enforcement()` |

**Preconditions**: 
- `CRAG_REWRITE_MAX_ROUNDS = 2`
- Query fails evaluator repeatedly

**Test Steps**:
1. Call `mem_search`
2. Verify max rounds enforced

**Expected Result**: 
- Exactly 2 rewrite rounds attempted
- Falls back to fallback chain after round 2

---

### IT-31: CRAG — LLM Grader Optional (Heuristic Default)

| Field | Value |
|-------|-------|
| **ID** | IT-31 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | Constraint K4, BR-EVAL-03, BR-REWRITE-04 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_llm_grader_optional()` |

**Preconditions**: 
- No LLM configured / LLM disabled
- Default heuristic mode

**Test Steps**:
1. Call `mem_search`
2. Verify heuristic used

**Expected Result**: 
- `evaluatorMode = 'heuristic'` (not 'llm')
- `rewriteStrategy = 'heuristic'`
- No LLM calls made

---

### IT-32: CRAG — LLM Grader Enabled Path

| Field | Value |
|-------|-------|
| **ID** | IT-32 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | UC-CRAG-002 AF-2, UC-CRAG-003 AF-1 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_llm_grader_enabled()` |

**Preconditions**: 
- `CRAG_EVALUATOR_MODE = 'llm'`
- `CRAG_REWRITE_STRATEGY = 'llm'`
- Mock LLM responses

**Test Steps**:
1. Call `mem_search`
2. Verify LLM used

**Expected Result**: 
- `evaluatorMode = 'llm'` (or 'heuristic-fallback' on failure)
- `rewriteStrategyUsed = 'llm'` (or 'heuristic-fallback')
- Timeouts/budgets respected

---

### IT-33: CRAG — Evaluation Set Before/After Measurement (AC-D.2, M-470.2)

| Field | Value |
|-------|-------|
| **ID** | IT-33 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | AC-D.2, AC-D.9, BRD §2 M-470.2 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_evaluation_set_before_after()` |

**Preconditions**: 
- Evaluation set loaded: `tests/fixtures/crag-eval-set.json` (≥30 questions)
- Ground truth: expected result IDs per question

**Test Steps**:
1. Run evaluation set with H6=OFF (legacy baseline)
2. Run evaluation set with H6=ON (CRAG enabled)
3. Compare correct-result rates

**Expected Result**: 
- Before/after metrics captured
- M-470.2 improvement measured and reported
- Results stored for TEST-REPORT

---

### IT-34: CRAG — Silent Empty Rate Zero (M-470.3)

| Field | Value |
|-------|-------|
| **ID** | IT-34 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | AC-D.3, AC-D.6, BRD §2 M-470.3 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_silent_empty_rate_zero()` |

**Preconditions**: 
- Negative set: `tests/fixtures/crag-negative-set.json` (20 out-of-scope questions)

**Test Steps**:
1. Run negative set
2. Count responses that are bare empty strings

**Expected Result**: 
- 0 responses with bare "No knowledge found..." or empty results without reason
- All not-found are structured refusals with reason + sources tried

---

### IT-35: CRAG — Loop Boundedness (M-470.4)

| Field | Value |
|-------|-------|
| **ID** | IT-35 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | AC-D.5, BRD §2 M-470.4 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_loop_boundedness()` |

**Preconditions**: 
- Evaluation set + negative set

**Test Steps**:
1. Run full test suite
2. Track max rewrite rounds and token budget per search

**Expected Result**: 
- Max rewrite rounds observed ≤ configured maxRounds (3)
- 0 rounds exceeding token budget (500)

---

### IT-36: CRAG — Latency Overhead (M-470.5)

| Field | Value |
|-------|-------|
| **ID** | IT-36 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | BRD §2 M-470.5 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_latency_overhead()` |

**Preconditions**: 
- Evaluation set
- Measure p95 added latency (CRAG total - baseline hybrid)

**Test Steps**:
1. Run evaluation set with timing
2. Compute p95 added latency

**Expected Result**: 
- p95 added latency ≤ threshold agreed by SM+QA
- Metrics logged for TEST-REPORT

---

### IT-37: CRAG — Fallback Observability (M-470.6)

| Field | Value |
|-------|-------|
| **ID** | IT-37 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | BRD §2 M-470.6 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_fallback_observability()` |

**Preconditions**: 
- Test cases triggering fallback

**Test Steps**:
1. Run fallback-triggering tests
2. Check audit logs for `crag.fallback` events

**Expected Result**: 
- 100% of fallback invocations have `crag.fallback` audit with `sourceUsed` field

---

### IT-38: CRAG — Isolation/Code-Path Regression (M-470.7)

| Field | Value |
|-------|-------|
| **ID** | IT-38 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | BRD §2 M-470.7 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_isolation_regression()` |

**Preconditions**: 
- Wave 2 isolation tests + code-path suites

**Test Steps**:
1. Run Wave 2 isolation tests (SEC-461)
2. Run Wave 2 code-path suites

**Expected Result**: 
- 0 failed / 0 skipped
- No cross-tenant results on any CRAG leg

---

### IT-39: CRAG — Response Envelope Contract (K11)

| Field | Value |
|-------|-------|
| **ID** | IT-39 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | Constraint K11, TDD §5.2 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_response_envelope_contract()` |

**Preconditions**: 
- Various success/failure scenarios

**Test Steps**:
1. Call `mem_search` for each scenario
2. Verify JSON envelope matches TDD §5.2

**Expected Result**: 
- Success: `{ success: true, data: { query, results[], cragTrace?, ... }, error: null }`
- Failure: `{ success: false, data: null, error: { code, message } }`
- Tool description updated to match behavior

---

### IT-40: CRAG — HTTP Endpoint Parity

| Field | Value |
|-------|-------|
| **ID** | IT-40 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | TDD §5.3 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_http_endpoint_parity()` |

**Preconditions**: 
- Server running
- JWT auth token

**Test Steps**:
1. POST `/api/v1/memory/search` with same payload as MCP tool
2. Compare response to `mem_search` tool

**Expected Result**: 
- Identical response format and behavior
- Same CRAG trace in response

---

### IT-41: CRAG — Dispatcher Integration (search.ts)

| Field | Value |
|-------|-------|
| **ID** | IT-41 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | FSD §2.2, TDD §3.1 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_dispatcher_integration()` |

**Preconditions**: 
- MemoryToolDispatcher routes to handleSearch

**Test Steps**:
1. Call dispatcher.dispatch('mem_search', args)
2. Verify CRAG wired in

**Expected Result**: 
- handleSearch executes CRAG loop after HybridSearchService
- H6 flag checked
- Legacy path also gets CRAG evaluation

---

### IT-42: CRAG — Graph Fallback Shared File Coordination (K8)

| Field | Value |
|-------|-------|
| **ID** | IT-42 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | Constraint K8, BRD §3.3 E4 |
| **Level** | IT |
| **File** | `backend/tests/integration/sa4e-470-crag.it.test.ts` |
| **Test Function** | `crag_graph_fallback_shared_file()` |

**Preconditions**: 
- `dispatchers/graph-fallback.ts` modified by SA4E-470 (remove Pega gate)
- SA4E-471 may also modify (multi-hop depth)

**Test Steps**:
1. Verify Pega gate removed
2. Verify 1-hop expansion still works
3. Verify no conflict with multi-hop parameter

**Expected Result**: 
- `isPegaQuery` check removed
- `executeGraphFallback` accepts non-Pega queries
- Multi-hop depth parameter (SA4E-471) compatible

---

## 7. E2E-API Testing (E2E-API-01 to E2E-API-28)

### E2E-API-01: Full CRAG Loop via mem_search Tool — Evaluator PASS

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-01 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `mem_search with high-relevance query → evaluator PASS` |
| **Traces To** | AC-D.1, AC-D.2, UC-CRAG-001 |

**Playwright/vitest**:
```typescript
test("E2E-API-01: mem_search high relevance → evaluator PASS", async () => {
  const res = await fetch(`${BASE_URL}/api/v1/memory/search`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: "tìm hiểu Rule-Obj-Flow", projectId: "proj-uat", includeMetadata: true })
  });
  const data = await res.json();
  expect(res.status).toBe(200);
  expect(data.success).toBe(true);
  expect(data.data.evaluatorVerdict).toBe("PASS");
  expect(data.data.evaluatorScore).toBeGreaterThanOrEqual(0.65);
  expect(data.data.rewriteTrace).toEqual([]);
  expect(data.data.fallbackTrace).toEqual([]);
});
```

---

### E2E-API-02: Full CRAG Loop via mem_search Tool — Rewrite PASS

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-02 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `mem_search paraphrase → evaluator FAIL → rewrite → PASS` |
| **Traces To** | AC-D.1, AC-D.2, AC-D.5, UC-CRAG-001 |

**Playwright/vitest**:
```typescript
test("E2E-API-02: mem_search paraphrase → rewrite → PASS", async () => {
  const res = await fetch(`${BASE_URL}/api/v1/memory/search`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: "cach tao flow pega", projectId: "proj-uat", includeMetadata: true })
  });
  const data = await res.json();
  expect(data.success).toBe(true);
  expect(data.data.rewriteTrace.length).toBeGreaterThan(0);
  expect(data.data.rewriteTrace[0].strategyUsed).toBe("synonym_expansion");
  expect(data.data.evaluatorVerdict).toBe("PASS");
});
```

---

### E2E-API-03: Full CRAG Loop via mem_search Tool — Fallback Leg 1 Wins

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-03 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `mem_search → rewrite exhausted → KB semantic fallback wins` |
| **Traces To** | AC-D.4, AC-D.5, UC-CRAG-004 |

---

### E2E-API-04: Full CRAG Loop via mem_search Tool — Fallback Leg 2 Wins

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-04 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `mem_search → fallback leg 2 (code_search) wins` |
| **Traces To** | AC-D.4, UC-CRAG-004 |

---

### E2E-API-05: Full CRAG Loop via mem_search Tool — Fallback Leg 3 Wins (Non-Pega)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-05 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `mem_search non-Pega query → fallback leg 3 (kb_graph_query) wins` |
| **Traces To** | AC-D.2, AC-D.4, BR-FALLBACK-03 |

---

### E2E-API-06: Full CRAG Loop via mem_search Tool — All Exhausted Refusal

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-06 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `mem_search out-of-scope → structured refusal with full trace` |
| **Traces To** | AC-D.3, AC-D.6, BR-CRAG-05 |

---

### E2E-API-07: H6 Flag OFF — Legacy Path with CRAG

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-07 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `H6=OFF → legacy search + CRAG evaluation` |
| **Traces To** | UC-CRAG-001 AF-1, Constraint K5 |

---

### E2E-API-08: Project Isolation — Cross-Tenant Prevention

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-08 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `Query proj-A data with proj-B context → no results` |
| **Traces To** | Constraint K3, BR-CRAG-09 |

---

### E2E-API-09: Structured Refusal Format — No Silent Empty

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-09 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `Zero results → structured refusal NOT bare string` |
| **Traces To** | AC-D.3, AC-D.6, BRD Appendix B B-2 |

---

### E2E-API-10: IncludeMetadata True — Full CRAG Trace in Response

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-10 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `includeMetadata=true → response has evaluatorScore, rewriteTrace, fallbackTrace` |
| **Traces To** | FSD §3.1.4, TDD §5.2 |

---

### E2E-API-11: IncludeMetadata False — Minimal Response

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-11 |
| **Priority** | Medium |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `includeMetadata=false → no CRAG trace in response` |
| **Traces To** | FSD §3.1.4 |

---

### E2E-API-12: Config Override — Threshold via Env

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-12 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `CRAG_EVALUATOR_THRESHOLD=0.8 → higher threshold used` |
| **Traces To** | TDD §4.3, TDD §7.1 |

---

### E2E-API-13: Config Override — Max Rounds via Env

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-13 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `CRAG_REWRITE_MAX_ROUNDS=2 → max 2 rewrite rounds` |
| **Traces To** | TDD §4.3, BR-REWRITE-01 |

---

### E2E-API-14: Config Override — Token Budget via Env

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-14 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `CRAG_REWRITE_TOKEN_BUDGET=100 → budget exhaustion` |
| **Traces To** | TDD §4.3, BR-REWRITE-02 |

---

### E2E-API-15: Config Override — Fallback Disabled

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-15 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `CRAG_FALLBACK_ENABLED=false → stops at rewrite exhaustion` |
| **Traces To** | TDD §4.3, TDD §7.1 |

---

### E2E-API-16: PII Masking — No Raw Data in Response/Logs

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-16 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `Query with PII → hashes only in response metadata and audit` |
| **Traces To** | Constraint K6, BR-CRAG-08, B-19 |

---

### E2E-API-17: Audit Log — All CRAG Events Present

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-17 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `Full CRAG loop → query memory_audit for crag.* events` |
| **Traces To** | Constraint K7, BR-CRAG-07 |

---

### E2E-API-18: Composite Score — Tie-Breaker on Results

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-18 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `Results have compositeScore field; ranking uses it as tie-breaker` |
| **Traces To** | AC-D.7, BR-CRAG-06 |

---

### E2E-API-19: IC-52 Gate — Missing ProjectId Returns Structured Error

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-19 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `mem_search without projectId → PROJECT_CONTEXT_REQUIRED` |
| **Traces To** | UC-CRAG-001 EF-4, FSD §3.1.6 |

---

### E2E-API-20: Non-Pega Query — Graph Fallback Works

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-20 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `Non-Pega query → kb_graph_query fallback attempted and succeeds` |
| **Traces To** | AC-D.2, BR-FALLBACK-03, BRD Appendix B B-3 |

---

### E2E-API-21: Pega Query — Graph Fallback Still Works (Regression)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-21 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `Pega query → kb_graph_query fallback works (no regression)` |
| **Traces To** | AC-D.2, BRD Appendix B B-1 |

---

### E2E-API-22: Evaluation Set — Before/After Metrics (M-470.2)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-22 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `Run eval set H6=OFF vs H6=ON → measure improvement` |
| **Traces To** | AC-D.2, AC-D.9, M-470.2 |

---

### E2E-API-23: Silent Empty Rate — Zero (M-470.3)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-23 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `Negative set → 0 bare empty responses` |
| **Traces To** | M-470.3 |

---

### E2E-API-24: Loop Boundedness — Max Rounds + Budget (M-470.4)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-24 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `Full test run → max rounds ≤ 3, 0 budget violations` |
| **Traces To** | M-470.4 |

---

### E2E-API-25: Latency Overhead — p95 Added (M-470.5)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-25 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `Measure p95 added latency on eval set` |
| **Traces To** | M-470.5 |

---

### E2E-API-26: Fallback Observability — 100% Source Logged (M-470.6)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-26 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `All fallback invocations have crag.fallback audit with sourceUsed` |
| **Traces To** | M-470.6 |

---

### E2E-API-27: Isolation Regression — Wave 2 Tests Pass (M-470.7)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-27 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `Run Wave 2 isolation + code-path tests → all pass` |
| **Traces To** | M-470.7 |

---

### E2E-API-28: HTTP Endpoint Parity with MCP Tool

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-28 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/sa4e-470-crag.e2e.test.ts` |
| **Scenario** | `POST /api/v1/memory/search ≡ mem_search tool` |
| **Traces To** | TDD §5.3 |

---

## 8. E2E-UI Testing (E2E-UI-01 to E2E-UI-08)

### E2E-UI-01: VS Code Extension — mem_search Output Rendering (Success)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-01 |
| **Priority** | High |
| **Type** | Automated (Playwright) |
| **Feature File** | `tests/e2e/sa4e-470-crag.ui.e2e.test.ts` |
| **Steps File** | `tests/e2e/helpers/memory-search.ts` |
| **Scenario** | `mem_search success response renders results list with scores` |
| **Traces To** | FSD §3.1.5 |

**Playwright**:
```typescript
test("E2E-UI-01: mem_search success renders results", async ({ page }) => {
  await page.goto("/chat");
  await page.fill('[data-testid="chat-input"]', "tìm hiểu Rule-Obj-Flow");
  await page.click('[data-testid="send-button"]');
  await expect(page.locator('[data-testid="search-results"]')).toBeVisible();
  await expect(page.locator('[data-testid="result-item"]')).toHaveCountGreaterThan(0);
});
```

---

### E2E-UI-02: VS Code Extension — mem_search Output Rendering (Structured Refusal)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-02 |
| **Priority** | High |
| **Type** | Automated (Playwright) |
| **Feature File** | `tests/e2e/sa4e-470-crag.ui.e2e.test.ts` |
| **Steps File** | `tests/e2e/helpers/memory-search.ts` |
| **Scenario** | `mem_search structured refusal renders "Không đủ dữ liệu" with reason` |
| **Traces To** | AC-D.3, AC-D.6 |

---

### E2E-UI-03: VS Code Extension — CRAG Trace Metadata Display (includeMetadata)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-03 |
| **Priority** | Medium |
| **Type** | Automated (Playwright) |
| **Feature File** | `tests/e2e/sa4e-470-crag.ui.e2e.test.ts` |
| **Steps File** | `tests/e2e/helpers/memory-search.ts` |
| **Scenario** | `includeMetadata=true → evaluator score, rewrite trace, fallback trace shown in UI` |
| **Traces To** | FSD §3.1.4 |

---

### E2E-UI-04: VS Code Extension — Loading State During CRAG Loop

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-04 |
| **Priority** | Medium |
| **Type** | Automated (Playwright) |
| **Feature File** | `tests/e2e/sa4e-470-crag.ui.e2e.test.ts` |
| **Steps File** | `tests/e2e/helpers/memory-search.ts` |
| **Scenario** | `Long CRAG loop (rewrite + fallback) shows progressive loading indicator` |
| **Traces To** | UX requirement |

---

### E2E-UI-05: VS Code Extension — Error State Display (Network/Server Error)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-05 |
| **Priority** | High |
| **Type** | Automated (Playwright) |
| **Feature File** | `tests/e2e/sa4e-470-crag.ui.e2e.test.ts` |
| **Steps File** | `tests/e2e/helpers/memory-search.ts` |
| **Scenario** | `Server error → user-friendly error message` |
| **Traces To** | FSD §3.1.6 error scenarios |

---

### E2E-UI-06: VS Code Extension — PII Not Displayed in UI

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-06 |
| **Priority** | Critical |
| **Type** | Automated (Playwright) |
| **Feature File** | `tests/e2e/sa4e-470-crag.ui.e2e.test.ts` |
| **Steps File** | `tests/e2e/helpers/memory-search.ts` |
| **Scenario** | `Query with PII → UI shows sanitized/hidden version` |
| **Traces To** | Constraint K6, B-19 |

---

### E2E-UI-07: VS Code Extension — Project Context Indicator

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-07 |
| **Priority** | High |
| **Type** | Automated (Playwright) |
| **Feature File** | `tests/e2e/sa4e-470-crag.ui.e2e.test.ts` |
| **Steps File** | `tests/e2e/helpers/memory-search.ts` |
| **Scenario** | `Active project shown in search context indicator` |
| **Traces To** | Constraint K3 |

---

### E2E-UI-08: VS Code Extension — H6 Flag Status Indicator

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-08 |
| **Priority** | Medium |
| **Type** | Automated (Playwright) |
| **Feature File** | `tests/e2e/sa4e-470-crag.ui.e2e.test.ts` |
| **Steps File** | `tests/e2e/helpers/memory-search.ts` |
| **Scenario** | `Hybrid search status (ON/OFF) shown in UI` |
| **Traces To** | Constraint K5 |

---

## 9. SIT — Manual Exploratory Testing (SIT-01 to SIT-15)

### SIT-01: Visual Verification — Structured Refusal Rendering

| Field | Value |
|-------|-------|
| **ID** | SIT-01 |
| **Priority** | Medium |
| **Type** | Manual (SIT) |
| **Scenario** | Verify "Không đủ dữ liệu" message renders correctly in VS Code extension with proper formatting, reason text, and sources tried list |
| **Expected** | Message readable; sources tried listed; no raw technical jargon |
| **Evidence** | Screenshot in `documents/SA4E-470/evidence/SIT-01-refusal-rendering.png` |

---

### SIT-02: Visual Verification — CRAG Trace Expandable Panel

| Field | Value |
|-------|-------|
| **ID** | SIT-02 |
| **Priority** | Medium |
| **Type** | Manual (SIT) |
| **Scenario** | Click "Show CRAG Trace" in UI → expands to show evaluator score, rewrite rounds, fallback legs with timestamps |
| **Expected** | Panel expands smoothly; all trace data visible; timestamps human-readable |
| **Evidence** | Screenshot in `documents/SA4E-470/evidence/SIT-02-crag-trace-panel.png` |

---

### SIT-03: Timing — Blocking Overlay During Fallback Chain

| Field | Value |
|-------|-------|
| **ID** | SIT-03 |
| **Priority** | Medium |
| **Type** | Manual (SIT) |
| **Scenario** | Trigger fallback chain (leg 1→2→3) → observe blocking overlay timing and responsiveness |
| **Expected** | Overlay appears immediately; progress updates per leg; no UI freeze |
| **Evidence** | Screen recording in `documents/SA4E-470/evidence/SIT-03-fallback-timing.mp4` |

---

### SIT-04: UX — Progressive Disclosure of Rewrite Rounds

| Field | Value |
|-------|-------|
| **ID** | SIT-04 |
| **Priority** | Low |
| **Type** | Manual (SIT) |
| **Scenario** | Query triggers 3 rewrite rounds → UI shows each round progressively or summary |
| **Expected** | User can see rewrite activity; not overwhelmed by technical detail |
| **Evidence** | Screenshot in `documents/SA4E-470/evidence/SIT-04-rewrite-progressive.png` |

---

### SIT-05: Edge Case — Very Long Query (500 chars) UI Handling

| Field | Value |
|-------|-------|
| **ID** | SIT-05 |
| **Priority** | Low |
| **Type** | Manual (SIT) |
| **Scenario** | Enter 500-char query → verify input handling, truncation display, processing |
| **Expected** | Input accepts 500 chars; display truncates with tooltip; processes correctly |
| **Evidence** | Screenshot in `documents/SA4E-470/evidence/SIT-05-long-query.png` |

---

### SIT-06: Edge Case — Empty Query Validation

| Field | Value |
|-------|-------|
| **ID** | SIT-06 |
| **Priority** | Low |
| **Type** | Manual (SIT) |
| **Scenario** | Submit empty query → verify validation message |
| **Expected** | Clear validation error: "Vui lòng nhập câu hỏi" |
| **Evidence** | Screenshot in `documents/SA4E-470/evidence/SIT-06-empty-query.png` |

---

### SIT-07: Edge Case — Special Characters in Query

| Field | Value |
|-------|-------|
| **ID** | SIT-07 |
| **Priority** | Low |
| **Type** | Manual (SIT) |
| **Scenario** | Query with special chars: `!@#$%^&*()_+{}|:"<>?~` ` → verify processing |
| **Expected** | Handled gracefully; no XSS; proper escaping in display |
| **Evidence** | Screenshot in `documents/SA4E-470/evidence/SIT-07-special-chars.png` |

---

### SIT-08: Edge Case — Unicode/Vietnamese Diacritics

| Field | Value |
|-------|-------|
| **ID** | SIT-08 |
| **Priority** | Medium |
| **Type** | Manual (SIT) |
| **Scenario** | Query with full Vietnamese diacritics: `Tìm hiểu về quy trình Rule-Obj-Flow trong Pega` |
| **Expected** | Processed correctly; synonym expansion works with diacritics |
| **Evidence** | Screenshot in `documents/SA4E-470/evidence/SIT-08-vietnamese-diacritics.png` |

---

### SIT-09: Cross-Browser — Chrome vs Edge Rendering

| Field | Value |
|-------|-------|
| **ID** | SIT-09 |
| **Priority** | Low |
| **Type** | Manual (SIT) |
| **Scenario** | Run SIT-01 through SIT-08 on Chrome 120+ and Edge 120+ |
| **Expected** | Consistent rendering and behavior |
| **Evidence** | Screenshots per browser in `documents/SA4E-470/evidence/SIT-09-cross-browser/` |

---

### SIT-10: Performance — Perceived Latency with CRAG Enabled

| Field | Value |
|-------|-------|
| **ID** | SIT-10 |
| **Priority** | Medium |
| **Type** | Manual (SIT) |
| **Scenario** | Compare perceived response time H6=OFF vs H6=ON for same queries |
| **Expected** | Added latency imperceptible for PASS paths; noticeable but acceptable for rewrite/fallback |
| **Evidence** | Timing notes in `documents/SA4E-470/evidence/SIT-10-perceived-latency.md` |

---

### SIT-11: Exploratory — Complex Multi-Intent Queries

| Field | Value |
|-------|-------|
| **ID** | SIT-11 |
| **Priority** | Medium |
| **Type** | Manual (SIT) |
| **Scenario** | Free-form testing with complex queries: "cách tạo flow và rule và decision table trong Pega" |
| **Expected** | Query decomposition (round 2) produces meaningful sub-queries; results relevant |
| **Evidence** | Notes in `documents/SA4E-470/evidence/SIT-11-multi-intent.md` |

---

### SIT-12: Exploratory — Ambiguous Queries

| Field | Value |
|-------|-------|
| **ID** | SIT-12 |
| **Priority** | Medium |
| **Type** | Manual (SIT) |
| **Scenario** | Ambiguous queries: "flow là gì", "rule hoạt động như thế nào" |
| **Expected** | Evaluator scores appropriately; rewrite generalizes; fallback finds relevant KB entries |
| **Evidence** | Notes in `documents/SA4E-470/evidence/SIT-12-ambiguous.md` |

---

### SIT-13: Exploratory — PII Handling in UI

| Field | Value |
|-------|-------|
| **ID** | SIT-13 |
| **Priority** | High |
| **Type** | Manual (SIT) |
| **Scenario** | Enter query with email, phone, ID card → verify not displayed in UI history/logs |
| **Expected** | PII masked in UI; only hashes in any visible metadata |
| **Evidence** | Screenshot in `documents/SA4E-470/evidence/SIT-13-pii-ui.png` |

---

### SIT-14: Exploratory — Project Switching Isolation

| Field | Value |
|-------|-------|
| **ID** | SIT-14 |
| **Priority** | High |
| **Type** | Manual (SIT) |
| **Scenario** | Switch project context in extension → verify search results scoped to new project |
| **Expected** | Immediate isolation; no stale results from previous project |
| **Evidence** | Screenshots in `documents/SA4E-470/evidence/SIT-14-project-switch.png` |

---

### SIT-15: Exploratory — H6 Flag Toggle Runtime

| Field | Value |
|-------|-------|
| **ID** | SIT-15 |
| **Priority** | Medium |
| **Type** | Manual (SIT) |
| **Scenario** | Toggle `KB_HYBRID_SEARCH_ENABLED` via config → verify CRAG activates/deactivates without restart |
| **Expected** | Flag change takes effect on next search; no restart required |
| **Evidence** | Notes in `documents/SA4E-470/evidence/SIT-15-h6-toggle.md` |

---

## 10. Requirements Traceability Matrix (RTM)

| Requirement | Source | Test Cases | Coverage |
|-------------|--------|------------|----------|
| AC-D.1 | BRD §4, FSD §3.2 | PBT-01..04, UT-01..25, IT-01..06, IT-33, E2E-API-01..06, E2E-API-22 | ✅ |
| AC-D.2 | BRD §4, FSD §3.1 | IT-01..06, IT-18, IT-19, IT-33, E2E-API-01..06, E2E-API-20..22 | ✅ |
| AC-D.3 | BRD §4, FSD §3.1.4 | IT-06, IT-17, IT-34, E2E-API-06, E2E-API-09, E2E-API-23 | ✅ |
| AC-D.4 | BRD §4, FSD §3.4 | PBT-07,08, UT-51..70, IT-03..05, IT-20..22, E2E-API-03..05, E2E-API-26 | ✅ |
| AC-D.5 | BRD §4, FSD §3.3 | PBT-05,06, UT-26..50, IT-02, IT-29,30, E2E-API-02, E2E-API-24 | ✅ |
| AC-D.6 | BRD §4, FSD §3.1 | IT-06, IT-17, IT-34, E2E-API-06, E2E-API-09, E2E-API-23 | ✅ |
| AC-D.7 | BRD §4, FSD §3.1.3 | UT-11, IT-13, E2E-API-18 | ✅ |
| AC-D.8 | BRD §4, FSD §3.1 | All UT, IT, E2E-API test cases | ✅ |
| AC-D.9 | BRD §4, FSD §3.1 | IT-33..38, E2E-API-22..27 | ✅ |
| UC-CRAG-001 | FSD §3.1.2 | IT-01..07, IT-17, E2E-API-01..07, E2E-API-19 | ✅ |
| UC-CRAG-002 | FSD §3.2.2 | UT-01..25, IT-01, IT-02, IT-31, IT-32, E2E-API-01 | ✅ |
| UC-CRAG-003 | FSD §3.3.2 | UT-26..50, IT-02, IT-29..30, IT-31, IT-32, E2E-API-02 | ✅ |
| UC-CRAG-004 | FSD §3.4.2 | UT-51..70, IT-03..06, IT-20..22, IT-23..25, E2E-API-03..06 | ✅ |
| BR-CRAG-01 | FSD §3.1.3 | UT-10..12, IT-14, E2E-API-12 | ✅ |
| BR-CRAG-02 | FSD §3.1.3 | UT-29,30,40,41, IT-29,30, E2E-API-13,14 | ✅ |
| BR-CRAG-03 | FSD §3.1.3 | IT-03..06, E2E-API-03..06 | ✅ |
| BR-CRAG-04 | FSD §3.1.3 | PBT-07, UT-58, IT-03..05 | ✅ |
| BR-CRAG-05 | FSD §3.1.3 | UT-54, IT-06, IT-17, E2E-API-06,09 | ✅ |
| BR-CRAG-06 | FSD §3.1.3 | PBT-11, UT-11, IT-13, E2E-API-18 | ✅ |
| BR-CRAG-07 | FSD §3.1.3 | UT-09,17,18, UT-35,36,38,48, UT-65,69, IT-11, IT-12, E2E-API-16,17 | ✅ |
| BR-CRAG-08 | FSD §3.1.3 | UT-16, UT-36, UT-50, UT-68, IT-12, E2E-API-16 | ✅ |
| BR-CRAG-09 | FSD §3.1.3 | UT-17, UT-35, UT-65, UT-77,78, IT-08..10, IT-26, E2E-API-08,19 | ✅ |
| BR-CRAG-10 | FSD §3.1.3 | IT-07, E2E-API-07 | ✅ |
| BR-EVAL-01 | FSD §3.2.3 | PBT-01..04, UT-01..04, UT-21..25 | ✅ |
| BR-EVAL-02 | FSD §3.2.3 | UT-10..12, IT-14 | ✅ |
| BR-EVAL-03 | FSD §3.2.3 | UT-05..08, IT-31, IT-32 | ✅ |
| BR-EVAL-04 | FSD §3.2.3 | UT-06..08, IT-31, IT-32 | ✅ |
| BR-EVAL-05 | FSD §3.2.3 | UT-09,13, IT-11, E2E-API-17 | ✅ |
| BR-EVAL-06 | FSD §3.2.3 | UT-16, IT-12, E2E-API-16 | ✅ |
| BR-REWRITE-01 | FSD §3.3.3 | PBT-05, UT-29,40, IT-30, E2E-API-13 | ✅ |
| BR-REWRITE-02 | FSD §3.3.3 | PBT-06, UT-30,37,41, IT-29, E2E-API-14 | ✅ |
| BR-REWRITE-03 | FSD §3.3.3 | UT-26..28,39,42..44 | ✅ |
| BR-REWRITE-04 | FSD §3.3.3 | UT-32..34, IT-31, IT-32 | ✅ |
| BR-REWRITE-05 | FSD §3.3.3 | UT-35, UT-77,78, IT-09 | ✅ |
| BR-REWRITE-06 | FSD §3.3.3 | UT-36, IT-12, E2E-API-16 | ✅ |
| BR-REWRITE-07 | FSD §3.3.3 | UT-38,48, IT-11, E2E-API-17 | ✅ |
| BR-FALLBACK-01 | FSD §3.4.3 | PBT-07, UT-58 | ✅ |
| BR-FALLBACK-02 | FSD §3.4.3 | PBT-07, UT-51..53 | ✅ |
| BR-FALLBACK-03 | FSD §3.4.3 | UT-63, IT-18, IT-22, E2E-API-20 | ✅ |
| BR-FALLBACK-04 | FSD §3.4.3 | UT-51..57,66, IT-11 | ✅ |
| BR-FALLBACK-05 | FSD §3.4.3 | UT-59, IT-20..22 | ✅ |
| BR-FALLBACK-06 | FSD §3.4.3 | PBT-08, UT-54,60, IT-06, E2E-API-06 | ✅ |
| BR-FALLBACK-07 | FSD §3.4.3 | UT-65, IT-10 | ✅ |
| BR-FALLBACK-08 | FSD §3.4.3 | UT-68, IT-12, E2E-API-16 | ✅ |
| BR-FALLBACK-09 | FSD §3.4.3 | UT-66,67,69, IT-11, E2E-API-17 | ✅ |

**Coverage Summary:**

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| Acceptance Criteria | 9 | 9 | 100% |
| Use Cases | 4 | 4 | 100% |
| Business Rules | 32 | 32 | 100% |
| **Overall** | **45** | **45** | **100%** |

---

## 11. Appendix

### Test Data Setup Scripts

```sql
-- Seed UAT KB with evaluation set documents
-- File: backend/tests/fixtures/seed-crag-eval-set.sql

INSERT INTO knowledge_entries (id, project_id, content, embedding, metadata, created_at) VALUES
  ('eval-001', 'proj-uat', 'Rule-Obj-Flow defines a business process flow in Pega...', '[0.1,0.2,...]', '{"type":"RULE_OBJ_FLOW","tier":"CONCEPT"}', '2026-12-01'),
  ('eval-002', 'proj-uat', 'Tạo mới Rule-Obj-Flow: right-click Process category → Create → Flow...', '[0.15,0.25,...]', '{"type":"HOW_TO","tier":"PROCEDURE"}', '2026-12-01'),
  -- ... 500+ entries for evaluation set

-- Seed graph nodes for kb_graph_query fallback
-- File: backend/tests/fixtures/seed-crag-graph.sql

INSERT INTO graph_nodes (id, label, project_id, properties) VALUES
  ('node-001', 'Rule-Obj-Flow', 'proj-uat', '{"pyClassName":"Rule-Obj-Flow"}'),
  ('node-002', 'Rule-Obj-Activity', 'proj-uat', '{"pyClassName":"Rule-Obj-Activity"}'),
  -- edges for 1-hop expansion
INSERT INTO graph_edges (source_id, target_id, edge_type, project_id) VALUES
  ('node-001', 'node-002', 'RELATES_TO', 'proj-uat');
```

```bash
# Run seeding
npm run db:seed:uat -- --fixture=crag-eval-set
npm run graph:seed:uat -- --fixture=crag-graph
npm run code:index -- --project=proj-uat
```

### Environment Configuration

```bash
# UAT Environment (.env.uat)
KB_HYBRID_SEARCH_ENABLED=1
CRAG_EVALUATOR_THRESHOLD=0.65
CRAG_EVALUATOR_MODE=heuristic
CRAG_REWRITE_MAX_ROUNDS=3
CRAG_REWRITE_TOKEN_BUDGET=500
CRAG_FALLBACK_ENABLED=true
DATABASE_URL=postgresql://user:pass@localhost:5432/sa4e_db_uat
VECTOR_DB_URL=postgresql://user:pass@localhost:5432/sa4e_db_uat
GRAPH_DB_URL=postgresql://user:pass@localhost:5432/sa4e_db_uat
CODE_INTEL_MCP_URL=http://localhost:9181/mcp
```

### Test Execution Commands

```bash
# Unit Tests
npm test -- --project=unit --testPathPattern="memory/search"

# Integration Tests
npm test -- --project=integration --testPathPattern="sa4e-470-crag"

# E2E-API Tests
npm test -- --project=e2e --testPathPattern="sa4e-470-crag.e2e"

# E2E-UI Tests
npx playwright test --project=chromium tests/e2e/sa4e-470-crag.ui.e2e.test.ts

# Full Test Suite (CI)
npm run test:all
```

### Evidence Directory Structure

```
documents/SA4E-470/evidence/
├── SIT-01-refusal-rendering.png
├── SIT-02-crag-trace-panel.png
├── SIT-03-fallback-timing.mp4
├── SIT-04-rewrite-progressive.png
├── SIT-05-long-query.png
├── SIT-06-empty-query.png
├── SIT-07-special-chars.png
├── SIT-08-vietnamese-diacritics.png
├── SIT-09-cross-browser/
├── SIT-10-perceived-latency.md
├── SIT-11-multi-intent.md
├── SIT-12-ambiguous.md
├── SIT-13-pii-ui.png
├── SIT-14-project-switch.png
├── SIT-15-h6-toggle.md
├── evaluation-report.json
├── before-after-metrics.csv
└── audit-log-export.json
```

---

*End of STC — SA4E-470 v1.0 (Draft). Prepared by QA Agent.*

## Addendum 2026-12-24 — test case đã thực thi (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Test file | Mức | Kết quả 2026-12-24 |
|---|---|---|
| `crag/__tests__/crag-branches.test.ts` | UT/IT | Passed |
| `crag-search.it.test.ts` | UT/IT | Passed |
| `crag-eval.test.ts` | UT/IT | Passed |
| `crag-pg.test.ts (PG)` | UT/IT/PG parity | Passed |

