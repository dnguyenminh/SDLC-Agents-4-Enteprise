# Functional Specification Document (FSD)
## SDLC-Agents-4-Enterprise — SA4E-472: [P2] Self-RAG Gate — Retrieval Grader Node ("Do I need to retrieve at all?") Before the Tool Loop

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-472 |
| Title | [P2] Self-RAG Gate: Retrieval Grader Node (cần retrieve không?) trước tool loop |
| Author | BA Agent |
| Technical Enrichment | TA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — awaiting SM review |
| Related BRD | `documents/SA4E-472/BRD.md` |
| Epic | SA4E-459 — KB RAG Pipeline (STORY 10, Wave 5) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent | Initiate document — from Jira `SA4E-472` + epic `SA4E-459` BRD (STORY 10) + `IMPLEMENTATION_PLAN.md` §3.5.8 + code verification |
| 1.1 | 2026-12-22 | TA Agent | Technical enrichment: API contracts, data model, integration specs, pseudocode, NFR quantification, error handling matrix |

---

## 1. Introduction

### 1.1 Purpose

This Functional Specification Document (FSD) defines the technical requirements for the **Self-RAG Gate** — a retrieval grader node that sits **before the tool loop** in the LangGraph chat subgraph. The gate evaluates whether a user query requires knowledge base (KB) retrieval and, if retrieval occurs, scores every returned context segment for relevance using the existing faithfulness/token-coverage mechanism. The gate produces one of three decisions: `RETRIEVE`, `SKIP_RETRIEVE`, or `RETRIEVE_THEN_RETRY` (with bounded re-retrieval and query rewrite).

This FSD translates the Business Requirements Document (BRD) acceptance criteria into developer-ready specifications covering API contracts, data models, integration points, processing logic, and non-functional requirements.

### 1.2 Scope

**In Scope (per BRD §3.1):**
- A retrieval grader node at the retrieval layer, named and located per the existing design (`rag-grader-nodes.ts` per F7 TDD:106)
- A gate before the tool loop deciding `RETRIEVE` / `SKIP_RETRIEVE` / `RETRIEVE_THEN_RETRY` from a computed score
- Per-context-segment relevance scoring reusing the faithfulness/token-coverage mechanism
- Bounded re-retrieval with query rewrite on a low score (round limit + token budget)
- Decision logging (skip / retrieve / retry) for audit + false-block-rate metric
- Documentation sync: update `Langgraph-Module-Reference.md` to match the code
- Unit + integration tests for every decision branch; real-run evidence

**Out of Scope (per BRD §3.2):**
- Replacing the answer-level verification mechanism (`verification-loop.ts`, `hallucination-grader.ts`, `faithfulness.ts`)
- Server-side HyDE / multi-query re-ranking (owned by `SA4E-470`)
- Chat UX changes (engine-side node only)
- Hybrid retrieval / RRF fusion itself (owned by `SA4E-461`)
- Query-rewrite algorithm implementation (coordinated with `SA4E-470`)
- Agentic RAG loop changes (19 MCP tools, loop-guard internals)

### 1.3 Definitions & Acronyms

| Term | Definition |
|------|------------|
| Self-RAG | A RAG variant where the model reflects on whether to retrieve and whether retrieved content is useful (Asai et al., 2023) |
| Retrieval Grader Node | The node that scores retrieval necessity + per-segment relevance before context assembly |
| RETRIEVE / SKIP_RETRIEVE / RETRIEVE_THEN_RETRY | The three gate decisions |
| False-block | A gate decision that skips a retrieval the agent actually needed |
| Fail-open | On grader failure, fall back to the previous behaviour (retrieve) instead of blocking |
| CRAG | Corrective RAG — detects weak retrieval and corrects it (query rewrite / fallback); owned by SA4E-470 |
| Source Label | The per-segment provenance label (file + page/heading + chunk id) from SA4E-461 |
| RRF | Reciprocal Rank Fusion (k=60, weights .5/.3/.2) — used in hybrid retrieval |
| Token Budget | The maximum tokens allocated for context assembly, managed by `TokenBudgetManager` |
| Loop Guard | Existing protection against infinite tool loops (AntiLoopGuards, CircuitBreaker) |

### 1.4 References

| Document | Location |
|----------|----------|
| BRD | `documents/SA4E-472/BRD.md` |
| Epic BRD | `documents/SA4E-459/BRD.md` (STORY 10, §8.1 AC-F row) |
| Implementation Plan §3.5.8 | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` |
| F7 TDD (node design) | `documents/F7-langgraph-pipeline/TDD.md:106-107` |
| Langgraph Module Reference | `documents/SA4E-125/Langgraph-Module-Reference.md:225` |
| Answer-level verification | `extension/src/pi-agent/verification-loop.ts`, `hallucination-grader.ts`, `faithfulness.ts` |
| Context Retriever | `extension/src/pi-agent/context-retriever.ts` |
| Session Orchestrator | `extension/src/pi-agent/session-orchestrator.ts` |
| Workstream status | `documents/KB-RAG-PIPELINE/STATUS.json` |

---

## 2. System Overview

### 2.1 System Context Diagram

```xml
<mxfile host="app.diagrams.net" modified="2026-12-22" agent="TA Agent" version="1.0">
  <diagram name="System Context" id="ctx-1">
    <mxGraphModel dx="1162" dy="692" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <!-- User Actor -->
        <mxCell id="actor-user" value="User (Developer)" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=12;" vertex="1" parent="1">
          <mxGeometry x="50" y="200" width="120" height="60" as="geometry" />
        </mxCell>
        <!-- VS Code Extension -->
        <mxCell id="vscode-ext" value="VS Code Extension&#10;(Chat Webview + Pi Agent)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;fontSize=12;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="250" y="100" width="300" height="200" as="geometry" />
        </mxCell>
        <!-- Chat Engine Adapter -->
        <mxCell id="chat-engine" value="ChatEngineAdapter&#10;+ Session Orchestrator" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;fontSize=11;rounded=1;" vertex="1" parent="vscode-ext">
          <mxGeometry x="20" y="20" width="260" height="70" as="geometry" />
        </mxCell>
        <!-- Retrieval Grader Node (NEW) -->
        <mxCell id="rag-grader" value="🆕 Retrieval Grader Node&#10;rag-grader-nodes.ts&#10;(Gate before Tool Loop)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;rounded=1;strokeWidth=2;" vertex="1" parent="vscode-ext">
          <mxGeometry x="20" y="110" width="260" height="70" as="geometry" />
        </mxCell>
        <!-- Tool Loop (Existing) -->
        <mxCell id="tool-loop" value="Tool Loop&#10;(execute_tools → agent_step)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;fontSize=11;rounded=1;" vertex="1" parent="vscode-ext">
          <mxGeometry x="20" y="190" width="260" height="70" as="geometry" />
        </mxCell>
        <!-- Context Retriever -->
        <mxCell id="ctx-retriever" value="ContextRetriever&#10;(Hybrid Search + RRF)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#F3E5F5;strokeColor=#6A1B9A;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="600" y="150" width="220" height="100" as="geometry" />
        </mxCell>
        <!-- KB Memory Module (Backend) -->
        <mxCell id="kb-memory" value="KB Memory Module&#10;(backend/src/modules/memory)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=12;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="880" y="100" width="250" height="200" as="geometry" />
        </mxCell>
        <!-- Vector Search -->
        <mxCell id="vector-search" value="Vector Search&#10;(ONNX MiniLM 384-dim)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=11;rounded=1;" vertex="1" parent="kb-memory">
          <mxGeometry x="20" y="20" width="210" height="50" as="geometry" />
        </mxCell>
        <!-- BM25 Search -->
        <mxCell id="bm25-search" value="BM25 Search&#10;(FTS5 / tsvector)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=11;rounded=1;" vertex="1" parent="kb-memory">
          <mxGeometry x="20" y="80" width="210" height="50" as="geometry" />
        </mxCell>
        <!-- Graph Expansion -->
        <mxCell id="graph-exp" value="Graph Expansion&#10;(knowledge_graph_edges)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=11;rounded=1;" vertex="1" parent="kb-memory">
          <mxGeometry x="20" y="140" width="210" height="50" as="geometry" />
        </mxCell>
        <!-- Answer Verification (Existing) -->
        <mxCell id="ans-verify" value="Answer Verification&#10;VerificationLoop + HallucinationGrader" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="600" y="300" width="250" height="100" as="geometry" />
        </mxCell>
        <!-- Faithfulness Scorer (Reused) -->
        <mxCell id="faithfulness" value="Faithfulness Scorer&#10;(Token Coverage ≥ 0.6)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;fontSize=11;rounded=1;" vertex="1" parent="ans-verify">
          <mxGeometry x="20" y="20" width="210" height="60" as="geometry" />
        </mxCell>
        <!-- CRAG Query Rewrite (SA4E-470) -->
        <mxCell id="crag-rewrite" value="Query Rewrite&#10;(SA4E-470 CRAG)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F57F17;fontSize=11;rounded=1;dashed=1;" vertex="1" parent="1">
          <mxGeometry x="300" y="400" width="200" height="70" as="geometry" />
        </mxCell>
        <!-- Loop Guards (Existing) -->
        <mxCell id="loop-guards" value="Loop Guards&#10;AntiLoopGuards + CircuitBreaker + Token Budget" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E0E0E0;strokeColor=#424242;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="600" y="450" width="250" height="80" as="geometry" />
        </mxCell>
        
        <!-- Edges -->
        <mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;" value="Query" edge="1" parent="1" source="actor-user" target="chat-engine">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e2" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#E65100;strokeWidth=2;endArrow=block;" value="Gate Decision" edge="1" parent="1" source="chat-engine" target="rag-grader">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e3" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;" value="RETRIEVE / RETRY" edge="1" parent="1" source="rag-grader" target="tool-loop">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e4" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;" value="Retrieve Call" edge="1" parent="1" source="tool-loop" target="ctx-retriever">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e5" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#6A1B9A;strokeWidth=2;endArrow=block;" value="Hybrid Search" edge="1" parent="1" source="ctx-retriever" target="kb-memory">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e6" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;" value="Context + Source Labels" edge="1" parent="1" source="ctx-retriever" target="tool-loop">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e7" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#E65100;strokeWidth=2;endArrow=block;" value="Segment Scores" edge="1" parent="1" source="rag-grader" target="faithfulness">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e8" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#F57F17;strokeWidth=2;endArrow=block;dashed=1;" value="Rewrite Query" edge="1" parent="1" source="rag-grader" target="crag-rewrite">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e9" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#283593;strokeWidth=2;endArrow=block;" value="Answer + Sources" edge="1" parent="1" source="tool-loop" target="ans-verify">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e10" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#424242;strokeWidth=1;dashed=1;endArrow=open;" value="Protection (Last Line)" edge="1" parent="1" source="tool-loop" target="loop-guards">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e11" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#E65100;strokeWidth=2;endArrow=block;" value="SKIP_RETRIEVE" edge="1" parent="1" source="rag-grader" target="ans-verify">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### 2.2 System Architecture

