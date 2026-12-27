# Functional Specification Document (FSD)
## SDLC-Agents-4-Enterprise — SA4E-470: Generalized CRAG for KB — Retrieval Evaluator + Query Rewrite + Extended Fallback (Not Pega-Only)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-470 |
| Title | [P1] CRAG tổng quát cho KB: Retrieval Evaluator + Query Rewrite + Fallback mở rộng (không chỉ Pega) |
| Parent Epic | SA4E-459 — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Wave | 3 — runs in parallel with SA4E-469 (reranker) and SA4E-471 (doc-graph) |
| Author | BA Agent (draft) + TA Agent (technical enrichment) |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — functional specification ready for SA review |
| Related BRD | documents/SA4E-470/BRD.md |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent + TA Agent | Initiate FSD from BRD SA4E-470 v1.0 with technical enrichment |

---

## 1. Introduction

### 1.1 Purpose

This Functional Specification Document (FSD) defines the functional behavior of the **Corrective RAG (CRAG)** subsystem for the Knowledge Base (KB) in the SDLC-Agents-4-Enterprise platform. The CRAG subsystem adds a retrieval-quality evaluation step that decides whether to accept retrieved context, rewrite the query and retry, or fall back to alternative retrieval sources — all before the generation phase.

The FSD translates the business requirements from the BRD (SA4E-470) into detailed functional specifications that the Solution Architect (SA) will use to produce the Technical Design Document (TDD), and that Developers will implement from.

### 1.2 Scope

**In Scope (from BRD §3.1):**
1. **Retrieval Evaluator** — scores relevance of retrieved context against a configurable threshold; logs score on every corrective-path search
2. **Query Rewrite** — generates query variants when evaluator rates context weak; bounded by round limit and token budget; each round logged
3. **Threshold-Triggered Fallback** — fallback activates on relevance threshold, not only zero hits; weak (non-zero) results also evaluated
4. **Secondary Fallback Chain** — fixed order: KB semantic → `code_search`/`search_symbols` → `kb_graph_query`; source used is logged
5. **Poor-Context Policy** — retry with rewritten query → widen sources → return "không đủ dữ liệu" with reason; shared with SA4E-462 (generation)
6. **Remove Silent Empty Results** — every not-found case returns concrete reason + sources tried; Pega-only gate removed

**Out of Scope (from BRD §3.2):**
- Agentic RAG changes (MCP tools, loop-guard, CircuitBreaker, token budget)
- Generation-side answer policy (SA4E-462, Wave 4)
- Self-RAG gate (SA4E-472, Wave 5)
- Reranker (SA4E-469)
- Doc-graph backfill/edge lifecycle/multi-hop (SA4E-471)
- New embedding model, vector schema, chunking changes
- Any write to production `sa4e_db` vector/KB data (ZERO-WRITE until User approval)
- Release engineering (version stays `1.56.0`)

### 1.3 Definitions & Acronyms

| Term | Definition |
|------|------------|
| CRAG | Corrective Retrieval-Augmented Generation — retrieval-quality evaluation step decides whether to accept, rewrite/retry, or fall back before answering |
| Retrieval Evaluator | Component that scores relevance of retrieved context against configurable threshold and logs verdict (AC-D.1) |
| Query Rewrite | Generation of query variants when retrieval is weak, under round limit + token budget (AC-D.5) |
| Fallback Chain | Ordered secondary sources: KB semantic → `code_search`/`search_symbols` → `kb_graph_query` (AC-D.4) |
| RRF | Reciprocal Rank Fusion — Wave-2 fusion stage combining BM25 + vector + graph legs (IC-45) |
| H6 | Wave-1 non-exposure discipline: hybrid/KB vector surface stays dark (flag-gated) until QA execution + C8 |
| D44 | User decision: 1 wave = 1 SDLC dossier with AC → doc → test → evidence traceability matrix |
| Composite Score | `CompositeScorer` output (temporal/confidence/superseded/outcome/predictive strategies) — retained as tie-breaker (AC-D.7) |
| Pega Patterns | 6 regexes in `graph-fallback.ts:18-25` gating current fallback to Pega-shaped queries |
| ZERO-WRITE | Production `sa4e_db` vector/KB data not written until User approves final deploy |
| HybridSearchService | Wave-2 orchestrator at `backend/src/modules/memory/engine/hybrid/HybridSearchService.ts` producing RRF-fused, source-labelled context |

### 1.4 References

| Document | Location |
|----------|----------|
| BRD | documents/SA4E-470/BRD.md |
| Epic BRD (SA4E-459) | documents/SA4E-459/BRD.md |
| Implementation Plan §3.5.2, §3.5.6, §3.5.11, §4 | documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md |
| Wave 2 Dossier (SA4E-461) | documents/SA4E-461/ (STATUS.json, BRD v2.0, FSD v2.1, TDD v2.3, TEST-REPORT) |
| Workstream Status | documents/KB-RAG-PIPELINE/STATUS.json |
| Wave 1 Security Baseline | documents/SA4E-460/BRD.md |
| Code Anchors (Appendix B of BRD) | backend/src/modules/memory/dispatchers/search.ts, graph-fallback.ts, engine/hybrid/ |

---

## 2. System Overview

### 2.1 System Context Diagram

![CRAG System Context](diagrams/crag-system-context.png)
*[Edit in draw.io](diagrams/crag-system-context.drawio)*

The System Context Diagram illustrates the CRAG subsystem integration within the SDLC-Agents-4-Enterprise platform, showing actors, existing Wave 2 components, new CRAG components, and external data stores.

### 2.2 System Architecture

The CRAG subsystem integrates into the existing Wave 2 hybrid retrieval pipeline as a **post-RRF corrective layer**:

```
User Query → Search Dispatcher → HybridSearchService (RRF Fusion) → [NEW] Retrieval Evaluator
                                                                        ↓
                                                    ┌───────────────────┴───────────────────┐
                                                    │              Score ≥ Threshold?        │
                                                    └───────────────────┬───────────────────┘
                                                              Yes ↓              No ↓
                                                    Return Results    Query Rewriter (bounded rounds)
                                                                        ↓
                                                            Retry Hybrid Search with rewritten query
                                                                        ↓
                                                            ┌───────────┴───────────┐
                                                            │   Score ≥ Threshold?   │
                                                            └───────────┬───────────┘
                                                              Yes ↓           No ↓
                                                    Return Results    Fallback Chain (fixed order)
                                                                        ↓
                                                            ┌───────────┴───────────┐
                                                            │  KB Semantic Search   │ → code_search/search_symbols → kb_graph_query
                                                            └───────────┬───────────┘
                                                              Found ↓         All Exhausted ↓
                                                    Return Results    "không đủ dữ liệu" + reason + sources tried
```

**Key Integration Points:**
- **Entry:** After `HybridSearchService` completes RRF fusion and produces source-labelled context (IC-48)
- **Gate:** Rides behind H6 flag (`isHybridSearchEnabled()`) — dark by default (Constraint K5)
- **Input:** RRF-fused results + `matchType` + `contributing` arrays + composite scores (IC-45)
- **Output:** Either accepted results (with evaluator score logged) or structured refusal with reason + sources tried
- **Tie-breaker:** `CompositeScorer` remains the final ranker (AC-D.7, Constraint K6)

**File Ownership (Constraint K8):**
| File | Owner | Notes |
|------|-------|-------|
| `backend/src/modules/memory/search/retrieval-evaluator.ts` | SA4E-470 | New |
| `backend/src/modules/memory/search/query-rewriter.ts` | SA4E-470 | New |
| `backend/src/modules/memory/search/fallback-chain.ts` | SA4E-470 | New |
| `backend/src/modules/memory/dispatchers/search.ts` | Shared (SA4E-470 wires CRAG; SA4E-469/471 may touch) | Modify — explicit pathspec commits |
| `backend/src/modules/memory/dispatchers/graph-fallback.ts` | Shared (SA4E-470 removes Pega gate; SA4E-471 adds multi-hop) | Modify — coordination via RUN-LOG |
| `backend/src/modules/memory/engine/hybrid/**` | SA4E-461 (Wave 2) | Integration point only — SA re-anchors in TDD (K10) |

---

## 3. Functional Requirements

### 3.1 Feature: Retrieval Evaluation & Corrective Loop

**Source:** BRD §3.1 items 1–3, AC-D.1, AC-D.2, AC-D.5, AC-D.6, AC-D.9

#### 3.1.1 Description

The Retrieval Evaluator scores the relevance of the RRF-fused, source-labelled context produced by `HybridSearchService` against a configurable threshold. If the score meets or exceeds the threshold, results are accepted and the evaluator score is logged. If below threshold, the Query Rewriter generates variants (bounded by round limit and token budget), each variant is searched via the hybrid engine, and the process repeats. If all rewrite rounds exhaust without meeting the threshold, the Fallback Chain executes in fixed order.

#### 3.1.2 Use Case

