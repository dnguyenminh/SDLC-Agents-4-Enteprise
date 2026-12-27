# Software Test Cases (STC)
## SDLC-Agents-4-Enterprise — SA4E-472: [P2] Self-RAG Gate — Retrieval Grader Node ("Do I need to retrieve at all?") Before the Tool Loop

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-472 |
| Title | [P2] Self-RAG Gate: Retrieval Grader Node (cần retrieve không?) trước tool loop |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related STP | `documents/SA4E-472/STP.md` |
| Related FSD | `documents/SA4E-472/FSD.md` (v1.1) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initiate document — auto-generated from FSD use cases and business rules |

---

## Test Case Summary

| Category | ID Range | Count | Priority |
|----------|----------|-------|----------|
| Functional — Happy Path | TC-001 to TC-099 | 12 | High |
| Functional — Alternative Flows | TC-100 to TC-199 | 8 | High |
| Functional — Exception/Error Flows | TC-200 to TC-299 | 10 | High |
| Business Rule Validation | TC-300 to TC-399 | 11 | High |
| Boundary & Negative Testing | TC-400 to TC-499 | 14 | Medium |
| UI/UX Testing | TC-500 to TC-599 | 4 | Medium |
| Non-Functional (Performance, Security) | TC-600 to TC-699 | 8 | Medium |
| Integration Testing | TC-700 to TC-799 | 12 | High |
| Regression Testing | TC-800 to TC-899 | 5 | Medium |

---

## 1. Functional Test Cases — Happy Path

### TC-001: SKIP_RETRIEVE for Greeting Query

| Field | Value |
|-------|-------|
| **ID** | TC-001 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-472-01 Main Flow step 5, AC-F.2, BR-472-02 |
| **Preconditions** | RetrievalGraderNode instantiated with default config; session created |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke RetrievalGraderNode.execute() with query: "hello" | — |
| 2 | Check returned state update | `retrievalDecision === 'SKIP_RETRIEVE'` |
| 3 | Verify `retrievedSegments` is empty array | `retrievedSegments.length === 0` |
| 4 | Verify decision log recorded | `retrievalDecisionLog.decision === 'SKIP_RETRIEVE'` |

**Test Data:** Query: `"hello"` (greeting)
**Postconditions:** False-block metric skipCount incremented

---

### TC-002: SKIP_RETRIEVE for Pure Coding Task Query

| Field | Value |
|-------|-------|
| **ID** | TC-002 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-472-01 Main Flow step 5, AC-F.2, BR-472-02 |
| **Preconditions** | RetrievalGraderNode instantiated with default config |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query: "write a function to sort an array" | — |
| 2 | Check returned state update | `retrievalDecision === 'SKIP_RETRIEVE'` |
| 3 | Verify no retrieval tool called | ContextRetriever.retrieve() not invoked |

**Test Data:** Query: `"write a function to sort an array"`
**Postconditions:** Gate score < 0.5 (retrieveThreshold)

---

### TC-003: SKIP_RETRIEVE for Local File Operation Query

| Field | Value |
|-------|-------|
| **ID** | TC-003 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-472-01 Main Flow step 5, AC-F.2 |
| **Preconditions** | RetrievalGraderNode instantiated with default config |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query: "read file package.json" | — |
| 2 | Check returned state update | `retrievalDecision === 'SKIP_RETRIEVE'` |
| 3 | Verify gate score computed | `retrievalGateScore < 0.5` |

**Test Data:** Query: `"read file package.json"`
**Postconditions:** SKIP_RETRIEVE logged

---

### TC-004: RETRIEVE for Documentation Query

| Field | Value |
|-------|-------|
| **ID** | TC-004 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-472-01 Main Flow step 5a, AC-F.2 |
| **Preconditions** | RetrievalGraderNode instantiated; ContextRetriever mocked to return segments |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query: "how to configure TypeScript strict mode" | — |
| 2 | Check returned state update | `retrievalDecision === 'RETRIEVE'` |
| 3 | Verify ContextRetriever.retrieve() called | Mock retrieve called once with original query |
| 4 | Verify segments returned | `retrievedSegments.length > 0` |

**Test Data:** Query: `"how to configure TypeScript strict mode"`
**Postconditions:** RETRIEVE logged with segment scores

---

### TC-005: RETRIEVE for Code Fact-Seeking Query

| Field | Value |
|-------|-------|
| **ID** | TC-005 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-472-01 Main Flow step 5a, AC-F.2 |
| **Preconditions** | RetrievalGraderNode instantiated; ContextRetriever mocked |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query: "what is the ContextRetriever class" | — |
| 2 | Check returned state update | `retrievalDecision === 'RETRIEVE'` |
| 3 | Verify gate score ≥ threshold | `retrievalGateScore >= 0.5` |
| 4 | Verify segments scored and filtered | `segmentScores` present, `retrievedSegments` filtered |

**Test Data:** Query: `"what is the ContextRetriever class"`
**Postconditions:** RETRIEVE logged with filtered segments

---

### TC-006: RETRIEVE_THEN_RETRY — Low Initial Score Triggers Retry

| Field | Value |
|-------|-------|
| **ID** | TC-006 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-472-01 Main Flow step 5b, AC-F.4, BR-472-04 |
| **Preconditions** | RetrievalGraderNode instantiated; ContextRetriever returns low-relevance segments first, then high-relevance on rewrite; CRAG rewrite function mocked |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query: "explain the retrieval grader node" | — |
| 2 | First retrieval returns segments with low faithfulness scores | `retrievalDecision` becomes `RETRIEVE_THEN_RETRY` |
| 3 | CRAG rewriteFn called | Rewrite function invoked with original query |
| 4 | Second retrieval returns high-relevance segments | `retryCount === 1`, `stopReason === 'success'` |
| 5 | Final decision RETRIEVE with filtered segments | `retrievalDecision === 'RETRIEVE'`, `retrievedSegments` relevant |

**Test Data:** 
- Initial query: `"explain the retrieval grader node"`
- Mock rewriteFn: returns `"retrieval grader node Self-RAG gate LangGraph"`
- Initial segments: low scores (< 0.6), Retry segments: high scores (> 0.8)
**Postconditions:** RETRIEVE_THEN_RETRY logged with retryCount=1, stopReason=success

---

### TC-007: Per-Segment Scoring — High Relevance Segments Included

| Field | Value |
|-------|-------|
| **ID** | TC-007 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | FSD §3.2, AC-F.3, BR-472-03 |
| **Preconditions** | RetrievalGraderNode with RETRIEVE decision; ContextRetriever returns 5 segments; Faithfulness mock returns high scores |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query needing retrieval | — |
| 2 | Verify all 5 segments scored | `segmentScores.length === 5` |
| 3 | Check all segments have relevanceScore ≥ 0.6 | All `included === true` |
| 4 | Verify all segments in retrievedSegments | `retrievedSegments.length === 5` |

**Test Data:** 5 segments with mock faithfulness scores: 0.9, 0.85, 0.8, 0.75, 0.7
**Postconditions:** All segments included; segmentScores show all included=true

---

### TC-008: Per-Segment Scoring — Low Relevance Segments Excluded

| Field | Value |
|-------|-------|
| **ID** | TC-008 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | FSD §3.2, AC-F.3, BR-472-03 |
| **Preconditions** | RetrievalGraderNode with RETRIEVE decision; ContextRetriever returns 4 segments; Faithfulness mock returns mixed scores |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query needing retrieval | — |
| 2 | Verify all 4 segments scored | `segmentScores.length === 4` |
| 3 | Check segments with score < 0.6 excluded | 2 segments `included === false` |
| 4 | Verify only relevant segments in retrievedSegments | `retrievedSegments.length === 2` |

**Test Data:** 4 segments with mock faithfulness scores: 0.9, 0.7, 0.4, 0.3
**Postconditions:** 2 segments excluded; retrievedSegments contains only 2 high-score segments

---

### TC-009: Segment Score Preserves Source Labels (SA4E-461)

| Field | Value |
|-------|-------|
| **ID** | TC-009 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | FSD §3.2.2, SA4E-461 AC2.5 |
| **Preconditions** | RetrievalGraderNode with RETRIEVE; ContextRetriever returns segments with sourceLabel (filePath, page, headingPath, chunkId, contentHash) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query needing retrieval | — |
| 2 | Check each segmentScore has sourceLabel | All `segmentScore.sourceLabel` populated |
| 3 | Verify sourceLabel format matches SA4E-461 | Format: `"filePath > p.page > headingPath > chunk:chunkId"` |

**Test Data:** Segments with sourceLabel: `{filePath: "src/foo.ts", page: 1, headingPath: "Class Foo", chunkId: "abc123", contentHash: "xyz"}`
**Postconditions:** Source labels preserved for citation traceability

---

### TC-010: Retry Round Limit Enforcement (maxRetryRounds=2)

