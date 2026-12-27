# Technical Design Document (TDD)
## SDLC-Agents-4-Enterprise -- SA4E-470: Generalized CRAG for KB -- Retrieval Evaluator + Query Rewrite + Extended Fallback (Not Pega-Only)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-470 |
| Title | [P1] CRAG tong quat cho KB: Retrieval Evaluator + Query Rewrite + Fallback mo rong (khong chi Pega) |
| Parent Epic | SA4E-459 -- KB RAG Pipeline: Data Preparation -> Retrieval -> Generation + Anti-Hack Hardening |
| Wave | 3 -- runs in parallel with SA4E-469 (reranker) and SA4E-471 (doc-graph) |
| Author | SA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft -- technical design for SM review |
| Source Documents | BRD: documents/SA4E-470/BRD.md, FSD: documents/SA4E-470/FSD.md |
| Release Constraints | Version remains 1.56.0; production sa4e_db vector/KB data remains zero-write until User approval; UAT (sa4e_db_uat) is the only writable environment |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | SA Agent | Initial TDD from BRD v1.0 + FSD v1.0 with codebase re-anchoring (K10) and output-contract design (K11) |

---

## Sign-Off

| Role | Name | Signature and Date |
|------|------|-------------------|
| SM / Release Owner | | I confirm this TDD satisfies all BRD/FSD requirements and is ready for implementation |
| SA | | I confirm the design reflects actual codebase patterns and re-anchored integration points |

---

## 1. Introduction

### 1.1 Purpose

This Technical Design Document (TDD) specifies the technical architecture and implementation design for the Corrective RAG (CRAG) subsystem -- the 4th of the 7 RAG types assessed in IMPLEMENTATION_PLAN.md section 3.5.2. The CRAG subsystem adds a retrieval-quality evaluation step that decides whether to accept retrieved context, rewrite the query and retry, or fall back to alternative retrieval sources -- all before the generation phase.

### 1.2 Scope

In Scope (from BRD section 3.1 / FSD section 1.2):

1. Retrieval Evaluator -- scores relevance of retrieved context against a configurable threshold; logs score on every corrective-path search
2. Query Rewrite -- generates query variants when evaluator rates context weak; bounded by round limit and token budget; each round logged
3. Threshold-Triggered Fallback -- fallback activates on relevance threshold, not only zero hits; weak (non-zero) results also evaluated
4. Secondary Fallback Chain -- fixed order: KB semantic -> code_search/search_symbols -> kb_graph_query; source used is logged
5. Poor-Context Policy -- retry with rewritten query -> widen sources -> return "khong du du lieu" with reason; shared with SA4E-462 (generation)
6. Remove Silent Empty Results -- every not-found case returns concrete reason + sources tried; Pega-only gate removed

Out of Scope (from BRD section 3.2 / FSD section 1.2):

- Agentic RAG changes (MCP tools, loop-guard, CircuitBreaker, token budget)
- Generation-side answer policy (SA4E-462, Wave 4)
- Self-RAG gate (SA4E-472, Wave 5)
- Reranker (SA4E-469)
- Doc-graph backfill/edge lifecycle/multi-hop (SA4E-471)
- New embedding model, vector schema, chunking changes
- Any write to production sa4e_db vector/KB data (ZERO-WRITE until User approval)
- Release engineering (version stays 1.56.0)

### 1.3 Technology Stack

| Layer | Technology | Version | Notes |
|-------|------------|---------|-------|
| Runtime | Node.js | 22.23.4 | LTS |
| Language | TypeScript | 5.5.0 | Strict mode, ES2022 modules |
| HTTP Framework | Hono | 4.13.14 | @hono/node-server |
| MCP SDK | @modelcontextprotocol/sdk | 1.32.1 | Tool registration + transport |
| Database | PostgreSQL (prod) / better-sqlite3 (dev) | 8.23.0 / 6.0.1 | Knex 3.3.0 for migrations |
| Vector Search | pgvector + HNSW (ANN) | -- | SA4E-467 Wave 0 |
| Embedding | ONNX Runtime (transformers.js) | @huggingface/transformers 4.3.1 | Xenova/paraphrase-multilingual-MiniLM-L12-v2, 384 dims |
| Logging | Pino | 9.14.0 | Structured JSON |
| Validation | Zod | 4.6.6 | Schema validation |
| Testing | Vitest | 4.1.9 | Unit + integration + E2E |
| Property-based | fast-check | 4.9.0 | PBT for isolation guarantees |

### 1.4 Design Principles and Constraints

| ID | Principle / Constraint | Source |
|----|------------------------|--------|
| D-01 | Fail-closed isolation -- every CRAG leg binds project/scope predicate; no cross-tenant results | Constraint K3, Wave 2 SEC-461 |
| D-02 | Bounded loops -- rewrite rounds <= configured max; total rewrite cost within token budget; LLM grader optional (heuristic default) | Constraint K4 |
| D-03 | H6 non-exposure discipline -- entire corrective path rides behind same hybrid flag gate (dark by default); no new unauthenticated route | Constraint K5 |
| D-04 | No PII/secrets in logs -- masking before logging/embedding (B-19) | Constraint K6 |
| D-05 | Audit all CRAG decisions -- actor attribution on governed SEARCH audit (B-22) | Constraint K7 |
| D-06 | Composite score remains tie-breaker -- CRAG does not re-rank; CompositeScorer preserved | AC-D.7, Constraint K6 |
| D-07 | Output contract change is governed -- removing bare No knowledge found changes mem_search response shape; new structured envelope must be decided with SM approval | Constraint K11 |
| D-08 | File ownership (Wave 3) -- SA4E-470 owns new files; shared files coordinated via RUN-LOG with explicit pathspec commits | Constraint K8 |
| D-09 | Re-anchor stale plan paths -- IMPLEMENTATION_PLAN.md lists modules/memory/search/hybrid-search.ts (does not exist); actual integration point is engine/hybrid/ (Wave 2) | Constraint K10 |
| D-10 | Zero-write prod -- no schema/data writes to sa4e_db without User approval; UAT only | Constraint K2 |

### 1.5 Key Integration Points (Re-anchored from K10)

| Plan Path (Stale) | Actual Path (Wave 2) | Integration Purpose |
|-------------------|----------------------|---------------------|
| modules/memory/search/hybrid-search.ts | engine/hybrid/HybridSearchService.ts | CRAG consumes RRF-fused, source-labelled context as evaluator input |
| -- | engine/hybrid/types.ts | HybridSearchResult, HybridResult with matchType, contributing, compositeScore |
| -- | engine/hybrid/hybrid-config.ts | isHybridSearchEnabled() H6 flag gate |
| -- | dispatchers/search.ts:75-105 | runHybridSearch() entry point for CRAG hook |
| -- | dispatchers/graph-fallback.ts | Remove Pega-only gate; generalize kb_graph_query fallback |

---