**Use Case ID:** UC-CRAG-001
**Actor:** User (via VS Code extension `mem_search` tool) or Agent (via MCP `mem_search`)
**Preconditions:**
- Hybrid search is enabled (H6 flag ON) or legacy search path active
- User has valid project context (PROJECT_CONTEXT_REQUIRED gate, IC-52)
- KB contains indexed documents for the project scope
**Postconditions:**
- Either relevant results returned with evaluator score logged, OR
- Structured "không đủ dữ liệu" response with reason + sources tried logged

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | User/Agent | | Invokes `mem_search(query, projectId, options)` |
| 2 | | Search Dispatcher | Validates project context (IC-52), routes to HybridSearchService (if H6) or legacy path |
| 3 | | HybridSearchService | Executes RRF fusion (BM25 + Vector + Graph legs) → produces source-labelled results with `matchType`, `contributing`, composite scores (IC-45, IC-48) |
| 4 | | Retrieval Evaluator | Scores relevance of fused context against `evaluator.threshold` (configurable); logs `evaluatorScore`, `verdict` (PASS/FAIL), `threshold` |
| 5 | | | **IF score ≥ threshold:** Return results with evaluator metadata; **END** |
| 6 | | Query Rewriter | **IF score < threshold AND rewriteRounds < maxRounds:** Generates query variant using rewrite strategy (heuristic default; LLM grader optional); logs `rewriteRound`, `originalQuery`, `rewrittenQuery`, `tokenCost` |
| 7 | | HybridSearchService | Re-searches with rewritten query (step 3) |
| 8 | | Retrieval Evaluator | Re-evaluates (step 4) |
| 9 | | | **IF score ≥ threshold:** Return results with full corrective metadata; **END** |
| 10 | | | **IF rewriteRounds ≥ maxRounds OR tokenBudgetExceeded:** Proceed to Fallback Chain (UC-CRAG-002) |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Hybrid search disabled (H6 OFF) | Legacy search path executes; evaluator still scores legacy results; rewrite/fallback logic applies identically |
| AF-2 | LLM grader enabled | Evaluator uses LLM call for scoring (budgeted, rate-limited); heuristic used as fallback if LLM fails/times out |
| AF-3 | Query rewrite produces duplicate variant | Rewriter detects duplicate, skips to next strategy or terminates round early |

**Exception Flows:**

| ID | Error Condition | Steps |
|----|-----------------|-------|
| EF-1 | Evaluator LLM call fails/times out | Log error, fall back to heuristic evaluator, continue |
| EF-2 | HybridSearchService throws (vector DB unavailable) | Log error, try next fallback leg in chain, if all exhausted → return structured refusal |
| EF-3 | Token budget exceeded mid-rewrite | Stop rewrite loop, proceed to fallback chain, log `tokenBudgetExceeded: true` |
| EF-4 | Project context validation fails (IC-52) | Return IC-52 structured refusal immediately (no CRAG evaluation) — fail-closed (Constraint K3) |

#### 3.1.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-CRAG-01 | Evaluator threshold is configurable per project/environment; default heuristic threshold = 0.65 (cosine similarity proxy) | AC-D.1, BRD §2 O1 |
| BR-CRAG-02 | Maximum rewrite rounds = 3 (configurable); each round must complete within token budget (default 500 tokens/query) | AC-D.5, BRD §2 O3, Constraint K4 |
| BR-CRAG-03 | Fallback activates on evaluator score < threshold, NOT only on zero hits | AC-D.4, BRD §3.1 item 3 |
| BR-CRAG-04 | Fallback chain order is FIXED: KB semantic → `code_search`/`search_symbols` → `kb_graph_query`; no reordering | AC-D.4, BRD §2 O5 |
| BR-CRAG-05 | Every not-found outcome returns structured response: `{ success: false, reason: "...", sourcesTried: [...], evaluatorScore: ..., rewriteVariants: [...] }` — never bare string | AC-D.3, AC-D.6, BRD §2 O1, Constraint K11 |
| BR-CRAG-06 | Composite score (`CompositeScorer`) remains the tie-breaker for final ranking; CRAG does not re-rank | AC-D.7, BRD §2 O6, Constraint K6 |
| BR-CRAG-07 | All CRAG decisions (evaluator verdict, rewrite rounds, fallback source) are auditable with actor attribution (B-22) | Constraint K7 |
| BR-CRAG-08 | No PII/secrets in rewrite variants, evaluator logs, or fallback logs; masking applied before logging (B-19) | Constraint K6 |
| BR-CRAG-09 | Fail-closed project/scope isolation on every CRAG leg (inherits Wave 2 SEC-461 fixes) | Constraint K3 |
| BR-CRAG-10 | H6 flag gates the entire corrective path; no new unauthenticated route exposed | Constraint K5 |

#### 3.1.4 Data Specifications

**Input Data (to `mem_search` / Search Dispatcher):**

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| query | string | Y | 1–500 chars, no control chars | User's natural language question (Vietnamese/English) |
| projectId | string | Y | Valid UUID, project exists in registry | Project scope for isolation (fail-closed) |
| options.hybrid | boolean | N | — | Force hybrid path (default: follows H6 flag) |
| options.maxResults | integer | N | 1–50, default 10 | Maximum results to return |
| options.includeMetadata | boolean | N | — | Include evaluator score, rewrite trace, fallback trace in response |

**Output Data (from Search Dispatcher — new structured envelope per K11):**

| Field | Type | Description |
|-------|------|-------------|
| success | boolean | `true` if results meet threshold; `false` if "không đủ dữ liệu" |
| results | SearchResult[] | Array of fused results (when success=true) |
| results[].id | string | Document/chunk identifier |
| results[].content | string | Snippet or full content |
| results[].score | number | Fused RRF score |
| results[].compositeScore | number | CompositeScorer tie-breaker score |
| results[].matchType | 'bm25' \| 'vector' \| 'graph' \| 'code' \| 'hybrid' | Source leg that contributed |
| results[].contributing | string[] | Array of leg names that contributed to this result |
| results[].projectId | string | Project scope (isolation) |
| evaluatorScore | number | Retrieval evaluator relevance score (0–1) |
| evaluatorVerdict | 'PASS' \| 'FAIL' | Threshold comparison result |
| evaluatorThreshold | number | Threshold used for this evaluation |
| rewriteTrace | RewriteRound[] | Array of rewrite rounds attempted |
| rewriteTrace[].round | integer | Round number (1-based) |
| rewriteTrace[].originalQuery | string | Query at start of round |
| rewriteTrace[].rewrittenQuery | string | Variant generated |
| rewriteTrace[].tokenCost | integer | Estimated tokens for this rewrite |
| rewriteTrace[].evaluatorScore | number | Score after re-search |
| fallbackTrace | FallbackLeg[] | Array of fallback legs attempted |
| fallbackTrace[].leg | 'kb_semantic' \| 'code_search' \| 'kb_graph_query' | Fallback source name |
| fallbackTrace[].attempted | boolean | Whether this leg was attempted |
| fallbackTrace[].resultsFound | integer | Number of results from this leg |
| fallbackTrace[].sourceUsed | boolean | Whether this leg's results were returned |
| reason | string | Human-readable reason when success=false (e.g., "Không đủ dữ liệu liên quan sau 3 lần viết lại truy vấn và 3 nguồn fallback") |
| sourcesTried | string[] | List of all sources attempted: ['hybrid_rrf', 'rewrite_round_1', 'rewrite_round_2', 'kb_semantic', 'code_search', 'kb_graph_query'] |

#### 3.1.5 UI Specifications

**Not Applicable** — This is a backend retrieval subsystem. The VS Code extension surfaces results via the existing `mem_search` tool output format. No new UI screens.

#### 3.1.6 API Contract (Functional View)

> **Note:** This section defines the functional API contract. Technical details (headers, rate limits, request body JSON schema, retry policies) are specified in the TDD.

**Tool/Endpoint:** `mem_search` (MCP tool) / `POST /api/memory/search` (HTTP fallback)
**Purpose:** Execute KB search with CRAG corrective loop

**Input Parameters:**

| Parameter | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| query | string | Y | BR-CRAG-01 | Natural language question |
| projectId | string | Y | BR-CRAG-09 | Project scope (fail-closed isolation) |
| options.maxResults | integer | N | — | Max results (1–50) |
| options.includeMetadata | boolean | N | — | Include CRAG trace in response |

**Output Data:** (See §3.1.4 Output Data table)

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| Project context missing | "Yêu cầu ngữ cảnh dự án (projectId) để tìm kiếm" | `projectId` not provided or invalid (IC-52) |
| Hybrid search disabled & legacy unavailable | "Tìm kiếm không khả dụng lúc này" | H6 OFF and legacy path not configured |
| All CRAG legs exhausted | "Không đủ dữ liệu liên quan. Đã thử: {sourcesTried}. Lý do: {reason}" | Evaluator FAIL + rewrite exhausted + fallback chain exhausted (BR-CRAG-05) |
| Token budget exceeded | "Yêu cầu quá phức tạp, không thể viết lại truy vấn trong ngân sách token" | Rewrite token cost > budget (BR-CRAG-02) |
| PII detected in query | "Truy vấn chứa thông tin nhạy cảm, đã được che giấu" | B-19 masking triggered (logged, not returned to user) |

