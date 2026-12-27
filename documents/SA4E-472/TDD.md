# Technical Design Document (TDD)
## SDLC-Agents-4-Enterprise — SA4E-472: [P2] Self-RAG Gate — Retrieval Grader Node

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-472 (id 14360) |
| Title | [P2] Self-RAG Gate: Retrieval Grader Node (cần retrieve không?) trước tool loop |
| Epic | SA4E-459 — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Workstream / Wave | KB-RAG-PIPELINE · **Wave 5** (parallel with SA4E-473 + SA4E-474) |
| Type / Priority | Story · **Medium (P2)** |
| Document Version | 1.0 |
| Date | 2026-12-22 |
| Author | SA Agent |
| Status | Draft — awaiting SM review |
| Related BRD | `documents/SA4E-472/BRD.md` (v1.0) |
| Related FSD | `documents/SA4E-472/FSD.md` (v1.1) |
| Implementation Plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §3.5.8 |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | SA Agent | Initial TDD — from BRD v1.0, FSD v1.1, code verification on extension/src |

---

## Sign-Off

| Role | Name | Signature and Date |
|------|------|--------------------|
| SM / Release Owner | | ☐ I confirm this TDD meets all AC and is ready for implementation |
| QA Lead | | ☐ I confirm testability and traceability to AC |
| Security Reviewer | | ☐ I confirm no secrets/PII in logs, fail-open design verified |

---

## 1. Introduction

### 1.1 Purpose

This Technical Design Document (TDD) defines the technical implementation of the **Self-RAG Gate** — a retrieval grader node that sits **before the tool loop** in the LangGraph chat subgraph (extension side). The gate evaluates whether a user query requires knowledge base (KB) retrieval and, if retrieval occurs, scores every returned context segment for relevance using the existing faithfulness/token-coverage mechanism. The gate produces one of three decisions: `RETRIEVE`, `SKIP_RETRIEVE`, or `RETRIEVE_THEN_RETRY` (with bounded re-retrieval and query rewrite).

This TDD translates the Functional Specification Document (FSD) into developer-ready specifications covering system architecture, class/module design, API contracts, data model, integration points, security, deployment, and operational design.

### 1.2 Scope

**In Scope (per BRD §3.1 / FSD §1.2):**
- A retrieval grader node at the retrieval layer, named and located per the existing design (`rag-grader-nodes.ts` per F7 TDD:106)
- A gate before the tool loop deciding `RETRIEVE` / `SKIP_RETRIEVE` / `RETRIEVE_THEN_RETRY` from a computed score
- Per-context-segment relevance scoring reusing the faithfulness/token-coverage mechanism
- Bounded re-retrieval with query rewrite on a low score (round limit + token budget)
- Decision logging (skip / retrieve / retry) for audit + false-block-rate metric
- Documentation sync: update `Langgraph-Module-Reference.md` to match the code
- Unit + integration tests for every decision branch; real-run evidence

**Out of Scope (per BRD §3.2 / FSD §1.2):**
- Replacing the answer-level verification mechanism (`verification-loop.ts`, `hallucination-grader.ts`, `faithfulness.ts`)
- Server-side HyDE / multi-query re-ranking (owned by `SA4E-470`)
- Chat UX changes (engine-side node only)
- Hybrid retrieval / RRF fusion itself (owned by `SA4E-461`)
- Query-rewrite algorithm implementation (coordinated with `SA4E-470`)
- Agentic RAG loop changes (19 MCP tools, loop-guard internals)

### 1.3 Technology Stack

| Layer | Technology | Version / Notes |
|-------|------------|------------------|
| Language | TypeScript | Strict mode, ES2022 |
| Runtime | Node.js (VS Code Extension Host) | v20+ |
| Graph Framework | LangGraph (via pi-agent-core) | In-process, extension-side |
| Retrieval | ContextRetriever (hybrid BM25+Vector+Graph → RRF) | `extension/src/pi-agent/context-retriever.ts` |
| Faithfulness Scoring | Token-coverage rubric (≥0.6) | `extension/src/pi-agent/faithfulness.ts` |
| Answer Verification | VerificationLoop + HallucinationGrader | `extension/src/pi-agent/verification-loop.ts` (unchanged) |
| Logging | Structured JSON logger | `extension/src/logger.ts` |
| Token Budget | SessionBudgetGate + BudgetCalculator | `extension/src/pi-agent/session-budget-gate.ts` |
| Loop Guards | AntiLoopGuards, CircuitBreaker, TurnBudgetGuard | Existing, unchanged |
| Testing | Vitest | Unit + integration + property-based |

### 1.4 Design Principles & Constraints

| Principle | Description | Source |
|-----------|-------------|--------|
| **Node Location (R12)** | Node MUST be at `extension/src/chat/engine/rag-grader-nodes.ts` per F7 TDD:106; no parallel concept at `pi-agent/retrieval-gate.ts` | BR-472-01, AC-F.1 |
| **No New Concept** | Implementation follows existing design; no duplicate node | BR-472-01, C2 |
| **Computed Score Gate** | Decision derived from score, not prompt alone | BR-472-02, AC-F.2 |
| **Reuse Faithfulness** | Per-segment scoring reuses `computeFaithfulness()` | BR-472-03, AC-F.3 |
| **Bounded Retry** | Round limit + token budget; hard stop with log | BR-472-04, AC-F.4 |
| **Audit Logging** | Every decision logged; no sensitive content | BR-472-05, AC-F.6 |
| **False-Block Metric** | Measurable false-block rate exposed | BR-472-06, AC-F.6 |
| **Last Line Intact** | Loop-guard, AntiLoopGuards, CircuitBreaker, token budget unchanged | BR-472-07, C5, AC-F.5 |
| **Answer Verification Unchanged** | Post-generation verification kept as-is | BR-472-08 |
| **Documentation Sync** | Langgraph-Module-Reference updated to match code | BR-472-09, AC-F.7 |
| **Fail-Open** | Grader error → RETRIEVE + log, never blocks | BR-472-10 |
| **Code Size Gate** | ≤ 200 lines/file, ≤ 20 SLOC/function | C6, `lint:lines` |
| **Evidence Discipline** | Real build evidence under `documents/KB-RAG-PIPELINE/evidence/phase-2-self-rag/` | C7 |
| **No Release Actions** | Version stays 1.56.0; no tag/merge/push/VSIX | C8 |

---

## 2. System Architecture

### 2.1 High-Level Architecture

The Self-RAG Gate integrates into the existing **LangGraph chat subgraph** (extension side) as a new node positioned **before the tool loop**. The architecture follows the existing PiWorkflowAdapter pattern with lazy subgraph loading.

```mermaid
flowchart TB
    subgraph UserLayer[User Layer]
        User[User (Developer)]
    end

    subgraph Extension[VS Code Extension]
        ChatWebview[Chat Webview]
        ChatEngineAdapter[ChatEngineAdapter
        (MessageRouter + StreamProtocolAdapter)]
        SessionOrchestrator[SessionOrchestrator]
        
        subgraph PiWorkflowAdapter[PiWorkflowAdapter]
            Engine[PiWorkflowEngine]
            Executor[PiAgentExecutor]
            Provider[PiProvider]
            TurnRunner[TurnRunner
            (promptOnCurrentModel)]
            PromptAttempt[PromptAttempt
            (runPromptAttempt)]
            ToolLoop[Tool Loop
            (execute_tools → agent_step)]
        end

        subgraph RetrievalLayer[Retrieval Layer (NEW)]
            RagGraderNode[🆕 RetrievalGraderNode
            rag-grader-nodes.ts]
            RetrievalNecessity[Retrieval Necessity Scorer
            (heuristic features)]
            SegmentScorer[Per-Segment Scorer
            (computeFaithfulness reuse)]
            RetryOrchestrator[Bounded Retry Orchestrator
            (CRAG rewrite + re-retrieve)]
            DecisionLogger[Decision Logger
            + False-Block Metric]
        end

        ContextRetriever[ContextRetriever
        (Hybrid Search + RRF)]
        FaithfulnessModule[Faithfulness Module
        (computeFaithfulness)]
        VerificationLoop[VerificationLoop
        (answer-level, unchanged)]
        LoopGuards[Loop Guards
        AntiLoopGuards + CircuitBreaker
        + Token Budget (unchanged)]
    end

    subgraph Backend[Backend KB Module]
        KBSearch[KB Search
        (Vector + BM25 + Graph)]
    end

    User --> ChatWebview
    ChatWebview --> ChatEngineAdapter
    ChatEngineAdapter --> SessionOrchestrator
    SessionOrchestrator --> Engine
    Engine --> Executor
    Executor --> Provider
    Provider --> TurnRunner
    TurnRunner --> PromptAttempt
    PromptAttempt --> ToolLoop
    
    %% NEW: Retrieval Grader Node before Tool Loop
    ToolLoop -.->|Before tool loop| RagGraderNode
    RagGraderNode --> RetrievalNecessity
    RagGraderNode --> SegmentScorer
    RagGraderNode --> RetryOrchestrator
    RagGraderNode --> DecisionLogger
    
    RagGraderNode -->|RETRIEVE / RETRY| ContextRetriever
    ContextRetriever --> KBSearch
    ContextRetriever -.->|Context + Source Labels| RagGraderNode
    SegmentScorer --> FaithfulnessModule
    RetryOrchestrator -.->|Query Rewrite| CRAG[CRAG Query Rewrite
    (SA4E-470)]
    
    ToolLoop -.->|SKIP_RETRIEVE bypass| VerificationLoop
    VerificationLoop --> FaithfulnessModule
    ToolLoop -.->|Protection (Last Line)| LoopGuards
```