The Self-RAG Gate integrates into the existing **LangGraph chat subgraph** (F7 TDD §5, subgraph `chat`) as a new node positioned **before the tool loop**. The architecture follows the multi-graph router pattern with lazy subgraph loading.

**Component Flow:**
1. **User Query** → `ChatEngineAdapter` → `SessionOrchestrator` creates session
2. **Retrieval Grader Node** (`rag-grader-nodes.ts`) evaluates the query:
   - Computes a **retrieval necessity score** (does this query need KB?)
   - Emits decision: `RETRIEVE` | `SKIP_RETRIEVE` | `RETRIEVE_THEN_RETRY`
3. **If RETRIEVE/RETRY**: Tool loop calls `ContextRetriever.retrieve()` → Hybrid Search (BM25 + Vector + Graph → RRF)
4. **Per-Segment Scoring**: Grader scores each returned segment using faithfulness/token-coverage mechanism
5. **Context Assembly**: Only relevant segments (score ≥ threshold) enter final context with source labels
6. **Answer Generation** → **Answer Verification** (existing `VerificationLoop` + `HallucinationGrader`) — **unchanged**
7. **Loop Guards** (AntiLoopGuards, CircuitBreaker, Token Budget) remain the last line of defense — **unchanged**

**Key Integration Points:**
- `extension/src/pi-agent/context-retriever.ts` — provides retrieved segments with source labels (from SA4E-461)
- `extension/src/pi-agent/faithfulness.ts` — provides `computeFaithfulness()` for per-segment scoring
- `extension/src/pi-agent/verification-loop.ts` — answer-level verification (post-generation, unchanged)
- SA4E-470 CRAG query rewrite function — shared for `RETRIEVE_THEN_RETRY` branch

---

## 3. Functional Requirements

### 3.1 Feature: Retrieval Grader Node (Self-RAG Gate)

**Source:** BRD §2.2 User Story, Epic BRD STORY 10, AC-F.1 through AC-F.8

#### 3.1.1 Description

The Retrieval Grader Node is a **LangGraph node** inserted into the chat subgraph before the tool loop. It acts as a reflection gate that:

1. **Evaluates retrieval necessity** for the incoming query using a computed score (not prompt-only)
2. **Decides** one of three actions:
   - `SKIP_RETRIEVE` — Query does not need KB (pure code task, greeting, local-file question)
   - `RETRIEVE` — Query needs KB; proceed to retrieval tool
   - `RETRIEVE_THEN_RETRY` — First retrieval scored low; rewrite query and re-retrieve (bounded)
3. **Scores every retrieved segment** for relevance to the question using the existing faithfulness/token-coverage mechanism
4. **Filters irrelevant segments** from the final context assembly
5. **Logs every decision** with score, reason, and metadata for audit + false-block-rate metric
6. **Fails open** on grader error → fall back to `RETRIEVE` + log

#### 3.1.2 Use Case

**Use Case ID:** UC-472-01  
**Actor:** Pi Agent (Chat Subgraph)  
**Preconditions:** 
- User query received by `ChatEngineAdapter`
- Session created via `SessionOrchestrator`
- KB hybrid retrieval (SA4E-461) is operational with source-labelled context
- Faithfulness scorer (`computeFaithfulness`) is available

**Postconditions:**
- Gate decision recorded in state + audit log
- Relevant context segments (if any) passed to tool loop
- False-block-rate metric updated

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | User | | Submits query via chat webview |
| 2 | | ChatEngineAdapter | Receives query, creates session via SessionOrchestrator |
| 3 | | Retrieval Grader Node | Invoked as first node in chat subgraph before tool loop |
| 4 | | Retrieval Grader Node | Computes retrieval necessity score for the query |
| 5 | | Retrieval Grader Node | **Decision: SKIP_RETRIEVE** → Log decision, bypass tool loop, proceed to answer generation |
| 5a | | Retrieval Grader Node | **Decision: RETRIEVE** → Call ContextRetriever.retrieve(), score each segment, filter, log, proceed |
| 5b | | Retrieval Grader Node | **Decision: RETRIEVE_THEN_RETRY** → Call CRAG query rewrite, re-retrieve (bounded rounds), score, filter, log |
| 6 | | Tool Loop | Executes with filtered context (or no context if SKIP_RETRIEVE) |
| 7 | | Answer Generation | Produces answer using assembled context |
| 8 | | VerificationLoop | Runs answer-level faithfulness check (existing, unchanged) |
| 9 | | Audit Logger | Records decision, score, segments, retry count, timestamp |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Grader timeout / error | Fail-open: log error, default to `RETRIEVE`, proceed to tool loop (BR-472-10) |
| AF-2 | Retrieval returns 0 segments | Log empty result, follow CRAG fallback policy (SA4E-470), no silent "No knowledge found" |
| AF-3 | Query rewrite function unavailable | Skip rewrite, retry with original query within budget, or stop per policy — logged |
| AF-4 | Round limit / budget exhausted | Stop retrying, log stop reason, proceed with best context obtained (AC-F.4) |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Invalid decision enum value | Treat as grader failure → fail-open (RETRIEVE) + log |
| EF-2 | Segment score outside [0,1] | Clamp to [0,1], log anomaly, exclude if below threshold |
| EF-3 | Token budget exceeded during retry | Stop retry, log budget exhaustion, proceed with current context |