## 2. System Architecture

### 2.1 High-Level Architecture

```mermaid
graph TB
    subgraph "Client Layer"
        User[User / VS Code Extension]
        Agent[Agent / MCP Client]
    end

    subgraph "API Gateway"
        Dispatcher[MemoryToolDispatcher dispatchers/dispatcher.ts]
        SearchTool[mem_search tool dispatchers/search.ts]
    end

    subgraph "Wave 2 Hybrid Retrieval (Existing)"
        HybridSvc[HybridSearchService engine/hybrid/HybridSearchService.ts]
        VectorLeg[VectorLeg engine/hybrid/legs/VectorLeg.ts]
        BM25Leg[Bm25Leg engine/hybrid/legs/Bm25Leg.ts]
        GraphLeg[GraphLeg engine/hybrid/legs/GraphLeg.ts]
        Fusion[RrfFusionStage engine/hybrid/RrfFusionStage.ts]
        FilterPipe[HybridFilterPipeline engine/hybrid/HybridFilterPipeline.ts]
        Packager[ContextPackager engine/hybrid/ContextPackager.ts]
        Composite[CompositeScorer evolution/CompositeScorer.ts]
    end

    subgraph "SA4E-470 CRAG Subsystem (NEW)"
        Evaluator[RetrievalEvaluator search/retrieval-evaluator.ts]
        Rewriter[QueryRewriter search/query-rewriter.ts]
        FallbackChain[FallbackChain search/fallback-chain.ts]
    end

    subgraph "Fallback Sources (Ordered Chain)"
        KBSemantic[KB Semantic Search Pure Vector Similarity]
        CodeSearch[code_search / search_symbols engine/tools/code-search.ts]
        KBGraph[kb_graph_query modules/kb-graph/service/index.ts]
    end

    subgraph "Data Stores"
        VectorDB[(Vector DB sa4e_db / sa4e_db_uat)]
        GraphDB[(Graph DB Pega Rules + KB)]
        CodeIndex[(Code Index TypeScript AST)]
    end

    subgraph "Cross-Cutting"
        Audit[Audit Logger security/governed-audit.ts]
        Embedding[EmbeddingService engine/parsers/embedding/EmbeddingService.ts]
        Config[Config / Feature Flags engine/hybrid/hybrid-config.ts]
    end

    User --> Dispatcher
    Agent --> Dispatcher
    Dispatcher --> SearchTool
    SearchTool -.->|H6 ON| HybridSvc
    SearchTool -.->|H6 OFF| LegacyPath[Legacy FTS + Composite]
    
    HybridSvc --> VectorLeg
    HybridSvc --> BM25Leg
    HybridSvc --> GraphLeg
    VectorLeg --> VectorDB
    BM25Leg --> VectorDB
    GraphLeg --> GraphDB
    
    HybridSvc --> Fusion
    Fusion --> FilterPipe
    FilterPipe --> Packager
    Packager -.-> Composite
    
    HybridSvc -.->|RRF-fused results| Evaluator
    Evaluator -->|PASS| Results[Return Results + Metadata]
    Evaluator -.->|FAIL| Rewriter
    Rewriter -->|Rewritten Query| HybridSvc
    Rewriter -.->|Exhausted| FallbackChain
    FallbackChain --> KBSemantic
    KBSemantic -.->|No Results| CodeSearch
    CodeSearch -.->|No Results| KBGraph
    KBGraph -.->|No Results| Refusal[Structured Refusal]
    
    KBSemantic --> VectorDB
    CodeSearch --> CodeIndex
    KBGraph --> GraphDB
    
    Evaluator -.-> Audit
    Rewriter -.-> Audit
    FallbackChain -.-> Audit
    Refusal -.-> Audit
    
    HybridSvc --> Embedding
    Evaluator --> Embedding
    Rewriter --> Embedding
    
    SearchTool --> Config
    HybridSvc --> Config
    Evaluator --> Config
    Rewriter --> Config
    FallbackChain --> Config
```

### 2.2 Component Responsibilities

| Component | File | Responsibility | Owner |
|-----------|------|----------------|-------|
| MemoryToolDispatcher | dispatchers/dispatcher.ts | Routes mem_search to handler; OCP registry | Wave 2 |
| handleSearch | dispatchers/search.ts | Entry point; H6 gate; routes to hybrid or legacy; wires CRAG | SA4E-470 (modify) |
| HybridSearchService | engine/hybrid/HybridSearchService.ts | RRF fusion + source labels + composite + packaging | Wave 2 (SA4E-461) |
| RetrievalEvaluator | search/retrieval-evaluator.ts | NEW -- Scores relevance vs threshold; logs verdict | SA4E-470 |
| QueryRewriter | search/query-rewriter.ts | NEW -- Generates bounded variants; logs each round | SA4E-470 |
| FallbackChain | search/fallback-chain.ts | NEW -- Executes fixed-order fallback legs; logs source used | SA4E-470 |
| GraphFallback (generalized) | dispatchers/graph-fallback.ts | MODIFY -- Remove isPegaQuery() gate; project-scoped label search + 1-hop | SA4E-470 / SA4E-471 |
| CompositeScorer | evolution/CompositeScorer.ts | Tie-breaker (temporal/confidence/superseded/outcome/predictive) | Wave 2 (preserved) |
| EmbeddingService | engine/parsers/embedding/EmbeddingService.ts | ONNX embeddings (384-dim) with hash fallback | Wave 0 |
| Governed Audit | security/governed-audit.ts | Actor-attributed audit rows for all CRAG decisions | Wave 1 (B-22) |

### 2.3 Deployment Architecture

```mermaid
graph TB
    subgraph "Production (sa4e_db -- ZERO-WRITE)"
        ProdAPI[Backend API :3000]
        ProdVector[(PostgreSQL + pgvector)]
        ProdGraph[(Graph Tables)]
    end

    subgraph "UAT (sa4e_db_uat -- WRITABLE)"
        UAT_API[Backend API :3001]
        UAT_Vector[(PostgreSQL + pgvector)]
        UAT_Graph[(Graph Tables)]
    end

    subgraph "Development"
        Dev_API[Backend API :3002]
        Dev_SQLite[(better-sqlite3)]
        Dev_Graph[(Graph Tables)]
    end

    ProdAPI -.->|H6=OFF| ProdVector
    UAT_API -.->|H6=ON| UAT_Vector
    Dev_API -.->|H6=ON| Dev_SQLite
    
    Config[KB_HYBRID_SEARCH_ENABLED=1] -.-> UAT_API
    Config -.-> Dev_API
```

**Environment Configuration:**

| Environment | KB_HYBRID_SEARCH_ENABLED | CRAG Active | Writable Vector/KB |
|-------------|--------------------------|-------------|-------------------|
| Production | 0 (default) | No | ZERO-WRITE |
| UAT | 1 | Yes | Yes |
| Development | 1 | Yes | Yes (SQLite) |