| Field | Value |
|-------|-------|
| **ID** | TC-010 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | FSD §3.3.2, BR-472-04, AC-F.4 |
| **Preconditions** | RetrievalGraderNode config: maxRetryRounds=2; ContextRetriever always returns low-relevance segments; CRAG rewriteFn mocked |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query triggering RETRIEVE_THEN_RETRY | — |
| 2 | First retry round executes | `retryCount === 1` |
| 3 | Second retry round executes | `retryCount === 2` |
| 4 | Third round NOT executed (limit reached) | `retryCount === 2`, `stopReason === 'max_rounds'` |
| 5 | Best segments returned | `retrievedSegments` from best scoring round |

**Test Data:** All retrievals return segments with scores < 0.5
**Postconditions:** RETRIEVE_THEN_RETRY logged with retryCount=2, stopReason=max_rounds

---

### TC-011: Retry Token Budget Enforcement (retryTokenBudget=2000)

| Field | Value |
|-------|-------|
| **ID** | TC-011 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | FSD §3.3.2, BR-472-04, C3 |
| **Preconditions** | RetrievalGraderNode config: retryTokenBudget=2000; ContextRetriever returns large segments (total tokens > 2000 after 2 rounds) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query triggering RETRIEVE_THEN_RETRY | — |
| 2 | First round retrieves segments (~1500 tokens) | `tokensUsed ≈ 1500` |
| 3 | Second round retrieves segments (~1000 tokens) | `tokensUsed ≈ 2500` (exceeds 2000) |
| 4 | Retry stops due to budget exhaustion | `stopReason === 'budget_exhausted'` |
| 5 | Best segments up to budget returned | `retrievedSegments` from round 1 |

**Test Data:** Segments with tokenCount: round1=1500, round2=1000
**Postconditions:** RETRIEVE_THEN_RETRY logged with stopReason=budget_exhausted

---

### TC-012: Fail-Open on Grader Timeout

| Field | Value |
|-------|-------|
| **ID** | TC-012 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | FSD §3.1.2 AF-1, BR-472-10 |
| **Preconditions** | RetrievalGraderNode config: graderTimeoutMs=100; scoreRetrievalNecessity artificially delayed > 100ms |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with any query | — |
| 2 | Grader computation times out | Timeout triggers fail-open |
| 3 | Decision defaults to RETRIEVE | `retrievalDecision === 'RETRIEVE'` |
| 4 | Error logged with fallback decision | Log contains `GRADE_ERROR → fail-open RETRIEVE` |
| 5 | Retrieval proceeds (ContextRetriever called) | Tool loop can proceed |

**Test Data:** Query: `"any query"`, timeout: 100ms, grader delay: 200ms
**Postconditions:** Fail-open RETRIEVE logged; no crash

---

## 2. Functional Test Cases — Alternative Flows

### TC-100: AF-2 — Retrieval Returns Zero Segments

| Field | Value |
|-------|-------|
| **ID** | TC-100 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-472-01 AF-2, FSD §3.1.2 |
| **Preconditions** | RetrievalGraderNode with RETRIEVE decision; ContextRetriever returns empty contextFiles |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query needing retrieval | — |
| 2 | ContextRetriever returns empty result | `retrievedSegments.length === 0` |
| 3 | Empty result logged | Decision log shows `source: 'none'` or similar |
| 4 | Gate proceeds without retry (no segments to score) | `retrievalDecision === 'RETRIEVE'`, `segmentScores: []` |

**Test Data:** Query: `"obscure topic not in KB"`, ContextRetriever result: `{contextFiles: [], totalTokens: 0}`
**Postconditions:** No silent "No knowledge found"; logged appropriately

---

### TC-101: AF-3 — Query Rewrite Function Unavailable

| Field | Value |
|-------|-------|
| **ID** | TC-101 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-472-01 AF-3, FSD §3.1.2, FSD §5.3 |
| **Preconditions** | RetrievalGraderNode instantiated without rewriteFn; RETRIEVE_THEN_RETRY condition met |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query triggering RETRIEVE_THEN_RETRY | — |
| 2 | Initial retrieval returns low-relevance segments | — |
| 3 | Retry logic detects rewriteFn unavailable | Log: `Query rewrite function unavailable, stopping retry` |
| 4 | Retry stops with `stopReason === 'rewrite_failed'` | `retryCount === 0`, best initial segments returned |

**Test Data:** No rewriteFn provided in constructor; low-relevance initial segments
**Postconditions:** rewrite_failed logged; best effort segments returned

---

### TC-102: AF-3 — Query Rewrite Function Throws Error

| Field | Value |
|-------|-------|
| **ID** | TC-102 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-472-01 AF-3, FSD §5.3 |
| **Preconditions** | RetrievalGraderNode with rewriteFn that throws; RETRIEVE_THEN_RETRY condition met |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query triggering RETRIEVE_THEN_RETRY | — |
| 2 | rewriteFn throws error | Catch block executes |
| 3 | Retry stops with `stopReason === 'rewrite_failed'` | Log: `Query rewrite failed, stopping retry` |
| 4 | Best segments returned | `retrievedSegments` from initial retrieval |

**Test Data:** rewriteFn: `async () => { throw new Error('LLM unavailable'); }`
**Postconditions:** rewrite_failed logged; no crash

---

### TC-103: SKIP_RETRIEVE for Mixed-Intent Query (Negative Signals Dominate)

| Field | Value |
|-------|-------|
| **ID** | TC-103 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | FSD §6.1.2, UC-472-01 |
| **Preconditions** | RetrievalGraderNode with default config |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query: "thanks, write a hello world function" | — |
| 2 | Greeting + pure coding task signals | Score: greeting (-0.5) + coding (-0.3) + doc (0) = -0.8 → clamped to 0 |
| 3 | Decision SKIP_RETRIEVE | `retrievalDecision === 'SKIP_RETRIEVE'` |

**Test Data:** Query: `"thanks, write a hello world function"`
**Postconditions:** SKIP_RETRIEVE; negative signals dominate

---

### TC-104: RETRIEVE for Mixed-Intent Query (Positive Signals Dominate)

| Field | Value |
|-------|-------|
| **ID** | TC-104 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | FSD §6.1.2, UC-472-01 |
| **Preconditions** | RetrievalGraderNode with default config |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query: "what is the ContextRetriever class and how to use it" | — |
| 2 | Fact-seeking + doc intent + code intent | Score: 0.2 + 0.3 + 0.3 = 0.8 |
| 3 | Decision RETRIEVE | `retrievalDecision === 'RETRIEVE'`, `gateScore >= 0.5` |

**Test Data:** Query: `"what is the ContextRetriever class and how to use it"`
**Postconditions:** RETRIEVE; positive signals dominate

---

### TC-105: RETRIEVE_THEN_RETRY — Success on First Retry

| Field | Value |
|-------|-------|
| **ID** | TC-105 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-472-01 step 5b, AC-F.4 |
| **Preconditions** | RetrievalGraderNode; first retrieval low avg score; rewrite improves results |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query | — |
| 2 | Initial avg segment score: 0.4 (< retrieveThreshold 0.5) | Decision becomes RETRIEVE_THEN_RETRY |
| 3 | Rewrite improves query | rewriteFn returns better query |
| 4 | Second retrieval avg score: 0.85 (≥ threshold) | `stopReason === 'success'`, `retryCount === 1` |

**Test Data:** Initial segments scores: [0.3, 0.4, 0.5] avg=0.4; Retry segments scores: [0.9, 0.8, 0.85] avg=0.85
**Postconditions:** RETRIEVE_THEN_RETRY logged with retryCount=1, stopReason=success

---

### TC-106: Configuration Override — Custom Thresholds

| Field | Value |
|-------|-------|
| **ID** | TC-106 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | FSD §3.1.4 RetrievalGateConfig |
| **Preconditions** | RetrievalGraderNode instantiated with custom config: retrieveThreshold=0.7, segmentRelevanceThreshold=0.8 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query scoring 0.6 | — |
| 2 | With default threshold (0.5) → RETRIEVE; with custom (0.7) → SKIP_RETRIEVE | `retrievalDecision === 'SKIP_RETRIEVE'` |
| 3 | Verify config used | `retrievalGateScore === 0.6` |

**Test Data:** Query with computed score 0.6; config override
**Postconditions:** Custom thresholds respected

---

### TC-107: Model Tier Affects Strategy (If Implemented)

| Field | Value |
|-------|-------|
| **ID** | TC-107 |
| **Priority** | Low |
| **Type** | Functional — Alternative Flow |
| **Requirement** | FSD §3.1.4, TDD §3.2.3 modelTier field |
| **Preconditions** | RetrievalGraderNode invoked with different modelTier values |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with modelTier: "small" | Decision recorded with modelTier="small" |
| 2 | Invoke with modelTier: "large" | Decision recorded with modelTier="large" |
| 3 | Verify modelTier in decision log | `retrievalDecisionLog.modelTier` matches input |

**Test Data:** Same query, different modelTier in PipelineState
**Postconditions:** Model tier captured for audit/analytics

---

## 3. Functional Test Cases — Exception/Error Flows

### TC-200: EF-1 — Invalid Decision Enum Value