#### 3.1.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-472-01 | The grader node MUST use the name and location already defined in the existing design (`rag-grader-nodes.ts` per F7 TDD:106); no parallel concept / duplicate node may be created | Ticket scope #1, AC-F.1 |
| BR-472-02 | The gate decision (RETRIEVE / SKIP_RETRIEVE / RETRIEVE_THEN_RETRY) MUST be derived from a computed score, not from the prompt alone | Ticket scope #2, AC-F.2 |
| BR-472-03 | Per-segment relevance scoring MUST reuse the existing faithfulness / token-coverage mechanism — no new scoring algorithm | Ticket scope #3, AC-F.3 |
| BR-472-04 | Re-retrieval on a low score MUST be bounded by a round limit AND a token budget; exceeding either stops the retry with a log | Ticket scope #4, AC-F.4 |
| BR-472-05 | Every decision (skip / retrieve / retry) MUST be logged for audit; logs MUST NOT contain sensitive content | Ticket scope #5, AC-F.6 |
| BR-472-06 | The false-block rate MUST be measured as a metric (gate decisions that skipped a needed retrieval) | Ticket scope #5, AC-F.6 |
| BR-472-07 | loop-guard, AntiLoopGuards, CircuitBreaker and the token budget MUST remain intact — the gate may not weaken the last line of defence | Ticket scope #7, AC-F.5 |
| BR-472-08 | The answer-level verification mechanism MUST NOT be replaced (kept as-is) | Ticket out-of-scope |
| BR-472-09 | After implementation, `Langgraph-Module-Reference.md` MUST be updated so the description matches the code | Ticket scope #6, AC-F.7 |
| BR-472-10 | The gate MUST fail open: a grader error falls back to the previous behaviour (retrieve) and is logged | Epic BRD STORY 10 (error handling) |

#### 3.1.4 Data Specifications

**Input Data (to Retrieval Grader Node):**

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| query | string | Yes | Non-empty, ≤ MAX_QUERY_CHARS (from query-router.ts) | User's original query |
| sessionId | string | Yes | Valid UUID | Session identifier for audit trail |
| modelTier | enum (small/medium/large/unknown) | No | Must be valid tier | From model-router.ts, affects strategy |
| retrievalConfig | RetrievalGateConfig | Yes | See config schema below | Thresholds, limits, budgets |

**RetrievalGateConfig (Configuration Object):**

| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| retrieveThreshold | number | Yes | 0.5 | Score ≥ this → RETRIEVE; < this → SKIP_RETRIEVE |
| segmentRelevanceThreshold | number | Yes | 0.6 | Per-segment faithfulness threshold (reuses GROUNDING_MIN_TOKEN_COVERAGE) |
| maxRetryRounds | number | Yes | 2 | Maximum re-retrieval rounds for RETRIEVE_THEN_RETRY |
| retryTokenBudget | number | Yes | 2000 | Token budget for re-retrieval attempts |
| graderTimeoutMs | number | Yes | 2000 | Timeout for grader computation |
| enableFalseBlockMetric | boolean | Yes | true | Whether to track false-block rate |

**Output Data (from Retrieval Grader Node):**

| Field | Type | Description |
|-------|------|-------------|
| decision | enum (RETRIEVE \| SKIP_RETRIEVE \| RETRIEVE_THEN_RETRY) | Gate decision |
| query | string | The (possibly rewritten) query that was evaluated |
| gateScore | number | The computed retrieval necessity score (0-1) |
| segmentScores | SegmentScore[] | Per-segment relevance scores (if retrieval occurred) |
| retryCount | number | Number of re-retrieval rounds executed (≤ maxRetryRounds) |
| source | string | Which retrieval source produced the context |
| decisionReason | string | Human-readable reason for audit |
| timestamp | ISO 8601 datetime | When the decision was made |

**SegmentScore:**

| Field | Type | Description |
|-------|------|-------------|
| segmentId | string | Unique identifier for the context segment |
| sourceLabel | string | Source label (file + page/heading + chunk id) from SA4E-461 |
| relevanceScore | number | Faithfulness/token-coverage score (0-1) |
| included | boolean | Whether segment passed threshold and was included in context |

#### 3.1.5 UI Specifications

None — this is an engine-side node; the chat UX is unchanged (explicitly out of scope per BRD §3.2, AC-F.8).

#### 3.1.6 API Contract (Functional View)

> **Note:** This section defines the functional API contract for the Retrieval Grader Node as a LangGraph node. Technical details (LangGraph state schema, node registration, streaming) are specified in the TDD.

**Node Interface:** `RetrievalGraderNode`  
**Purpose:** Evaluate retrieval necessity and score retrieved segments before tool loop

**Input State (LangGraph PipelineState):**

| Parameter | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| query | string | Yes | BR-472-02 | User query to evaluate |
| sessionId | string | Yes | BR-472-05 | Session for audit logging |
| modelTier | string | No | — | Model tier for strategy routing |
| retrievalConfig | object | Yes | BR-472-04 | Thresholds, limits, budgets |

**Output State (Partial PipelineState Update):**

| Field | Type | Description |
|-------|------|-------------|
| retrievalDecision | enum | One of: RETRIEVE, SKIP_RETRIEVE, RETRIEVE_THEN_RETRY |
| retrievalGateScore | number | Computed necessity score (0-1) |
| retrievedSegments | ContextSegment[] | Filtered relevant segments (if RETRIEVE/RETRY) |
| segmentScores | SegmentScore[] | Per-segment scores for audit |
| retrievalRetryCount | number | Number of retry rounds executed |
| retrievalDecisionLog | RetrievalDecisionRecord | Complete decision record for audit |

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| Grader timeout | (Silent — fail-open to retrieve) | Grader computation exceeds `graderTimeoutMs` |
| Invalid decision | (Silent — fail-open to retrieve) | Decision not in {RETRIEVE, SKIP_RETRIEVE, RETRIEVE_THEN_RETRY} |
| Budget exhausted | (Proceed with best context) | Retry rounds or token budget exceeded per BR-472-04 |
| Rewrite unavailable | (Retry with original query) | CRAG query rewrite function not available |

---

### 3.2 Feature: Per-Segment Relevance Scoring

**Source:** BRD §2.2 Step 4, AC-F.3, BR-472-03

#### 3.2.1 Description

After retrieval (whether initial or retry), every returned context segment is scored for relevance to the original query. This reuses the existing `computeFaithfulness()` mechanism from `faithfulness.ts` which implements a deterministic token-coverage rubric (grounded when ≥60% of significant tokens appear in source excerpts).

#### 3.2.2 Processing Logic

**Pseudocode (TypeScript):**

```typescript
// Reuses existing: extension/src/pi-agent/faithfulness.ts
// computeFaithfulness(answer: string, sources: SourceCitation[]): GradeResult

interface ContextSegment {
  id: string;
  content: string;
  sourceLabel: SourceLabel;  // From SA4E-461: file + page/heading + chunkId
}

interface SegmentScore {
  segmentId: string;
  sourceLabel: string;
  relevanceScore: number;  // 0-1
  included: boolean;
}

function scoreSegments(
  query: string,
  segments: ContextSegment[],
  threshold: number = 0.6  // GROUNDING_MIN_TOKEN_COVERAGE
): SegmentScore[] {
  // Treat each segment as a "source" for faithfulness scoring
  // The "answer" is the query itself — we check if query tokens are covered by segment
  const scores: SegmentScore[] = [];
  
  for (const segment of segments) {
    // Create a pseudo-source citation from the segment
    const pseudoSource: SourceCitation = {
      path: segment.sourceLabel.filePath,
      excerpt: segment.content,
    };
    
    // Reuse existing faithfulness mechanism: how well does the segment cover the query?
    const { score } = computeFaithfulness(query, [pseudoSource]);
    
    const included = score >= threshold;
    scores.push({
      segmentId: segment.id,
      sourceLabel: formatSourceLabel(segment.sourceLabel),
      relevanceScore: score,
      included,
    });
  }
  
  return scores;
}

function filterRelevantSegments(
  segments: ContextSegment[],
  scores: SegmentScore[]
): ContextSegment[] {
  const includedIds = new Set(
    scores.filter(s => s.included).map(s => s.segmentId)
  );
  return segments.filter(s => includedIds.has(s.id));
}
```