---

### 3.2 Feature: Retrieval Evaluator

**Source:** BRD §3.1 item 1, AC-D.1, AC-D.9

#### 3.2.1 Description

The Retrieval Evaluator is a pluggable component that scores the relevance of retrieved context against the user's query. It supports two modes:
1. **Heuristic (default):** Fast, deterministic scoring using cosine similarity between query embedding and result centroid, optionally blended with RRF rank position and `matchType` diversity.
2. **LLM Grader (optional):** Uses a small LLM call to judge relevance (budgeted, rate-limited, falls back to heuristic on failure).

Both modes log the score, threshold, and verdict on every corrective-path search.

#### 3.2.2 Use Case

**Use Case ID:** UC-CRAG-002 (sub-flow of UC-CRAG-001)
**Actor:** System (internal)
**Preconditions:** HybridSearchService has returned RRF-fused results with source labels
**Postconditions:** Evaluator score + verdict logged; PASS/FAIL returned to orchestrator

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | | Retrieval Evaluator | Receives: `query`, `fusedResults[]`, `threshold`, `mode` (heuristic/llm) |
| 2 | | | **IF mode = heuristic:** Compute `score = heuristicScore(query, fusedResults)` |
| 3 | | | **IF mode = llm:** Call `llmGrade(query, fusedResults)` with timeout + budget; on failure → heuristic |
| 4 | | | Compare `score >= threshold` → `verdict = PASS/FAIL` |
| 5 | | | Log structured event: `{ evaluatorScore, verdict, threshold, mode, queryHash, projectId, timestamp }` |
| 6 | | | Return `{ score, verdict, threshold }` to orchestrator |

**Alternative Flows:** None

**Exception Flows:**

| ID | Error Condition | Steps |
|----|-----------------|-------|
| EF-1 | LLM grader timeout (> 2s) | Log `llmTimeout: true`, fall back to heuristic, continue |
| EF-2 | LLM grader rate limited | Log `llmRateLimited: true`, fall back to heuristic, continue |
| EF-3 | Empty fusedResults | Return `score = 0, verdict = FAIL` immediately |

#### 3.2.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-EVAL-01 | Heuristic evaluator uses: `0.6 * cosineSim(queryEmb, resultCentroid) + 0.2 * (1 - rankPosition/maxRank) + 0.2 * matchTypeDiversity` | AC-D.1, BRD §2 O4 |
| BR-EVAL-02 | Default threshold = 0.65 (configurable via `crag.evaluator.threshold`) | AC-D.1 |
| BR-EVAL-03 | LLM grader is OPTIONAL; heuristic is default (Constraint K4 — no unbounded LLM burst) | Constraint K4 |
| BR-EVAL-04 | LLM grader has hard timeout (2s) and per-search token budget (200 tokens) | Constraint K4 |
| BR-EVAL-05 | Every evaluation logs structured audit event (B-22) with actor attribution | Constraint K7 |
| BR-EVAL-06 | No PII in evaluator logs; query hashed before logging (B-19) | Constraint K6 |

#### 3.2.4 Data Specifications

**Input:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| query | string | Y | Original or rewritten query |
| fusedResults | FusedResult[] | Y | RRF-fused results from HybridSearchService |
| threshold | number | Y | Configurable threshold (0–1) |
| mode | 'heuristic' \| 'llm' | N | Evaluation mode (default: heuristic) |

**Output:**

| Field | Type | Description |
|-------|------|-------------|
| score | number | Relevance score 0–1 |
| verdict | 'PASS' \| 'FAIL' | Threshold comparison |
| threshold | number | Threshold used |
| mode | string | Actual mode used (may differ from requested if fallback) |

#### 3.2.5 Pseudocode

```typescript
// File: backend/src/modules/memory/search/retrieval-evaluator.ts
// Implements: AC-D.1, BR-EVAL-01..06

interface EvaluatorInput {
  query: string;
  fusedResults: FusedResult[];
  threshold: number;
  mode?: 'heuristic' | 'llm';
}

interface EvaluatorOutput {
  score: number;
  verdict: 'PASS' | 'FAIL';
  threshold: number;
  mode: string;
}

async function evaluateRetrieval(input: EvaluatorInput): Promise<EvaluatorOutput> {
  const { query, fusedResults, threshold, mode = 'heuristic' } = input;
  
  // Guard: empty results → immediate FAIL
  if (!fusedResults.length) {
    return logAndReturn({ score: 0, verdict: 'FAIL', threshold, mode: 'heuristic-empty' });
  }

  let score: number;
  let actualMode = mode;

  if (mode === 'llm') {
    try {
      score = await withTimeout(
        llmGradeRelevance(query, fusedResults),
        2000, // 2s hard timeout
        'LLM grader timeout'
      );
      actualMode = 'llm';
    } catch (e) {
      // Fallback to heuristic on ANY LLM failure
      actualMode = 'heuristic-fallback';
      score = heuristicScore(query, fusedResults);
    }
  } else {
    score = heuristicScore(query, fusedResults);
  }

  const verdict = score >= threshold ? 'PASS' : 'FAIL';
  
  // Structured audit log (B-22 actor attribution, B-19 no PII)
  await auditLog('crag.evaluator', {
    actor: getCurrentActor(), // from request context
    queryHash: hashQuery(query), // B-19: no raw query in logs
    projectId: getProjectId(),
    score,
    verdict,
    threshold,
    mode: actualMode,
    resultCount: fusedResults.length,
    timestamp: new Date().toISOString()
  });

  return { score, verdict, threshold, mode: actualMode };
}

function heuristicScore(query: string, results: FusedResult[]): number {
  // 0.6 * cosine similarity (query vs result centroid)
  // 0.2 * rank position bonus (1 - rank/maxRank)
  // 0.2 * matchType diversity (unique matchTypes / total results)
  const queryEmb = await embedQuery(query); // cached embedding
  const centroid = computeCentroid(results.map(r => r.embedding));
  const cosSim = cosineSimilarity(queryEmb, centroid);
  
  const rankBonus = 1 - (results[0]?.rankPosition ?? 1) / Math.max(results.length, 1);
  const matchTypes = new Set(results.map(r => r.matchType));
  const diversity = matchTypes.size / Math.max(results.length, 1);
  
  return 0.6 * cosSim + 0.2 * rankBonus + 0.2 * diversity;
}
```

---

### 3.3 Feature: Query Rewriter

**Source:** BRD §3.1 item 2, AC-D.5, AC-D.9

#### 3.3.1 Description

The Query Rewriter generates query variants when the evaluator returns FAIL. It operates under strict bounds: maximum rewrite rounds (default 3) and total token budget (default 500 tokens). Each round produces one variant using a configurable strategy (heuristic default: synonym expansion, query decomposition, hyponym/hypernym generalization). LLM-based rewrite is optional and budgeted. Every round is logged with the variant, token cost, and subsequent evaluator score.

#### 3.3.2 Use Case

**Use Case ID:** UC-CRAG-003 (sub-flow of UC-CRAG-001)
**Actor:** System (internal)
**Preconditions:** Evaluator returned FAIL; `rewriteRounds < maxRounds`; `tokenUsed < tokenBudget`
**Postconditions:** Rewritten query returned; rewrite trace logged

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | | Query Rewriter | Receives: `originalQuery`, `rewriteRound` (1-based), `tokenBudget`, `maxRounds`, `strategy` |
| 2 | | | **IF rewriteRound > maxRounds:** Return `exhausted: true` |
| 3 | | | **IF tokenUsed >= tokenBudget:** Return `tokenBudgetExceeded: true` |
| 4 | | | Generate variant: `rewrittenQuery = rewriteStrategy(originalQuery, rewriteRound)` |
| 5 | | | Estimate `tokenCost = estimateTokens(rewrittenQuery)` |
| 6 | | | Log rewrite event: `{ round, originalQuery, rewrittenQuery, tokenCost, strategy }` |
| 7 | | | Return `{ rewrittenQuery, tokenCost, exhausted: false }` |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | LLM rewrite enabled | Use LLM to generate variant (budgeted, timeout 1s); on failure → heuristic strategy |
| AF-2 | Round-specific strategy | Round 1: synonym expansion; Round 2: query decomposition; Round 3: generalization |

**Exception Flows:**

| ID | Error Condition | Steps |
|----|-----------------|-------|
| EF-1 | LLM rewrite timeout/failure | Log error, fall back to heuristic strategy for this round |
| EF-2 | Generated variant identical to previous | Skip duplicate, try next strategy or mark round exhausted |