---

## 3. Detailed Design

### 3.1 Package Structure

backend/src/modules/memory/
+-- search/                          # NEW: CRAG subsystem (SA4E-470)
|   +-- retrieval-evaluator.ts       # Evaluator service + heuristic + LLM grader
|   +-- query-rewriter.ts            # Bounded rewrite loop + strategies
|   +-- fallback-chain.ts            # Fixed-order fallback chain executor
|   +-- types.ts                     # Shared CRAG types (input/output/trace)
|   +-- config.ts                    # CRAG configuration (threshold, budgets, flags)
|   +-- __tests__/
|       +-- retrieval-evaluator.test.ts
|       +-- query-rewriter.test.ts
|       +-- fallback-chain.test.ts
|       +-- crag-integration.test.ts
+-- dispatchers/
|   +-- search.ts                    # MODIFY: wire CRAG after hybrid/legacy
|   +-- graph-fallback.ts            # MODIFY: remove Pega gate, generalize
+-- engine/hybrid/                   # Wave 2 (SA4E-461) -- integration point
|   +-- HybridSearchService.ts       # RRF fusion + source labels
|   +-- types.ts                     # HybridSearchResult, HybridResult
|   +-- hybrid-config.ts             # H6 flag: isHybridSearchEnabled()
+-- evolution/
|   +-- CompositeScorer.ts           # Tie-breaker (preserved, not modified)
+-- security/
    +-- governed-audit.ts            # Actor-attributed audit (B-22)

### 3.2 Retrieval Evaluator Design

File: backend/src/modules/memory/search/retrieval-evaluator.ts

#### 3.2.1 Interface

```typescript
// backend/src/modules/memory/search/types.ts (shared)

export interface EvaluatorInput {
  query: string;
  fusedResults: HybridResult[];      // From HybridSearchService
  threshold: number;                 // Configurable (default 0.65)
  mode?: 'heuristic' | 'llm';        // Default: 'heuristic'
  projectId: string;                 // For audit + embedding cache
}

export interface EvaluatorOutput {
  score: number;                     // 0-1 relevance score
  verdict: 'PASS' | 'FAIL';          // score >= threshold
  threshold: number;                 // Threshold used
  mode: string;                      // Actual mode used
  breakdown?: HeuristicBreakdown;    // For debugging/observability
}

export interface HeuristicBreakdown {
  cosineSimilarity: number;          // 0.6 weight
  rankBonus: number;                 // 0.2 weight
  matchTypeDiversity: number;        // 0.2 weight
}
```

#### 3.2.2 Heuristic Scoring Formula (BR-EVAL-01)

score = 0.6 * cosineSim(queryEmb, resultCentroid)
      + 0.2 * (1 - rankPosition / maxRank)
      + 0.2 * (uniqueMatchTypes / totalResults)

Where:
- cosineSimilarity: Query embedding vs centroid of result embeddings (using EmbeddingService.cosineSimilarity)
- rankBonus: Higher for top-ranked results (1 - position/maxResults)
- matchTypeDiversity: Ratio of unique matchType values to result count (encourages multi-leg coverage)

#### 3.2.3 LLM Grader (Optional, Budgeted)

```typescript
async function llmGradeRelevance(query: string, results: HybridResult[]): Promise<number> {
  // Timeout: 2s hard limit (BR-EVAL-04)
  // Token budget: 200 tokens per evaluation (BR-EVAL-04)
  // On ANY failure (timeout, rate limit, error) -> fallback to heuristic
}
```

#### 3.2.4 Audit Logging (BR-EVAL-05, B-22, B-19)

```typescript
await writeGovernedAudit(db, {
  operation: 'CRAG_EVALUATOR',
  projectId,
  scope: 'PROJECT',
  actor: resolveAuditActor({ args: { query: queryHash }, sessionUserId }),
  sessionId: engine.getSessionId(),
  details: JSON.stringify({
    queryHash,           // Hashed (B-19)
    score,
    verdict,
    threshold,
    mode: actualMode,
    resultCount: fusedResults.length,
    timestamp: new Date().toISOString()
  })
});
```

### 3.3 Query Rewriter Design

File: backend/src/modules/memory/search/query-rewriter.ts

#### 3.3.1 Interface

```typescript
export interface RewriteInput {
  originalQuery: string;
  rewriteRound: number;              // 1-based
  tokenBudget: number;               // Remaining budget
  maxRounds: number;                 // Configurable (default 3)
  strategy?: 'heuristic' | 'llm';    // Default: 'heuristic'
  previousVariants?: string[];       // For duplicate detection
  projectId: string;                 // For project predicate re-binding
}

export interface RewriteOutput {
  rewrittenQuery: string;            // Empty if exhausted
  tokenCost: number;                 // Estimated tokens
  exhausted: boolean;                // True if maxRounds or budget exceeded
  strategyUsed: string;              // Actual strategy
}
```

#### 3.3.2 Heuristic Strategies (BR-REWRITE-03)

| Round | Strategy | Description | Implementation |
|-------|----------|-------------|----------------|
| 1 | Synonym Expansion | Vietnamese synonym dictionary + WordNet fallback | expandSynonyms(query) |
| 2 | Query Decomposition | Split multi-intent question into sub-questions | decomposeQuery(query) |
| 3 | Hypernym Generalization | Replace specifics with categories (e.g., Rule-Obj-Flow -> Pega rule type) | generalizeQuery(query) |

#### 3.3.3 LLM Rewrite (Optional, Budgeted)

- Timeout: 1s hard limit
- Token budget: part of total 500-token budget
- On failure -> heuristic strategy for that round

#### 3.3.4 Project Predicate Re-binding (Constraint K3, BR-REWRITE-05)

```typescript
function bindProjectPredicate(query: string, projectId: string): string {
  // Inject project scope into rewritten query for fail-closed isolation
  // Implementation depends on query parser; may add filter clause
  return query + " project:" + projectId;
}
```

#### 3.3.5 Audit Logging (BR-REWRITE-07, B-22, B-19)

```typescript
await writeGovernedAudit(db, {
  operation: 'CRAG_REWRITE',
  projectId,
  scope: 'PROJECT',
  actor: resolveAuditActor({ args: { round: rewriteRound }, sessionUserId }),
  sessionId: engine.getSessionId(),
  details: JSON.stringify({
    round: rewriteRound,
    originalQueryHash: hashQuery(originalQuery),
    rewrittenQueryHash: hashQuery(scopedQuery),
    tokenCost,
    strategy: strategyUsed,
    timestamp: new Date().toISOString()
  })
});
```

### 3.4 Fallback Chain Design

File: backend/src/modules/memory/search/fallback-chain.ts

#### 3.4.1 Interface