**Validation Rules:**
- Segment scores MUST be in [0, 1] (clamped by `computeFaithfulness` sanitization)
- A segment below `segmentRelevanceThreshold` is excluded from final context
- Source labels MUST be preserved from SA4E-461 output for citation traceability

---

### 3.3 Feature: Bounded Re-Retrieval with Query Rewrite

**Source:** BRD §2.2 Step 5, AC-F.4, BR-472-04

#### 3.3.1 Description

When the gate decision is `RETRIEVE_THEN_RETRY` (initial retrieval scored low), the system:
1. Calls the CRAG query rewrite function (shared with SA4E-470)
2. Re-retrieves with the rewritten query
3. Re-scores segments
4. Repeats up to `maxRetryRounds` or until `retryTokenBudget` exhausted
5. Stops with log if limits exceeded

#### 3.3.2 Processing Logic

**Pseudocode (TypeScript):**

```typescript
interface RetryResult {
  segments: ContextSegment[];
  scores: SegmentScore[];
  retryCount: number;
  stopReason: 'success' | 'max_rounds' | 'budget_exhausted' | 'rewrite_failed';
}

async function retrieveWithRetry(
  originalQuery: string,
  rewriteFn: (query: string) => Promise<string>,  // From SA4E-470
  retriever: ContextRetriever,
  config: RetrievalGateConfig
): Promise<RetryResult> {
  let currentQuery = originalQuery;
  let bestSegments: ContextSegment[] = [];
  let bestScores: SegmentScore[] = [];
  let retryCount = 0;
  let tokensUsed = 0;
  
  while (retryCount <= config.maxRetryRounds) {
    // Retrieve with current query
    const result = await retriever.retrieve(currentQuery, config.maxTopK);
    const segments = resultToSegments(result);  // Convert to ContextSegment[]
    
    // Score segments
    const scores = scoreSegments(originalQuery, segments, config.segmentRelevanceThreshold);
    const relevantSegments = filterRelevantSegments(segments, scores);
    
    // Track best result so far
    const avgScore = scores.reduce((sum, s) => sum + s.relevanceScore, 0) / scores.length;
    if (avgScore > bestAvgScore) {
      bestSegments = relevantSegments;
      bestScores = scores;
      bestAvgScore = avgScore;
    }
    
    // Check if we should continue retrying
    const hasRelevantContent = relevantSegments.length > 0;
    const tokensThisRound = estimateTokens(segments);
    tokensUsed += tokensThisRound;
    
    if (hasRelevantContent && avgScore >= config.retrieveThreshold) {
      return { segments: bestSegments, scores: bestScores, retryCount, stopReason: 'success' };
    }
    
    // Check limits
    if (retryCount >= config.maxRetryRounds) {
      return { segments: bestSegments, scores: bestScores, retryCount, stopReason: 'max_rounds' };
    }
    if (tokensUsed >= config.retryTokenBudget) {
      return { segments: bestSegments, scores: bestScores, retryCount, stopReason: 'budget_exhausted' };
    }
    
    // Rewrite query for next round
    try {
      currentQuery = await rewriteFn(currentQuery);
    } catch (err) {
      logger.warn('Query rewrite failed, stopping retry', { error: err.message });
      return { segments: bestSegments, scores: bestScores, retryCount, stopReason: 'rewrite_failed' };
    }
    
    retryCount++;
  }
  
  return { segments: bestSegments, scores: bestScores, retryCount, stopReason: 'max_rounds' };
}
```

**Validation Rules:**
- `retryCount` MUST NOT exceed `maxRetryRounds` (BR-472-04)
- Total tokens consumed by retries MUST NOT exceed `retryTokenBudget` (C3)
- If rewrite function throws, stop retry and log (AF-3)

---

### 3.4 Feature: Decision Logging & False-Block Metric

**Source:** BRD §2.2 Step 7, AC-F.6, BR-472-05, BR-472-06

#### 3.4.1 Description

Every gate decision is logged for auditability. The log entry contains the decision, scores, and metadata but **never sensitive content** (queries are logged as-is but secrets/PII are masked per SA4E-463). A `falseBlockRate` metric is exposed for monitoring.

#### 3.4.2 Decision Record Schema

```typescript
interface RetrievalDecisionRecord {
  decision: 'RETRIEVE' | 'SKIP_RETRIEVE' | 'RETRIEVE_THEN_RETRY';
  query: string;                    // Original query (masked if needed per SA4E-463)
  rewrittenQuery?: string;          // If RETRIEVE_THEN_RETRY
  gateScore: number;                // Retrieval necessity score
  segmentScores: SegmentScore[];    // Per-segment scores
  retryCount: number;               // Rounds executed
  source: string;                   // Retrieval source used
  decisionReason: string;           // Human-readable reason
  timestamp: string;                // ISO 8601
  sessionId: string;                // For correlation
  modelTier?: string;               // Model tier at decision time
}
```

#### 3.4.3 False-Block Rate Metric

**Definition:** `falseBlockRate = falseSkips / totalSkipDecisions`

Where `falseSkips` = number of `SKIP_RETRIEVE` decisions where post-hoc analysis (or user feedback) indicates KB was actually needed.

**Implementation:** 
- Counter incremented on each `SKIP_RETRIEVE` decision
- Separate counter for confirmed false blocks (via feedback or evaluation set)
- Exposed via existing metrics endpoint / telemetry

**Pseudocode:**

```typescript
class RetrievalGateMetrics {
  private skipCount = 0;
  private falseBlockCount = 0;
  
  recordDecision(decision: RetrievalDecisionRecord): void {
    if (decision.decision === 'SKIP_RETRIEVE') {
      this.skipCount++;
    }
  }
  
  recordFalseBlock(): void {
    this.falseBlockCount++;
  }
  
  getFalseBlockRate(): number {
    return this.skipCount > 0 ? this.falseBlockCount / this.skipCount : 0;
  }
  
  // Exported for Prometheus / telemetry
  getMetrics(): object {
    return {
      retrieval_gate_skip_total: this.skipCount,
      retrieval_gate_false_block_total: this.falseBlockCount,
      retrieval_gate_false_block_rate: this.getFalseBlockRate(),
    };
  }
}
```

---

## 4. Data Model

> **Note:** This section defines the logical data model. Physical implementation (TypeScript interfaces, LangGraph state annotations, persistence) is specified in the TDD §4.

### 4.1 Entity Relationship Diagram