#### 3.3.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-REWRITE-01 | Max rewrite rounds = 3 (configurable `crag.rewrite.maxRounds`) | AC-D.5, Constraint K4 |
| BR-REWRITE-02 | Total token budget = 500 tokens (configurable `crag.rewrite.tokenBudget`) | AC-D.5, Constraint K4 |
| BR-REWRITE-03 | Heuristic strategies (default, no LLM): Round 1 = synonym expansion; Round 2 = query decomposition; Round 3 = hypernym generalization | AC-D.5 |
| BR-REWRITE-04 | LLM rewrite is OPTIONAL; heuristic default prevents unbounded LLM cost (Constraint K4) | Constraint K4 |
| BR-REWRITE-05 | Every rewrite variant re-binds project/scope predicate (fail-closed, Constraint K3) | Constraint K3 |
| BR-REWRITE-06 | No PII/secrets in rewrite variants or logs; masking before logging (B-19) | Constraint K6 |
| BR-REWRITE-07 | Rewrite events auditable with actor attribution (B-22) | Constraint K7 |

#### 3.3.4 Data Specifications

**Input:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| originalQuery | string | Y | Query that failed evaluation |
| rewriteRound | integer | Y | 1-based round number |
| tokenBudget | integer | Y | Remaining token budget |
| maxRounds | integer | Y | Maximum allowed rounds |
| strategy | 'heuristic' \| 'llm' | N | Rewrite strategy (default: heuristic) |

**Output:**

| Field | Type | Description |
|-------|------|-------------|
| rewrittenQuery | string | Generated variant (empty if exhausted) |
| tokenCost | integer | Estimated tokens for this variant |
| exhausted | boolean | True if maxRounds reached or budget exceeded |
| strategyUsed | string | Actual strategy used |

#### 3.3.5 Pseudocode

```typescript
// File: backend/src/modules/memory/search/query-rewriter.ts
// Implements: AC-D.5, BR-REWRITE-01..07

interface RewriteInput {
  originalQuery: string;
  rewriteRound: number; // 1-based
  tokenBudget: number;
  maxRounds: number;
  strategy?: 'heuristic' | 'llm';
  previousVariants?: string[]; // for duplicate detection
}

interface RewriteOutput {
  rewrittenQuery: string;
  tokenCost: number;
  exhausted: boolean;
  strategyUsed: string;
}

const HEURISTIC_STRATEGIES = [
  'synonym_expansion',    // Round 1
  'query_decomposition',  // Round 2  
  'hypernym_generalization' // Round 3
];

async function rewriteQuery(input: RewriteInput): Promise<RewriteOutput> {
  const { originalQuery, rewriteRound, tokenBudget, maxRounds, strategy = 'heuristic', previousVariants = [] } = input;
  
  // Bound checks
  if (rewriteRound > maxRounds) {
    return { rewrittenQuery: '', tokenCost: 0, exhausted: true, strategyUsed: 'max_rounds_exceeded' };
  }
  if (tokenBudget <= 0) {
    return { rewrittenQuery: '', tokenCost: 0, exhausted: true, strategyUsed: 'token_budget_exceeded' };
  }

  let rewrittenQuery: string;
  let strategyUsed = strategy;

  if (strategy === 'llm') {
    try {
      rewrittenQuery = await withTimeout(
        llmRewriteQuery(originalQuery, rewriteRound),
        1000, // 1s timeout
        'LLM rewrite timeout'
      );
    } catch {
      strategyUsed = 'heuristic-fallback';
      rewrittenQuery = applyHeuristicStrategy(originalQuery, rewriteRound, HEURISTIC_STRATEGIES);
    }
  } else {
    rewrittenQuery = applyHeuristicStrategy(originalQuery, rewriteRound, HEURISTIC_STRATEGIES);
  }

  // Duplicate detection
  if (previousVariants.includes(rewrittenQuery)) {
    // Try next strategy or exhaust
    const nextRound = rewriteRound + 1;
    if (nextRound <= maxRounds) {
      return rewriteQuery({ ...input, rewriteRound: nextRound, previousVariants: [...previousVariants, rewrittenQuery] });
    }
    return { rewrittenQuery: '', tokenCost: 0, exhausted: true, strategyUsed: 'duplicate_exhausted' };
  }

  const tokenCost = estimateTokens(rewrittenQuery);
  
  // Re-bind project predicate (fail-closed, K3)
  const scopedQuery = bindProjectPredicate(rewrittenQuery, getProjectId());
  
  // Audit log (B-22, B-19)
  await auditLog('crag.rewrite', {
    actor: getCurrentActor(),
    round: rewriteRound,
    originalQueryHash: hashQuery(originalQuery),
    rewrittenQueryHash: hashQuery(scopedQuery),
    tokenCost,
    strategy: strategyUsed,
    projectId: getProjectId(),
    timestamp: new Date().toISOString()
  });

  return { rewrittenQuery: scopedQuery, tokenCost, exhausted: false, strategyUsed };
}

function applyHeuristicStrategy(query: string, round: number, strategies: string[]): string {
  const strategy = strategies[Math.min(round - 1, strategies.length - 1)];
  switch (strategy) {
    case 'synonym_expansion':
      return expandSynonyms(query); // Vietnamese synonym dictionary
    case 'query_decomposition':
      return decomposeQuery(query); // Split multi-intent question
    case 'hypernym_generalization':
      return generalizeQuery(query); // Replace specifics with categories
    default:
      return query;
  }
}
```

---

### 3.4 Feature: Fallback Chain

**Source:** BRD §3.1 items 4–5, AC-D.3, AC-D.4, AC-D.6, AC-D.9

#### 3.4.1 Description

The Fallback Chain executes when the evaluator + rewrite loop exhausts without meeting the threshold. It runs three legs in **fixed order**:
1. **KB Semantic Search** — pure vector similarity search (bypassing RRF fusion) on the project-scoped KB
2. **Code Search / Symbol Search** — `code_search` and `search_symbols` tools against the TypeScript AST index
3. **KB Graph Query** — `kb_graph_query` label search + 1-hop expansion (generalized from Pega-only to whole KB)

Each leg is attempted sequentially. The first leg that returns results stops the chain and returns those results (with source label). If all legs exhaust, a structured "không đủ dữ liệu" response is returned with the full trace.

#### 3.4.2 Use Case

**Use Case ID:** UC-CRAG-004 (terminal flow of UC-CRAG-001)
**Actor:** System (internal)
**Preconditions:** Evaluator FAIL + rewrite rounds exhausted (or budget exceeded)
**Postconditions:** Either results from first successful fallback leg, OR structured refusal with full trace

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | | Fallback Chain | Receives: `originalQuery`, `projectId`, `rewriteTrace`, `evaluatorScore` |
| 2 | | | **Leg 1 — KB Semantic:** Execute vector similarity search (project-scoped); log `leg: 'kb_semantic', attempted: true, resultsFound: N` |
| 3 | | | **IF resultsFound > 0:** Return results with `sourceUsed: true`, `matchType: 'vector_fallback'`; **END** |
| 4 | | | **Leg 2 — Code Search:** Execute `code_search` + `search_symbols` (project-scoped); log `leg: 'code_search', attempted: true, resultsFound: N` |
| 5 | | | **IF resultsFound > 0:** Return results with `sourceUsed: true`, `matchType: 'code_fallback'`; **END** |
| 6 | | | **Leg 3 — KB Graph Query:** Execute `kb_graph_query` label search + 1-hop (generalized, NO Pega gate); log `leg: 'kb_graph_query', attempted: true, resultsFound: N` |
| 7 | | | **IF resultsFound > 0:** Return results with `sourceUsed: true`, `matchType: 'graph_fallback'`; **END** |
| 8 | | | **All exhausted:** Construct structured refusal: `{ success: false, reason: "Không đủ dữ liệu...", sourcesTried: [...], evaluatorScore, rewriteTrace, fallbackTrace }`; **END** |

**Alternative Flows:** None (order is FIXED per BR-CRAG-04)

**Exception Flows:**

| ID | Error Condition | Steps |
|----|-----------------|-------|
| EF-1 | KB Semantic leg throws (vector DB error) | Log error, `attempted: true, resultsFound: 0, error: true`, continue to Leg 2 |
| EF-2 | Code Search leg throws (index unavailable) | Log error, continue to Leg 3 |
| EF-3 | KB Graph Query leg throws | Log error, proceed to structured refusal |

#### 3.4.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-FALLBACK-01 | Fallback order is FIXED: KB semantic → code_search → kb_graph_query; no reordering | AC-D.4, BR-CRAG-04 |
| BR-FALLBACK-02 | First leg with results wins; subsequent legs NOT attempted | AC-D.4 |
| BR-FALLBACK-03 | KB Graph Query leg REMOVES Pega-only gate (scope item 6); generalized to whole KB | BRD §3.1 item 6, BR-CRAG-03 |
| BR-FALLBACK-04 | Every fallback leg logs: `leg`, `attempted`, `resultsFound`, `sourceUsed`, `error` (if any) | AC-D.4, BRD §2 O5 |
| BR-FALLBACK-05 | Fallback results carry `matchType` = `'vector_fallback' | 'code_fallback' | 'graph_fallback'` for traceability | AC-D.4 |
| BR-FALLBACK-06 | Structured refusal includes: reason, sourcesTried[], evaluatorScore, rewriteTrace, fallbackTrace | AC-D.3, AC-D.6, BR-CRAG-05 |
| BR-FALLBACK-07 | Fail-closed project/scope isolation on EVERY fallback leg (Constraint K3) | Constraint K3 |
| BR-FALLBACK-08 | No PII in fallback logs; masking applied (B-19) | Constraint K6 |
| BR-FALLBACK-09 | Fallback events auditable with actor attribution (B-22) | Constraint K7 |