| Field | Value |
|-------|-------|
| **ID** | TC-200 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-472-01 EF-1, BR-472-10 |
| **Preconditions** | RetrievalGraderNode; internal logic corrupted to produce invalid decision (simulated via test hook) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Force invalid decision value (e.g., "INVALID_DECISION") | — |
| 2 | Node catches invalid enum | Fail-open triggered |
| 3 | Decision defaults to RETRIEVE | `retrievalDecision === 'RETRIEVE'` |
| 4 | Error logged | Log contains `Invalid decision enum` + fallback |

**Test Data:** Simulated internal state corruption
**Postconditions:** Fail-open RETRIEVE; no crash

---

### TC-201: EF-2 — Segment Score Outside [0,1] Range

| Field | Value |
|-------|-------|
| **ID** | TC-201 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-472-01 EF-2, FSD §3.2.2 Validation Rules |
| **Preconditions** | Faithfulness mock returns score > 1 or < 0 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with RETRIEVE decision | — |
| 2 | Faithfulness returns score 1.5 | Score clamped to 1.0 |
| 3 | Faithfulness returns score -0.2 | Score clamped to 0.0 |
| 4 | Anomaly logged | Log contains `score clamped` or similar |
| 5 | Segment included/excluded based on clamped score | Clamped score used for threshold comparison |

**Test Data:** Faithfulness mock: `{score: 1.5, issues: []}` and `{score: -0.2, issues: []}`
**Postconditions:** Scores clamped to [0,1]; logging of anomaly

---

### TC-202: EF-3 — Token Budget Exceeded During Retry

| Field | Value |
|-------|-------|
| **ID** | TC-202 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-472-01 EF-3, BR-472-04, C3 |
| **Preconditions** | RetrievalGraderNode config: retryTokenBudget=500; ContextRetriever returns large segments |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke triggering RETRIEVE_THEN_RETRY | — |
| 2 | First round uses 400 tokens | `tokensUsed = 400` |
| 3 | Second round would exceed 500 | Retry stops before second round |
| 4 | `stopReason === 'budget_exhausted'` | Logged with budget exhaustion reason |
| 5 | Best segments from round 1 returned | `retrievedSegments` from first round |

**Test Data:** Segments: round1=400 tokens, round2=200 tokens; budget=500
**Postconditions:** budget_exhausted logged; best effort returned

---

### TC-203: Grader Error During Necessity Scoring

| Field | Value |
|-------|-------|
| **ID** | TC-203 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-472-01 AF-1, BR-472-10 |
| **Preconditions** | scoreRetrievalNecessity throws unexpected error |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with any query | — |
| 2 | Necessity scoring throws | Catch block executes |
| 3 | Fail-open to RETRIEVE | `retrievalDecision === 'RETRIEVE'` |
| 4 | Error logged with queryHash | Log: `GRADE_ERROR → fail-open RETRIEVE` |
| 5 | Minimal state returned | `retrievedSegments: []`, `gateScore: 0` |

**Test Data:** Mock scoreRetrievalNecessity throws `new Error('Internal error')`
**Postconditions:** Fail-open; no crash; error logged

---

### TC-204: ContextRetriever Throws Error

| Field | Value |
|-------|-------|
| **ID** | TC-204 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-472-01 AF-2, FSD §5.1 Error Handling |
| **Preconditions** | RETRIEVE decision; ContextRetriever.retrieve() throws |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with RETRIEVE query | — |
| 2 | ContextRetriever throws error | Catch block executes |
| 3 | Empty segments returned | `retrievedSegments: []`, `segmentScores: []` |
| 4 | Error logged | Log: retrieval error |
| 5 | Gate proceeds (no crash) | State update returned |

**Test Data:** ContextRetriever mock throws `new Error('Network error')`
**Postconditions:** Empty context; error logged; no crash

---

### TC-205: Faithfulness Grader Timeout (GRADE_TIMEOUT)

| Field | Value |
|-------|-------|
| **ID** | TC-205 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §5.2 Error Handling, hallucination-grader.ts:58-62 |
| **Preconditions** | RETRIEVE decision; Faithfulness computeFaithfulness times out |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with RETRIEVE query | — |
| 2 | Faithfulness scoring times out | `withTimeout` triggers |
| 3 | Segment score = 0, issues = ['GRADE_ERROR: timeout'] | Per FSD §5.2 |
| 4 | Segment excluded (score 0 < threshold) | `included === false` |
| 5 | Other segments processed normally | Remaining segments scored correctly |

**Test Data:** computeFaithfulness mock delays > graderTimeoutMs
**Postconditions:** Timeout segment scored 0, excluded; others processed

---

### TC-206: Faithfulness Returns Invalid GradeResult Shape

| Field | Value |
|-------|-------|
| **ID** | TC-206 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §5.2 Error Handling, hallucination-grader.ts:65-68 |
| **Preconditions** | RETRIEVE decision; computeFaithfulness returns malformed object |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with RETRIEVE query | — |
| 2 | Faithfulness returns `{ invalid: true }` | Shape validation fails |
| 3 | Segment score = 0, issues = ['GRADE_ERROR: invalid grader output'] | Per FSD §5.2 |
| 4 | Segment excluded | `included === false` |
| 5 | Anomaly logged | Log: invalid grader output |

**Test Data:** computeFaithfulness mock returns `{ foo: 'bar' }`
**Postconditions:** Invalid shape handled gracefully; score 0

---

### TC-207: Empty Query Validation Error

| Field | Value |
|-------|-------|
| **ID** | TC-207 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §3.1.4 Input Data validation, TDD §3.3.1 |
| **Preconditions** | RetrievalGraderNode.execute() called with empty/missing query |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query: "" (empty string) | — |
| 2 | Validation throws | Error: "Query is required for retrieval grader node" |
| 3 | State not corrupted | Proper error propagation |

**Test Data:** Query: `""`, `undefined`, `"   "` (whitespace only)
**Postconditions:** Validation error thrown before processing

---

### TC-208: Missing SessionId in State

| Field | Value |
|-------|-------|
| **ID** | TC-208 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §3.1.4 sessionId required |
| **Preconditions** | PipelineState missing sessionId |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with state missing sessionId | — |
| 2 | Node handles gracefully | Uses fallback or generates UUID |
| 3 | Decision log has sessionId | `retrievalDecisionLog.sessionId` populated |

**Test Data:** PipelineState without sessionId field
**Postconditions:** Session correlation maintained

---

### TC-209: Concurrent Grader Executions (Thread Safety)

| Field | Value |
|-------|-------|
| **ID** | TC-209 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | TDD §3.3 RetrievalGraderNode class design |
| **Preconditions** | Multiple concurrent execute() calls on same instance |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Fire 10 concurrent execute() calls | — |
| 2 | All complete without race conditions | Each returns correct decision for its query |
| 3 | Metrics updated correctly | skipCount, falseBlockCount accurate |

**Test Data:** 10 different queries fired simultaneously
**Postconditions:** Thread-safe metrics; correct per-query decisions

---

## 4. Business Rule Validation

### TC-300: BR-472-01 — Node Location and Name Verification

| Field | Value |
|-------|-------|
| **ID** | TC-300 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-472-01, AC-F.1 |
| **Preconditions** | Codebase available for inspection |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify file exists: `extension/src/chat/engine/rag-grader-nodes.ts` | File exists |
| 2 | Verify class name: `RetrievalGraderNode` | Class exists |
| 3 | Verify NO file at: `extension/src/pi-agent/retrieval-gate.ts` | File does NOT exist |
| 4 | Verify node registered as `retrieval_grader` in chat subgraph | LangGraph node registration correct |

**Test Data:** Code inspection
**Postconditions:** Single node at correct location; no parallel concept

---

### TC-301: BR-472-02 — Decision Derived from Computed Score

| Field | Value |
|-------|-------|
| **ID** | TC-301 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-472-02, AC-F.2 |
| **Preconditions** | RetrievalGraderNode with known scoring logic |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Test query with score 0.3 (below threshold 0.5) | Decision: SKIP_RETRIEVE |
| 2 | Test query with score 0.7 (above threshold 0.5) | Decision: RETRIEVE |
| 3 | Verify decision matches score comparison | No prompt-only decision logic exists |

**Test Data:** Queries with known feature extraction scores
**Postconditions:** Decision purely score-based; no LLM prompt decision

---

### TC-302: BR-472-03 — Per-Segment Scoring Reuses Faithfulness

| Field | Value |
|-------|-------|
| **ID** | TC-302 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-472-03, AC-F.3 |
| **Preconditions** | RetrievalGraderNode; computeFaithfulness available |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke RETRIEVE with segments | — |
| 2 | Verify computeFaithfulness called per segment | Mock called N times for N segments |
| 3 | Verify segment score = faithfulness score | `relevanceScore === faithfulnessResult.score` |
| 4 | Verify no new scoring algorithm imported | Only faithfulness.ts imported for scoring |

**Test Data:** N segments, mocked faithfulness responses
**Postconditions:** Faithfulness reused; no duplicate scoring logic

---

### TC-303: BR-472-04 — Bounded Retry by Round Limit

| Field | Value |
|-------|-------|
| **ID** | TC-303 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-472-04, AC-F.4 |
| **Preconditions** | Config: maxRetryRounds=2; always low scores |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke triggering RETRIEVE_THEN_RETRY | — |
| 2 | Count retry rounds executed | Exactly 2 rounds |
| 3 | Verify stop at limit | `retryCount === 2`, `stopReason === 'max_rounds'` |