```xml
<mxfile host="app.diagrams.net" modified="2026-12-22" agent="TA Agent" version="1.0">
  <diagram name="Data Model" id="dm-1">
    <mxGraphModel dx="1162" dy="692" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <!-- RetrievalDecisionRecord -->
        <mxCell id="decision-record" value="RetrievalDecisionRecord" style="shape=table;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="50" y="50" width="350" height="280" as="geometry" />
        </mxCell>
        <mxCell id="dr-fields" value="decision: enum&#10;query: string&#10;rewrittenQuery?: string&#10;gateScore: number&#10;segmentScores: SegmentScore[]&#10;retryCount: number&#10;source: string&#10;decisionReason: string&#10;timestamp: datetime&#10;sessionId: string&#10;modelTier?: string" style="shape=table;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F57F17;fontSize=10;" vertex="1" parent="decision-record">
          <mxGeometry x="0" y="25" width="350" height="255" as="geometry" />
        </mxCell>
        
        <!-- SegmentScore -->
        <mxCell id="segment-score" value="SegmentScore" style="shape=table;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="450" y="50" width="300" height="160" as="geometry" />
        </mxCell>
        <mxCell id="ss-fields" value="segmentId: string&#10;sourceLabel: string&#10;relevanceScore: number&#10;included: boolean" style="shape=table;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;fontSize=10;" vertex="1" parent="segment-score">
          <mxGeometry x="0" y="25" width="300" height="135" as="geometry" />
        </mxCell>
        
        <!-- SourceLabel (from SA4E-461) -->
        <mxCell id="source-label" value="SourceLabel&#10;(from SA4E-461)" style="shape=table;whiteSpace=wrap;html=1;fillColor=#F3E5F5;strokeColor=#6A1B9A;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="800" y="50" width="250" height="180" as="geometry" />
        </mxCell>
        <mxCell id="sl-fields" value="filePath: string&#10;page?: number&#10;headingPath?: string&#10;chunkId: string&#10;contentHash: string" style="shape=table;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=10;" vertex="1" parent="source-label">
          <mxGeometry x="0" y="25" width="250" height="155" as="geometry" />
        </mxCell>
        
        <!-- RetrievalGateConfig -->
        <mxCell id="gate-config" value="RetrievalGateConfig" style="shape=table;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="50" y="380" width="350" height="220" as="geometry" />
        </mxCell>
        <mxCell id="gc-fields" value="retrieveThreshold: number&#10;segmentRelevanceThreshold: number&#10;maxRetryRounds: number&#10;retryTokenBudget: number&#10;graderTimeoutMs: number&#10;enableFalseBlockMetric: boolean" style="shape=table;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=10;" vertex="1" parent="gate-config">
          <mxGeometry x="0" y="25" width="350" height="195" as="geometry" />
        </mxCell>
        
        <!-- ContextSegment (from ContextRetriever) -->
        <mxCell id="ctx-segment" value="ContextSegment&#10;(from ContextRetriever)" style="shape=table;whiteSpace=wrap;html=1;fillColor=#F3E5F5;strokeColor=#6A1B9A;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="450" y="380" width="300" height="160" as="geometry" />
        </mxCell>
        <mxCell id="cs-fields" value="id: string&#10;content: string&#10;sourceLabel: SourceLabel&#10;tokenCount: number&#10;tier: enum" style="shape=table;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=10;" vertex="1" parent="ctx-segment">
          <mxGeometry x="0" y="25" width="300" height="135" as="geometry" />
        </mxCell>
        
        <!-- Relationships -->
        <mxCell id="rel1" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#E65100;endArrow=block;dashed=1;" value="contains" edge="1" parent="1" source="decision-record" target="segment-score">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="rel2" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#6A1B9A;endArrow=block;dashed=1;" value="references" edge="1" parent="1" source="segment-score" target="source-label">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="rel3" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#6A1B9A;endArrow=block;dashed=1;" value="references" edge="1" parent="1" source="ctx-segment" target="source-label">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="rel4" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#2E7D32;endArrow=block;" value="configures" edge="1" parent="1" source="gate-config" target="decision-record">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### 4.2 Logical Entities

#### Entity: RetrievalDecisionRecord

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| decision | enum (RETRIEVE \| SKIP_RETRIEVE \| RETRIEVE_THEN_RETRY) | Yes | BR-472-02, BR-472-10 | Gate decision; unknown values treated as failure → fail-open |
| query | string | Yes | BR-472-05 | Original user query (masked per SA4E-463 if needed) |
| rewrittenQuery | string | No | — | Query after rewrite (only for RETRIEVE_THEN_RETRY) |
| gateScore | number | Yes | BR-472-02 | Retrieval necessity score (0-1), derived from computed score |
| segmentScores | SegmentScore[] | Yes | BR-472-03, BR-472-05 | Per-segment relevance scores for audit |
| retryCount | number | Yes | BR-472-04 | Number of re-retrieval rounds (≤ maxRetryRounds) |
| source | string | Yes | BR-472-05 | Retrieval source identifier (e.g., 'hybrid-rrf', 'vector-only') |
| decisionReason | string | Yes | BR-472-05 | Human-readable explanation for audit |
| timestamp | datetime (ISO 8601) | Yes | BR-472-05 | Decision timestamp |
| sessionId | string | Yes | BR-472-05 | Session correlation ID |
| modelTier | string | No | — | Model tier at decision time (small/medium/large/unknown) |

#### Entity: SegmentScore

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| segmentId | string | Yes | — | Unique segment identifier |
| sourceLabel | string | Yes | SA4E-461 AC2.5 | Formatted source label (file + page/heading + chunkId) |
| relevanceScore | number | Yes | BR-472-03 | Faithfulness/token-coverage score (0-1) |
| included | boolean | Yes | AC-F.3 | Whether segment passed threshold and entered context |

#### Entity: RetrievalGateConfig

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| retrieveThreshold | number | Yes | BR-472-02 | Score ≥ this → RETRIEVE; < this → SKIP_RETRIEVE |
| segmentRelevanceThreshold | number | Yes | BR-472-03 | Per-segment threshold (reuses GROUNDING_MIN_TOKEN_COVERAGE = 0.6) |
| maxRetryRounds | number | Yes | BR-472-04 | Maximum re-retrieval rounds |
| retryTokenBudget | number | Yes | BR-472-04, C3 | Token budget for re-retrieval |
| graderTimeoutMs | number | Yes | BR-472-10 | Timeout for grader computation |
| enableFalseBlockMetric | boolean | Yes | BR-472-06 | Enable false-block rate tracking |

---

## 5. Integration Specifications

> **Note:** Technical details (timeouts, retry policies, circuit breakers, connection strings) are specified in the TDD §6.

### 5.1 External System: Context Retriever (SA4E-461)

| Attribute | Value |
|-----------|-------|
| Purpose | Retrieve hybrid context (BM25 + Vector + Graph → RRF) with source labels per segment |
| Direction | Outbound (Grader Node → Context Retriever) |
| Data Format | TypeScript interfaces (in-process) |
| Frequency | On-demand (per query) |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|---------------|-----------|---------------|
| query (string) | — | Send | Original or rewritten query |
| topK (number) | — | Send | Max segments to retrieve |
| — | RetrievalResult | Receive | Must include `contextFiles[]` with `sourceLabel` per SA4E-461 AC2.5 |
| — | totalTokens (number) | Receive | For token budget tracking |
| — | tier (string) | Receive | Retrieval tier (symbol/summary) |

**Error Handling:**
- Retrieval timeout → log, return empty result, gate proceeds per AF-2
- Zero segments returned → log, follow CRAG fallback (SA4E-470), no silent failure

### 5.2 External System: Faithfulness Scorer (Existing — faithfulness.ts)

| Attribute | Value |
|-----------|-------|
| Purpose | Compute per-segment relevance score using token-coverage rubric |
| Direction | Outbound (Grader Node → Faithfulness Module) |
| Data Format | TypeScript function call (in-process) |
| Frequency | Per retrieved segment |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|---------------|-----------|---------------|
| query (string) | — | Send | Treated as "answer" for faithfulness check |
| segment.content (string) | — | Send | Treated as "source excerpt" |
| — | GradeResult { score, issues } | Receive | Score clamped to [0,1]; issues for debug |

**Error Handling:**
- Grader timeout (GRADE_TIMEOUT) → score = 0, issues = ['GRADE_ERROR: timeout'] (per hallucination-grader.ts:58-62)
- Invalid GradeResult shape → score = 0, issues = ['GRADE_ERROR: invalid grader output'] (per hallucination-grader.ts:65-68)

### 5.3 External System: CRAG Query Rewrite (SA4E-470)

| Attribute | Value |
|-----------|-------|
| Purpose | Rewrite query for re-retrieval when initial score is low |
| Direction | Outbound (Grader Node → CRAG Module) |
| Data Format | TypeScript function call (in-process) |
| Frequency | On RETRIEVE_THEN_RETRY decision, per retry round |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|---------------|-----------|---------------|
| currentQuery (string) | — | Send | Query to rewrite |
| — | rewrittenQuery (string) | Receive | New query for next retrieval round |

**Error Handling:**
- Rewrite function unavailable/throws → stop retry, log `rewrite_failed`, proceed with best context (AF-3)
- Rewrite timeout → same as above

### 5.4 External System: Answer Verification (Existing — verification-loop.ts)

| Attribute | Value |
|-----------|-------|
| Purpose | Post-generation answer-level faithfulness verification (unchanged) |
| Direction | Inbound (Tool Loop → Verification Loop) |
| Data Format | TypeScript function call (in-process) |
| Frequency | Per generated answer |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|---------------|-----------|---------------|
| answer (string) | — | Send | Generated answer |
| sources (SourceCitation[]) | — | Send | From filtered context segments |
| modelId (string) | — | Send | For tier routing (small → external grader) |
| — | VerifyResult | Receive | Verified flag, revised answer, score, attempts |

**Note:** This integration is **unchanged** by this ticket (BR-472-08). The gate operates before retrieval; verification operates after generation.

### 5.5 External System: Loop Guards (Existing — AntiLoopGuards, CircuitBreaker, Token Budget)

| Attribute | Value |
|-----------|-------|
| Purpose | Last line of defense around tool loop (unchanged) |
| Direction | Inbound (Tool Loop → Guards) |
| Data Format | In-process checks |
| Frequency | Per tool loop iteration |

**Note:** These guards **remain intact** (BR-472-07, C5). The gate does not modify or bypass them.

---

## 6. Processing Logic

### 6.1 Retrieval Grader Node Execution

**Trigger:** LangGraph chat subgraph enters the `retrieval_grader` node (first node before tool loop)  
**Schedule:** On-demand per user query  
**Input:** LangGraph `PipelineState` with `query`, `sessionId`, `modelTier`, `retrievalConfig`  
**Output:** Partial `PipelineState` update with decision, scores, filtered segments

#### 6.1.1 Processing Steps

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Extract query, sessionId, config from state | Missing query → throw ValidationError |
| 2 | Compute retrieval necessity score using `scoreRetrievalNecessity(query)` | Timeout → fail-open (RETRIEVE) + log |
| 3 | Determine decision: `SKIP_RETRIEVE` if score < retrieveThreshold; `RETRIEVE` if score ≥ retrieveThreshold; `RETRIEVE_THEN_RETRY` if retrieval occurred but segment scores low | Invalid decision enum → fail-open (RETRIEVE) + log |
| 4 | If RETRIEVE or RETRIEVE_THEN_RETRY: call `ContextRetriever.retrieve()` | Retrieval error → log, empty segments, continue |
| 5 | Score each retrieved segment using `scoreSegments(query, segments)` | Scoring error → score = 0, log, segment excluded |
| 6 | Filter segments: keep only `included = true` | — |
| 7 | If decision = RETRIEVE_THEN_RETRY and segments still low: call `retrieveWithRetry()` | Rewrite error → stop retry, log, proceed with best |
| 8 | Build `RetrievalDecisionRecord` with all fields | — |
| 9 | Log decision record (audit) + update false-block metric | Log error → continue (non-blocking) |
| 10 | Update LangGraph state with decision, filtered segments, scores | — |

#### 6.1.2 Retrieval Necessity Scoring

**Pseudocode (TypeScript):**

```typescript
// Scoring function for "does this query need KB retrieval?"
// Heuristic: queries about codebase facts, docs, definitions → need retrieval
// Queries about pure coding tasks, greetings, local file ops → skip