#### 3.4.4 Data Specifications

**Input:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| originalQuery | string | Y | Original user query (project-scoped) |
| projectId | string | Y | Project scope for isolation |
| rewriteTrace | RewriteRound[] | Y | Trace from rewrite loop |
| evaluatorScore | number | Y | Final evaluator score (FAIL) |

**Output (per leg):**

| Field | Type | Description |
|-------|------|-------------|
| leg | 'kb_semantic' \| 'code_search' \| 'kb_graph_query' | Leg identifier |
| attempted | boolean | Whether this leg was attempted |
| resultsFound | integer | Number of results from this leg |
| sourceUsed | boolean | Whether this leg's results were returned |
| error | boolean | Whether this leg threw an error |
| matchType | string | `'vector_fallback' | 'code_fallback' | 'graph_fallback'` |

**Structured Refusal Output:**

| Field | Type | Description |
|-------|------|-------------|
| success | boolean | `false` |
| reason | string | "Không đủ dữ liệu liên quan. Đã thử: {sourcesTried}. Lý do: evaluator score {score} < threshold {threshold}, rewrite exhausted, fallback chain exhausted." |
| sourcesTried | string[] | All sources attempted in order |
| evaluatorScore | number | Final evaluator score |
| rewriteTrace | RewriteRound[] | Full rewrite trace |
| fallbackTrace | FallbackLeg[] | Full fallback trace |

#### 3.4.5 Pseudocode

```typescript
// File: backend/src/modules/memory/search/fallback-chain.ts
// Implements: AC-D.3, AC-D.4, AC-D.6, BR-FALLBACK-01..09

interface FallbackInput {
  query: string;
  projectId: string;
  rewriteTrace: RewriteRound[];
  evaluatorScore: number;
  threshold: number;
}

interface FallbackLegResult {
  leg: 'kb_semantic' | 'code_search' | 'kb_graph_query';
  attempted: boolean;
  resultsFound: number;
  sourceUsed: boolean;
  error?: boolean;
  results?: SearchResult[];
}

async function executeFallbackChain(input: FallbackInput): Promise<SearchResult[] | StructuredRefusal> {
  const { query, projectId, rewriteTrace, evaluatorScore, threshold } = input;
  const fallbackTrace: FallbackLegResult[] = [];
  const sourcesTried: string[] = ['hybrid_rrf', ...rewriteTrace.map(r => `rewrite_round_${r.round}`)];
  
  const legs: Array<{ name: FallbackLegResult['leg']; executor: () => Promise<SearchResult[]> }> = [
    {
      name: 'kb_semantic',
      executor: () => vectorSimilaritySearch(query, projectId) // Pure vector, no RRF
    },
    {
      name: 'code_search',
      executor: () => codeSearchFallback(query, projectId) // code_search + search_symbols
    },
    {
      name: 'kb_graph_query',
      executor: () => graphQueryFallback(query, projectId) // Generalized, NO Pega gate
    }
  ];

  for (const leg of legs) {
    const legResult: FallbackLegResult = {
      leg: leg.name,
      attempted: true,
      resultsFound: 0,
      sourceUsed: false
    };
    sourcesTried.push(leg.name);

    try {
      const results = await leg.executor();
      legResult.resultsFound = results.length;
      
      if (results.length > 0) {
        legResult.sourceUsed = true;
        legResult.results = results.map(r => ({
          ...r,
          matchType: `${leg.name}_fallback` as const, // 'vector_fallback' etc.
          contributing: [leg.name],
          cragTrace: { evaluatorScore, rewriteTrace, fallbackTrace: [...fallbackTrace, legResult] }
        }));
        
        fallbackTrace.push(legResult);
        await auditLog('crag.fallback', {
          actor: getCurrentActor(),
          leg: leg.name,
          queryHash: hashQuery(query),
          projectId,
          resultsFound: results.length,
          sourceUsed: true,
          timestamp: new Date().toISOString()
        });
        
        return legResult.results; // First leg with results wins
      }
    } catch (error) {
      legResult.error = true;
      legResult.resultsFound = 0;
      // Log error but continue chain
      await auditLog('crag.fallback.error', {
        actor: getCurrentActor(),
        leg: leg.name,
        queryHash: hashQuery(query),
        projectId,
        error: error.message,
        timestamp: new Date().toISOString()
      });
    }
    
    fallbackTrace.push(legResult);
  }

  // All legs exhausted → structured refusal
  const reason = `Không đủ dữ liệu liên quan. Đã thử: ${sourcesTried.join(', ')}. ` +
    `Lý do: evaluator score ${evaluatorScore.toFixed(3)} < threshold ${threshold}, ` +
    `rewrite exhausted (${rewriteTrace.length} rounds), fallback chain exhausted.`;

  await auditLog('crag.refusal', {
    actor: getCurrentActor(),
    queryHash: hashQuery(query),
    projectId,
    reason,
    sourcesTried,
    evaluatorScore,
    threshold,
    rewriteRounds: rewriteTrace.length,
    fallbackLegsAttempted: fallbackTrace.filter(l => l.attempted).length,
    timestamp: new Date().toISOString()
  });

  return {
    success: false,
    reason,
    sourcesTried,
    evaluatorScore,
    threshold,
    rewriteTrace,
    fallbackTrace
  };
}

// KB Graph Query Fallback — GENERALIZED (no Pega gate)
async function graphQueryFallback(query: string, projectId: string): Promise<SearchResult[]> {
  // Uses existing kb_graph_query tool but WITHOUT isPegaQuery() check
  // Label search + 1-hop expansion, project-scoped (Wave 2 FIX-461-03)
  const labels = await kbGraphLabelSearch(query, projectId);
  const expanded = await kbGraphExpand(labels, 1, projectId); // 1-hop
  return expanded.map(toSearchResult);
}
```

---

## 4. Data Model

> **Note:** This section defines the logical data model for CRAG trace/decision events. Physical implementation (DDL, indexes, migration) is specified in the TDD §4.

### 4.1 Entity Relationship Diagram

![CRAG Data Model](diagrams/crag-data-model.png)
*[Edit in draw.io](diagrams/crag-data-model.drawio)*

The Entity Relationship Diagram shows the CRAG data model including in-memory trace entities (SearchRequest, EvaluatorDecision, RewriteRound, FallbackLeg, StructuredRefusal, SearchResult) and the persisted audit log schema (memory_audit table with CRAG-specific event types and indexes).

### 4.2 Logical Entities

#### Entity: SearchRequest

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| query | string | Y | BR-CRAG-09 | User's natural language question (hashed in logs per B-19) |
| projectId | string | Y | BR-CRAG-09 | Project scope (fail-closed isolation) |
| maxResults | integer | N | — | Maximum results to return (1–50) |
| includeMetadata | boolean | N | — | Include CRAG trace in response |
| timestamp | ISO8601 | Y | — | Request timestamp |
| actor | string | Y | B-22 | Actor attribution for audit |

#### Entity: EvaluatorDecision

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| requestId | string | Y | — | FK to SearchRequest |
| score | float | Y | BR-EVAL-01 | Relevance score 0–1 |
| verdict | enum | Y | BR-EVAL-02 | PASS / FAIL |
| threshold | float | Y | BR-EVAL-02 | Threshold used |
| mode | enum | Y | BR-EVAL-03 | heuristic / llm / heuristic-fallback |
| resultCount | integer | Y | — | Number of fused results evaluated |
| queryHash | string | Y | B-19 | Hashed query (no PII in logs) |

#### Entity: RewriteRound

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| requestId | string | Y | — | FK to SearchRequest |
| round | integer | Y | BR-REWRITE-01 | 1-based round number |
| originalQueryHash | string | Y | B-19 | Hashed original query |
| rewrittenQueryHash | string | Y | B-19 | Hashed rewritten query |
| tokenCost | integer | Y | BR-REWRITE-02 | Estimated tokens for this variant |
| strategy | string | Y | BR-REWRITE-03 | synonym_expansion / query_decomposition / hypernym_generalization / llm |
| evaluatorScore | float | N | — | Score after re-search (if completed) |
| exhausted | boolean | Y | BR-REWRITE-01 | True if this round ended the rewrite loop |

#### Entity: FallbackLeg

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| requestId | string | Y | — | FK to SearchRequest |
| leg | enum | Y | BR-FALLBACK-01 | kb_semantic / code_search / kb_graph_query |
| attempted | boolean | Y | BR-FALLBACK-04 | Whether this leg was attempted |
| resultsFound | integer | Y | BR-FALLBACK-04 | Number of results from this leg |
| sourceUsed | boolean | Y | BR-FALLBACK-02 | Whether this leg's results were returned |
| error | boolean | Y | — | Whether this leg threw an error |
| matchType | string | N | BR-FALLBACK-05 | vector_fallback / code_fallback / graph_fallback |