```typescript
export interface FallbackInput {
  query: string;
  projectId: string;
  rewriteTrace: RewriteRound[];
  evaluatorScore: number;
  threshold: number;
}

export interface FallbackLegResult {
  leg: 'kb_semantic' | 'code_search' | 'kb_graph_query';
  attempted: boolean;
  resultsFound: number;
  sourceUsed: boolean;
  error?: boolean;
  results?: SearchResult[];
}

export type FallbackOutput = SearchResult[] | StructuredRefusal;
```

#### 3.4.2 Fixed Order Execution (BR-FALLBACK-01, BR-FALLBACK-02)

```mermaid
sequenceDiagram
    participant FC as FallbackChain
    participant KS as KB Semantic
    participant CS as Code Search
    participant KG as KB Graph Query
    
    FC->>KS: Leg 1: vectorSimilaritySearch(query, projectId)
    alt Results Found
        KS-->>FC: results + matchType=vector_fallback
        FC-->>Caller: Return results (STOP)
    else No Results
        FC->>CS: Leg 2: codeSearchFallback(query, projectId)
        alt Results Found
            CS-->>FC: results + matchType=code_fallback
            FC-->>Caller: Return results (STOP)
        else No Results
            FC->>KG: Leg 3: graphQueryFallback(query, projectId)
            alt Results Found
                KG-->>FC: results + matchType=graph_fallback
                FC-->>Caller: Return results (STOP)
            else No Results
                FC-->>Caller: StructuredRefusal (all exhausted)
            end
        end
    end
```

#### 3.4.3 Fallback Leg Implementations

| Leg | Function | Key Details |
|-----|----------|-------------|
| 1. KB Semantic | vectorSimilaritySearch(query, projectId) | Pure vector similarity (bypass RRF); uses VectorLeg directly; project-scoped; returns matchType: vector_fallback |
| 2. Code Search | codeSearchFallback(query, projectId) | Calls code_search + search_symbols MCP tools via dispatcher; project-scoped; returns matchType: code_fallback |
| 3. KB Graph Query | graphQueryFallback(query, projectId) | Generalized -- calls kb_graph_query label search + 1-hop expansion WITHOUT isPegaQuery() check; project-scoped (FIX-461-03); returns matchType: graph_fallback |

#### 3.4.4 Generalized Graph Fallback (BR-FALLBACK-03)

Modification to dispatchers/graph-fallback.ts:

```typescript
// REMOVE: isPegaQuery(query) check from executeGraphFallback
// The Pega-only gate is removed -- fallback now applies to whole KB

export async function executeGraphFallback(
  query: string,
  limit: number,
  projectId: string,
  db?: DatabaseAdapter
): Promise<GraphFallbackResult[]> {
  // ... existing logic WITHOUT isPegaQuery guard
  // Label search + 1-hop expansion, project-scoped
}
```

Note: dispatchers/graph-fallback.ts is shared with SA4E-471 (multi-hop depth). Coordination via RUN-LOG with explicit pathspec commits (Constraint K8).

#### 3.4.5 Structured Refusal (BR-CRAG-05, BR-FALLBACK-06)

```typescript
interface StructuredRefusal {
  success: false;
  reason: string;                    // "Khong du du lieu lien quan. Da thu: {sourcesTried}. Ly do: evaluator score {score} < threshold {threshold}, rewrite exhausted ({rounds} rounds), fallback chain exhausted."
  sourcesTried: string[];            // ['hybrid_rrf', 'rewrite_round_1', ..., 'kb_semantic', 'code_search', 'kb_graph_query']
  evaluatorScore: number;
  threshold: number;
  rewriteTrace: RewriteRound[];
  fallbackTrace: FallbackLegResult[];
}
```

#### 3.4.6 Audit Logging (BR-FALLBACK-09, B-22, B-19)

Each leg logs crag.fallback event; exhaustion logs crag.refusal.

---

## 4. Data Design

### 4.1 CRAG Trace Data Model (In-Memory / Response Only)

Per FSD section 4 and BRD Appendix A, CRAG trace entities are not persisted as database tables. They exist as:
1. In-memory objects during the corrective loop
2. Response payload in mem_search output (when includeMetadata: true)
3. Audit log entries in memory_audit table (governed audit, B-22)

#### 4.1.1 Response Envelope (New Structured Output -- Constraint K11)

```typescript
// Modified formatHybridOutput / buildOutput in dispatchers/search.ts

interface CRAGSearchResponse {
  success: boolean;
  // When success = true:
  results?: SearchResultWithCRAGTrace[];
  evaluatorScore?: number;
  evaluatorVerdict?: 'PASS' | 'FAIL';
  evaluatorThreshold?: number;
  rewriteTrace?: RewriteRound[];
  fallbackTrace?: FallbackLegResult[];
  // When success = false:
  reason?: string;
  sourcesTried?: string[];
}
```

#### 4.1.2 Extended SearchResult (FSD section 4.2)

```typescript
interface SearchResultWithCRAGTrace extends SearchResult {
  compositeScore: number;            // From CompositeScorer (tie-breaker)
  contributing: string[];            // Leg names: bm25 | vector | graph | hybrid | vector_fallback | code_fallback | graph_fallback
  cragTrace?: {
    evaluatorScore: number;
    rewriteTrace: RewriteRound[];
    fallbackTrace: FallbackLegResult[];
  };
}
```

### 4.2 Audit Log Schema (Existing memory_audit Table)

No new tables. CRAG decisions reuse the existing governed audit table:

```sql
-- Existing table (Wave 1 B-22)
CREATE TABLE memory_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  operation TEXT NOT NULL,           -- SEARCH | CRAG_EVALUATOR | CRAG_REWRITE | CRAG_FALLBACK | CRAG_REFUSAL
  project_id TEXT,
  scope TEXT,
  actor_type TEXT NOT NULL,          -- explicit | session | system
  actor_id TEXT NOT NULL,
  session_id TEXT,
  details TEXT,                      -- JSON with CRAG-specific fields
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Index for CRAG query patterns
CREATE INDEX idx_memory_audit_crag ON memory_audit(operation, project_id, created_at)
  WHERE operation IN ('CRAG_EVALUATOR','CRAG_REWRITE','CRAG_FALLBACK','CRAG_REFUSAL');
```

### 4.3 Configuration Schema (New CRAG Config)

```typescript
// backend/src/modules/memory/search/config.ts

export interface CRAGConfig {
  evaluator: {
    threshold: number;           // Default: 0.65 (BR-EVAL-02)
    mode: 'heuristic' | 'llm';   // Default: 'heuristic' (BR-EVAL-03)
    llmTimeoutMs: number;        // Default: 2000 (BR-EVAL-04)
    llmTokenBudget: number;      // Default: 200 (BR-EVAL-04)
  };
  rewrite: {
    maxRounds: number;           // Default: 3 (BR-REWRITE-01)
    tokenBudget: number;         // Default: 500 (BR-REWRITE-02)
    strategy: 'heuristic' | 'llm'; // Default: 'heuristic' (BR-REWRITE-04)
    llmTimeoutMs: number;        // Default: 1000
  };
  fallback: {
    enabled: boolean;            // Default: true (BR-FALLBACK-01)
  };
  // H6 gate (shared with hybrid)
  hybridSearchEnabled: boolean;  // From isHybridSearchEnabled() (Constraint K5)
}
```