*[Edit in draw.io](diagrams/architecture.drawio)*

### 2.2 Component Responsibilities

| Component | Location | Responsibility |
|-----------|----------|----------------|
| **RetrievalGraderNode** | `extension/src/chat/engine/rag-grader-nodes.ts` | LangGraph node; entry point for gate; orchestrates necessity scoring, retrieval, segment scoring, retry, logging |
| **RetrievalNecessityScorer** | `extension/src/chat/engine/rag-grader-nodes.ts` (internal) | Computes retrieval necessity score from query features (heuristic) |
| **SegmentScorer** | `extension/src/chat/engine/rag-grader-nodes.ts` (internal) | Scores each retrieved segment using `computeFaithfulness(query, [segment])` |
| **RetryOrchestrator** | `extension/src/chat/engine/rag-grader-nodes.ts` (internal) | Manages bounded re-retrieval with CRAG query rewrite |
| **DecisionLogger** | `extension/src/chat/engine/rag-grader-nodes.ts` (internal) | Logs `RetrievalDecisionRecord`; updates false-block metric |
| **ContextRetriever** | `extension/src/pi-agent/context-retriever.ts` | Hybrid retrieval (BM25+Vector+Graph → RRF) with source labels (SA4E-461) |
| **Faithfulness Module** | `extension/src/pi-agent/faithfulness.ts` | `computeFaithfulness()` — token-coverage rubric (GROUNDING_MIN_TOKEN_COVERAGE = 0.6) |
| **VerificationLoop** | `extension/src/pi-agent/verification-loop.ts` | Post-generation answer verification (unchanged) |
| **SessionBudgetGate** | `extension/src/pi-agent/session-budget-gate.ts` | Token budget enforcement (unchanged) |
| **Loop Guards** | `extension/src/pi-workflow/turn-budget-guard.ts` | AntiLoopGuards, CircuitBreaker, TurnBudgetGuard (unchanged) |

### 2.3 Deployment Architecture

```mermaid
flowchart LR
    subgraph VSCode[VS Code Process]
        Extension[Extension Host
        (TypeScript)]
        subgraph LangGraph[LangGraph Runtime (in-process)]
            RouterGraph[Router Graph
            (lazy subgraph loading)]
            ChatSubgraph[Chat Subgraph
            retrieval_grader → tool_loop]
        end
    end

    subgraph Backend[Backend Process (Optional)]
        KBModule[KB Module
        (knowledge/)]
        VectorDB[(Vector Store
        ONNX MiniLM 384-dim)]
        GraphDB[(Knowledge Graph
        edges)]
    end

    Extension -->|HTTP /api/v1| Backend
    ChatSubgraph -->|In-process call| ContextRetriever
    ContextRetriever -->|In-process| KBSearch
    KBSearch --> VectorDB
    KBSearch --> GraphDB
```

*[Edit in draw.io](diagrams/deployment.drawio)*

### 2.4 Communication Patterns

| Interaction | Pattern | Protocol | Notes |
|-------------|---------|----------|-------|
| Chat Webview → ChatEngineAdapter | Async message passing | PostMessageBridge | Existing |
| ChatEngineAdapter → PiWorkflowAdapter | Method call | In-process TypeScript | Existing |
| **RetrievalGraderNode → ContextRetriever** | **Async function call** | **In-process TypeScript** | **NEW** |
| **RetrievalGraderNode → Faithfulness Module** | **Sync function call** | **In-process TypeScript** | **NEW (reuse)** |
| **RetrievalGraderNode → CRAG Rewrite** | **Async function call** | **In-process TypeScript** | **NEW (SA4E-470 coordination)** |
| ContextRetriever → KB Module | HTTP REST | `/api/v1/knowledge/search` | Existing (SA4E-461) |
| PiProvider → LLM | WebSocket / HTTP | pi-agent-core SDK | Existing |

---

## 3. Detailed Design

### 3.1 Package Structure

```text
extension/src/
├── chat/engine/
│   ├── rag-grader-nodes.ts          # 🆕 MAIN: RetrievalGraderNode (LangGraph node)
│   ├── ChatEngineAdapter.ts         # MODIFY: wire retrieval grader node into chat subgraph
│   ├── ChatEngineAdapter/
│   │   ├── deps.ts                  # MODIFY: add retrievalGraderNode to deps
│   │   └── event-mapper.ts          # UNCHANGED
│   └── __tests__/
│       └── rag-grader-nodes.test.ts # 🆕 Unit tests
├── pi-agent/
│   ├── context-retriever.ts         # UNCHANGED (used by grader)
│   ├── faithfulness.ts              # UNCHANGED (reused for segment scoring)
│   ├── verification-loop.ts         # UNCHANGED (answer-level, post-generation)
│   ├── hallucination-grader.ts      # UNCHANGED
│   ├── session-budget-gate.ts       # UNCHANGED (token budget)
│   ├── query-router.ts              # UNCHANGED (intent classification)
│   ├── model-tier.ts                # UNCHANGED (tier detection)
│   ├── types.ts                     # MODIFY: add RetrievalDecisionRecord, SegmentScore, RetrievalGateConfig to PipelineState
│   ├── __tests__/
│   │   ├── retrieval-gate.test.ts   # 🆕 Integration tests (per FSD §10.1)
│   │   └── retrieval-gate.integration.test.ts # 🆕 E2E tests
│   └── logger.ts                    # UNCHANGED (structured logging)
├── pi-workflow/
│   ├── pi-workflow.ts               # UNCHANGED
│   ├── pi-agent-executor.ts         # UNCHANGED
│   ├── pi-provider/
│   │   ├── turn-runner.ts           # UNCHANGED
│   │   └── prompt-attempt.ts        # UNCHANGED
│   └── turn-budget-guard.ts         # UNCHANGED (loop guards)
```

### 3.2 Key Interfaces and Types

#### 3.2.1 RetrievalGateConfig (Configuration)

```typescript
// extension/src/pi-agent/types.ts (additions)

export interface RetrievalGateConfig {
  /** Score ≥ this → RETRIEVE; < this → SKIP_RETRIEVE */
  retrieveThreshold: number;              // default: 0.5
  /** Per-segment faithfulness threshold (reuses GROUNDING_MIN_TOKEN_COVERAGE = 0.6) */
  segmentRelevanceThreshold: number;      // default: 0.6
  /** Maximum re-retrieval rounds for RETRIEVE_THEN_RETRY */
  maxRetryRounds: number;                 // default: 2
  /** Token budget for re-retrieval attempts */
  retryTokenBudget: number;               // default: 2000
  /** Timeout for grader computation */
  graderTimeoutMs: number;                // default: 2000
  /** Whether to track false-block rate */
  enableFalseBlockMetric: boolean;        // default: true
}

/** Default configuration (can be overridden via settings) */
export const DEFAULT_RETRIEVAL_GATE_CONFIG: RetrievalGateConfig = {
  retrieveThreshold: 0.5,
  segmentRelevanceThreshold: 0.6,
  maxRetryRounds: 2,
  retryTokenBudget: 2000,
  graderTimeoutMs: 2000,
  enableFalseBlockMetric: true,
};
```

#### 3.2.2 RetrievalDecisionRecord (Audit Log)