#### Entity: StructuredRefusal

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| requestId | string | Y | — | FK to SearchRequest |
| reason | string | Y | BR-CRAG-05 | Human-readable refusal reason |
| sourcesTried | string[] | Y | BR-CRAG-05 | All sources attempted in order |
| evaluatorScore | float | Y | — | Final evaluator score |
| threshold | float | Y | — | Threshold used |
| rewriteRounds | integer | Y | BR-REWRITE-01 | Number of rewrite rounds attempted |
| fallbackLegsAttempted | integer | Y | — | Number of fallback legs attempted |

#### Entity: SearchResult (Extended with CRAG Trace)

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| id | string | Y | — | Document/chunk identifier |
| content | string | Y | — | Snippet or full content |
| score | float | Y | — | Fused RRF score |
| compositeScore | float | Y | BR-CRAG-06 | CompositeScorer tie-breaker |
| matchType | enum | Y | — | bm25 / vector / graph / code / hybrid / vector_fallback / code_fallback / graph_fallback |
| contributing | string[] | Y | — | Leg names contributing to this result |
| projectId | string | Y | BR-CRAG-09 | Project scope (isolation) |
| cragTrace | object | N | — | Full CRAG trace: evaluatorScore, rewriteTrace[], fallbackTrace[] |

**Relationships:**

| From Entity | To Entity | Cardinality | Description |
|-------------|-----------|-------------|-------------|
| SearchRequest | EvaluatorDecision | 1:1 | Every search gets one evaluator decision |
| SearchRequest | RewriteRound | 1:0..N | 0–N rounds (max 3) on evaluator FAIL |
| SearchRequest | FallbackLeg | 1:0..3 | 0–3 legs (fixed order) on rewrite exhausted |
| SearchRequest | StructuredRefusal | 1:0..1 | 1 refusal if all legs exhausted |
| EvaluatorDecision | SearchResult | 1:1..N | Results returned on PASS |
| FallbackLeg | SearchResult | 1:1..N | Results returned when fallback leg wins |

---

## 5. Integration Specifications

> **Note:** Technical details (timeout, retry, circuit breaker, connection strings) are specified in the TDD §6.

### 5.1 Internal Integration: HybridSearchService (Wave 2)

| Attribute | Value |
|-----------|-------|
| Purpose | CRAG consumes RRF-fused, source-labelled context from HybridSearchService as evaluator input |
| Direction | Inbound (CRAG ← HybridSearchService) |
| Data Format | TypeScript objects (in-process) |
| Frequency | Real-time per search request |

**Data Exchange:**

| Our Data (CRAG) | HybridSearchService Data | Direction | Business Rule |
|-----------------|--------------------------|-----------|---------------|
| query, projectId | — | Send | BR-CRAG-09 (fail-closed isolation) |
| — | fusedResults[], matchType[], contributing[], compositeScores | Receive | IC-45, IC-48 (RRF + context packaging) |
| — | H6 flag status | Receive | Constraint K5 (gate) |

**Exception Handling:** If HybridSearchService throws, CRAG logs error and proceeds to fallback chain (Leg 1 = KB semantic, which may use same vector DB).

### 5.2 Internal Integration: code_search / search_symbols (Code Intelligence)

| Attribute | Value |
|-----------|-------|
| Purpose | Fallback Leg 2 — search TypeScript AST index for code-level answers |
| Direction | Outbound (CRAG → code-intel MCP tools) |
| Data Format | MCP tool calls (`code_search`, `search_symbols`) |
| Frequency | Real-time per fallback invocation |

**Data Exchange:**

| Our Data | Code Intel Data | Direction | Business Rule |
|----------|-----------------|-----------|---------------|
| rewrittenQuery (project-scoped) | — | Send | BR-FALLBACK-07 (fail-closed) |
| — | symbols[], snippets[], files[] | Receive | Structured as SearchResult with matchType='code_fallback' |

**Exception Handling:** If code-intel MCP unavailable, log error, continue to Leg 3.

### 5.3 Internal Integration: kb_graph_query (Graph Fallback)

| Attribute | Value |
|-----------|-------|
| Purpose | Fallback Leg 3 — label search + 1-hop expansion on Pega rule graph (generalized to whole KB) |
| Direction | Outbound (CRAG → kb_graph_query MCP tool) |
| Data Format | MCP tool call (`kb_graph_query`) |
| Frequency | Real-time per fallback invocation |

**Data Exchange:**

| Our Data | Graph Data | Direction | Business Rule |
|----------|------------|-----------|---------------|
| query (project-scoped, NO Pega gate) | — | Send | BR-FALLBACK-03 (Pega gate removed) |
| — | labels[], expandedNodes[] | Receive | Structured as SearchResult with matchType='graph_fallback' |

**Exception Handling:** If graph query fails, log error, proceed to structured refusal.

### 5.4 Internal Integration: Audit Log (Wave 1 B-22)

| Attribute | Value |
|-----------|-------|
| Purpose | All CRAG decisions auditable with actor attribution |
| Direction | Outbound (CRAG → audit logger) |
| Data Format | Structured JSON log events |
| Frequency | Real-time per decision point |

**Data Exchange:**

| Event | Fields Logged | Business Rule |
|-------|---------------|---------------|
| crag.evaluator | actor, queryHash, projectId, score, verdict, threshold, mode, resultCount, timestamp | BR-EVAL-05, Constraint K7 |
| crag.rewrite | actor, round, originalQueryHash, rewrittenQueryHash, tokenCost, strategy, projectId, timestamp | BR-REWRITE-07, Constraint K7 |
| crag.fallback | actor, leg, queryHash, projectId, resultsFound, sourceUsed, error, timestamp | BR-FALLBACK-09, Constraint K7 |
| crag.refusal | actor, queryHash, projectId, reason, sourcesTried, evaluatorScore, threshold, rewriteRounds, fallbackLegsAttempted, timestamp | BR-CRAG-05, Constraint K7 |

**Exception Handling:** Audit logging is non-blocking; failures logged locally but do not fail the search.

### 5.5 Configuration Integration

| Config Key | Type | Default | Description | Constraint |
|------------|------|---------|-------------|------------|
| `crag.evaluator.threshold` | float | 0.65 | Evaluator PASS threshold | BR-EVAL-02 |
| `crag.evaluator.mode` | enum | 'heuristic' | 'heuristic' | 'llm' | BR-EVAL-03 |
| `crag.rewrite.maxRounds` | integer | 3 | Maximum rewrite rounds | BR-REWRITE-01 |
| `crag.rewrite.tokenBudget` | integer | 500 | Total token budget for rewrites | BR-REWRITE-02 |
| `crag.rewrite.strategy` | enum | 'heuristic' | 'heuristic' | 'llm' | BR-REWRITE-04 |
| `crag.fallback.enabled` | boolean | true | Enable/disable fallback chain | BR-FALLBACK-01 |
| `isHybridSearchEnabled()` | boolean | false (H6) | Gate for entire CRAG path | Constraint K5 |

---

## 6. Processing Logic

### 6.1 CRAG Corrective Loop Orchestration

**Trigger:** `mem_search` tool invocation or `POST /api/memory/search`
**Schedule:** On-demand (real-time)
**Input:** `query`, `projectId`, `options`
**Output:** `SearchResult[]` (success) or `StructuredRefusal` (failure)

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Validate project context (IC-52); if fail → return IC-52 refusal immediately | Fail-closed, no CRAG evaluation |
| 2 | Check H6 flag (`isHybridSearchEnabled()`); route to HybridSearchService or legacy path | If both unavailable → structured refusal |
| 3 | Execute HybridSearchService → RRF-fused results with source labels | On error → log, try legacy path, then fallback chain |
| 4 | **Retrieval Evaluator** scores fused results against threshold | On LLM error → fallback to heuristic |
| 5 | **IF PASS:** Return results with evaluator metadata; audit log; **END** | — |
| 6 | **IF FAIL:** Enter Query Rewrite loop (maxRounds, tokenBudget) | On LLM error → heuristic strategy |
| 7 | For each rewrite round: generate variant → re-search (step 3) → re-evaluate (step 4) | Duplicate detection; budget enforcement |
| 8 | **IF any round PASS:** Return results with full CRAG trace; **END** | — |
| 9 | **IF rewrite exhausted:** Execute Fallback Chain (fixed order) | Each leg errors independently; chain continues |
| 10 | **IF any fallback leg returns results:** Return with fallback trace; **END** | — |
| 11 | **ALL EXHAUSTED:** Return StructuredRefusal with full trace; audit log | — |

**Activity Diagram:**

![CRAG Processing Flow](diagrams/crag-processing-flow.png)
*[Edit in draw.io](diagrams/crag-processing-flow.drawio)*

The Activity Diagram illustrates the complete CRAG corrective loop orchestration: from project context validation (IC-52 gate) through hybrid search execution, retrieval evaluation, query rewrite loop (bounded rounds + token budget), and the fixed-order fallback chain (KB semantic → code search → KB graph query), ending in either successful results with full CRAG trace or a structured refusal with reason and sources tried.