**Environment Variable Mapping:**

| Config Key | Env Var | Default |
|------------|---------|---------|
| crag.evaluator.threshold | CRAG_EVALUATOR_THRESHOLD | 0.65 |
| crag.evaluator.mode | CRAG_EVALUATOR_MODE | heuristic |
| crag.rewrite.maxRounds | CRAG_REWRITE_MAX_ROUNDS | 3 |
| crag.rewrite.tokenBudget | CRAG_REWRITE_TOKEN_BUDGET | 500 |
| crag.fallback.enabled | CRAG_FALLBACK_ENABLED | true |
| isHybridSearchEnabled() | KB_HYBRID_SEARCH_ENABLED | 0 (H6 dark) |

---

## 5. Interface Design

### 5.1 mem_search Tool Contract (Updated)

Tool Definition (from tool-definitions.ts -- no schema change, behavior change only):

```json
{
  "name": "mem_search",
  "description": "Search knowledge base with CRAG corrective retrieval (evaluator -> rewrite -> fallback). Returns structured results or structured refusal with full trace.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "query": { "type": "string", "description": "Natural language question (Vietnamese/English)" },
      "projectId": { "type": "string", "description": "Project scope (fail-closed isolation)" },
      "limit": { "type": "number", "description": "Max results (1-50)", "default": 10 },
      "type": { "type": "string", "description": "Knowledge type filter" },
      "source_prefix": { "type": "string", "description": "Source path prefix filter" },
      "tags": { "type": "array", "items": { "type": "string" }, "description": "Tag filters" },
      "module": { "type": "string", "description": "Module path filter (prefix match on module: tag)" },
      "scope": { "type": "string", "enum": ["USER","WORKSPACE","PROJECT","SHARED","ALL"], "description": "Scope filter" },
      "include_worker_findings": { "type": "boolean", "description": "Include WORKER_FINDING entries (requires session-shaped source_prefix)" },
      "max_context_tokens": { "type": "number", "description": "Context packaging budget (IC-48)" },
      "includeMetadata": { "type": "boolean", "description": "Include CRAG trace (evaluator, rewrite, fallback) in response" }
    },
    "required": ["query", "projectId"]
  }
}
```

### 5.2 Response Formats

#### 5.2.1 Success Response (PASS Path)

```json
{
  "success": true,
  "data": {
    "query": "tim hieu ve Rule-Obj-Flow",
    "results": [
      {
        "id": "123",
        "summary": "Rule-Obj-Flow defines process flow...",
        "type": "RULE_OBJ_FLOW",
        "tier": "CONCEPT",
        "scope": "PROJECT",
        "source": "pega-rules",
        "score": 0.9234,
        "matchType": "hybrid",
        "contributing": [{"source": "vector", "rank": 1}, {"source": "bm25", "rank": 2}],
        "compositeScore": 0.847,
        "cragTrace": {
          "evaluatorScore": 0.78,
          "rewriteTrace": [],
          "fallbackTrace": []
        }
      }
    ],
    "degraded": false,
    "degrade_reason": null,
    "leg_errors": [],
    "packaged": { "segments": [...], "total_tokens": 1200 },
    "total_candidates": 45
  },
  "error": null
}
```

#### 5.2.2 Success Response (Rewrite PASS Path)

```json
{
  "success": true,
  "data": {
    "query": "cach tao flow pega",
    "results": [...],
    "cragTrace": {
      "evaluatorScore": 0.72,
      "rewriteTrace": [
        {
          "round": 1,
          "originalQuery": "cach tao flow pega",
          "rewrittenQuery": "tao moi Rule-Obj-Flow trong Pega",
          "tokenCost": 45,
          "strategyUsed": "synonym_expansion",
          "evaluatorScore": 0.72
        }
      ],
      "fallbackTrace": []
    }
  },
  "error": null
}
```

#### 5.2.3 Success Response (Fallback Win Path)

```json
{
  "success": true,
  "data": {
    "query": "obscure technical question",
    "results": [...],
    "cragTrace": {
      "evaluatorScore": 0.31,
      "rewriteTrace": [...],
      "fallbackTrace": [
        { "leg": "kb_semantic", "attempted": true, "resultsFound": 0, "sourceUsed": false },
        { "leg": "code_search", "attempted": true, "resultsFound": 3, "sourceUsed": true, "matchType": "code_fallback" }
      ]
    }
  },
  "error": null
}
```

#### 5.2.4 Structured Refusal (All Exhausted)

```json
{
  "success": false,
  "data": null,
  "error": {
    "code": "NOT_ENOUGH_DATA",
    "message": "Khong du du lieu lien quan. Da thu: hybrid_rrf, rewrite_round_1, rewrite_round_2, rewrite_round_3, kb_semantic, code_search, kb_graph_query. Ly do: evaluator score 0.280 < threshold 0.650, rewrite exhausted (3 rounds), fallback chain exhausted."
  }
}
```

#### 5.2.5 IC-52 Project Context Required (Unchanged)

```json
{
  "success": false,
  "data": null,
  "error": {
    "code": "PROJECT_CONTEXT_REQUIRED",
    "message": "Project context required -- authenticated project_id/scope missing. This is a caller error, not an empty result set."
  }
}
```

### 5.3 HTTP Endpoint (Fallback for Non-MCP Clients)

POST /api/v1/memory/search
Content-Type: application/json
Authorization: Bearer <JWT>

Request Body: (same as mem_search input)
Response: (same as mem_search output)

### 5.4 Internal Interfaces

#### 5.4.1 HybridSearchService -> CRAG (Existing)

```typescript
// Input to CRAG (from HybridSearchService.search())
interface HybridSearchResult {
  results: HybridResult[];           // Fused + composite-scored
  degraded: boolean;
  degrade_reason: string | null;
  leg_errors: LegError[];
  packaged: PackagedContext | null;
  total_candidates: number;
}

interface HybridResult {
  entry: KnowledgeEntry;
  score: number;                     // fusedScore x compositeScore
  matchType: string;                 // bm25 | vector | graph | hybrid
  contributing: ReadonlyArray<{ source: string; rank: number }>;
}
```

#### 5.4.2 CRAG -> code_search / search_symbols (MCP Tools)

```typescript
// Via dispatcher.dispatch() or direct MCP tool call
await dispatch('code_search', { query: rewrittenQuery, limit: 10 });
await dispatch('search_symbols', { query: rewrittenQuery, limit: 10, kind: 'function' });
```

#### 5.4.3 CRAG -> kb_graph_query (MCP Tool)