```typescript
// extension/src/pi-agent/types.ts (additions)

export type RetrievalDecision = 'RETRIEVE' | 'SKIP_RETRIEVE' | 'RETRIEVE_THEN_RETRY';

export interface RetrievalDecisionRecord {
  decision: RetrievalDecision;
  query: string;                    // Original query (masked per SA4E-463 if needed)
  rewrittenQuery?: string;          // Only for RETRIEVE_THEN_RETRY
  gateScore: number;                // Retrieval necessity score (0-1)
  segmentScores: SegmentScore[];    // Per-segment relevance scores
  retryCount: number;               // Rounds executed (≤ maxRetryRounds)
  source: string;                   // Retrieval source (e.g., 'hybrid-rrf', 'vector-only', 'none')
  decisionReason: string;           // Human-readable reason for audit
  timestamp: string;                // ISO 8601
  sessionId: string;                // Session correlation ID
  modelTier?: string;               // Model tier at decision time
}

export interface SegmentScore {
  segmentId: string;
  sourceLabel: string;              // Formatted: file + page/heading + chunkId (SA4E-461)
  relevanceScore: number;           // Faithfulness/token-coverage score (0-1)
  included: boolean;                // Whether segment passed threshold
}
```

#### 3.2.3 PipelineState Extensions

```typescript
// extension/src/pi-agent/types.ts (modifications to existing PipelineState)

// ADD to existing PipelineState interface:
export interface PipelineState {
  // ... existing fields ...
  
  // NEW: Retrieval gate fields
  retrievalDecision?: RetrievalDecision;
  retrievalGateScore?: number;
  retrievedSegments?: ContextSegment[];       // Filtered relevant segments
  segmentScores?: SegmentScore[];             // Per-segment scores for audit
  retrievalRetryCount?: number;
  retrievalDecisionLog?: RetrievalDecisionRecord;
}

// ContextSegment (from ContextRetriever output, extended with sourceLabel)
export interface ContextSegment {
  id: string;
  content: string;
  sourceLabel: SourceLabel;  // From SA4E-461: filePath, page, headingPath, chunkId, contentHash
  tokenCount: number;
  tier: 'symbol' | 'summary' | 'detail';
}
```

### 3.3 RetrievalGraderNode Implementation

#### 3.3.1 Node Registration in Chat Subgraph

The node is registered as the **first node** in the chat subgraph, before the tool loop:

```typescript
// extension/src/chat/engine/rag-grader-nodes.ts

import { logger } from '../../logger';
import { computeFaithfulness, type SourceCitation } from '../../pi-agent/faithfulness';
import { withTimeout } from '../../pi-agent/async-timeout';
import type {
  RetrievalGateConfig,
  RetrievalDecision,
  RetrievalDecisionRecord,
  SegmentScore,
  ContextSegment,
  PipelineState
} from '../../pi-agent/types';
import { ContextRetriever, type RetrievalResult } from '../../pi-agent/context-retriever';
import type { QueryIntent } from '../../pi-agent/query-router';

// CRAG query rewrite function type (shared with SA4E-470)
export type QueryRewriteFn = (query: string) => Promise<string>;

/**
 * Retrieval Grader Node — LangGraph node inserted before tool loop.
 * Implements the Self-RAG reflection gate.
 */
export class RetrievalGraderNode {
  private readonly config: RetrievalGateConfig;
  private readonly retriever: ContextRetriever;
  private readonly rewriteFn?: QueryRewriteFn;
  private readonly metrics: RetrievalGateMetrics;

  constructor(
    config: Partial<RetrievalGateConfig> = {},
    retriever: ContextRetriever,
    rewriteFn?: QueryRewriteFn
  ) {
    this.config = { ...DEFAULT_RETRIEVAL_GATE_CONFIG, ...config };
    this.retriever = retriever;
    this.rewriteFn = rewriteFn;
    this.metrics = new RetrievalGateMetrics();
  }

  /**
   * LangGraph node entry point.
   * Updates PipelineState with retrieval decision and filtered segments.
   */
  async execute(state: PipelineState): Promise<Partial<PipelineState>> {
    const startTime = Date.now();
    const { query, sessionId, modelTier } = state;
    
    if (!query || typeof query !== 'string' || query.trim().length === 0) {
      throw new Error('Query is required for retrieval grader node');
    }

    try {
      // Step 1: Compute retrieval necessity score
      const gateScore = await this.scoreRetrievalNecessity(query);
      
      // Step 2: Determine initial decision
      let decision: RetrievalDecision;
      if (gateScore < this.config.retrieveThreshold) {
        decision = 'SKIP_RETRIEVE';
      } else {
        decision = 'RETRIEVE';
      }

      let segments: ContextSegment[] = [];
      let segmentScores: SegmentScore[] = [];
      let retryCount = 0;
      let rewrittenQuery: string | undefined;
      let stopReason: 'success' | 'max_rounds' | 'budget_exhausted' | 'rewrite_failed' | 'skipped' = 'skipped';

      // Step 3: If RETRIEVE or RETRIEVE_THEN_RETRY, retrieve and score segments
      if (decision === 'RETRIEVE' || decision === 'RETRIEVE_THEN_RETRY') {
        const result = await this.retrieveAndScore(query);
        segments = result.segments;
        segmentScores = result.scores;
        
        // Check if we need to retry (low average segment score)
        const avgScore = segmentScores.length > 0
          ? segmentScores.reduce((sum, s) => sum + s.relevanceScore, 0) / segmentScores.length
          : 0;
        
        if (decision === 'RETRIEVE' && avgScore < this.config.retrieveThreshold && this.config.maxRetryRounds > 0) {
          decision = 'RETRIEVE_THEN_RETRY';
        }
      }

      // Step 4: Handle RETRIEVE_THEN_RETRY with bounded retry
      if (decision === 'RETRIEVE_THEN_RETRY') {
        const retryResult = await this.retrieveWithRetry(query, segments, segmentScores);
        segments = retryResult.segments;
        segmentScores = retryResult.scores;
        retryCount = retryResult.retryCount;
        rewrittenQuery = retryResult.rewrittenQuery;
        stopReason = retryResult.stopReason;
      }

      // Step 5: Build decision record
      const decisionRecord = this.buildDecisionRecord({
        decision,
        query,
        rewrittenQuery,
        gateScore,
        segmentScores,
        retryCount,
        source: segments.length > 0 ? 'hybrid-rrf' : 'none',
        decisionReason: this.buildDecisionReason(decision, gateScore, segmentScores, retryCount, stopReason),
        sessionId,
        modelTier,
      });

      // Step 6: Log decision + update metrics
      this.logDecision(decisionRecord);
      this.metrics.recordDecision(decisionRecord);

      // Step 7: Return state update
      return {
        retrievalDecision: decision,
        retrievalGateScore: gateScore,
        retrievedSegments: segments,
        segmentScores,
        retrievalRetryCount: retryCount,
        retrievalDecisionLog: decisionRecord,
      };

    } catch (err) {
      // FAIL-OPEN: Grader error → RETRIEVE + log
      const errorMessage = err instanceof Error ? err.message : String(err);
      logger.warn('GRADE_ERROR → fail-open RETRIEVE', {
        error: errorMessage,
        queryHash: this.hashQuery(query),
        sessionId,
        fallbackDecision: 'RETRIEVE',
      });

      // Return minimal state to allow retrieval to proceed
      return {
        retrievalDecision: 'RETRIEVE',
        retrievalGateScore: 0,
        retrievedSegments: [],
        segmentScores: [],
        retrievalRetryCount: 0,
        retrievalDecisionLog: this.buildDecisionRecord({
          decision: 'RETRIEVE',
          query,
          gateScore: 0,
          segmentScores: [],
          retryCount: 0,
          source: 'fail-open',
          decisionReason: `Grader error: ${errorMessage}. Fail-open to RETRIEVE.`, 
          sessionId,
          modelTier,
        }),
      };
    }
  }

  // ... private methods below ...
}
```

#### 3.3.2 Retrieval Necessity Scoring (Heuristic)

```typescript
// Private method in RetrievalGraderNode

interface RetrievalNecessityFeatures {
  hasCodeIntent: boolean;
  hasDocIntent: boolean;
  hasFactSeekingIntent: boolean;
  isGreeting: boolean;
  isLocalFileOp: boolean;
  isPureCodingTask: boolean;
}

private scoreRetrievalNecessity(query: string): Promise<number> {
  return withTimeout(
    Promise.resolve(this.computeRetrievalNecessity(query)),
    this.config.graderTimeoutMs,
    'GRADE_TIMEOUT'
  );
}

private computeRetrievalNecessity(query: string): number {
  const features = this.extractFeatures(query);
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

private extractFeatures(query: string): RetrievalNecessityFeatures {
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

#### 3.3.3 Per-Segment Scoring (Reusing Faithfulness)

```typescript
// Private method in RetrievalGraderNode

private async retrieveAndScore(query: string): Promise<{ segments: ContextSegment[]; scores: SegmentScore[] }> {
  // Call ContextRetriever (hybrid search + RRF)
  const result = await this.retriever.retrieve(query, this.config.maxTopK ?? 10);
  
  // Convert RetrievalResult to ContextSegment[]
  const segments = this.resultToSegments(result);
  
  // Score each segment using faithfulness mechanism
  const scores = this.scoreSegments(query, segments);
  
  // Filter to included segments
  const filteredSegments = this.filterRelevantSegments(segments, scores);
  
  return { segments: filteredSegments, scores };
}