**Test Data:** Persistent low-relevance segments
**Postconditions:** Hard stop at maxRetryRounds; logged

---

### TC-304: BR-472-04 — Bounded Retry by Token Budget

| Field | Value |
|-------|-------|
| **ID** | TC-304 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-472-04, AC-F.4, C3 |
| **Preconditions** | Config: retryTokenBudget=2000; segments large |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke triggering RETRIEVE_THEN_RETRY | — |
| 2 | Track cumulative tokens | Stops when tokensUsed ≥ 2000 |
| 3 | Verify stopReason | `stopReason === 'budget_exhausted'` |

**Test Data:** Segments exceeding token budget
**Postconditions:** Hard stop at token budget; logged

---

### TC-305: BR-472-05 — Complete Decision Logging

| Field | Value |
|-------|-------|
| **ID** | TC-305 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-472-05, AC-F.6 |
| **Preconditions** | RetrievalGraderNode with logger |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke SKIP_RETRIEVE query | Log contains all required fields |
| 2 | Invoke RETRIEVE query | Log contains segmentScores, gateScore, source |
| 3 | Invoke RETRIEVE_THEN_RETRY query | Log contains retryCount, rewrittenQuery, stopReason |
| 4 | Verify all fields per FSD §3.4.2 | decision, query, gateScore, segmentScores[], retryCount, source, decisionReason, timestamp, sessionId, modelTier |

**Test Data:** Three queries triggering each decision type
**Postconditions:** Complete audit trail for every decision

---

### TC-306: BR-472-05 — No Sensitive Content in Logs

| Field | Value |
|-------|-------|
| **ID** | TC-306 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-472-05, AC-F.6, SA4E-463 |
| **Preconditions** | RetrievalGraderNode with query masking; queries containing secrets |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query: "my api_key=sk-12345" | — |
| 2 | Check logged query | Log shows masked: `"my api_key=[REDACTED]"` |
| 3 | Invoke with email: "contact john@example.com" | Log shows: `"contact [EMAIL]"` |
| 4 | Verify queryHash only in structured logs | No raw query in JSON log output |

**Test Data:** Queries with API keys, emails, passwords, long tokens
**Postconditions:** No secrets/PII in logs; masking per SA4E-463

---

### TC-307: BR-472-06 — False-Block Rate Metric Exposed

| Field | Value |
|-------|-------|
| **ID** | TC-307 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-472-06, AC-F.6, FSD §3.4.3 |
| **Preconditions** | RetrievalGateMetrics instantiated |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Record 10 SKIP_RETRIEVE decisions | `skipCount === 10` |
| 2 | Record 2 false blocks | `falseBlockCount === 2` |
| 3 | Check getFalseBlockRate() | Returns 0.2 |
| 4 | Check getMetrics() | Returns all three metrics |

**Test Data:** 10 skip decisions, 2 confirmed false blocks
**Postconditions:** Metric exposed for telemetry/Prometheus

---

### TC-308: BR-472-07 — Loop Guards Unchanged (Regression)

| Field | Value |
|-------|-------|
| **ID** | TC-308 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-472-07, AC-F.5 |
| **Preconditions** | Existing loop-guard tests available |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run existing AntiLoopGuards tests | All pass |
| 2 | Run existing CircuitBreaker tests | All pass |
| 3 | Run existing TurnBudgetGuard tests | All pass |
| 4 | Run existing TokenBudgetManager tests | All pass |

**Test Data:** Existing test suite
**Postconditions:** Zero regression on loop guards

---

### TC-309: BR-472-08 — Answer Verification Unchanged (Regression)

| Field | Value |
|-------|-------|
| **ID** | TC-309 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-472-08, AC-F.5 |
| **Preconditions** | Existing verification-loop tests available |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run existing verification-loop tests | All pass |
| 2 | Run existing hallucination-grader tests | All pass |
| 3 | Run existing faithfulness tests | All pass |

**Test Data:** Existing test suite
**Postconditions:** Zero regression on answer verification

---

### TC-310: BR-472-09 — Langgraph-Module-Reference Updated

| Field | Value |
|-------|-------|
| **ID** | TC-310 |
| **Priority** | Medium |
| **Type** | Business Rule |
| **Requirement** | BR-472-09, AC-F.7 |
| **Preconditions** | Documentation file exists |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read `documents/SA4E-125/Langgraph-Module-Reference.md` | — |
| 2 | Verify retrieval_grader node documented | Node description matches implementation |
| 3 | Verify no outdated "corrective RAG" description | Old design removed/replaced |
| 4 | Verify node location matches code | `extension/src/chat/engine/rag-grader-nodes.ts` |

**Test Data:** Documentation file content
**Postconditions:** Docs match code 100%

---

### TC-311: BR-472-10 — Fail-Open on Grader Error

| Field | Value |
|-------|-------|
| **ID** | TC-311 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-472-10, Epic BRD STORY 10 |
| **Preconditions** | Grader error simulated (timeout, exception) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger grader timeout | Decision: RETRIEVE |
| 2 | Trigger grader exception | Decision: RETRIEVE |
| 3 | Verify error logged | Log: `GRADE_ERROR → fail-open RETRIEVE` |
| 4 | Verify tool loop can proceed | No blocking; retrieval attempted |

**Test Data:** Various error injection scenarios
**Postconditions:** Never blocks; always fails open

---

## 5. Boundary & Negative Testing

### TC-400: RetrieveThreshold Boundary — Exactly At Threshold

| Field | Value |
|-------|-------|
| **ID** | TC-400 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD §3.1.4 retrieveThreshold |
| **Preconditions** | Config: retrieveThreshold=0.5; query scores exactly 0.5 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with score = 0.5 | — |
| 2 | Score >= threshold → RETRIEVE | `retrievalDecision === 'RETRIEVE'` |

**Test Data:** Query engineered to score exactly 0.5
**Postconditions:** Inclusive boundary (≥) works correctly

---

### TC-401: RetrieveThreshold Boundary — Just Below Threshold

| Field | Value |
|-------|-------|
| **ID** | TC-401 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD §3.1.4 retrieveThreshold |
| **Preconditions** | Config: retrieveThreshold=0.5; query scores 0.499 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with score = 0.499 | — |
| 2 | Score < threshold → SKIP_RETRIEVE | `retrievalDecision === 'SKIP_RETRIEVE'` |

**Test Data:** Query engineered to score 0.499
**Postconditions:** Exclusive boundary (<) works correctly

---

### TC-402: SegmentRelevanceThreshold Boundary — Exactly At 0.6

| Field | Value |
|-------|-------|
| **ID** | TC-402 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD §3.1.4 segmentRelevanceThreshold, GROUNDING_MIN_TOKEN_COVERAGE |
| **Preconditions** | Config: segmentRelevanceThreshold=0.6; segment scores exactly 0.6 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke RETRIEVE with segment score 0.6 | — |
| 2 | Score >= threshold → included | `included === true` |

**Test Data:** Faithfulness returns exactly 0.6
**Postconditions:** Inclusive boundary works

---

### TC-403: SegmentRelevanceThreshold Boundary — Just Below 0.6

| Field | Value |
|-------|-------|
| **ID** | TC-403 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD §3.1.4 segmentRelevanceThreshold |
| **Preconditions** | Config: segmentRelevanceThreshold=0.6; segment scores 0.599 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke RETRIEVE with segment score 0.599 | — |
| 2 | Score < threshold → excluded | `included === false` |

**Test Data:** Faithfulness returns 0.599
**Postconditions:** Exclusive boundary works

---

### TC-404: MaxRetryRounds = 0 (No Retry)

| Field | Value |
|-------|-------|
| **ID** | TC-404 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD §3.1.4 maxRetryRounds |
| **Preconditions** | Config: maxRetryRounds=0; low initial score |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with low-scoring retrieval | — |
| 2 | No retry attempted | `retryCount === 0`, decision stays RETRIEVE |
| 3 | RETRIEVE_THEN_RETRY never triggered | Decision remains RETRIEVE |

**Test Data:** maxRetryRounds=0, low relevance segments
**Postconditions:** Retry disabled when rounds=0

---

### TC-405: RetryTokenBudget = 0 (No Retry Tokens)

| Field | Value |
|-------|-------|
| **ID** | TC-405 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD §3.1.4 retryTokenBudget |
| **Preconditions** | Config: retryTokenBudget=0; RETRIEVE_THEN_RETRY triggered |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke triggering RETRIEVE_THEN_RETRY | — |
| 2 | Token budget exhausted immediately | `stopReason === 'budget_exhausted'`, `retryCount === 0` |

**Test Data:** retryTokenBudget=0
**Postconditions:** Retry disabled when budget=0

---

### TC-406: GraderTimeoutMs = 0 (Instant Timeout)

| Field | Value |
|-------|-------|
| **ID** | TC-406 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD §3.1.4 graderTimeoutMs |
| **Preconditions** | Config: graderTimeoutMs=0 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke any query | — |
| 2 | Immediate timeout → fail-open | `retrievalDecision === 'RETRIEVE'` |
| 3 | Log shows timeout | `GRADE_ERROR → fail-open RETRIEVE` |