interface RetrievalNecessityFeatures {
  hasCodeIntent: boolean;        // Query mentions code symbols, files, patterns
  hasDocIntent: boolean;         // Query asks for docs, explanations, how-to
  hasFactSeekingIntent: boolean; // Query asks "what is", "how does", "where is"
  isGreeting: boolean;           // "hi", "hello", "thanks"
  isLocalFileOp: boolean;        // "read file X", "edit file Y"
  isPureCodingTask: boolean;     // "write a function", "refactor this"
}

function scoreRetrievalNecessity(query: string): number {
  const features = extractFeatures(query);
  let score = 0;
  
  // Positive signals (need retrieval)
  if (features.hasCodeIntent) score += 0.3;
  if (features.hasDocIntent) score += 0.3;
  if (features.hasFactSeekingIntent) score += 0.2;
  
  // Negative signals (skip retrieval)
  if (features.isGreeting) score -= 0.5;
  if (features.isLocalFileOp) score -= 0.4;
  if (features.isPureCodingTask) score -= 0.3;
  
  // Clamp to [0, 1]
  return Math.max(0, Math.min(1, score));
}

function extractFeatures(query: string): RetrievalNecessityFeatures {
  const lower = query.toLowerCase();
  
  return {
    hasCodeIntent: /(function|class|method|variable|import|export|interface|type|symbol)/i.test(query),
    hasDocIntent: /(document|documentation|readme|guide|tutorial|example|how to|what is)/i.test(query),
    hasFactSeekingIntent: /^(what|where|when|why|how|which|who)\s/i.test(query),
    isGreeting: /^(hi|hello|hey|thanks|thank you|bye)\b/i.test(query),
    isLocalFileOp: /(read|write|edit|open|create|delete)\s+(file|folder|directory)/i.test(query),
    isPureCodingTask: /(write|create|implement|refactor|fix|add|remove)\s+(a|an|the)?\s*(function|class|component|test|script)/i.test(query),
  };
}
```

#### 6.1.3 Activity Diagram

```xml
<mxfile host="app.diagrams.net" modified="2026-12-22" agent="TA Agent" version="1.0">
  <diagram name="Retrieval Grader Node Flow" id="flow-1">
    <mxGraphModel dx="1162" dy="692" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <!-- Start -->
        <mxCell id="start" value="Start: Query Received" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="500" y="30" width="160" height="40" as="geometry" />
        </mxCell>
        <!-- Step 1: Extract -->
        <mxCell id="step1" value="Extract query, sessionId, config from state" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="420" y="100" width="320" height="50" as="geometry" />
        </mxCell>
        <!-- Step 2: Score Necessity -->
        <mxCell id="step2" value="Compute retrieval necessity score" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="420" y="180" width="320" height="50" as="geometry" />
        </mxCell>
        <!-- Decision Diamond -->
        <mxCell id="decision1" value="Score &lt; retrieveThreshold?" style="shape=rhombus;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="470" y="260" width="220" height="60" as="geometry" />
        </mxCell>
        <!-- SKIP_RETRIEVE -->
        <mxCell id="skip" value="Decision: SKIP_RETRIEVE&#10;Log decision&#10;Bypass tool loop" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="150" y="360" width="220" height="70" as="geometry" />
        </mxCell>
        <!-- RETRIEVE -->
        <mxCell id="retrieve" value="Decision: RETRIEVE&#10;Call ContextRetriever.retrieve()" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="700" y="360" width="220" height="70" as="geometry" />
        </mxCell>
        <!-- Score Segments -->
        <mxCell id="score-seg" value="Score each segment&#10;(faithfulness/token-coverage)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="420" y="470" width="320" height="50" as="geometry" />
        </mxCell>
        <!-- Filter Segments -->
        <mxCell id="filter" value="Filter: keep only included segments" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="420" y="550" width="320" height="50" as="geometry" />
        </mxCell>
        <!-- Retry Check -->
        <mxCell id="retry-check" value="Decision = RETRIEVE_THEN_RETRY&#10;AND segments still low?" style="shape=rhombus;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="470" y="630" width="220" height="60" as="geometry" />
        </mxCell>
        <!-- Retry Loop -->
        <mxCell id="retry-loop" value="Call CRAG rewrite&#10;Re-retrieve (bounded rounds + budget)&#10;Re-score & filter" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F57F17;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="700" y="600" width="250" height="100" as="geometry" />
        </mxCell>
        <!-- Build Decision Record -->
        <mxCell id="build-record" value="Build RetrievalDecisionRecord&#10;Log audit + update false-block metric" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#F3E5F5;strokeColor=#6A1B9A;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="420" y="730" width="320" height="60" as="geometry" />
        </mxCell>
        <!-- Update State -->
        <mxCell id="update-state" value="Update LangGraph state&#10;Return to tool loop" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#F3E5F5;strokeColor=#6A1B9A;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="420" y="820" width="320" height="60" as="geometry" />
        </mxCell>
        <!-- End -->
        <mxCell id="end" value="End" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="500" y="910" width="160" height="40" as="geometry" />
        </mxCell>
        
        <!-- Edges -->
        <mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="start" target="step1">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e2" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="step1" target="step2">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e3" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="step2" target="decision1">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e4" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#2E7D32;strokeWidth=2;endArrow=block;" value="YES" edge="1" parent="1" source="decision1" target="skip">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e5" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#E65100;strokeWidth=2;endArrow=block;" value="NO" edge="1" parent="1" source="decision1" target="retrieve">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e6" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#2E7D32;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="skip" target="build-record">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e7" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#E65100;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="retrieve" target="score-seg">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e8" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="score-seg" target="filter">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e9" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="filter" target="retry-check">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e10" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#F57F17;strokeWidth=2;endArrow=block;" value="YES" edge="1" parent="1" source="retry-check" target="retry-loop">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e11" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#6A1B9A;strokeWidth=2;endArrow=block;" value="NO" edge="1" parent="1" source="retry-check" target="build-record">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e12" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#F57F17;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="retry-loop" target="build-record">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e13" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#6A1B9A;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="build-record" target="update-state">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e14" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#6A1B9A;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="update-state" target="end">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