private scoreSegments(query: string, segments: ContextSegment[]): SegmentScore[] {
  const scores: SegmentScore[] = [];

  for (const segment of segments) {
    // Create pseudo-source citation from segment
    const pseudoSource: SourceCitation = {
      path: segment.sourceLabel.filePath,
      excerpt: segment.content,
    };

    // Reuse existing faithfulness: how well does segment cover the query?
    const { score } = computeFaithfulness(query, [pseudoSource]);
    
    const included = score >= this.config.segmentRelevanceThreshold;
    scores.push({
      segmentId: segment.id,
      sourceLabel: this.formatSourceLabel(segment.sourceLabel),
      relevanceScore: score,
      included,
    });
  }

  return scores;
}

private filterRelevantSegments(segments: ContextSegment[], scores: SegmentScore[]): ContextSegment[] {
  const includedIds = new Set(
    scores.filter(s => s.included).map(s => s.segmentId)
  );
  return segments.filter(s => includedIds.has(s.id));
}
```

#### 3.3.4 Bounded Re-Retrieval with Query Rewrite

```typescript
// Private method in RetrievalGraderNode

interface RetryResult {
  segments: ContextSegment[];
  scores: SegmentScore[];
  retryCount: number;
  rewrittenQuery?: string;
  stopReason: 'success' | 'max_rounds' | 'budget_exhausted' | 'rewrite_failed';
}

private async retrieveWithRetry(
  originalQuery: string,
  initialSegments: ContextSegment[],
  initialScores: SegmentScore[]
): Promise<RetryResult> {
  let currentQuery = originalQuery;
  let bestSegments = initialSegments;
  let bestScores = initialScores;
  let bestAvgScore = this.computeAvgScore(initialScores);
  let retryCount = 0;
  let tokensUsed = 0;

  while (retryCount < this.config.maxRetryRounds) {
    // Check if rewrite function is available
    if (!this.rewriteFn) {
      logger.warn('Query rewrite function unavailable, stopping retry', {
        retryCount,
        sessionId: 'unknown', // will be filled by caller
      });
      return { segments: bestSegments, scores: bestScores, retryCount, stopReason: 'rewrite_failed' };
    }

    // Rewrite query
    let rewrittenQuery: string;
    try {
      rewrittenQuery = await this.rewriteFn(currentQuery);
    } catch (err) {
      logger.warn('Query rewrite failed, stopping retry', {
        error: (err as Error).message,
        retryCount,
      });
      return { segments: bestSegments, scores: bestScores, retryCount, stopReason: 'rewrite_failed' };
    }

    // Re-retrieve with rewritten query
    const result = await this.retriever.retrieve(rewrittenQuery, this.config.maxTopK ?? 10);
    const segments = this.resultToSegments(result);
    const scores = this.scoreSegments(originalQuery, segments); // Score against ORIGINAL query
    const filteredSegments = this.filterRelevantSegments(segments, scores);

    // Track tokens for budget
    const tokensThisRound = this.estimateTokens(segments);
    tokensUsed += tokensThisRound;

    // Check if this round improved results
    const avgScore = this.computeAvgScore(scores);
    if (avgScore > bestAvgScore) {
      bestSegments = filteredSegments;
      bestScores = scores;
      bestAvgScore = avgScore;
    }

    retryCount++;

    // Check stop conditions
    const hasRelevantContent = filteredSegments.length > 0;
    if (hasRelevantContent && avgScore >= this.config.retrieveThreshold) {
      return { segments: bestSegments, scores: bestScores, retryCount, rewrittenQuery, stopReason: 'success' };
    }

    if (retryCount >= this.config.maxRetryRounds) {
      return { segments: bestSegments, scores: bestScores, retryCount, rewrittenQuery, stopReason: 'max_rounds' };
    }

    if (tokensUsed >= this.config.retryTokenBudget) {
      return { segments: bestSegments, scores: bestScores, retryCount, rewrittenQuery, stopReason: 'budget_exhausted' };
    }

    currentQuery = rewrittenQuery;
  }

  return { segments: bestSegments, scores: bestScores, retryCount, stopReason: 'max_rounds' };
}

private computeAvgScore(scores: SegmentScore[]): number {
  if (scores.length === 0) return 0;
  return scores.reduce((sum, s) => sum + s.relevanceScore, 0) / scores.length;
}

private estimateTokens(segments: ContextSegment[]): number {
  return segments.reduce((sum, s) => sum + s.tokenCount, 0);
}
```

#### 3.3.5 Decision Logging & False-Block Metric

```typescript
// extension/src/chat/engine/rag-grader-nodes.ts (continued)

/** Metrics class for false-block rate tracking */
export class RetrievalGateMetrics {
  private skipCount = 0;
  private falseBlockCount = 0;

  recordDecision(record: RetrievalDecisionRecord): void {
    if (record.decision === 'SKIP_RETRIEVE') {
      this.skipCount++;
    }
  }

  /** Called externally when a false block is confirmed (e.g., via user feedback or eval set) */
  recordFalseBlock(): void {
    this.falseBlockCount++;
  }

  getFalseBlockRate(): number {
    return this.skipCount > 0 ? this.falseBlockCount / this.skipCount : 0;
  }

  /** Exported for telemetry / Prometheus */
  getMetrics(): Record<string, number> {
    return {
      retrieval_gate_skip_total: this.skipCount,
      retrieval_gate_false_block_total: this.falseBlockCount,
      retrieval_gate_false_block_rate: this.getFalseBlockRate(),
    };
  }
}

// Private logging method in RetrievalGraderNode

private logDecision(record: RetrievalDecisionRecord): void {
  // Mask query per SA4E-463 before logging (PiiDetector, CredentialDetector)
  const maskedQuery = this.maskSensitiveContent(record.query);
  
  const logEntry = {
    level: 'info',
    component: 'RetrievalGraderNode',
    event: 'DECISION',
    sessionId: record.sessionId,
    queryHash: this.hashQuery(record.query),
    decision: record.decision,
    gateScore: record.gateScore,
    segmentScores: record.segmentScores.map(s => ({
      segmentId: s.segmentId,
      relevanceScore: s.relevanceScore,
      included: s.included,
    })),
    retryCount: record.retryCount,
    stopReason: record.decision === 'RETRIEVE_THEN_RETRY' ? 'retry' : 'none',
    timestamp: record.timestamp,
    modelTier: record.modelTier,
  };

  logger.info('Retrieval gate decision', logEntry);
}

private buildDecisionRecord(params: {
  decision: RetrievalDecision;
  query: string;
  rewrittenQuery?: string;
  gateScore: number;
  segmentScores: SegmentScore[];
  retryCount: number;
  source: string;
  decisionReason: string;
  sessionId: string;
  modelTier?: string;
}): RetrievalDecisionRecord {
  return {
    ...params,
    timestamp: new Date().toISOString(),
  };
}

private buildDecisionReason(
  decision: RetrievalDecision,
  gateScore: number,
  segmentScores: SegmentScore[],
  retryCount: number,
  stopReason: string
): string {
  switch (decision) {
    case 'SKIP_RETRIEVE':
      return `Score ${gateScore.toFixed(2)} < threshold ${this.config.retrieveThreshold}; no KB retrieval needed`;
    case 'RETRIEVE':
      return `Score ${gateScore.toFixed(2)} ≥ threshold ${this.config.retrieveThreshold}; retrieved ${segmentScores.filter(s => s.included).length}/${segmentScores.length} relevant segments`;
    case 'RETRIEVE_THEN_RETRY':
      return `Initial retrieval low relevance (avg ${this.computeAvgScore(segmentScores).toFixed(2)}); ${retryCount} retry round(s), stop: ${stopReason}`;
  }
}