**Test Data:** graderTimeoutMs=0
**Postconditions:** Instant fail-open

---

### TC-407: Empty Query String

| Field | Value |
|-------|-------|
| **ID** | TC-407 |
| **Priority** | High |
| **Type** | Negative |
| **Requirement** | FSD §3.1.4 query validation |
| **Preconditions** | RetrievalGraderNode instantiated |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query: "" | ValidationError thrown |
| 2 | Invoke with query: "   " (whitespace) | ValidationError thrown |
| 3 | Invoke with query: undefined | ValidationError thrown |

**Test Data:** Empty/whitespace/undefined queries
**Postconditions:** Proper validation before processing

---

### TC-408: Query Exceeds MAX_QUERY_CHARS (4096)

| Field | Value |
|-------|-------|
| **ID** | TC-408 |
| **Priority** | Medium |
| **Type** | Negative |
| **Requirement** | FSD §6.1.2, FSD §3.1.4 MAX_QUERY_CHARS |
| **Preconditions** | RetrievalGraderNode instantiated |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with query length 5000 chars | Truncated or ValidationError |
| 2 | Verify handling per query-router.ts | Consistent with existing validation |

**Test Data:** Query: `"a".repeat(5000)`
**Postconditions:** Handled per existing query-router limits

---

### TC-409: Unicode and Special Characters in Query