---

## 7. Security Requirements

> **Note:** Technical implementation (JWT config, encryption algorithms, input validation rules) is specified in the TDD §7.

### 7.1 Authentication & Authorization

| Role | Permissions | Features |
|------|-------------|----------|
| Authenticated User (VS Code) | Read KB within project scope | `mem_search` with projectId |
| Agent (BA/QA/DEV via MCP) | Read KB within project scope | `mem_search` with projectId |
| System (internal) | Execute CRAG loop | Evaluator, Rewriter, Fallback Chain |
| Unauthenticated | None | No access (H6 gate + IC-52) |

**Rules:**
- Every search requires valid `projectId` (IC-52 PROJECT_CONTEXT_REQUIRED gate)
- Fail-closed isolation: no cross-project results ever (Constraint K3, inherits Wave 2 SEC-461)
- H6 flag gates entire CRAG path; no unauthenticated exposure (Constraint K5)

### 7.2 Data Sensitivity Classification

| Data Type | Classification | Business Requirement |
|-----------|---------------|---------------------|
| User query (raw) | Confidential | May contain PII/secrets; hashed before logging (B-19) |
| Query hash | Internal | Safe for audit logs |
| Rewritten query variants | Confidential | May contain PII; masked before logging (B-19) |
| Evaluator scores | Internal | Operational metrics |
| Fallback trace | Internal | Operational metrics |
| Structured refusal reason | Internal | May reveal KB coverage gaps |
| ProjectId | Internal | Scope isolation |
| Actor identity | Confidential | Audit trail (B-22) |

### 7.3 Audit Trail

| Event | Logged Fields | Retention | Business Reason |
|-------|--------------|-----------|-----------------|
| crag.evaluator | actor, queryHash, projectId, score, verdict, threshold, mode, resultCount, timestamp | 1 year | Retrieval quality observability (AC-D.1, O4), B-22 |
| crag.rewrite | actor, round, originalQueryHash, rewrittenQueryHash, tokenCost, strategy, projectId, timestamp | 1 year | Rewrite loop boundedness (AC-D.5, O3), B-22 |
| crag.fallback | actor, leg, queryHash, projectId, resultsFound, sourceUsed, error, timestamp | 1 year | Fallback chain observability (AC-D.4, O5), B-22 |
| crag.refusal | actor, queryHash, projectId, reason, sourcesTried, evaluatorScore, threshold, rewriteRounds, fallbackLegsAttempted, timestamp | 1 year | No silent empty results (AC-D.3, O1), B-22 |
| crag.fallback.error | actor, leg, queryHash, projectId, error, timestamp | 1 year | Operational debugging |

**All audit events inherit Wave 1 B-19 masking (no PII/secrets) and B-22 actor attribution.**

---

## 8. Non-Functional Specifications

> **Note:** Technical implementation (caching, connection pooling, monitoring) is specified in the TDD §8–§9.

| Category | Business Requirement | Acceptance Criteria |
|----------|---------------------|---------------------|
| Performance | p95 added latency of evaluator + rewrite + fallback on corrective path | ≤ threshold agreed by SM + QA (same discipline as SA4E-469 AC-C.4); target: ≤ 800ms added p95 |
| Performance | Evaluator heuristic mode latency | ≤ 50ms p95 |
| Performance | LLM grader timeout (hard) | 2s max; fallback to heuristic |
| Performance | Query rewrite heuristic latency | ≤ 30ms per round |
| Performance | Fallback chain latency (per leg) | ≤ 200ms p95 per leg |
| Availability | CRAG path availability when H6 enabled | 99.9% during business hours (inherits HybridSearchService SLA) |
| Scalability | Concurrent CRAG evaluations | Support 100 concurrent searches per project |
| Scalability | Rewrite token budget enforcement | Hard limit 500 tokens/search; configurable |
| Data Retention | CRAG audit logs | 1 year (aligned with Wave 1 audit retention) |
| Data Retention | CRAG trace in search responses | Transient (response only); not persisted |
| Observability | 100% corrective-path searches log evaluator score + verdict | M-470.1 = 100% |
| Observability | 100% fallback invocations log source used | M-470.6 = 100% |
| Observability | Before/after correctness measurable on ≥ 30 Vietnamese paraphrase questions | M-470.2 (shared with SA4E-469 harness) |
| Isolation | Zero cross-tenant results on any CRAG leg | M-470.7 = 0 violations (inherits Wave 2 SEC-461) |

---

## 9. Error Handling (User-Facing)

> **Note:** Technical logging specifications (log levels, destinations, formats) are specified in the TDD §9.

### 9.1 Error Scenarios

| Scenario | Severity | User Message | Expected Behavior |
|----------|----------|--------------|-------------------|
| Project context missing (IC-52) | Critical | "Yêu cầu ngữ cảnh dự án (projectId) để tìm kiếm" | Return IC-52 structured refusal; no CRAG evaluation |
| Hybrid search disabled & legacy unavailable | Critical | "Tìm kiếm không khả dụng lúc này" | Return structured error; no silent failure |
| All CRAG legs exhausted (refusal) | Warning | "Không đủ dữ liệu liên quan. Đã thử: {sourcesTried}. Lý do: {reason}" | Return StructuredRefusal with full trace; audit logged |
| Token budget exceeded mid-rewrite | Warning | "Yêu cầu quá phức tạp, không thể viết lại truy vấn trong ngân sách token" | Stop rewrite loop; proceed to fallback chain; log `tokenBudgetExceeded: true` |
| PII detected in query (B-19) | Info | (Not shown to user; masked in logs) | Query hashed before any logging; masking applied |
| Vector DB unavailable (hybrid leg) | Critical | "Nguồn dữ liệu chính tạm thời không khả dụng, đang thử nguồn dự phòng" | Log error; continue to fallback chain |
| Code index unavailable (fallback leg 2) | Warning | (Internal) | Log error; continue to fallback leg 3 |
| Graph query unavailable (fallback leg 3) | Warning | (Internal) | Log error; proceed to structured refusal |
| LLM grader/rewrite timeout | Info | (Internal; user sees normal flow) | Fallback to heuristic; log `llmTimeout: true` |

### 9.2 Notification Requirements

| Event | Who is Notified | Channel | Timing |
|-------|-----------------|---------|--------|
| CRAG path latency > threshold (p95) | Platform Team / SM | In-app alert / Slack | Immediate |
| Fallback chain exhaustion rate > 5% | QA / SM | In-app alert | Batch (hourly) |
| LLM grader error rate > 10% | Platform Team | In-app alert | Immediate |
| Cross-tenant result detected (should be 0) | Security / SM | Critical alert | Immediate |
| Audit log write failure | Platform Team | In-app alert | Immediate |

---

## 10. Testing Considerations

### 10.1 Test Scenarios (mapped to AC-D.x and reserved Test IDs)