---

## 7. Security Requirements

> **Note:** Technical implementation (JWT config, encryption algorithms, input validation rules) is specified in the TDD §7.

### 7.1 Authentication & Authorization

| Role | Permissions | Features |
|------|-------------|----------|
| Pi Agent (System) | Execute retrieval grader node | Gate decision, segment scoring, retry orchestration |
| Developer (User) | Query via chat | Indirect — triggers gate via chat |

No new authentication/authorization surfaces are introduced. The node runs in-process within the existing VS Code extension host.

### 7.2 Data Sensitivity Classification

| Data Type | Classification | Business Requirement |
|-----------|---------------|---------------------|
| User query | Confidential | May contain code, paths, secrets; must be masked per SA4E-463 before logging |
| Retrieval decision | Internal | Audit trail; no sensitive content |
| Segment scores | Internal | Derived from query + context; no direct sensitive content |
| Source labels | Internal | File paths + chunk IDs; project-internal |
| False-block metric | Internal | Aggregated metric; no PII |

### 7.3 Audit Trail

| Event | Logged Fields | Retention | Business Reason |
|-------|--------------|-----------|-----------------|
| Retrieval gate decision | decision, gateScore, segmentScores[], retryCount, source, decisionReason, timestamp, sessionId, modelTier | 90 days | Auditability (BR-472-05), false-block rate (BR-472-06) |
| Grader error / fail-open | errorType, errorMessage, fallbackDecision, timestamp, sessionId | 90 days | Debugging, reliability tracking |
| Retry round executed | roundNumber, rewrittenQuery, tokensUsed, stopReason, timestamp | 90 days | Budget tracking, performance analysis |

**Security Control:** All logged queries MUST pass through SA4E-463 masking (PiiDetector, CredentialDetector) before persistence. No raw secrets/PII in logs.

---

## 8. Non-Functional Specifications

> **Note:** Technical implementation (caching strategy, connection pooling, monitoring setup) is specified in the TDD §8–§9.

| Category | Business Requirement | Quantified Target |
|----------|---------------------|-------------------|
| Performance | Gate adds bounded latency before tool loop | Scoring + decision ≤ 500ms p95 (SM/QA agreed budget) |
| Performance | Retry loop must not exceed round limit | maxRetryRounds = 2 (configurable); hard stop at 3 |
| Budget | Re-retrieval respects token budget | retryTokenBudget = 2000 tokens (configurable); gate MUST NOT expand session-budget-gate limits (C3) |
| Reliability | Fail-open on grader error | Grader timeout/error → RETRIEVE + log within 2s (BR-472-10) |
| Reliability | Zero regression on existing guards | All existing verification-loop, loop-guard, AntiLoopGuards, CircuitBreaker tests stay green (AC-F.5) |
| Security | Decision logs must not contain sensitive content | 100% of logged queries masked per SA4E-463 (AC-F.6) |
| Observability | 100% of decisions logged | Every gate invocation produces a RetrievalDecisionRecord (AC-F.6) |
| Observability | False-block rate measurable | Metric exposed via telemetry endpoint; updated per SKIP_RETRIEVE decision |
| Compatibility | Backward compatible | No breaking changes to chat subgraph state schema; existing tests pass |
| Maintainability | Code size limits | ≤ 200 lines/file, ≤ 20 SLOC/function (lint:lines gate) |
| Maintainability | Documentation sync | Langgraph-Module-Reference.md updated to match code (AC-F.7) |

---

## 9. Error Handling & Logging

> **Note:** Technical logging specifications (log levels, destinations, formats) are specified in the TDD §9.

### 9.1 Error Scenarios

| Scenario | Severity | System Behavior | Log Fields |
|----------|----------|-----------------|------------|
| Grader timeout | Warning | Fail-open → RETRIEVE; proceed to tool loop | `GRADE_TIMEOUT`, queryHash, sessionId, fallbackDecision=RETRIEVE |
| Grader error (exception) | Warning | Fail-open → RETRIEVE; proceed to tool loop | `GRADE_ERROR`, errorMessage, queryHash, sessionId, fallbackDecision=RETRIEVE |
| Invalid decision enum | Error | Fail-open → RETRIEVE; log anomaly | `INVALID_DECISION`, rawDecision, queryHash, sessionId |
| Retrieval returns 0 segments | Info | Log empty; follow CRAG fallback (SA4E-470) | `EMPTY_RETRIEVAL`, queryHash, source, sessionId |
| Query rewrite unavailable | Warning | Stop retry; log `rewrite_failed`; proceed with best context | `REWRITE_UNAVAILABLE`, retryCount, sessionId |
| Round limit exceeded | Info | Stop retry; log `max_rounds`; proceed with best context | `MAX_ROUNDS_EXCEEDED`, retryCount, sessionId |
| Token budget exhausted | Warning | Stop retry; log `budget_exhausted`; proceed with best context | `BUDGET_EXHAUSTED`, tokensUsed, retryCount, sessionId |
| Segment score out of range | Warning | Clamp to [0,1]; log anomaly; exclude if below threshold | `SCORE_ANOMALY`, rawScore, segmentId, sessionId |

### 9.2 Structured Logging Format

All gate logs use structured JSON format compatible with existing logger (`extension/src/logger.ts`):

```json
{
  "level": "info|warn|error",
  "component": "RetrievalGraderNode",
  "event": "DECISION|RETRY|ERROR|METRIC",
  "sessionId": "uuid",
  "queryHash": "sha256(query)[:8]",
  "decision": "RETRIEVE|SKIP_RETRIEVE|RETRIEVE_THEN_RETRY",
  "gateScore": 0.75,
  "segmentScores": [
    {"segmentId": "seg-1", "relevanceScore": 0.8, "included": true},
    {"segmentId": "seg-2", "relevanceScore": 0.3, "included": false}
  ],
  "retryCount": 1,
  "stopReason": "success|max_rounds|budget_exhausted|rewrite_failed",
  "timestamp": "2026-12-22T10:30:00.000Z",
  "modelTier": "medium"
}
```

**Log Levels:**
- `info`: Normal decisions (DECISION, RETRY success)
- `warn`: Fail-open, budget exhausted, rewrite unavailable, anomalies
- `error`: Invalid decision enum, unexpected exceptions

---

## 10. Testing Considerations

### 10.1 Test Scenarios