```typescript
// Generalized -- NO isPegaQuery() check
await dispatch('kb_graph_query', { query: rewrittenQuery, projectId, limit: 10 });
```

---

## 6. Security Design

### 6.1 Authentication and Authorization

| Requirement | Implementation |
|-------------|----------------|
| Project context required | IC-52 gate at top of handleSearch -- fail-closed, returns PROJECT_CONTEXT_REQUIRED before any CRAG evaluation |
| Fail-closed isolation | Every CRAG leg (hybrid, rewrite re-search, fallback legs) binds projectId predicate; inherits Wave 2 SEC-461 fixes |
| H6 gate | Entire CRAG path rides behind isHybridSearchEnabled() (env KB_HYBRID_SEARCH_ENABLED=1); no new unauthenticated route |
| No cross-tenant results | Verified by SA4E-461 isolation tests + SA4E-470 integration tests (M-470.7) |

### 6.2 Data Sensitivity and Masking (B-19)

| Data | Classification | Handling |
|------|----------------|----------|
| Raw user query | Confidential | Hashed before any logging (hashQuery(query)) |
| Rewritten variants | Confidential | Hashed in audit logs; never in response unless includeMetadata |
| Evaluator scores | Internal | Safe for audit/metrics |
| Fallback trace | Internal | Safe for audit/metrics |
| Structured refusal reason | Internal | May reveal KB gaps; internal only |
| Actor identity | Confidential | Governed audit (B-22) -- attributed, not exposed |

**Masking Implementation:**

```typescript
// In governed-audit.ts / retrieval-evaluator.ts / query-rewriter.ts / fallback-chain.ts
function hashQuery(query: string): string {
  // SHA-256 truncated to 16 chars -- consistent, non-reversible
  return crypto.createHash('sha256').update(query).digest('hex').slice(0, 16);
}
```

### 6.3 Audit Trail (B-22, Constraint K7)

| Event | Operation Code | Key Fields |
|-------|----------------|------------|
| Evaluator decision | CRAG_EVALUATOR | actor, queryHash, projectId, score, verdict, threshold, mode, resultCount |
| Rewrite round | CRAG_REWRITE | actor, round, originalQueryHash, rewrittenQueryHash, tokenCost, strategy |
| Fallback leg | CRAG_FALLBACK | actor, leg, queryHash, projectId, resultsFound, sourceUsed, error |
| Refusal (all exhausted) | CRAG_REFUSAL | actor, queryHash, projectId, reason, sourcesTried, evaluatorScore, threshold, rewriteRounds, fallbackLegsAttempted |
| Fallback error | CRAG_FALLBACK_ERROR | actor, leg, queryHash, projectId, error |

All audit writes are non-blocking -- failures logged locally but do not fail the search.

### 6.4 Input Validation

- query: 1-500 chars, no control chars (Zod schema in search-filters.ts)
- projectId: Valid UUID, project exists in registry
- limit: 1-50 (clamped)
- includeMetadata: Boolean

---

## 7. Deployment Design

### 7.1 Configuration Management

| Config | Source | Default | Override |
|--------|--------|---------|----------|
| KB_HYBRID_SEARCH_ENABLED | Env var | 0 (H6 dark) | UAT=1, Dev=1 |
| CRAG_EVALUATOR_THRESHOLD | Env var | 0.65 | Per-project via config service (future) |
| CRAG_REWRITE_MAX_ROUNDS | Env var | 3 | -- |
| CRAG_REWRITE_TOKEN_BUDGET | Env var | 500 | -- |
| CRAG_FALLBACK_ENABLED | Env var | true | -- |

**Feature Flag Hierarchy:**

KB_HYBRID_SEARCH_ENABLED=0 (prod default)
  --> Legacy path only (no CRAG)

KB_HYBRID_SEARCH_ENABLED=1 (UAT/Dev)
  --> HybridSearchService active
       --> CRAG corrective loop active (evaluator -> rewrite -> fallback)
            --> CRAG_FALLBACK_ENABLED=false --> stop at rewrite exhaustion

### 7.2 Database Migration

No schema changes required for CRAG trace (in-memory + audit log only).

**Audit index addition (optional, for query performance):**

```sql
-- Run on UAT first (sa4e_db_uat), then prod after User approval
CREATE INDEX IF NOT EXISTS idx_memory_audit_crag 
  ON memory_audit(operation, project_id, created_at) 
  WHERE operation IN ('CRAG_EVALUATOR','CRAG_REWRITE','CRAG_FALLBACK','CRAG_REFUSAL');
```

**Migration Execution Plan:**

1. npm run db:backup (mandatory per Constraint K2)
2. Apply on sa4e_db_uat via controlled CLI
3. Verify with integration tests
4. User approval --> apply on sa4e_db (prod)

### 7.3 Rollout Strategy

| Phase | Environment | H6 Flag | CRAG Active | Purpose |
|-------|-------------|---------|-------------|---------|
| 1 | Dev | 1 | Yes | Developer testing |
| 2 | UAT | 1 | Yes | QA execution + before/after measurement (AC-D.2) |
| 3 | Prod | 0 | No | Dark launch -- no exposure until User approval |
| 4 | Prod | 1 | Yes | After User approval + C8 posture (Wave 2 gate) |

**Rollback:** Flip KB_HYBRID_SEARCH_ENABLED=0 -- immediate, no data migration.

---

## 8. Operational Design

### 8.1 Logging Standards

| Logger | Level | Format | Destination |
|--------|-------|--------|-------------|
| graph-fallback | info/warn/debug | Pino JSON | stdout/file |
| retrieval-evaluator | info/debug | Pino JSON | stdout/file |
| query-rewriter | info/debug | Pino JSON | stdout/file |
| fallback-chain | info/warn/debug | Pino JSON | stdout/file |
| Governed Audit | info | JSON (structured) | memory_audit table |

**Log Fields (Structured):**

```json
{
  "level": 30,
  "time": "2026-12-22T10:30:00.000Z",
  "service": "retrieval-evaluator",
  "queryHash": "a1b2c3d4",
  "projectId": "proj-123",
  "score": 0.72,
  "verdict": "PASS",
  "threshold": 0.65,
  "mode": "heuristic",
  "resultCount": 10
}
```

### 8.2 Metrics and Observability

| Metric | Source | Target | Alert Threshold |
|--------|--------|--------|-----------------|
| crag.evaluator.latency.p95 | Histogram | <= 50ms (heuristic) | > 200ms |
| crag.rewrite.latency.p95 | Histogram | <= 30ms/round | > 100ms |
| crag.fallback.latency.p95 | Histogram | <= 200ms/leg | > 500ms |
| crag.total_added_latency.p95 | Histogram | <= 800ms | > 1500ms |
| crag.evaluator.verdict.pass_rate | Counter | -- | < 10% (investigate) |
| crag.rewrite.rounds_avg | Gauge | <= 1.5 | > 2.5 |
| crag.fallback.exhaustion_rate | Counter | < 5% | > 10% |
| crag.refusal.rate | Counter | -- | > 20% |
| crag.llm_grader.timeout_rate | Counter | 0 | > 5% |
| crag.llm_grader.fallback_rate | Counter | -- | > 10% |