| Field | Value |
|-------|-------|
| **ID** | TC-409 |
| **Priority** | Medium |
| **Type** | Negative |
| **Requirement** | FSD §6.1.2 feature extraction regex |
| **Preconditions** | RetrievalGraderNode instantiated |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with Vietnamese: "xin chào, viết hàm sort" | Scored correctly (greeting + coding) |
| 2 | Invoke with emojis: "😀 write function 😀" | Scored (emojis don't break regex) |
| 3 | Invoke with SQL injection: "'; DROP TABLE users;--" | Treated as normal text, no injection |

**Test Data:** Various unicode/special character queries
**Postconditions:** No crashes; scoring works; no injection vulnerability

---

### TC-410: Very Long Segments (Token Count Edge Case)

| Field | Value |
|-------|-------|
| **ID** | TC-410 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD §3.3.2 token budget tracking |
| **Preconditions** | ContextRetriever returns segment with tokenCount > retryTokenBudget |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke RETRIEVE with single huge segment (5000 tokens) | — |
| 2 | Token tracking handles large count | `tokensUsed` calculated correctly |
| 3 | Budget logic works with large segments | No integer overflow |

**Test Data:** Segment: tokenCount=5000
**Postconditions:** Large token counts handled correctly

---

### TC-411: Zero Segments Returned from Retrieval

| Field | Value |
|-------|-------|
| **ID** | TC-411 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | UC-472-01 AF-2 |
| **Preconditions** | ContextRetriever returns empty contextFiles |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke RETRIEVE query | — |
| 2 | Empty segments handled | `retrievedSegments: []`, `segmentScores: []` |
| 3 | Decision logged with source='none' | No crash |

**Test Data:** RetrievalResult: `{contextFiles: [], totalTokens: 0}`
**Postconditions:** Graceful empty result handling

---

### TC-412: All Segments Score Zero (Faithfulness Returns 0)

| Field | Value |
|-------|-------|
| **ID** | TC-412 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD §3.2, FSD §5.2 error handling |
| **Preconditions** | Faithfulness returns score 0 for all segments |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke RETRIEVE query | — |
| 2 | All segments scored 0 | All `included === false` |
| 3 | Retrieved segments empty | `retrievedSegments.length === 0` |
| 4 | RETRIEVE_THEN_RETRY triggered (avg 0 < threshold) | Retry attempted |

**Test Data:** Faithfulness mock: `{score: 0, issues: []}` for all segments
**Postconditions:** All filtered; retry logic triggered

---

### TC-413: Negative Token Count (Invalid Segment Data)

| Field | Value |
|-------|-------|
| **ID** | TC-413 |
| **Priority** | Low |
| **Type** | Negative |
| **Requirement** | FSD §3.3.2 token estimation |
| **Preconditions** | ContextRetriever returns segment with negative tokenCount |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke with segment tokenCount: -100 | — |
| 2 | EstimateTokens handles gracefully | Treated as 0 or absolute value |
| 3 | No crash / negative budget | Budget logic doesn't break |

**Test Data:** Segment with tokenCount: -100
**Postconditions:** Invalid data handled defensively

---

## 6. UI/UX Testing

### TC-500: Chat Webview — Query Submission Triggers Gate

| Field | Value |
|-------|-------|
| **ID** | TC-500 |
| **Priority** | Medium |
| **Type** | UI/UX — E2E-UI |
| **Requirement** | FSD §2.1 Component Flow, TDD §3.5 Sequence Diagram |
| **Preconditions** | VS Code extension running; chat webview open |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Type query in chat input: "what is ContextRetriever" | — |
| 2 | Press Enter / click Send | Query submitted |
| 3 | Verify gate executes (via log/telemetry) | Decision logged in output console |
| 4 | Answer appears in chat | Response rendered |

**Test Data:** Query: `"what is ContextRetriever"`
**Postconditions:** End-to-end flow works via UI

---

### TC-501: Chat Webview — SKIP_RETRIEVE Path Shows Answer Without Retrieval Delay

| Field | Value |
|-------|-------|
| **ID** | TC-501 |
| **Priority** | Medium |
| **Type** | UI/UX — E2E-UI |
| **Requirement** | UC-472-01 Main Flow step 5 (SKIP_RETRIEVE) |
| **Preconditions** | VS Code extension running; chat webview open |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Type greeting: "hello" | — |
| 2 | Send query | — |
| 3 | Answer appears quickly (no retrieval delay) | Response time < 2s |
| 4 | No "searching..." indicator shown | UI doesn't show retrieval spinner |

**Test Data:** Query: `"hello"`
**Postconditions:** Fast path for SKIP_RETRIEVE visible in UX

---

### TC-502: Chat Webview — Source Citations Preserved (SA4E-461)

| Field | Value |
|-------|-------|
| **ID** | TC-502 |
| **Priority** | Medium |
| **Type** | UI/UX — E2E-UI |
| **Requirement** | FSD §3.2.2, SA4E-461 source labels |
| **Preconditions** | VS Code extension running; KB has indexed content |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query: "how to configure TypeScript" | — |
| 2 | Answer includes citations | Citations clickable |
| 3 | Click citation | Opens source file at correct location |
| 4 | Citation shows file + heading + chunk | Matches SA4E-461 source label format |

**Test Data:** Query triggering RETRIEVE with known KB content
**Postconditions:** Source labels flow through gate to UI correctly

---

### TC-503: Chat Webview — Error State Graceful (Fail-Open)

| Field | Value |
|-------|-------|
| **ID** | TC-503 |
| **Priority** | Medium |
| **Type** | UI/UX — E2E-UI |
| **Requirement** | BR-472-10, AF-1 |
| **Preconditions** | VS Code extension running; grader error injected (test mode) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger grader error (test hook) | — |
| 2 | Send query | — |
| 3 | Answer still generated (fail-open) | No error toast to user |
| 4 | Log shows fail-open | Developer console shows log |

**Test Data:** Test-mode error injection
**Postconditions:** User unaware of grader failure; answer still produced

---

## 7. Non-Functional Testing

### TC-600: Gate Latency — Grader Computation Under 2000ms

| Field | Value |
|-------|-------|
| **ID** | TC-600 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | FSD §3.1.4 graderTimeoutMs=2000, BRD §3.5 Performance |
| **Preconditions** | RetrievalGraderNode with default config; realistic query load |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute 100 queries through gate | — |
| 2 | Measure p50, p95, p99 latency | p99 < 2000ms (graderTimeoutMs) |
| 3 | Verify no timeouts under normal load | 0 GRADE_TIMEOUT errors |

**Test Data:** 100 varied queries
**Postconditions:** Latency budget met

---

### TC-601: Gate Latency — RETRIEVE_THEN_RETRY Adds Bounded Overhead

| Field | Value |
|-------|-------|
| **ID** | TC-601 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | BRD §3.5 Performance, BR-472-04 |
| **Preconditions** | Queries triggering retry; maxRetryRounds=2 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute 50 queries triggering 1 retry | — |
| 2 | Measure added latency vs single retrieval | Overhead < 2x single retrieval |
| 3 | Execute 20 queries triggering 2 retries | Overhead < 3x single retrieval |

**Test Data:** Queries with low initial relevance
**Postconditions:** Retry overhead bounded and predictable

---

### TC-602: Memory Usage — No Leaks During Extended Operation

| Field | Value |
|-------|-------|
| **ID** | TC-602 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | BRD §3.5 Reliability |
| **Preconditions** | Long-running test: 1000 queries |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute 1000 queries sequentially | — |
| 2 | Monitor heap memory | No unbounded growth |
| 3 | Verify metrics objects don't accumulate | Metrics counters stable |

**Test Data:** 1000 mixed queries
**Postconditions:** Stable memory profile

---

### TC-603: Token Budget — Gate Respects Session Budget

| Field | Value |
|-------|-------|
| **ID** | TC-603 |
| **Priority** | High |
| **Type** | Non-Functional — Performance |
| **Requirement** | BRD §3.5 Budget, C3, BR-472-07 |
| **Preconditions** | SessionBudgetGate active; gate retry token budget |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute query with retry consuming tokens | — |
| 2 | Verify retryTokenBudget separate from session budget | Gate budget tracked independently |
| 3 | Verify session budget not exceeded by gate | SessionBudgetGate still enforces total |

**Test Data:** Query with retry; session budget near limit
**Postconditions:** Gate budget additive but bounded; session budget respected

---

### TC-604: Security — No Secrets in Decision Logs

| Field | Value |
|-------|-------|
| **ID** | TC-604 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | BRD §3.5 Security, BR-472-05, AC-F.6, SA4E-463 |
| **Preconditions** | Queries containing various secret patterns |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query with API key: "key=sk-1234567890" | Log: `"key=[REDACTED]"` |
| 2 | Query with password: "pwd=secret123" | Log: `"pwd=[REDACTED]"` |
| 3 | Query with JWT: "eyJhbGciOiJ..." | Log: `"[SECRET]"` |
| 4 | Query with email: "user@example.com" | Log: `"[EMAIL]"` |
| 5 | Verify structured logs only have queryHash | No raw query in JSON output |

**Test Data:** Various secret/PII patterns
**Postconditions:** Zero secrets in logs; masking verified

---

### TC-605: Security — Query Hash Not Reversible

| Field | Value |
|-------|-------|
| **ID** | TC-605 |
| **Priority** | Medium |
| **Type** | Non-Functional — Security |
| **Requirement** | BRD §3.5 Security, TDD §3.3.5 hashQuery |
| **Preconditions** | Known queries and their hashes |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compute hash for known query | Hash generated |
| 2 | Verify hash is not cryptographic (simple hash) | Not SHA256; simple correlation ID |
| 3 | Verify cannot reverse to original query | One-way for practical purposes |

**Test Data:** Known queries with logged hashes
**Postconditions:** Hash suitable for correlation only

---

### TC-606: Reliability — Fail-Open Never Blocks Tool Loop

| Field | Value |
|-------|-------|
| **ID** | TC-606 |
| **Priority** | High |
| **Type** | Non-Functional — Reliability |
| **Requirement** | BR-472-10, BRD §3.5 Reliability |
| **Preconditions** | Various grader failure modes |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Timeout during necessity scoring | RETRIEVE + proceed |
| 2 | Exception during segment scoring | RETRIEVE + proceed |
| 3 | Exception during retry orchestration | RETRIEVE + proceed with best |
| 4 | Logger failure | Decision still returned |

**Test Data:** Multiple failure injection points
**Postconditions:** Tool loop never blocked by gate

---

### TC-607: Concurrency — Multiple Simultaneous Gate Executions

| Field | Value |
|-------|-------|
| **ID** | TC-607 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | BRD §3.5 Performance |
| **Preconditions** | 50 concurrent execute() calls |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Fire 50 concurrent queries | — |
| 2 | All complete successfully | 50 decisions returned |
| 3 | No race conditions in metrics | Counters accurate |
| 4 | Latency per query stable | No significant contention |

**Test Data:** 50 different queries in parallel
**Postconditions:** Thread-safe; linear scalability

---

## 8. Integration Testing

### TC-700: Integration — RetrievalGraderNode + ContextRetriever

| Field | Value |
|-------|-------|
| **ID** | TC-700 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §5.1, TDD §3.3.3 |
| **Preconditions** | Real ContextRetriever (test mode); test KB indexed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke RETRIEVE query | — |
| 2 | ContextRetriever.retrieve() called | Hybrid search executed |
| 3 | Segments returned with sourceLabel | SA4E-461 format present |
| 4 | Segments scored and filtered | Relevant segments passed to tool loop |

**Test Data:** Query: `"what is hybrid retrieval"`
**Postconditions:** End-to-end retrieval + scoring works

---

### TC-701: Integration — RetrievalGraderNode + Faithfulness Module

| Field | Value |
|-------|-------|
| **ID** | TC-701 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §5.2, TDD §3.3.3, BR-472-03 |
| **Preconditions** | Real computeFaithfulness; test segments |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke RETRIEVE query | — |
| 2 | computeFaithfulness called per segment | N calls for N segments |
| 3 | Token-coverage rubric applied | Score reflects query-token coverage in segment |
| 4 | Scores in [0,1] | All segment scores valid |

**Test Data:** Segments with known relevance to query
**Postconditions:** Faithfulness integration correct

---

### TC-702: Integration — RetrievalGraderNode + CRAG Query Rewrite (SA4E-470)

| Field | Value |
|-------|-------|
| **ID** | TC-702 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §5.3, FSD §3.3, TDD §3.3.4 |
| **Preconditions** | CRAG rewriteFn available (mock or real); RETRIEVE_THEN_RETRY triggered |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke query triggering retry | — |
| 2 | rewriteFn called with current query | Function invoked |
| 3 | Rewritten query used for re-retrieval | ContextRetriever called with new query |
| 4 | Rewritten query logged | `rewrittenQuery` in decision log |

**Test Data:** Mock rewriteFn: `q => q + " detailed explanation"`
**Postconditions:** Rewrite integration works; logged

---

### TC-703: Integration — Chat Subgraph Node Registration

| Field | Value |
|-------|-------|
| **ID** | TC-703 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | TDD §3.3.1, TDD §3.4, AC-F.1 |
| **Preconditions** | Full chat subgraph loaded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke chat via ChatEngineAdapter | — |
| 2 | Verify retrieval_grader node executes first | Before execute_tools |
| 3 | Verify state update before tool loop | `retrievalDecision` in state |
| 4 | Verify tool loop receives filtered segments | `retrievedSegments` in state |

**Test Data:** Chat invocation through PiWorkflowAdapter
**Postconditions:** Node correctly wired in subgraph

---

### TC-704: Integration — SessionOrchestrator Session Creation

| Field | Value |
|-------|-------|
| **ID** | TC-704 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §2.1, TDD §3.5 Sequence Diagram |
| **Preconditions** | SessionOrchestrator available |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | New query → SessionOrchestrator.createSession() | Session created |
| 2 | SessionId passed to RetrievalGraderNode | `sessionId` in PipelineState |
| 3 | Decision log contains sessionId | Correlation works |

**Test Data:** New chat session
**Postconditions:** Session correlation end-to-end

---

### TC-705: Integration — Configuration Loading from VS Code Settings

| Field | Value |
|-------|-------|
| **ID** | TC-705 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | TDD §7.2, FSD §3.1.4 |
| **Preconditions** | VS Code settings with custom retrievalGate config |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Set `sdlcAgents.retrievalGate.retrieveThreshold: 0.7` | — |
| 2 | Start extension | Config loaded |
| 3 | Invoke query scoring 0.6 | SKIP_RETRIEVE (due to custom threshold) |
| 4 | Verify config override works | Custom threshold used |

**Test Data:** VS Code settings.json with custom values
**Postconditions:** Configuration system works

---

### TC-706: Integration — Decision Logging to Structured Output

| Field | Value |
|-------|-------|
| **ID** | TC-706 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §3.4, TDD §3.3.5, TDD §5.5 |
| **Preconditions** | Logger configured for JSON output |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute query triggering each decision | — |
| 2 | Capture stdout/log file | JSON lines present |
| 3 | Parse log entries | All required fields present |
| 4 | Verify log level mapping | info for decisions, warn for fail-open/budget |

**Test Data:** SKIP, RETRIEVE, RETRY queries
**Postconditions:** Structured logging works for telemetry

---

### TC-707: Integration — Metrics Exposure via Telemetry Endpoint

| Field | Value |
|-------|-------|
| **ID** | TC-707 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | FSD §3.4.3, TDD §5.6 |
| **Preconditions** | Metrics endpoint available (backend or extension) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute multiple queries | — |
| 2 | Call metrics endpoint | JSON with gate metrics |
| 3 | Verify metrics: skip_total, false_block_total, false_block_rate, retry_total, latency | All present with correct values |

**Test Data:** Mixed query workload
**Postconditions:** Metrics exposed for monitoring

---

### TC-708: Integration — Source Label Format (SA4E-461 Contract)

| Field | Value |
|-------|-------|
| **ID** | TC-708 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §3.2.2, SA4E-461 AC2.5, TDD §3.3.3 formatSourceLabel |
| **Preconditions** | ContextRetriever returns segments with SourceLabel |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke RETRIEVE query | — |
| 2 | Check segmentScore.sourceLabel | Format: `filePath > p.page > headingPath > chunk:chunkId` |
| 3 | Verify all components present | File, page, heading, chunkId |

**Test Data:** Segments with full SourceLabel
**Postconditions:** Source label format matches SA4E-461 contract

---

### TC-709: Integration — PipelineState Schema Extensions

| Field | Value |
|-------|-------|
| **ID** | TC-709 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | TDD §4.2, FSD §3.1.6 Output State |
| **Preconditions** | LangGraph PipelineState with new fields |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute query | — |
| 2 | Check state after retrieval_grader node | All new fields populated: retrievalDecision, retrievalGateScore, retrievedSegments, segmentScores, retrievalRetryCount, retrievalDecisionLog |
| 3 | Verify types match TDD §3.2.3 | Correct TypeScript interfaces |

**Test Data:** Any query
**Postconditions:** State schema extensions work

---

### TC-710: Integration — Answer Verification Receives Filtered Context

| Field | Value |
|-------|-------|
| **ID** | TC-710 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §5.4, BR-472-08 |
| **Preconditions** | Full pipeline: gate → tool loop → verification |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute query needing retrieval | — |
| 2 | Gate filters segments | Only relevant segments in context |
| 3 | Tool loop generates answer | — |
| 4 | VerificationLoop receives filtered sources | Sources match `retrievedSegments` |
| 5 | Verification passes (faithfulness) | Answer grounded in filtered context |

**Test Data:** Query with mix of relevant/irrelevant segments
**Postconditions:** Verification uses gate-filtered context

---

### TC-711: Integration — Loop Guards Still Protect Tool Loop

| Field | Value |
|-------|-------|
| **ID** | TC-711 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §5.5, BR-472-07 |
| **Preconditions** | Tool loop with loop guards active |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute query causing many tool calls | — |
| 2 | AntiLoopGuards / CircuitBreaker / TokenBudget still trigger | Guards activate per existing logic |
| 3 | Gate doesn't bypass guards | Guard checks still execute |

**Test Data:** Query triggering tool loop limits
**Postconditions:** Last line of defense intact

---

### TC-712: Integration — Feature Flag Disable

| Field | Value |
|-------|-------|
| **ID** | TC-712 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | TDD §7.3, §7.4 Rollback Plan |
| **Preconditions** | Setting `sdlcAgents.retrievalGate.enabled = false` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Disable gate via feature flag | — |
| 2 | Execute query | — |
| 3 | Legacy behavior: always RETRIEVE | Gate bypassed; retrieval always called |
| 4 | No gate decision logged | Legacy path taken |

**Test Data:** Feature flag disabled
**Postconditions:** Safe rollback without code change

---

## 9. Regression Testing

### TC-800: Regression — Existing Verification-Loop Tests Pass

| Field | Value |
|-------|-------|
| **ID** | TC-800 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | AC-F.5, BR-472-08 |
| **Preconditions** | Existing test suite for verification-loop.ts |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `npm test` for verification-loop tests | All pass |
| 2 | Run hallucination-grader tests | All pass |
| 3 | Run faithfulness tests | All pass |

**Test Data:** Existing test files
**Postconditions:** Zero regression on answer verification

---

### TC-801: Regression — Existing Loop-Guard Tests Pass

| Field | Value |
|-------|-------|
| **ID** | TC-801 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | AC-F.5, BR-472-07 |
| **Preconditions** | Existing test suite for loop guards |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run AntiLoopGuards tests | All pass |
| 2 | Run CircuitBreaker tests | All pass |
| 3 | Run TurnBudgetGuard tests | All pass |
| 4 | Run TokenBudgetManager tests | All pass |

**Test Data:** Existing test files
**Postconditions:** Zero regression on loop guards

---

### TC-802: Regression — ContextRetriever Tests Pass

| Field | Value |
|-------|-------|
| **ID** | TC-802 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | AC-F.5 |
| **Preconditions** | Existing context-retriever tests |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run context-retriever tests | All pass |
| 2 | Hybrid search + RRF tests | All pass |

**Test Data:** Existing test files
**Postconditions:** Zero regression on retrieval

---

### TC-803: Regression — Chat Engine Adapter Tests Pass

| Field | Value |
|-------|-------|
| **ID** | TC-803 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | AC-F.5 |
| **Preconditions** | Existing ChatEngineAdapter tests |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run ChatEngineAdapter tests | All pass |
| 2 | Run session-orchestrator tests | All pass |

**Test Data:** Existing test files
**Postconditions:** Zero regression on chat engine

---

### TC-804: Regression — Full E2E Chat Flow Works

| Field | Value |
|-------|-------|
| **ID** | TC-804 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | AC-F.5 |
| **Preconditions** | Full extension test environment |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run existing E2E chat tests | All pass |
| 2 | Verify no new failures introduced | 0 new failures |

**Test Data:** Existing E2E test suite
**Postconditions:** End-to-end chat still works

---

## 10. Requirements Traceability Matrix (RTM)

| Requirement | Source | Test Cases | Coverage |
|-------------|--------|------------|----------|
| UC-472-01 Main Flow (SKIP_RETRIEVE) | FSD §3.1.2 | TC-001, TC-002, TC-003 | ✅ |
| UC-472-01 Main Flow (RETRIEVE) | FSD §3.1.2 | TC-004, TC-005 | ✅ |
| UC-472-01 Main Flow (RETRIEVE_THEN_RETRY) | FSD §3.1.2 | TC-006, TC-105 | ✅ |
| UC-472-01 AF-1 (Grader Error) | FSD §3.1.2 | TC-012, TC-203 | ✅ |
| UC-472-01 AF-2 (Zero Segments) | FSD §3.1.2 | TC-100, TC-411 | ✅ |
| UC-472-01 AF-3 (Rewrite Unavailable) | FSD §3.1.2 | TC-101, TC-102 | ✅ |
| UC-472-01 AF-4 (Budget Exhausted) | FSD §3.1.2 | TC-011, TC-202 | ✅ |
| UC-472-01 EF-1 (Invalid Decision) | FSD §3.1.2 | TC-200 | ✅ |
| UC-472-01 EF-2 (Score Out of Range) | FSD §3.1.2 | TC-201 | ✅ |
| UC-472-01 EF-3 (Token Budget) | FSD §3.1.2 | TC-202 | ✅ |
| Per-Segment Scoring (FSD §3.2) | FSD §3.2 | TC-007, TC-008, TC-009 | ✅ |
| Bounded Retry (FSD §3.3) | FSD §3.3 | TC-006, TC-010, TC-011, TC-105 | ✅ |
| Decision Logging (FSD §3.4) | FSD §3.4 | TC-305, TC-306, TC-706 | ✅ |
| False-Block Metric (FSD §3.4.3) | FSD §3.4.3 | TC-307 | ✅ |
| BR-472-01 Node Location | BRD §3.1, FSD §3.1.3 | TC-300 | ✅ |
| BR-472-02 Computed Score Decision | BRD §3.1, FSD §3.1.3 | TC-301 | ✅ |
| BR-472-03 Faithfulness Reuse | BRD §3.1, FSD §3.1.3 | TC-302, TC-701 | ✅ |
| BR-472-04 Bounded Retry | BRD §3.1, FSD §3.1.3 | TC-303, TC-304 | ✅ |
| BR-472-05 Decision Logging | BRD §3.1, FSD §3.1.3 | TC-305 | ✅ |
| BR-472-05 No Sensitive Content | BRD §3.1, FSD §3.1.3 | TC-306, TC-604 | ✅ |
| BR-472-06 False-Block Metric | BRD §3.1, FSD §3.1.3 | TC-307 | ✅ |
| BR-472-07 Loop Guards Intact | BRD §3.1, FSD §3.1.3 | TC-308, TC-711, TC-801 | ✅ |
| BR-472-08 Answer Verification Intact | BRD §3.1, FSD §3.1.3 | TC-309, TC-710, TC-800 | ✅ |
| BR-472-09 Doc Sync | BRD §3.1, FSD §3.1.3 | TC-310 | ✅ |
| BR-472-10 Fail-Open | BRD §3.1, FSD §3.1.3 | TC-311, TC-606 | ✅ |
| AC-F.1 Node Location/Name | BRD §4 | TC-300 | ✅ |
| AC-F.2 Gate Decisions | BRD §4 | TC-001..TC-006 | ✅ |
| AC-F.3 Per-Segment Scoring | BRD §4 | TC-007..TC-009 | ✅ |
| AC-F.4 Bounded Retry | BRD §4 | TC-006, TC-010, TC-011 | ✅ |
| AC-F.5 Regression | BRD §4 | TC-800..TC-804 | ✅ |
| AC-F.6 Logging + Metric | BRD §4 | TC-305..TC-307, TC-604 | ✅ |
| AC-F.7 Doc Sync | BRD §4 | TC-310 | ✅ |
| AC-F.8 Tests + Evidence | BRD §4 | All TCs | ✅ |
| Configuration (FSD §3.1.4) | FSD §3.1.4 | TC-106, TC-705 | ✅ |
| Retrieval Necessity Scoring (FSD §6.1.2) | FSD §6.1.2 | TC-103, TC-104, TC-400..TC-403 | ✅ |
| ContextRetriever Integration (FSD §5.1) | FSD §5.1 | TC-700 | ✅ |
| Faithfulness Integration (FSD §5.2) | FSD §5.2 | TC-701, TC-205, TC-206 | ✅ |
| CRAG Rewrite Integration (FSD §5.3) | FSD §5.3 | TC-702 | ✅ |
| Chat Subgraph Integration (TDD §3.3.1) | TDD §3.3.1 | TC-703 | ✅ |
| SessionOrchestrator Integration | FSD §2.1 | TC-704 | ✅ |
| Source Label Format (SA4E-461) | FSD §3.2.2 | TC-009, TC-708 | ✅ |
| PipelineState Extensions (TDD §4.2) | TDD §4.2 | TC-709 | ✅ |
| Feature Flag (TDD §7.3) | TDD §7.3 | TC-712 | ✅ |

### Coverage Summary

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| Use Cases | 1 (UC-472-01) | 1 | 100% |
| Business Rules | 11 (BR-472-01 to BR-472-11) | 11 | 100% |
| Acceptance Criteria | 8 (AC-F.1 to AC-F.8) | 8 | 100% |
| Alternative Flows | 4 (AF-1 to AF-4) | 4 | 100% |
| Exception Flows | 4 (EF-1 to EF-4) | 4 | 100% |
| Error Codes | 3 (GRADE_TIMEOUT, GRADE_ERROR, rewrite_failed) | 3 | 100% |
| **Overall** | **31** | **31** | **100%** |

---

## 11. Appendix

### Test Data Setup Scripts

```typescript
// Test fixtures for RetrievalGraderNode tests
// Location: extension/src/pi-agent/__tests__/fixtures/retrieval-gate-fixtures.ts

export const testQueries = {
  greeting: "hello",
  pureCoding: "write a function to sort an array",
  localFileOp: "read file package.json",
  docQuery: "how to configure TypeScript strict mode",
  factSeeking: "what is the ContextRetriever class",
  mixedPositive: "what is ContextRetriever and how to use it",
  mixedNegative: "thanks, write a hello world function",
  withSecret: "my api_key=sk-1234567890",
  withEmail: "contact john@example.com",
  vietnamese: "xin chào, viết hàm sort",
  unicode: "😀 write function 😀",
  sqlInjection: "'; DROP TABLE users;--",
  longQuery: "a".repeat(5000),
};

export const mockRetrievalResults = {
  empty: { contextFiles: [], totalTokens: 0, tier: 'symbol' },
  lowRelevance: {
    contextFiles: [
      { path: "src/unrelated.ts", content: "unrelated content", sourceLabel: { filePath: "src/unrelated.ts", page: 1, headingPath: "", chunkId: "chunk-1", contentHash: "hash1" }, tokenCount: 100 },
      { path: "src/also_unrelated.ts", content: "more unrelated", sourceLabel: { filePath: "src/also_unrelated.ts", page: 1, headingPath: "", chunkId: "chunk-2", contentHash: "hash2" }, tokenCount: 100 },
    ],
    totalTokens: 200,
    tier: 'symbol'
  },
  highRelevance: {
    contextFiles: [
      { path: "src/context-retriever.ts", content: "export class ContextRetriever { retrieve() {...} }", sourceLabel: { filePath: "src/context-retriever.ts", page: 1, headingPath: "Class ContextRetriever", chunkId: "chunk-1", contentHash: "hash3" }, tokenCount: 150 },
      { path: "src/context-retriever.ts", content: "Hybrid search combines BM25, Vector, Graph with RRF", sourceLabel: { filePath: "src/context-retriever.ts", page: 2, headingPath: "Method retrieve", chunkId: "chunk-2", contentHash: "hash4" }, tokenCount: 150 },
    ],
    totalTokens: 300,
    tier: 'symbol'
  },
  largeSegments: {
    contextFiles: [
      { path: "src/large.ts", content: "x".repeat(5000), sourceLabel: { filePath: "src/large.ts", page: 1, headingPath: "", chunkId: "chunk-1", contentHash: "hash5" }, tokenCount: 2500 },
    ],
    totalTokens: 2500,
    tier: 'detail'
  },
};

export const mockFaithfulnessResults = {
  high: { score: 0.9, issues: [] },
  medium: { score: 0.7, issues: [] },
  threshold: { score: 0.6, issues: [] },
  belowThreshold: { score: 0.4, issues: [] },
  zero: { score: 0, issues: [] },
  invalidHigh: { score: 1.5, issues: [] },
  invalidLow: { score: -0.2, issues: [] },
  timeout: Promise.reject(new Error('GRADE_TIMEOUT')),
  malformed: { invalid: true },
};

export const mockRewriteFn = {
  success: async (q: string) => `${q} detailed explanation`,
  failure: async (q: string) => { throw new Error('LLM unavailable'); },
  timeout: async (q: string) => { await new Promise(r => setTimeout(r, 5000)); return q; },
};

export const defaultConfig = {
  retrieveThreshold: 0.5,
  segmentRelevanceThreshold: 0.6,
  maxRetryRounds: 2,
  retryTokenBudget: 2000,
  graderTimeoutMs: 2000,
  enableFalseBlockMetric: true,
};

export const customConfig = {
  retrieveThreshold: 0.7,
  segmentRelevanceThreshold: 0.8,
  maxRetryRounds: 2,
  retryTokenBudget: 2000,
  graderTimeoutMs: 2000,
  enableFalseBlockMetric: true,
};

export const zeroRetryConfig = {
  retrieveThreshold: 0.5,
  segmentRelevanceThreshold: 0.6,
  maxRetryRounds: 0,
  retryTokenBudget: 2000,
  graderTimeoutMs: 2000,
  enableFalseBlockMetric: true,
};

export const zeroBudgetConfig = {
  retrieveThreshold: 0.5,
  segmentRelevanceThreshold: 0.6,
  maxRetryRounds: 2,
  retryTokenBudget: 0,
  graderTimeoutMs: 2000,
  enableFalseBlockMetric: true,
};

export const instantTimeoutConfig = {
  retrieveThreshold: 0.5,
  segmentRelevanceThreshold: 0.6,
  maxRetryRounds: 2,
  retryTokenBudget: 2000,
  graderTimeoutMs: 0,
  enableFalseBlockMetric: true,
};
```

### Environment Configuration

```bash
# Test environment variables
export NODE_ENV=test
export VITEST=true
export SDL_AGENTS_RETRIEVAL_GATE_ENABLED=true
export SDL_AGENTS_RETRIEVAL_GATE_RETRIEVE_THRESHOLD=0.5
export SDL_AGENTS_RETRIEVAL_GATE_SEGMENT_THRESHOLD=0.6
export SDL_AGENTS_RETRIEVAL_GATE_MAX_RETRY=2
export SDL_AGENTS_RETRIEVAL_GATE_RETRY_BUDGET=2000
export SDL_AGENTS_RETRIEVAL_GATE_TIMEOUT_MS=2000
```

### E2E Test File Structure (per .code-intel/steering/manual-web-test.md)

```
extension/src/
├── chat/engine/__tests__/
│   ├── rag-grader-nodes.test.ts              # UT: RetrievalGraderNode unit tests
│   ├── rag-grader-nodes.pbt.test.ts          # PBT: Property-based tests for scoring
│   └── rag-grader-nodes.integration.test.ts  # IT: Integration with ContextRetriever, Faithfulness
├── pi-agent/__tests__/
│   ├── retrieval-gate.test.ts                # IT: Full gate integration
│   ├── retrieval-gate.e2e.test.ts            # E2E-API: Chat subgraph invocation
│   └── fixtures/
│       └── retrieval-gate-fixtures.ts        # Shared test data
└── tests/e2e/
    ├── chat-self-rag.ui.e2e.test.ts          # E2E-UI: Playwright chat webview tests
    └── helpers/
        ├── chat-webview.ts                   # Page object for chat webview
        └── auth.ts                           # Auth helpers
```

### Test Level Mapping for SDLC Spec Workflow

| Test Case Prefix | Level | Automation | Tools | File Pattern |
|-----------------|-------|------------|-------|--------------|
| PBT-XX | Property-Based Test | ✅ Automated | fast-check | `*.pbt.test.ts` |
| UT-XX | Unit Test | ✅ Automated | vitest | `*.test.ts` |
| IT-XX | Integration Test (in-process) | ✅ Automated | vitest + Hono `app.request()` | `*.integration.test.ts` |
| E2E-API-XX | REST endpoint E2E (real server) | ✅ Automated | vitest + fetch | `*.e2e.test.ts` |
| E2E-UI-XX | Browser UI E2E (Playwright) | ✅ Automated | Playwright | `tests/e2e/*.ui.e2e.test.ts` |
| SIT-XX | Manual exploratory only | ❌ Manual | Browser | N/A |

## Addendum 2026-12-24 — test case đã thực thi (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Test file | Mức | Kết quả 2026-12-24 |
|---|---|---|
| `extension: chat/engine/__tests__/rag-grader-nodes.test.ts` | UT/IT | Passed |
| `rag-grader.e2e.test.ts` | UT/IT | Passed |
| `pi-agent/__tests__/retrieval-gate.integration.test.ts` | UT/IT | Passed |
| `pi-workflow/session-host/__tests__/turn-executor-retrieval-gate.composition.test.ts` | UT/IT | Passed |
| `backend admin.config-kbrag-b2.test.ts` | UT/IT | Passed |