| ID | Scenario | Input | Expected Output | Priority |
|----|----------|-------|-----------------|----------|
| TC-472-01 | Greeting query → SKIP_RETRIEVE | "Hello!" | decision=SKIP_RETRIEVE, gateScore < 0.5, no retrieval called | High |
| TC-472-02 | Pure coding task → SKIP_RETRIEVE | "Write a TypeScript function to parse JSON" | decision=SKIP_RETRIEVE, no retrieval called | High |
| TC-472-03 | Local file op → SKIP_RETRIEVE | "Read file src/main.ts" | decision=SKIP_RETRIEVE, no retrieval called | High |
| TC-472-04 | Fact-seeking query → RETRIEVE | "What is the retrieval grader node?" | decision=RETRIEVE, retrieval called, segments scored | High |
| TC-472-05 | Code intent query → RETRIEVE | "How does ContextRetriever work?" | decision=RETRIEVE, retrieval called | High |
| TC-472-06 | Low segment scores → RETRIEVE_THEN_RETRY | Query where retrieval returns irrelevant segments | decision=RETRIEVE_THEN_RETRY, rewrite called, re-retrieve ≤ 2 rounds | High |
| TC-472-07 | Retry succeeds → relevant segments | After rewrite, relevant segments returned | retryCount=1, stopReason=success, segments included | High |
| TC-472-08 | Retry max rounds → stop with best | Rewrite fails to find relevant after 2 rounds | retryCount=2, stopReason=max_rounds, best segments used | High |
| TC-472-09 | Retry budget exhausted → stop | Tokens exceed retryTokenBudget | retryCount≤2, stopReason=budget_exhausted | High |
| TC-472-10 | Grader timeout → fail-open | Grader takes > graderTimeoutMs | decision=RETRIEVE, log GRADE_TIMEOUT, fallback logged | High |
| TC-472-11 | Grader error → fail-open | Grader throws exception | decision=RETRIEVE, log GRADE_ERROR, fallback logged | High |
| TC-472-12 | Per-segment scoring filters irrelevant | Mix of relevant/irrelevant segments returned | Only segments with score ≥ 0.6 included in context | High |
| TC-472-13 | False-block metric increments on SKIP | SKIP_RETRIEVE decision recorded | skipCount++, falseBlockRate computable | Medium |
| TC-472-14 | Decision log has no sensitive content | Query with API key / password | Logged queryHash only; raw secret not in log | High |
| TC-472-15 | Regression: verification-loop tests green | Run existing verification-loop test suite | All tests pass | High |
| TC-472-16 | Regression: loop-guard tests green | Run existing loop-guard/CircuitBreaker tests | All tests pass | High |
| TC-472-17 | Integration: full chat flow with gate | End-to-end query through chat subgraph | Gate executes, decision logged, answer generated | High |
| TC-472-18 | Documentation sync check | Langgraph-Module-Reference.md mentions rag-grader-nodes.ts | Doc matches implemented node name/location | Medium |

### 10.2 Test Data Requirements

- **Vietnamese paraphrase set** (shared with SA4E-461/470) for retrieval necessity scoring validation
- **Irrelevant segment fixtures** for per-segment filtering tests
- **Query rewrite fixtures** (coordinated with SA4E-470) for retry tests
- **Timeout/error injection** for fail-open tests

### 10.3 Evidence Collection

Per BRD §3.3 C7 and Implementation Plan: evidence must come from real build; save under `documents/KB-RAG-PIPELINE/evidence/phase-2-self-rag/`.

---

## 11. Appendix

### 11.1 Diagrams

| Diagram | File |
|---------|------|
| System Context | `diagrams/system-context.drawio` |
| Data Model (ER) | `diagrams/data-model.drawio` |
| Retrieval Grader Node Flow | `diagrams/retrieval-grader-flow.drawio` |

### 11.2 Change Log from BRD

| BRD Section | FSD Addition/Clarification |
|-------------|----------------------------|
| §2.2 Business Flow | Added detailed node integration in chat subgraph |
| §2.3 Business Rules | Mapped each BR to functional specs and API contracts |
| §4.1 Decision Record | Expanded to full TypeScript interface with all fields |
| §4.3 Error Handling | Added structured logging format and log levels |
| §3.3 Constraints | Resolved C1 (node location) → `extension/src/chat/engine/rag-grader-nodes.ts` per F7 TDD:106 |
| §3.4 Dependencies | Clarified SA4E-470 rewrite function sharing; SA4E-461 source labels |

### 11.3 Open Issues

| # | Issue | Owner | Target Date | Status |
|---|-------|-------|-------------|--------|
| OI-1 | Exact retrieval necessity scoring algorithm (heuristic vs learned) | SA Agent | TDD Phase | Open |
| OI-2 | False-block rate confirmation mechanism (user feedback vs eval set) | QA Agent | Phase 6 | Open |
| OI-3 | Coordination with SA4E-470 on query rewrite function signature | SA Agent | Before Wave 5 start | Open |
| OI-4 | Threshold tuning on Vietnamese paraphrase set before default enable | SM + QA | Pre-release | Open |

### 11.4 Sample Payloads

**RetrievalDecisionRecord (SKIP_RETRIEVE):**
```json
{
  "decision": "SKIP_RETRIEVE",
  "query": "Hello!",
  "gateScore": 0.1,
  "segmentScores": [],
  "retryCount": 0,
  "source": "none",
  "decisionReason": "Greeting detected; no KB retrieval needed",
  "timestamp": "2026-12-22T10:30:00.000Z",
  "sessionId": "sess-abc123",
  "modelTier": "medium"
}
```

**RetrievalDecisionRecord (RETRIEVE_THEN_RETRY):**
```json
{
  "decision": "RETRIEVE_THEN_RETRY",
  "query": "How does the grader node work?",
  "rewrittenQuery": "Retrieval grader node implementation details",
  "gateScore": 0.65,
  "segmentScores": [
    {"segmentId": "seg-1", "sourceLabel": "rag-grader-nodes.ts:1-50", "relevanceScore": 0.8, "included": true},
    {"segmentId": "seg-2", "sourceLabel": "chat-graph.ts:100-150", "relevanceScore": 0.3, "included": false}
  ],
  "retryCount": 1,
  "source": "hybrid-rrf",
  "decisionReason": "Initial retrieval had low average segment score (0.45); rewrite improved relevance",
  "timestamp": "2026-12-22T10:30:05.000Z",
  "sessionId": "sess-abc123",
  "modelTier": "medium"
}
```

---

## Traceability Matrix: BRD AC → FSD FR

| BRD AC | Description | FSD Section(s) | Verification |
|--------|-------------|----------------|--------------|
| AC-F.1 | Grader node exists with correct location/name per design | §3.1.1, §3.1.6, §4.2, §11.2 | Code review + file-existence check |
| AC-F.2 | Gate decides SKIP_RETRIEVE for KB-unneeded; RETRIEVE for KB-needed | §3.1.2 (UC-472-01), §3.1.4, §6.1.2, §10.1 (TC-472-01 to TC-472-05) | Unit + integration test |
| AC-F.3 | Per-segment scoring works; irrelevant segments excluded | §3.2, §3.1.4, §6.1.1 (steps 5-6), §10.1 (TC-472-12) | Unit + integration test |
| AC-F.4 | Low score → retry with rewrite, bounded rounds + budget | §3.3, §6.1.1 (step 7), §6.1.3, §10.1 (TC-472-06 to TC-472-09) | Unit + integration test |
| AC-F.5 | Backward compatibility: all existing tests green | §8, §9.1, §10.1 (TC-472-15, TC-472-16) | Regression suite |
| AC-F.6 | Complete decision logging + false-block metric; no sensitive content | §3.4, §7.2, §7.3, §9.1, §9.2, §10.1 (TC-472-13, TC-472-14) | Test + log inspection |
| AC-F.7 | Langgraph-Module-Reference updated to match code | §11.2, §11.3 (OI-4) | Doc review |
| AC-F.8 | Unit + integration test for every branch; real-run evidence | §10.1, §10.3 | Test suite + evidence |

---

**End of FSD**

## Addendum 2026-12-24 — hành vi chức năng as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Cấu hình người dùng thấy: kbRag.selfRagEnabled (mặc định TẮT), selfRagRetrieveThreshold 0.5, selfRagSegmentThreshold 0.6, selfRagMaxRetryRounds 2, selfRagRetryTokenBudget 2000, selfRagGraderTimeoutMs 2000. Extension đọc từ GET /api/admin/config (cache 30 s).
- Màn hình: trang admin backend → Configuration → nút **kbRag** / **kbRagStatus** (chỉ với các ticket có khóa kbRag).
- Hướng dẫn người dùng (ảnh thật từ bản build): `UG.md`.

![screenshot-config-kbrag-selfrag.png](diagrams/screenshot-config-kbrag-selfrag.png)