### 8.3 Health Checks

| Endpoint | Check | Expected |
|----------|-------|----------|
| GET /health | Process alive | 200 OK |
| GET /api/v1/memory/health | DB + Vector + Graph connectivity | All components reachable |
| GET /api/v1/memory/health | Embedding service | ONNX model loaded or hash fallback active |

### 8.4 Alerting Rules

| Alert | Condition | Severity | Channel |
|-------|-----------|----------|---------|
| CRAG Latency Degraded | p95 total added latency > 1500ms for 5min | Warning | Slack #platform-alerts |
| Fallback Exhaustion High | Fallback chain exhaustion rate > 10% for 1hr | Warning | Slack #platform-alerts |
| LLM Grader Failures | LLM timeout/fallback rate > 10% for 5min | Warning | Slack #platform-alerts |
| Cross-Tenant Detection | Any cross-tenant result on CRAG leg | Critical | PagerDuty + Slack #security |
| Audit Log Write Failure | Governed audit write fails | Critical | Slack #platform-alerts |

---

## 9. Testing Strategy

### 9.1 Test Architecture (E2E Test Design for DEV Agent)

**Framework:** Vitest (E2E-API) + Playwright (E2E-UI) -- TypeScript only (matches project language)

**Test Structure:**

backend/tests/
+-- e2e/
|   +-- setup/
|   |   +-- global-setup.ts        # Server start, DB seed, auth token gen
|   |   +-- env-setup.ts           # Test environment config
|   |   +-- e2e-config.ts          # Shared test config
|   +-- sa4e-470-crag.e2e.test.ts  # E2E-API tests for CRAG
|   +-- sa4e-470-crag.ui.e2e.test.ts # E2E-UI tests (if UI added)
+-- integration/
|   +-- sa4e-470-crag.it.test.ts   # Integration tests (DB + services)
|   +-- helpers.ts                 # Shared test helpers
+-- unit/
    +-- memory/search/
        +-- retrieval-evaluator.test.ts
        +-- query-rewriter.test.ts
        +-- fallback-chain.test.ts

**Reusable Components (from existing e2e setup):**

| Component | Location | Purpose |
|-----------|----------|---------|
| Server lifecycle | tests/e2e/setup/global-setup.ts | Start/stop backend, wait for health |
| DB seed | tests/integration/helpers.ts | Seed KB entries, graph nodes, vector data |
| Auth token | tests/e2e/setup/env-setup.ts | Generate admin JWT for tests |
| MCP client | tests/integration/mcp-tools.execution.test.ts | Call tools via MCP protocol |
| Assertion helpers | tests/e2e/mcp-api.helpers.ts | Common response assertions |

**New Helpers Needed for SA4E-470:**

| Helper | Purpose |
|--------|---------|
| invokeMemSearch(query, options) | Wrapper for mem_search with CRAG trace extraction |
| assertCRAGTrace(response, expected) | Validate evaluatorScore, rewriteTrace, fallbackTrace |
| seedCRAGEvalSet() | Seed >= 30 Vietnamese paraphrase questions with ground truth |
| measureBeforeAfter() | Run evaluation set before/after CRAG enable; emit M-470.x metrics |

### 9.2 Test Cases (Mapped to AC-D.x)

| Test ID | Scenario | Type | Priority |
|---------|----------|------|----------|
| T-ACD.1.1 | Evaluator heuristic PASS | Unit | High |
| T-ACD.1.2 | Evaluator heuristic FAIL | Unit | High |
| T-ACD.1.3 | Evaluator LLM mode + timeout fallback | Unit | Medium |
| T-ACD.1.4 | Evaluator audit event logged | Unit | High |
| T-ACD.2.1 | Non-Pega paraphrase correct (before/after) | E2E-API | High |
| T-ACD.2.2 | Pega query regression (gate removed) | E2E-API | High |
| T-ACD.3.1 | Out-of-scope -> structured refusal | E2E-API | High |
| T-ACD.3.2 | Zero-hit legacy case -> structured refusal | E2E-API | High |
| T-ACD.4.1 | Fallback chain order enforced | Integration | High |
| T-ACD.4.2 | KB Graph Query without Pega gate | Integration | High |
| T-ACD.4.3 | Fallback sourceUsed logged | Integration | High |
| T-ACD.5.1 | Rewrite maxRounds enforced | Unit | High |
| T-ACD.5.2 | Rewrite token budget enforced | Unit | High |
| T-ACD.5.3 | Rewrite rounds logged | Unit | High |
| T-ACD.6.1 | Below threshold -> khong du du lieu | E2E-API | High |
| T-ACD.6.2 | No fabricated results | E2E-API | High |
| T-ACD.7.1 | Composite score tie-breaker | Unit | High |
| T-ACD.8.1-8.10 | Per-branch integration coverage | Integration | High |
| T-ACD.9.1 | Automated metrics harness | E2E-API | High |

### 9.3 Test Data Requirements

- Evaluation Set: >= 30 Vietnamese paraphrase questions with ground truth (shared with SA4E-469, stored in repo under tests/fixtures/crag-eval-set.json)
- Negative Set: Out-of-scope questions for refusal testing
- Pega Set: Pega-pattern queries for regression testing (gate removal verification)
- Edge Cases: Empty queries, very long queries, queries with PII (for B-19 masking tests)

### 9.4 Test Environment

- Primary: sa4e_db_uat (UAT vector/KB data) -- only writable environment (Constraint K2)
- Measurement: SM confirms measurement path (legacy vs hybrid) before evidence run (Risk R-470.1)

---

## 10. Migration and Rollback

### 10.1 Migration Steps

| Step | Action | Environment | Owner |
|------|--------|-------------|-------|
| 1 | npm run db:backup | UAT | DevOps |
| 2 | Apply audit index (optional) | UAT | DevOps |
| 3 | Deploy backend with CRAG code | UAT | DevOps |
| 4 | Set KB_HYBRID_SEARCH_ENABLED=1 | UAT | DevOps |
| 5 | Run integration + E2E test suite | UAT | QA |
| 6 | Execute before/after evaluation (AC-D.2) | UAT | QA |
| 7 | Verify all M-470.x metrics | UAT | QA |
| 8 | User approval for prod deploy | Prod | SM / PO |
| 9 | npm run db:backup | Prod | DevOps |
| 10 | Deploy backend | Prod | DevOps |
| 11 | Flip KB_HYBRID_SEARCH_ENABLED=1 | Prod | DevOps |
| 12 | Post-deploy smoke tests | Prod | QA |

### 10.2 Rollback Procedure