private hashQuery(query: string): string {
  // Simple hash for log correlation (not cryptographic)
  let hash = 0;
  for (let i = 0; i < query.length; i++) {
    hash = ((hash << 5) - hash) + query.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(16).slice(0, 8);
}

private maskSensitiveContent(query: string): string {
  // Delegate to SA4E-463 masking utilities when available
  // For now, basic placeholder - full implementation in SA4E-463 integration
  return query
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[EMAIL]')
    .replace(/(api[_-]?key|password|secret|token)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
    .replace(/\b[A-Za-z0-9]{32,}\b/g, '[SECRET]');
}

private formatSourceLabel(label: SourceLabel): string {
  const parts = [label.filePath];
  if (label.page) parts.push(`p.${label.page}`);
  if (label.headingPath) parts.push(label.headingPath);
  parts.push(`chunk:${label.chunkId.slice(0, 8)}`);
  return parts.join(' > ');
}

private resultToSegments(result: RetrievalResult): ContextSegment[] {
  // Convert ContextRetriever output to ContextSegment[]
  // Assumes result.contextFiles[] have sourceLabel from SA4E-461
  return (result.contextFiles ?? []).map((file, idx) => ({
    id: `seg-${idx}-${Date.now()}`,
    content: file.content ?? '',
    sourceLabel: file.sourceLabel ?? { filePath: file.path, chunkId: `idx-${idx}` },
    tokenCount: file.tokenCount ?? 0,
    tier: result.tier ?? 'symbol',
  }));
}
```

### 3.4 ChatEngineAdapter Integration

The `ChatEngineAdapter` deps are extended to inject the `RetrievalGraderNode`:

```typescript
// extension/src/chat/engine/ChatEngineAdapter/deps.ts (MODIFIED)

export interface ChatEngineAdapterDeps {
  router: IMessageRouter;
  bridge: IPostMessageBridge;
  engine: PiWorkflowAdapter;
  streamAdapter: IStreamProtocolAdapter;
  contextManager: IContextManager;
  toolHandler: IToolHandler;
  sessionManager: ISessionManager;
  approvalGate?: ToolApprovalGate;
  commandPatternMatcher?: CommandPatternMatcher;
  diffTracker?: IDiffTracker;
  // 🆕 NEW: Retrieval grader node for chat subgraph
  retrievalGraderNode?: RetrievalGraderNode;
}
```

The node is wired into the chat subgraph via the PiWorkflowAdapter's graph builder (lazy loading). The node is added as the first node before `execute_tools`.

### 3.5 Sequence Diagram: Retrieval Gate Flow

```mermaid
sequenceDiagram
    participant User
    participant ChatWebview
    participant ChatEngineAdapter
    participant PiWorkflowAdapter
    participant RetrievalGraderNode
    participant ContextRetriever
    participant FaithfulnessModule
    participant CRAGRewrite
    participant ToolLoop
    participant VerificationLoop
    participant Logger

    User->>ChatWebview: Submit query
    ChatWebview->>ChatEngineAdapter: SEND_PROMPT
    ChatEngineAdapter->>PiWorkflowAdapter: invokeChat()
    PiWorkflowAdapter->>RetrievalGraderNode: execute(state) [BEFORE tool loop]
    
    RetrievalGraderNode->>RetrievalGraderNode: scoreRetrievalNecessity(query)
    alt Score < retrieveThreshold
        RetrievalGraderNode->>Logger: Log SKIP_RETRIEVE decision
        RetrievalGraderNode-->>PiWorkflowAdapter: {decision: SKIP_RETRIEVE, segments: []}
    else Score >= retrieveThreshold
        RetrievalGraderNode->>ContextRetriever: retrieve(query, topK)
        ContextRetriever->>ContextRetriever: Hybrid search (BM25+Vector+Graph → RRF)
        ContextRetriever-->>RetrievalGraderNode: RetrievalResult (segments + sourceLabels)
        
        loop For each segment
            RetrievalGraderNode->>FaithfulnessModule: computeFaithfulness(query, [segment])
            FaithfulnessModule-->>RetrievalGraderNode: {score, issues}
        end
        
        RetrievalGraderNode->>RetrievalGraderNode: Filter segments (score >= 0.6)
        
        alt Avg segment score < retrieveThreshold AND maxRetryRounds > 0
            RetrievalGraderNode->>CRAGRewrite: rewrite(query)
            CRAGRewrite-->>RetrievalGraderNode: rewrittenQuery
            RetrievalGraderNode->>ContextRetriever: retrieve(rewrittenQuery, topK)
            Note right of RetrievalGraderNode: Bounded by maxRetryRounds (2) + retryTokenBudget (2000)
            loop Retry rounds
                RetrievalGraderNode->>FaithfulnessModule: computeFaithfulness(originalQuery, [segment])
                RetrievalGraderNode->>RetrievalGraderNode: Check stop conditions
            end
        end
        
        RetrievalGraderNode->>Logger: Log RETRIEVE/RETRIEVE_THEN_RETRY decision + segmentScores
        RetrievalGraderNode-->>PiWorkflowAdapter: {decision, filteredSegments, segmentScores, retryCount}
    end
    
    PiWorkflowAdapter->>ToolLoop: Execute with filtered context (or empty if SKIP)
    ToolLoop->>VerificationLoop: verifyAfterExecuteTools(answer, sources)
    VerificationLoop->>FaithfulnessModule: computeFaithfulness(answer, sources)
    VerificationLoop-->>ToolLoop: VerifyResult
    ToolLoop-->>ChatEngineAdapter: Stream events
    ChatEngineAdapter-->>ChatWebview: ExtensionMessage[]
```

*[Edit in draw.io](diagrams/sequence-retrieval-gate.drawio)*

### 3.6 Class Diagram

```mermaid
classDiagram
    class RetrievalGraderNode {
        -config: RetrievalGateConfig
        -retriever: ContextRetriever
        -rewriteFn: QueryRewriteFn
        -metrics: RetrievalGateMetrics
        +execute(state: PipelineState): Promise<Partial<PipelineState>>
        -scoreRetrievalNecessity(query: string): Promise<number>
        -computeRetrievalNecessity(query: string): number
        -extractFeatures(query: string): RetrievalNecessityFeatures
        -retrieveAndScore(query: string): Promise<{segments, scores}>
        -scoreSegments(query, segments): SegmentScore[]
        -filterRelevantSegments(segments, scores): ContextSegment[]
        -retrieveWithRetry(query, segments, scores): Promise<RetryResult>
        -logDecision(record): void
        -buildDecisionRecord(params): RetrievalDecisionRecord
        -maskSensitiveContent(query): string
    }

    class RetrievalGateMetrics {
        -skipCount: number
        -falseBlockCount: number
        +recordDecision(record): void
        +recordFalseBlock(): void
        +getFalseBlockRate(): number
        +getMetrics(): object
    }

    class ContextRetriever {
        +retrieve(query: string, topK: number): Promise<RetrievalResult>
    }

    class FaithfulnessModule {
        +computeFaithfulness(answer: string, sources: SourceCitation[]): GradeResult
        +GROUNDING_MIN_TOKEN_COVERAGE: 0.6
    }

    class QueryRewriteFn {
        <<interface>>
        +(query: string): Promise<string>
    }

    RetrievalGraderNode --> ContextRetriever : uses
    RetrievalGraderNode --> FaithfulnessModule : reuses computeFaithfulness()
    RetrievalGraderNode --> QueryRewriteFn : coordinates with SA4E-470
    RetrievalGraderNode --> RetrievalGateMetrics : updates
    RetrievalGraderNode --> Logger : logs
```

*[Edit in draw.io](diagrams/class-retrieval-grader.drawio)*

---

## 4. Data Design

### 4.1 Logical Data Model

```mermaid
classDiagram
    class RetrievalDecisionRecord {
        +decision: RetrievalDecision
        +query: string
        +rewrittenQuery: string?
        +gateScore: number
        +segmentScores: SegmentScore[]
        +retryCount: number
        +source: string
        +decisionReason: string
        +timestamp: datetime
        +sessionId: string
        +modelTier: string?
    }

    class SegmentScore {
        +segmentId: string
        +sourceLabel: string
        +relevanceScore: number
        +included: boolean
    }

    class RetrievalGateConfig {
        +retrieveThreshold: number
        +segmentRelevanceThreshold: number
        +maxRetryRounds: number
        +retryTokenBudget: number
        +graderTimeoutMs: number
        +enableFalseBlockMetric: boolean
    }

    class ContextSegment {
        +id: string
        +content: string
        +sourceLabel: SourceLabel
        +tokenCount: number
        +tier: enum
    }

    class SourceLabel {
        +filePath: string
        +page: number?
        +headingPath: string?
        +chunkId: string
        +contentHash: string
    }

    RetrievalDecisionRecord *-- SegmentScore
    SegmentScore --> SourceLabel
    RetrievalGateConfig --> RetrievalDecisionRecord
    ContextSegment --> SourceLabel
```

*[Edit in draw.io](diagrams/data-model.drawio)*

### 4.2 PipelineState Schema Extensions

The `PipelineState` (LangGraph state) is extended with retrieval gate fields:

```typescript
// extension/src/pi-agent/types.ts

export interface PipelineState {
  // Existing fields...
  ticketKey: string;
  piSessionId: string;
  chatHistory: ChatMessage[];
  currentAgentId: string;
  toolCallCount: number;
  errors: string[];
  pipelineStatus: 'RUNNING' | 'COMPLETED' | 'ERROR' | 'PAUSED' | 'CANCELLED';
  threadState?: ThreadState;
  
  // NEW: Retrieval gate fields
  retrievalDecision?: RetrievalDecision;
  retrievalGateScore?: number;
  retrievedSegments?: ContextSegment[];
  segmentScores?: SegmentScore[];
  retrievalRetryCount?: number;
  retrievalDecisionLog?: RetrievalDecisionRecord;
}
```

### 4.3 Configuration Defaults

| Parameter | Default | Range | Description |
|-----------|---------|-------|-------------|
| `retrieveThreshold` | 0.5 | [0, 1] | Score ≥ this → RETRIEVE; < this → SKIP_RETRIEVE |
| `segmentRelevanceThreshold` | 0.6 | [0, 1] | Per-segment faithfulness threshold (GROUNDING_MIN_TOKEN_COVERAGE) |
| `maxRetryRounds` | 2 | [0, 5] | Maximum re-retrieval rounds |
| `retryTokenBudget` | 2000 | [0, 10000] | Token budget for re-retrieval |
| `graderTimeoutMs` | 2000 | [500, 10000] | Grader computation timeout |
| `enableFalseBlockMetric` | true | boolean | Enable false-block rate tracking |

Configuration is loaded from VS Code settings (`sdlcAgents.retrievalGate.*`) with defaults above.

### 4.4 Data Volume Estimates

| Metric | Estimate |
|--------|----------|
| Decisions per session | 10–50 |
| Segments per retrieval | 5–20 |
| Decision record size | ~2–5 KB |
| Log retention | 90 days |
| False-block metric cardinality | Low (single counter) |

No persistent storage for decision records — they are logged to structured output (stdout/file) and available via telemetry endpoint. Full audit trail relies on centralized log aggregation.

---

## 5. Interface Design

### 5.1 RetrievalGraderNode LangGraph Node Interface

| Aspect | Specification |
|--------|---------------|
| **Node ID** | `retrieval_grader` |
| **Position** | First node in chat subgraph, before `execute_tools` |
| **Input State** | `PipelineState` with `query`, `sessionId`, `modelTier`, `retrievalConfig` |
| **Output State** | Partial `PipelineState` update (see §3.2.3) |
| **Timeout** | `graderTimeoutMs` (default 2000ms) — enforced by `withTimeout` |
| **Error Handling** | Fail-open: returns `RETRIEVE` decision with error logged |

### 5.2 ContextRetriever Interface (Existing, Reused)

| Method | Signature |
|--------|-----------|
| `retrieve` | `async retrieve(query: string, topK: number): Promise<RetrievalResult>` |
| **RetrievalResult** | `{ query, intent, contextFiles: ContextFile[], totalTokens, tier, summary? }` |
| **ContextFile** | `{ path, content, sourceLabel, tokenCount, symbols? }` |
| **SourceLabel** | `{ filePath, page?, headingPath?, chunkId, contentHash }` (SA4E-461) |

### 5.3 Faithfulness Module Interface (Existing, Reused)

| Function | Signature |
|----------|-----------|
| `computeFaithfulness` | `computeFaithfulness(answer: string, sources: SourceCitation[]): GradeResult` |
| **GradeResult** | `{ score: number, issues: string[] }` — score clamped to [0,1] |
| **SourceCitation** | `{ path: string, line?: number, excerpt?: string }` |
| **Constant** | `GROUNDING_MIN_TOKEN_COVERAGE = 0.6` |

### 5.4 CRAG Query Rewrite Interface (SA4E-470 Coordination)

```typescript
// Shared function signature (to be implemented by SA4E-470)
export type QueryRewriteFn = (query: string) => Promise<string>;
```

**Contract:**
- Input: Current query string
- Output: Rewritten query string optimized for retrieval
- Timeout: Must complete within `graderTimeoutMs`
- Error: Throws → retry stops, logged as `rewrite_failed`

### 5.5 Decision Logging Interface

**Structured Log Entry (JSON):**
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
- `info`: Normal decisions (`DECISION`, `RETRY` success)
- `warn`: Fail-open, budget exhausted, rewrite unavailable, anomalies
- `error`: Invalid decision enum, unexpected exceptions

### 5.6 Metrics Exposure

**Telemetry Endpoint:** `GET /api/v1/metrics` (existing backend endpoint)

**Metrics:**
| Metric | Type | Description |
|--------|------|-------------|
| `retrieval_gate_skip_total` | Counter | Total `SKIP_RETRIEVE` decisions |
| `retrieval_gate_false_block_total` | Counter | Confirmed false blocks |
| `retrieval_gate_false_block_rate` | Gauge | `false_block_total / skip_total` |
| `retrieval_gate_retry_total` | Counter | Total retry rounds executed |
| `retrieval_gate_latency_ms` | Histogram | Gate execution latency (p50, p95, p99) |

---

## 6. Security Design

### 6.1 Threat Model

| Threat | Mitigation |
|--------|------------|
| **Secrets/PII in decision logs** | Query masking via SA4E-463 (PiiDetector, CredentialDetector) before logging; only `queryHash` in structured logs |
| **Prompt injection via query** | Query length capped at `MAX_QUERY_CHARS` (4096) in `QueryRouter`; retrieval necessity scoring uses heuristic, not LLM |
| **Data poisoning via segment content** | `computeFaithfulness` only reads segment content as source excerpt; path tokens excluded (SEC-328-01) |
| **Token budget exhaustion** | `retryTokenBudget` bounded; `SessionBudgetGate` remains last line of defense |
| **Infinite retry loop** | Hard limits: `maxRetryRounds` (default 2) + `retryTokenBudget` (default 2000) |
| **Grader DoS via timeout** | `graderTimeoutMs` (default 2000ms) enforced by `withTimeout`; fail-open on timeout |

### 6.2 Data Sensitivity Classification

| Data Type | Classification | Handling |
|-----------|---------------|----------|
| User query | Confidential | Masked per SA4E-463 before logging; `queryHash` only in structured logs |
| Retrieval decision | Internal | Audit trail; no sensitive content |
| Segment scores | Internal | Derived from query + context; no direct sensitive content |
| Source labels | Internal | File paths + chunk IDs; project-internal |
| False-block metric | Internal | Aggregated counter; no PII |

### 6.3 Audit Trail

| Event | Logged Fields | Retention | Business Reason |
|-------|--------------|-----------|-----------------|
| Retrieval gate decision | decision, gateScore, segmentScores[], retryCount, source, decisionReason, timestamp, sessionId, modelTier | 90 days | Auditability (BR-472-05), false-block rate (BR-472-06) |
| Grader error / fail-open | errorType, errorMessage, fallbackDecision, timestamp, sessionId | 90 days | Debugging, reliability tracking |
| Retry round executed | roundNumber, rewrittenQuery, tokensUsed, stopReason, timestamp | 90 days | Budget tracking, performance analysis |

**Security Control:** All logged queries MUST pass through SA4E-463 masking before persistence. No raw secrets/PII in logs.

### 6.4 Input Validation

| Input | Validation |
|-------|------------|
| `query` | Non-empty string, ≤ `MAX_QUERY_CHARS` (4096), trimmed |
| `sessionId` | Valid UUID format |
| `modelTier` | Must be `small` | `medium` | `large` | `unknown` |
| `retrievalConfig` | All numeric fields in valid ranges; thresholds in [0,1] |
| `segmentScores` | Scores clamped to [0,1] by `computeFaithfulness` sanitization |

---

## 7. Deployment Design

### 7.1 Build & Packaging

- **No new dependencies** — all code uses existing internal modules
- **No version bump** — version remains 1.56.0 (per C8)
- **No new assets** — TypeScript source only
- **Build command**: `npm run build` (existing)
- **Lint**: `npm run lint:lines` (enforces ≤200 lines/file, ≤20 SLOC/function)

### 7.2 Configuration

Retrieval gate configuration via VS Code settings:

```json
// package.json (extension) - configuration properties
{
  "sdlcAgents.retrievalGate.retrieveThreshold": {
    "type": "number",
    "default": 0.5,
    "description": "Score threshold for RETRIEVE vs SKIP_RETRIEVE decision"
  },
  "sdlcAgents.retrievalGate.segmentRelevanceThreshold": {
    "type": "number",
    "default": 0.6,
    "description": "Per-segment faithfulness threshold (GROUNDING_MIN_TOKEN_COVERAGE)"
  },
  "sdlcAgents.retrievalGate.maxRetryRounds": {
    "type": "integer",
    "default": 2,
    "description": "Maximum re-retrieval rounds for RETRIEVE_THEN_RETRY"
  },
  "sdlcAgents.retrievalGate.retryTokenBudget": {
    "type": "integer",
    "default": 2000,
    "description": "Token budget for re-retrieval attempts"
  },
  "sdlcAgents.retrievalGate.graderTimeoutMs": {
    "type": "integer",
    "default": 2000,
    "description": "Timeout for grader computation"
  },
  "sdlcAgents.retrievalGate.enableFalseBlockMetric": {
    "type": "boolean",
    "default": true,
    "description": "Enable false-block rate tracking"
  }
}
```

### 7.3 Feature Flag

The retrieval gate is **enabled by default** once deployed. Can be disabled via:
- Setting `sdlcAgents.retrievalGate.enabled = false` (falls back to legacy behavior: always RETRIEVE)
- This is a safety valve for rollback without code change

### 7.4 Rollback Plan

1. Disable via feature flag: `sdlcAgents.retrievalGate.enabled = false`
2. If flag not respected, revert `extension/src/chat/engine/rag-grader-nodes.ts` and `ChatEngineAdapter/deps.ts`
3. No database migrations — stateless node
4. No breaking changes to `PipelineState` — new fields are optional

---

## 8. Operational Design

### 8.1 Monitoring & Observability

| Aspect | Implementation |
|--------|----------------|
| **Decision Logging** | Structured JSON logs via `logger.info/warn/error` (see §5.5) |
| **Metrics** | Exposed via `RetrievalGateMetrics.getMetrics()` → telemetry endpoint |
| **Health Check** | No dedicated health check; gate is in-process. Failure manifests as fail-open RETRIEVE logs |
| **Alerting** | Alert on: `retrieval_gate_false_block_rate > 0.1` (10%), `grader_timeout_total > threshold` |
| **Tracing** | `queryHash` correlates gate decision with downstream retrieval/verification logs |

### 8.2 Logging Standards

- **Format**: Structured JSON (see §5.5)
- **Levels**: `info` (decisions), `warn` (fail-open, anomalies), `error` (exceptions)
- **Correlation**: `sessionId` + `queryHash` links gate → retrieval → verification
- **No sensitive content**: Queries masked per SA4E-463; only `queryHash` logged

### 8.3 Error Handling Matrix

| Scenario | Severity | System Behavior | Log Event |
|----------|----------|-----------------|-----------|
| Grader timeout | Warning | Fail-open → RETRIEVE; proceed to tool loop | `GRADE_TIMEOUT`, queryHash, sessionId, fallbackDecision=RETRIEVE |
| Grader error (exception) | Warning | Fail-open → RETRIEVE; proceed to tool loop | `GRADE_ERROR`, errorMessage, queryHash, sessionId, fallbackDecision=RETRIEVE |
| Invalid decision enum | Error | Fail-open → RETRIEVE; log anomaly | `INVALID_DECISION`, rawDecision, queryHash, sessionId |
| Retrieval returns 0 segments | Info | Log empty; follow CRAG fallback (SA4E-470) | `EMPTY_RETRIEVAL`, queryHash, source, sessionId |
| Query rewrite unavailable | Warning | Stop retry; log `rewrite_failed`; proceed with best context | `REWRITE_UNAVAILABLE`, retryCount, sessionId |
| Round limit exceeded | Info | Stop retry; log `max_rounds`; proceed with best context | `MAX_ROUNDS_EXCEEDED`, retryCount, sessionId |
| Token budget exhausted | Warning | Stop retry; log `budget_exhausted`; proceed with best context | `BUDGET_EXHAUSTED`, tokensUsed, retryCount, sessionId |
| Segment score out of range | Warning | Clamp to [0,1]; log anomaly; exclude if below threshold | `SCORE_ANOMALY`, rawScore, segmentId, sessionId |

### 8.4 Performance Targets

| Metric | Target |
|--------|--------|
| Gate execution latency (p95) | ≤ 500ms |
| Retrieval necessity scoring | ≤ 50ms |
| Per-segment scoring (10 segments) | ≤ 200ms |
| Retry round (including rewrite) | ≤ 2000ms |
| Memory overhead | < 10 MB per session |

---

## 9. Testing Strategy

### 9.1 Test Architecture (E2E)

Per the project's test structure:

| Test Type | Location | Framework |
|-----------|----------|-----------|
| Unit tests | `extension/src/**/*.test.ts` | Vitest |
| Integration tests | `extension/src/pi-agent/__tests__/*.integration.test.ts` | Vitest |
| E2E-API tests | `extension/src/__tests__/*.e2e.test.ts` | Vitest (against running server) |
| E2E-UI tests | `extension/src/__tests__/*.ui.e2e.test.ts` | Playwright |

**Reusable E2E Components (from existing test infrastructure):**
- **Test server setup**: `extension/src/__tests__/helpers/e2e-backend.helpers.ts` — starts backend, creates test KB
- **Auth helpers**: `extension/src/__tests__/helpers/workspace-test-helpers.ts` — login, JWT generation
- **Chat helpers**: `extension/src/__tests__/helpers/workspace-test-helpers.ts` — send prompt, wait for response
- **Assertion helpers**: `extension/src/__tests__/helpers/size-metrics.ts` — token counts, line counts

**New Helpers Needed for SA4E-472:**
- `createRetrievalGraderNode(config?, retriever?, rewriteFn?)` — factory for unit tests
- `mockContextRetriever(segments)` — mock retriever returning controlled segments
- `mockQueryRewrite(query)` — mock CRAG rewrite function
- `assertDecisionRecord(record, expectedDecision)` — validate decision record structure
- `assertSegmentScores(scores, expectedIncluded)` — validate segment filtering

### 9.2 Unit Test Scenarios (Per FSD §10.1)

| TC ID | Scenario | Key Assertions |
|-------|----------|----------------|
| TC-472-01 | Greeting query → SKIP_RETRIEVE | `decision=SKIP_RETRIEVE`, `gateScore < 0.5`, no retriever call |
| TC-472-02 | Pure coding task → SKIP_RETRIEVE | `decision=SKIP_RETRIEVE`, no retriever call |
| TC-472-03 | Local file op → SKIP_RETRIEVE | `decision=SKIP_RETRIEVE`, no retriever call |
| TC-472-04 | Fact-seeking query → RETRIEVE | `decision=RETRIEVE`, retriever called, segments scored |
| TC-472-05 | Code intent query → RETRIEVE | `decision=RETRIEVE`, retriever called |
| TC-472-06 | Low segment scores → RETRIEVE_THEN_RETRY | `decision=RETRIEVE_THEN_RETRY`, rewrite called, re-retrieve ≤ 2 rounds |
| TC-472-07 | Retry succeeds → relevant segments | `retryCount=1`, `stopReason=success`, segments included |
| TC-472-08 | Retry max rounds → stop with best | `retryCount=2`, `stopReason=max_rounds`, best segments used |
| TC-472-09 | Retry budget exhausted → stop | `retryCount≤2`, `stopReason=budget_exhausted` |
| TC-472-10 | Grader timeout → fail-open | `decision=RETRIEVE`, log `GRADE_TIMEOUT`, fallback logged |
| TC-472-11 | Grader error → fail-open | `decision=RETRIEVE`, log `GRADE_ERROR`, fallback logged |
| TC-472-12 | Per-segment scoring filters irrelevant | Only segments with score ≥ 0.6 included |
| TC-472-13 | False-block metric increments on SKIP | `skipCount++`, `falseBlockRate` computable |
| TC-472-14 | Decision log has no sensitive content | Logged `queryHash` only; raw secret not in log |
| TC-472-15 | Regression: verification-loop tests green | All existing tests pass |
| TC-472-16 | Regression: loop-guard tests green | All existing tests pass |
| TC-472-17 | Integration: full chat flow with gate | Gate executes, decision logged, answer generated |
| TC-472-18 | Documentation sync check | Langgraph-Module-Reference.md mentions rag-grader-nodes.ts |

### 9.3 Test Data Requirements

- **Vietnamese paraphrase set** (shared with SA4E-461/470) for retrieval necessity scoring validation
- **Irrelevant segment fixtures** for per-segment filtering tests
- **Query rewrite fixtures** (coordinated with SA4E-470) for retry tests
- **Timeout/error injection** for fail-open tests

### 9.4 Evidence Collection

Per BRD §3.3 C7 and Implementation Plan: evidence must come from real build; save under `documents/KB-RAG-PIPELINE/evidence/phase-2-self-rag/`.

Required evidence artifacts:
1. Unit test run output (all green)
2. Integration test run output (all green)
3. Regression test run output (verification-loop, loop-guard, CircuitBreaker all green)
4. Real chat session screenshot showing gate decision in logs
5. Metrics endpoint output showing `retrieval_gate_*` counters
6. Log sample showing structured decision entry with `queryHash` (no secrets)

---

## 10. Migration & Rollback

### 10.1 Migration Plan

| Step | Action | Rollback |
|------|--------|----------|
| 1 | Create `extension/src/chat/engine/rag-grader-nodes.ts` | Delete file |
| 2 | Add `RetrievalDecisionRecord`, `SegmentScore`, `RetrievalGateConfig` to `extension/src/pi-agent/types.ts` | Revert types.ts |
| 3 | Add `retrievalGraderNode` to `ChatEngineAdapterDeps` | Revert deps.ts |
| 4 | Wire node into chat subgraph via PiWorkflowAdapter graph builder | Remove node from graph |
| 5 | Add VS Code settings for retrieval gate config | Remove settings |
| 6 | Update `Langgraph-Module-Reference.md` to match implementation | Revert doc |
| 7 | Run full test suite (unit + integration + regression) | N/A |

**No database migrations required** — the gate is stateless and in-process.

### 10.2 Rollback Triggers

- False-block rate > 10% in production (configurable threshold)
- Gate latency p95 > 2s consistently
- Critical bug in segment scoring causing answer quality regression
- Security finding: secrets leaked in logs

### 10.3 Rollback Procedure

1. **Immediate**: Set `sdlcAgents.retrievalGate.enabled = false` via VS Code settings (no restart needed)
2. **If flag fails**: Revert git commits for steps 1–6 above
3. **Verify**: Run regression suite (verification-loop, loop-guard, CircuitBreaker)
4. **Communicate**: Notify SM and stakeholders

---

## 11. Traceability Matrix (FSD FR → TDD Components)

| FSD Section | FR ID | Description | TDD Section | Component |
|-------------|-------|-------------|-------------|-----------|
| §3.1.1 | FR-1 | Retrieval grader node exists with correct name/location | §3.3, §3.1 | `rag-grader-nodes.ts` |
| §3.1.2 | FR-2 | Gate decides SKIP_RETRIEVE for KB-unneeded queries | §3.3.2, §5.1 | `scoreRetrievalNecessity()` |
| §3.1.2 | FR-3 | Gate decides RETRIEVE for KB-needed queries | §3.3.2, §5.1 | `scoreRetrievalNecessity()` |
| §3.1.2 | FR-4 | Gate decides RETRIEVE_THEN_RETRY on low segment scores | §3.3.4 | `retrieveWithRetry()` |
| §3.2 | FR-5 | Per-segment relevance scoring reuses faithfulness | §3.3.3 | `scoreSegments()` +
| §3.2 | FR-6 | Irrelevant segments excluded from final context | §3.3.3 | `filterRelevantSegments()` |
| §3.3 | FR-7 | Bounded re-retrieval with query rewrite | §3.3.4 | `retrieveWithRetry()` |
| §3.3 | FR-8 | Retry bounded by maxRetryRounds | §3.3.4 | `maxRetryRounds` check |
| §3.3 | FR-9 | Retry bounded by retryTokenBudget | §3.3.4 | `retryTokenBudget` check |
| §3.4 | FR-10 | Decision logging (skip/retrieve/retry) | §3.3.5 | `logDecision()` |
| §3.4 | FR-11 | False-block rate metric | §3.3.5 | `RetrievalGateMetrics` |
| §3.4 | FR-12 | No sensitive content in logs | §6.3, §8.3 | `maskSensitiveContent()` |
| §5.1 | FR-13 | Integration with ContextRetriever (SA4E-461) | §5.2 | `ContextRetriever.retrieve()` |
| §5.2 | FR-14 | Integration with Faithfulness module (reuse) | §5.3 | `computeFaithfulness()` |
| §5.3 | FR-15 | Integration with CRAG rewrite (SA4E-470) | §5.4 | `QueryRewriteFn` |
| §5.4 | FR-16 | Answer verification unchanged | §2.2 | `VerificationLoop` |
| §5.5 | FR-17 | Loop guards unchanged | §2.2 | `TurnBudgetGuard` etc. |
| §6.1.1 | FR-18 | Processing steps 1–10 executed in order | §3.3 | `execute()` method |
| §6.1.2 | FR-19 | Retrieval necessity scoring heuristic | §3.3.2 | `computeRetrievalNecessity()` |
| §7.3 | FR-20 | Audit trail with 90-day retention | §6.3 | Structured logging |
| §8 | FR-21 | Performance: gate ≤ 500ms p95 | §8.4 | Timeout + bounded loops |
| §8 | FR-22 | Zero regression on existing tests | §9.2 | TC-472-15, TC-472-16 |
| §9.1 | FR-23 | Error scenarios handled per matrix | §8.3 | Error handling matrix |
| §10.1 | TC-472-01 to TC-472-18 | All test scenarios covered | §9.2 | Test scenarios table |

---

## 12. E2E Test Architecture (for DEV Agent)

### 12.1 Framework & Language

- **Framework**: vitest (E2E-API) + Playwright (E2E-UI)
- **Language**: TypeScript (match project's main language)
- **API test client**: fetch / Hono `app.request()` against running server
- **Note**: Tests live in `extension/src/__tests__/` and `extension/src/pi-agent/__tests__/`. All test code MUST use TypeScript to share types and utilities.

### 12.2 Test Structure

- Unit tests: `extension/src/chat/engine/__tests__/rag-grader-nodes.test.ts`
- Integration tests: `extension/src/pi-agent/__tests__/retrieval-gate.integration.test.ts`
- E2E-API tests: `extension/src/__tests__/retrieval-gate.e2e.test.ts`
- E2E-UI tests: `extension/src/__tests__/retrieval-gate.ui.e2e.test.ts` (Playwright)

### 12.3 Reusable Components

- **e2e setup**: `extension/src/__tests__/helpers/e2e-backend.helpers.ts` — starts backend, creates test KB, health check
- **Auth helpers**: `extension/src/__tests__/helpers/workspace-test-helpers.ts` — login, JWT generation
- **Chat helpers**: `extension/src/__tests__/helpers/workspace-test-helpers.ts` — send prompt, wait for response, assert stream events
- **Fixtures**: Vietnamese paraphrase set, irrelevant segment fixtures, query rewrite fixtures

### 12.4 E2E-API Test Design for Self-RAG Gate

- File: `retrieval-gate.e2e.test.ts`
- Test cases: TC-472-01 through TC-472-18 (see §9.2)
- Auth setup: Use existing `login()` helper from workspace-test-helpers.ts to get admin JWT
- Data cleanup: Use existing `cleanupTestData()` helper; each test creates isolated session

### 12.5 E2E-UI Test Design for Self-RAG Gate

- File: `retrieval-gate.ui.e2e.test.ts`
- New helpers needed: `waitForGateDecisionLog(sessionId, expectedDecision)` — polls logs for decision record
- Reused helpers: `openChatWebview()`, `sendPrompt(text)`, `waitForAnswer()`
- CSS selectors: `.chat-message`, `.stream-event`, `[data-testid=gate-decision]` (if UI exposes gate decision)

---

## 13. Diagrams

| Diagram | File | Description |
|---------|------|-------------|
| Architecture | `diagrams/architecture.drawio` | High-level component diagram |
| Deployment | `diagrams/deployment.drawio` | Deployment architecture |
| Sequence | `diagrams/sequence-retrieval-gate.drawio` | Retrieval gate flow sequence |
| Class | `diagrams/class-retrieval-grader.drawio` | Class diagram |
| Data Model | `diagrams/data-model.drawio` | Logical data model |

All diagrams exported to PNG and embedded in this document. Source `.drawio` files editable in draw.io.

---

**End of TDD**

## Addendum 2026-12-24 — thiết kế as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Module: `extension/src/chat/engine/rag-grader-nodes.ts, chat/engine/rag-grader/*, pi-agent/models/RetrievalGate.ts, pi-workflow/session-host/create-host-surface.ts` (`M/` = `backend/src/modules/memory/`).
- Wave B2 (684355d4), nối vào đường turn production (7ab9bf29).
- Mọi tính năng kbRag đọc cấu hình qua `getKbRag()` (không đọc `process.env` trực tiếp); thứ tự ưu tiên env > admin > default.

![Luồng cấu hình kbRag](diagrams/kbrag-config-flow.png)

### Diagram Index (Addendum)

| # | Diagram | Image | Source (editable) |
|---|---|---|---|
| 1 | Luồng cấu hình kbRag (màn hình → PATCH → history/audit → EventBus → store → tính năng) | [kbrag-config-flow.png](diagrams/kbrag-config-flow.png) | [kbrag-config-flow.drawio](diagrams/kbrag-config-flow.drawio) |