| ID | Scenario | Input | Expected Output | Priority | AC Reference |
|----|----------|-------|-----------------|----------|--------------|
| T-ACD.1.1 | Evaluator heuristic mode scores ≥ threshold | Query with good results | PASS verdict, score logged, results returned | High | AC-D.1 |
| T-ACD.1.2 | Evaluator heuristic mode scores < threshold | Query with weak results | FAIL verdict, score logged, enters rewrite | High | AC-D.1 |
| T-ACD.1.3 | Evaluator LLM mode (enabled) | Query with LLM grader ON | LLM score used; on timeout → heuristic fallback | Medium | AC-D.1, BR-EVAL-03 |
| T-ACD.1.4 | Evaluator logs structured audit event | Any evaluation | `crag.evaluator` event with all fields | High | AC-D.1, BR-EVAL-05 |
| T-ACD.2.1 | Non-Pega paraphrase question returns correct result (before/after) | ≥ 30 Vietnamese paraphrase questions, ground truth | Before: wrong/empty; After: correct result | High | AC-D.2 |
| T-ACD.2.2 | Pega-shaped query still works (no regression) | Pega pattern queries | Results returned; Pega gate removed but graph leg still works | High | AC-D.2, BR-FALLBACK-03 |
| T-ACD.3.1 | Out-of-scope question returns reason + sources tried | Query with no KB coverage | StructuredRefusal with reason, sourcesTried[], trace | High | AC-D.3 |
| T-ACD.3.2 | Zero-hit query (legacy silent case) returns structured refusal | Query that previously returned "No knowledge found" | StructuredRefusal, NOT bare string | High | AC-D.3, BR-CRAG-05 |
| T-ACD.4.1 | Fallback chain order: KB semantic → code_search → kb_graph_query | Query failing evaluator + rewrite | Legs attempted in exact order; first with results wins | High | AC-D.4 |
| T-ACD.4.2 | KB Graph Query leg has NO Pega gate | Non-Pega query reaching fallback leg 3 | `kb_graph_query` attempted; results if any | High | AC-D.4, BR-FALLBACK-03 |
| T-ACD.4.3 | Fallback logs source used | Any fallback leg returning results | `crag.fallback` event with `sourceUsed: true` | High | AC-D.4, BR-FALLBACK-04 |
| T-ACD.5.1 | Rewrite round limit enforced (maxRounds=3) | Query failing evaluator, 4 rounds needed | Stops at round 3; `exhausted: true` | High | AC-D.5 |
| T-ACD.5.2 | Rewrite token budget enforced (500 tokens) | Query generating expensive variants | Stops when budget exceeded; `tokenBudgetExceeded: true` | High | AC-D.5 |
| T-ACD.5.3 | Each rewrite round logged | Any rewrite round | `crag.rewrite` event with round, variant, tokenCost, strategy | High | AC-D.5, BR-REWRITE-07 |
| T-ACD.6.1 | Below threshold → "không đủ dữ liệu" label | Evaluator FAIL + rewrite exhausted + fallback exhausted | StructuredRefusal with reason containing "không đủ dữ liệu" | High | AC-D.6 |
| T-ACD.6.2 | System never guesses (no fake results) | Any refusal path | No fabricated results; only real results or refusal | High | AC-D.6 |
| T-ACD.7.1 | Composite score remains tie-breaker | Multiple results with same RRF score | Final ranking uses CompositeScorer | High | AC-D.7 |
| T-ACD.8.1 | Unit test: evaluator heuristic scoring | Mock fusedResults | Correct score calculation per formula | High | AC-D.8 |
| T-ACD.8.2 | Unit test: rewrite strategies | Mock queries | Variants generated per strategy | High | AC-D.8 |
| T-ACD.8.3 | Unit test: fallback chain order | Mock failing legs | Legs called in fixed order | High | AC-D.8 |
| T-ACD.8.4 | Integration test: full PASS path | Good query | Results + evaluator metadata | High | AC-D.8 |
| T-ACD.8.5 | Integration test: full FAIL → rewrite → PASS | Weak query, rewrite fixes | Results + full CRAG trace | High | AC-D.8 |
| T-ACD.8.6 | Integration test: full FAIL → rewrite exhausted → fallback leg 1 wins | Query, fallback leg 1 returns | Results from KB semantic + trace | High | AC-D.8 |
| T-ACD.8.7 | Integration test: full FAIL → all exhausted → refusal | Query, all legs empty | StructuredRefusal with full trace | High | AC-D.8 |
| T-ACD.8.8 | Integration test: IC-52 gate blocks CRAG | Missing projectId | IC-52 refusal, no CRAG evaluation | High | AC-D.8, Constraint K3 |
| T-ACD.8.9 | Integration test: H6 flag OFF uses legacy path | H6 disabled | Legacy search + CRAG evaluation | Medium | AC-D.8, Constraint K5 |
| T-ACD.8.10 | Integration test: LLM grader timeout → heuristic | LLM mode, slow LLM | Heuristic score used, `llmTimeout: true` logged | Medium | AC-D.8, BR-EVAL-04 |
| T-ACD.9.1 | Automated harness produces M-470.1–M-470.7 | Evaluation run | Metrics JSON emitted automatically | High | AC-D.9 |

### 10.2 Test Data Requirements

- **Evaluation Set:** ≥ 30 Vietnamese paraphrase questions with ground truth (shared with SA4E-469, stored in repo)
- **Negative Set:** Out-of-scope questions for refusal testing
- **Pega Set:** Pega-pattern queries for regression testing (gate removal)
- **Edge Cases:** Empty queries, very long queries, queries with PII (for B-19 masking tests)

### 10.3 Test Environment

- **Primary:** `sa4e_db_uat` (UAT vector/KB data) — only writable environment (Constraint K2)
- **Measurement:** SM confirms measurement path (legacy vs hybrid) before evidence run (Risk R-470.1)

---

## 11. Appendix

### 11.1 Diagrams

| Diagram | File |
|---------|------|
| CRAG System Context | `diagrams/crag-system-context.drawio` |
| CRAG Architecture | `diagrams/crag-architecture.drawio` |
| CRAG Component Diagram | `diagrams/crag-component.drawio` |
| CRAG Sequence Diagram | `diagrams/crag-sequence.drawio` |
| CRAG Deployment Architecture | `diagrams/crag-deployment.drawio` |
| CRAG Data Model (ER) | `diagrams/crag-data-model.drawio` |
| CRAG Data Model (Simple) | `diagrams/crag-data-model-simple.drawio` |
| CRAG Processing Flow (Activity) | `diagrams/crag-processing-flow.drawio` |
| CRAG Use Case (from BRD) | `diagrams/crag-use-case.drawio` |
| CRAG Business Flow (from BRD) | `diagrams/crag-business-flow.drawio` |

### 11.2 Change Log from BRD

| BRD Section | FSD Addition/Clarification |
|-------------|----------------------------|
| §3.1 Planned code locations | Added detailed file ownership matrix (Constraint K8); noted `hybrid-search.ts` stale path (K10) |
| §3.4 Constraints | Expanded each constraint with implementation implications |
| §4 AC-D.1–D.9 | Mapped each AC to detailed functional specs, use cases, business rules, data specs, pseudocode |
| Appendix B Code Anchors | Referenced throughout FSD for implementation alignment |

### 11.3 Open Issues (for SM/SA Resolution)

| ID | Issue | Owner | Target Date |
|----|-------|-------|-------------|
| OI-470.1 | Exact evaluator heuristic formula weights (0.6/0.2/0.2) — validate with SA4E-469 eval set | SA / QA | TDD phase |
| OI-470.2 | Default threshold (0.65) — calibrate on UAT data | SA / QA | TDD phase |
| OI-470.3 | LLM grader model selection & cost budget | SA / Platform | TDD phase |
| OI-470.4 | Vietnamese synonym dictionary source for rewrite Round 1 | SA | TDD phase |
| OI-470.5 | H6 flag default for CRAG — same as hybrid or independent? | SM / SA | TDD phase |
| OI-470.6 | Output contract change (K11) — backward compatibility decision | SM / SA | TDD phase |
| OI-470.7 | File ownership for `dispatchers/graph-fallback.ts` (SA4E-470 vs SA4E-471) | SM | Before implementation |
| OI-470.8 | Integration point re-anchor: `engine/hybrid/` vs stale `search/hybrid-search.ts` (K10) | SA | TDD phase |

### 11.4 Traceability Matrix (BRD AC → FSD Sections)

| AC | BRD Source | FSD Functional Req | FSD Business Rules | FSD Data Specs | FSD Pseudocode | Test ID |
|----|------------|-------------------|-------------------|----------------|----------------|---------|
| AC-D.1 | Evaluator threshold + score log | §3.2, §3.1.2 step 4 | BR-EVAL-01..06 | §3.2.4 | §3.2.5 | T-ACD.1 |
| AC-D.2 | Non-Pega paraphrase correct result | §3.1.2, §3.4 | BR-CRAG-03, BR-FALLBACK-03 | §3.1.4, §3.4.4 | §3.4.5 | T-ACD.2 |
| AC-D.3 | Out-of-scope → reason + sources tried | §3.1.2 step 11, §3.4 | BR-CRAG-05, BR-FALLBACK-06 | §3.1.4, §3.4.4 | §3.4.5 | T-ACD.3 |
| AC-D.4 | Fallback chain order + source log | §3.4, §3.1.2 steps 9-10 | BR-FALLBACK-01..05 | §3.4.4 | §3.4.5 | T-ACD.4 |
| AC-D.5 | Rewrite bounded (rounds + budget) | §3.3, §3.1.2 steps 6-8 | BR-REWRITE-01..07 | §3.3.4 | §3.3.5 | T-ACD.5 |
| AC-D.6 | Below threshold → "không đủ dữ liệu" | §3.1.2 step 11, §3.4 step 8 | BR-CRAG-05, BR-FALLBACK-06 | §3.1.4, §3.4.4 | §3.4.5 | T-ACD.6 |
| AC-D.7 | Composite score stays tie-breaker | §3.1.2, §2.2 | BR-CRAG-06 | §3.1.4, §4.2 | — | T-ACD.7 |
| AC-D.8 | Unit + integration test per branch | §10.1 | — | — | — | T-ACD.8 |
| AC-D.9 | Automatic measurements | §10.1 T-ACD.9.1 | — | — | — | T-ACD.9 |

---

*End of FSD — SA4E-470 v1.0 (Draft). Prepared by BA Agent + TA Agent for SM review and SA design.*

## Addendum 2026-12-24 — hành vi chức năng as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Cấu hình người dùng thấy: kbRag.cragEnabled (mặc định TẮT), cragThreshold 0.35, cragMaxRounds 2, cragTokenBudget 1200.
- Màn hình: trang admin backend → Configuration → nút **kbRag** / **kbRagStatus** (chỉ với các ticket có khóa kbRag).
- Hướng dẫn người dùng (ảnh thật từ bản build): `UG.md`.

![screenshot-config-kbrag-crag.png](diagrams/screenshot-config-kbrag-crag.png)