| Trigger | Action | Time |
|---------|--------|------|
| CRAG latency > threshold | KB_HYBRID_SEARCH_ENABLED=0 | Immediate |
| Cross-tenant result detected | KB_HYBRID_SEARCH_ENABLED=0 + Security review | Immediate |
| Audit log failures | KB_HYBRID_SEARCH_ENABLED=0 | Immediate |
| Data corruption | Restore from npm run db:backup snapshot | < 30 min |

Rollback is feature-flag only -- no code revert, no data migration.

---

## 11. Traceability Matrix (FSD FR -> TDD Components)

| FSD Section | Requirement | TDD Section | Component | Test ID |
|-------------|-------------|-------------|-----------|---------|
| section 3.1.2 / UC-CRAG-001 | CRAG Corrective Loop | section 3.1, 3.2, 3.3, 3.4 | handleSearch, RetrievalEvaluator, QueryRewriter, FallbackChain | T-ACD.8.4, T-ACD.8.5, T-ACD.8.6, T-ACD.8.7 |
| section 3.2 / UC-CRAG-002 | Retrieval Evaluator | section 3.2 | retrieval-evaluator.ts | T-ACD.1.1-1.4 |
| section 3.3 / UC-CRAG-003 | Query Rewriter | section 3.3 | query-rewriter.ts | T-ACD.5.1-5.3 |
| section 3.4 / UC-CRAG-004 | Fallback Chain | section 3.4 | fallback-chain.ts, graph-fallback.ts | T-ACD.4.1-4.3 |
| section 3.1.4 | Output Data Contract | section 5.2 | formatHybridOutput / buildOutput (modified) | T-ACD.3.1, T-ACD.3.2 |
| section 4.2 | CRAG Trace Entities | section 4.1 | In-memory + response + audit | T-ACD.8.1-8.10 |
| section 5.1 | HybridSearchService Integration | section 5.4.1 | HybridSearchResult input | T-ACD.8.4, T-ACD.8.5 |
| section 5.2 | code_search / search_symbols | section 5.4.2 | Fallback Leg 2 | T-ACD.4.1, T-ACD.8.6 |
| section 5.3 | kb_graph_query | section 5.4.3 | Fallback Leg 3 (generalized) | T-ACD.4.2 |
| section 5.4 | Audit Log | section 6.3 | governed-audit.ts | T-ACD.1.4, T-ACD.5.3, T-ACD.4.3 |
| section 7.1 | Auth & Isolation | section 6.1 | IC-52 gate, project predicate | T-ACD.8.8 |
| section 7.2 | Data Sensitivity | section 6.2 | hashQuery masking | T-ACD.8.x (PII tests) |
| section 8 | Non-Functional | section 8.2 | Metrics + alerts | T-ACD.9.1 |
| section 9.1 | Error Handling | section 5.2.4, 5.2.5 | Structured refusal + IC-52 | T-ACD.3.1, T-ACD.3.2, T-ACD.8.8 |

---

## Appendix A: Open Issues (from FSD section 11.3 + SA Analysis)

| ID | Issue | Owner | Resolution Target |
|----|-------|-------|-------------------|
| OI-470.1 | Heuristic formula weights (0.6/0.2/0.2) -- validate with SA4E-469 eval set | SA / QA | Before UAT deploy |
| OI-470.2 | Default threshold (0.65) -- calibrate on UAT data | SA / QA | Before UAT deploy |
| OI-470.3 | LLM grader model selection & cost budget | SA / Platform | Before UAT deploy |
| OI-470.4 | Vietnamese synonym dictionary source for rewrite Round 1 | SA | Before implementation |
| OI-470.5 | H6 flag default for CRAG -- same as hybrid or independent? | SM / SA | TDD sign-off |
| OI-470.6 | Output contract change (K11) -- backward compatibility decision | SM / SA | TDD sign-off |
| OI-470.7 | File ownership for dispatchers/graph-fallback.ts (SA4E-470 vs SA4E-471) | SM | Before implementation |
| OI-470.8 | Integration point re-anchor: engine/hybrid/ vs stale path (K10) | SA | Resolved in this TDD |
| OI-470.9 | code_search / search_symbols MCP tool availability in fallback context | SA / DevOps | Before implementation |
| OI-470.10 | Token estimation method for rewrite budget (character vs token count) | SA | Before implementation |

---

## Appendix B: Code Anchors (Verified Against Shipped Code)

| Anchor | File:Line | Verified Behavior | TDD Reference |
|--------|-----------|-------------------|---------------|
| B-1 | dispatchers/search.ts:55 | Fallback gate: zero-hit AND no filters AND isPegaQuery | section 3.4.4 (remove gate) |
| B-2 | dispatchers/search.ts:149 | Silent No knowledge found string | section 5.2.4 (structured refusal) |
| B-3 | dispatchers/graph-fallback.ts:18-25 | PEGA_PATTERNS (6 regexes) | section 3.4.4 (remove check) |
| B-4 | dispatchers/graph-fallback.ts:85-128 | executeGraphFallback: label search + 1-hop, project-scoped | section 3.4.3 (generalize) |
| B-5 | dispatchers/search.ts:43-46 | Hybrid path behind isHybridSearchEnabled() (H6) | section 2.3, 5.1, 7.1 |
| B-6 | engine/hybrid/HybridSearchService.ts:41-73 | Wave-2 orchestrator: IC-52 -> embed -> 3 legs -> RRF -> composite -> packaging | section 3.1, 5.4.1 |
| B-7 | engine/hybrid/hybrid-config.ts:17 | isHybridSearchEnabled() flag resolver | section 2.3, 7.1 |
| B-8 | evolution/CompositeScorer.ts:25-50 | Composite = 5 strategies x fts_rank | section 1.4 D-06, section 3.1 |

---

End of TDD -- SA4E-470 v1.0 (Draft). Prepared by SA Agent for SM review. Jira attachment and DOCX export are SM responsibilities.

## Addendum 2026-12-24 — thiết kế as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Module: `M/crag/* (CorrectiveRetrievalService, crag-search.ts, FallbackChain.ts, QueryRewriter.ts), M/dispatchers/search.ts` (`M/` = `backend/src/modules/memory/`).
- Wave B1 (3a666c5e); lỗi hybrid không bị che thành "không đủ dữ liệu" (c45834f4).
- Mọi tính năng kbRag đọc cấu hình qua `getKbRag()` (không đọc `process.env` trực tiếp); thứ tự ưu tiên env > admin > default.

![Luồng cấu hình kbRag](diagrams/kbrag-config-flow.png)

### Diagram Index (Addendum)

| # | Diagram | Image | Source (editable) |
|---|---|---|---|
| 1 | Luồng cấu hình kbRag (màn hình → PATCH → history/audit → EventBus → store → tính năng) | [kbrag-config-flow.png](diagrams/kbrag-config-flow.png) | [kbrag-config-flow.drawio](diagrams/kbrag-config-flow.drawio) |

