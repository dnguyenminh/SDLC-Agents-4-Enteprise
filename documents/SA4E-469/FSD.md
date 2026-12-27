# Functional Specification Document (FSD)
## SDLC-Agents-4-Enterprise — SA4E-469: KB Reranker — Cross-Encoder MiniLM (RRF top-50 → top-10) + Offline Eval Harness

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-469` (Story, issue id `14357`) |
| Title | [P1] KB Reranker: Cross-Encoder MiniLM (RRF top-50 → top-10) + Offline Eval Harness |
| Parent Epic | `SA4E-459` — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Wave | **3** — `SA4E-469` + `SA4E-470` + `SA4E-471` (parallel) |
| Priority | High (Jira P1) |
| Author | TA Agent (Technical Architect) |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | **Draft** — awaiting SM verification |
| Source BRD | `documents/SA4E-469/BRD.md` v1.0 (2026-12-22) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | TA Agent | Initial FSD from BRD v1.0, enriched with technical contracts, API specs, and traceability |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| SM / Release Owner | ☐ Technical scope and contracts verified |
| Solution Architect | ☐ Design seam and hook points confirmed |
| QA Agent | ☐ Testability and evidence paths confirmed |
| Security Agent | ☐ Log/cache hygiene requirements accepted |

---

## 1. Executive Summary

### 1.1 Purpose
This FSD defines the technical specification for **SA4E-469 KB Reranker**, which inserts a cross-encoder reranking stage after the existing Reciprocal Rank Fusion (RRF) in the KB document retrieval path. The reranker rescores the top-50 fused candidates using an ONNX MiniLM cross-encoder and returns the top-10 semantically ordered results.

### 1.2 Business Context (from BRD)
- **Problem**: Current Wave 2 hybrid retrieval fuses three legs (BM25, vector, graph) via RRF (K=60) and applies a heuristic composite score (temporal × confidence × superseded × outcome). Neither component performs deep semantic evaluation of query–passage pairs.
- **Impact**: For Vietnamese paraphrase questions (primary usage), the correct passage can be buried below lexically similar but semantically irrelevant candidates.
- **Solution**: Add an ONNX cross-encoder MiniLM reranker **after RRF, KB document path only**, rescore top-50 → return top-10, with degrade-with-warning fallback and offline benchmark harness.

### 1.3 Key Technical Decisions
| Decision | Rationale |
|----------|-----------|
| Reuse existing `OnnxEmbeddingBackend` pattern | No new inference infrastructure (BR-W3-10, K3) |
| Hook into `HybridSearchService` post-RRF | Minimal invasive change; preserves code path (BR-W3-01, AC-C.6) |
| Query-hash cache with short TTL | Latency budget + audit trail without sensitive data (BR-W3-05, BR-W3-06) |
| Model pre-cached in repo/CI artefact | Offline operability (AC-C.8, K3) |
| Bounded window: top-50 in → top-10 out | Latency control (BR-W3-04, AC-C.4) |

### 1.4 Scope Summary
| In Scope | Out of Scope |
|----------|--------------|
| ONNX cross-encoder reranker (MiniLM) | Rerank on code path (`search_symbols`, `get_curated_context`) |
| Post-RRF hook in `HybridSearchService` | Query rewrite / CRAG (`SA4E-470`) |
| Offline benchmark harness (≥30 VI paraphrase Qs) | Replace RRF fusion (`SA4E-471` scope) |
| Degrade-with-warning fallback | New DB schema / migrations |
| Latency budget + query-hash cache + score logging | Production writes (`sa4e_db`) |
| Offline tests (no network) | Version bump / tag / push / VSIX |

---

## 2. Functional Requirements

### 2.1 Use Case: UC-RERANK-001 — KB Document Reranking

**Actor**: KB Consumer (internal: `search_symbols` tool, `get_curated_context` tool, or external API consumer)

**Preconditions**:
- Wave 2 hybrid pipeline (`HybridSearchService`) is operational
- RRF fusion has produced a ranked candidate list (up to `HYBRID_MAX_CANDIDATES = 200`)
- Cross-encoder model is available in ONNX cache (or fallback path tested)

**Main Flow**:
1. Consumer invokes KB search (via existing `HybridSearchService.search()`)
2. Wave 2 pipeline executes: three retrieval legs → `DegradeHandler` → `RrfFusionStage.fuse()` → composite scoring
3. **NEW**: Rerank stage receives top-`N` fused candidates (default `N=50`, configurable)
4. Reranker loads cross-encoder model (memoized, cache-first via `OnnxEmbeddingBackend` pattern)
5. For each candidate: compute cross-encoder score `(query, passage_text)`
6. Re-rank candidates by cross-encoder score (descending)
7. Return top-10 reranked results with `rerankScore` and `rerankLatencyMs` fields
8. Log: query hash, rerank latency, score delta (before/after), cache hit/miss

**Alternative Flows**:
| ID | Condition | Action |
|----|-----------|--------|
| ALT-01 | Model not in cache / load fails | Log warning, return RRF order unchanged, add `degraded: true`, `degradeReason: "RERANK_MODEL_UNAVAILABLE"` |
| ALT-02 | Rerank timeout (> budget) | Log warning, return RRF order unchanged, add `degraded: true`, `degradeReason: "RERANK_TIMEOUT"` |
| ALT-03 | Candidate list < 2 | Skip rerank (no-op), return original order |
| ALT-04 | Cache hit (query hash) | Return cached rerank order, log cache hit, skip model inference |

**Postconditions**:
- Top-10 results returned with semantic rerank ordering
- `degraded` flag indicates fallback status
- Audit log entry created (no sensitive content)
- Code path (`search_symbols`, `get_curated_context`) behaviour unchanged

**Error Scenarios**:
| Error | Handling |
|-------|----------|
| Model file corrupted | ALT-01 |
| ONNX runtime error | ALT-01 |
| Memory pressure during scoring | Batch processing; if OOM → ALT-01 |
| Cache corruption | Invalidate entry, recompute |

---

### 2.2 Use Case: UC-RERANK-002 — Offline Benchmark Harness Execution

**Actor**: QA Engineer / CI Pipeline

**Preconditions**:
- Benchmark fixture file exists at configured path (≥30 Vietnamese paraphrase questions with ground-truth labels)
- Cross-encoder model pre-cached (repo or CI artefact)
- Test corpus snapshot pinned

**Main Flow**:
1. Harness loads fixture questions and ground-truth labels
2. For each question:
   a. Execute baseline search (Wave 2 RRF + composite, no rerank)
   b. Execute reranked search (with rerank stage enabled)
   c. Compute recall@10, NDCG@10, MRR for both orderings
   d. Record p95 rerank latency across all questions
3. Aggregate metrics across all questions
4. Generate measurement report (JSON + Markdown) at `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/`
5. Validate gates:
   - NDCG@10 relative gain ≥ +10% (else document reason + proposal)
   - recall@10 degradation ≤ 2%
   - p95 latency ≤ documented threshold
6. Exit with appropriate code (0 = all gates pass, 1 = gate failure with report)

**Alternative Flows**:
| ID | Condition | Action |
|----|-----------|--------|
| ALT-01 | Network access detected | Fail test (violates AC-C.8) |
| ALT-02 | Fixture < 30 questions | Fail test (violates AC-C.1) |
| ALT-03 | Model not available offline | Fail test (violates K3, AC-C.8) |

**Postconditions**:
- Evidence reports saved to reserved path
- Gate verdicts recorded for AC-C.1 through AC-C.8
- No network calls made during execution

---

### 2.3 Functional Requirements Mapping (BRD AC → FSD FR)

| FR ID | Description | BRD AC | Priority |
|-------|-------------|--------|----------|
| FR-01 | Rerank stage executes after RRF fusion in `HybridSearchService` for KB document path only | AC-C.6, BR-W3-01 | MUST |
| FR-02 | Reranker loads ONNX cross-encoder MiniLM via existing `OnnxEmbeddingBackend` pattern (cache-first, memoized) | BR-W3-10, K3 | MUST |
| FR-03 | Rerank window: top-50 fused candidates in → top-10 reranked results out | BR-W3-04, Jira title | MUST |
| FR-04 | Degrade-with-warning fallback: model missing/load error/timeout → return RRF order + warning log, no 500, no lost results | AC-C.5, BR-W3-03 | MUST |
| FR-05 | Query-hash cache with short TTL (configurable, default 5 min) for rerank results | BR-W3-05 | MUST |
| FR-06 | Audit logging: query hash, rerank latency (ms), score before/after, cache hit/miss — NO sensitive content | AC-C.7, BR-W3-06 | MUST |
| FR-07 | Latency budget enforcement: p95 rerank latency ≤ documented threshold (SM+QA agreed) | AC-C.4 | MUST |
| FR-08 | Offline benchmark harness: ≥30 VI paraphrase Qs, ground truth in repo, computes recall@10/NDCG@10/MRR + p95 latency | AC-C.1, AC-C.2, AC-C.3, AC-C.4 | MUST |
| FR-09 | All unit/integration tests run offline (no network), model pre-cached | AC-C.8, K3 | MUST |
| FR-10 | Code path regression: `search_symbols` / `get_curated_context` test suites remain green | AC-C.6 | MUST |
| FR-11 | Rerank stage adds `rerankScore` (float), `rerankLatencyMs` (int), `degraded` (bool), `degradeReason` (string?) to result items | AC-C.7, BR-W3-06 | MUST |
| FR-12 | Rerank stage is disableable via config flag for A/B testing and emergency rollback | BR-W3-03, K8 | SHOULD |
| FR-13 | Cross-encoder scoring uses batch processing for throughput (configurable batch size) | R-W3-03 | SHOULD |
| FR-14 | Quantization support (q8/fp32) configurable per model | R-W3-03, Q2 | SHOULD |

---

## 3. System Interfaces

### 3.1 Internal API: `RerankerService` Interface

```typescript
// Location: backend/src/modules/memory/engine/hybrid/reranker/RerankerService.ts

interface RerankerService {
  /**
   * Rerank candidates using cross-encoder.
   * @param query - Original search query
   * @param candidates - Top-N fused candidates from RRF (max 50)
   * @param options - Rerank options
   * @returns Reranked candidates (top-10) with rerank metadata
   */
  rerank(
    query: string,
    candidates: RerankCandidate[],
    options?: RerankOptions
  ): Promise<RerankResult>;

  /**
   * Check if reranker is available (model loaded, healthy).
   */
  isHealthy(): Promise<boolean>;

  /**
   * Warm up the model (pre-load into memory).
   */
  warmup(): Promise<void>;
}

interface RerankCandidate {
  id: string;                    // Chunk/entry ID
  text: string;                  // Passage text for cross-encoder scoring
  fusedScore: number;            // RRF fused score (before composite)
  compositeScore: number;        // Heuristic composite score
  finalScore: number;            // fusedScore * compositeScore (Wave 2 order)
  metadata: Record<string, unknown>;
}

interface RerankOptions {
  topK?: number;                 // Default: 50 (input window)
  outputLimit?: number;          // Default: 10 (output window)
  timeoutMs?: number;            // Default: from config (latency budget)
  useCache?: boolean;            // Default: true
}

interface RerankResult {
  results: RerankedItem[];
  degraded: boolean;
  degradeReason?: RerankDegradeReason;
  rerankLatencyMs: number;
  cacheHit: boolean;
  queryHash: string;
}

interface RerankedItem extends RerankCandidate {
  rerankScore: number;           // Cross-encoder score (0-1, higher = more relevant)
  rerankLatencyMs: number;       // Per-item scoring latency (approx)
}

type RerankDegradeReason = 
  | 'RERANK_MODEL_UNAVAILABLE'
  | 'RERANK_TIMEOUT'
  | 'RERANK_INFERENCE_ERROR'
  | 'RERANK_DISABLED';
```

### 3.2 Integration Point: `HybridSearchService` Modification

**Current Flow** (Wave 2, `HybridSearchService.ts:59-102`):
```
Legs → DegradeHandler → RrfFusionStage.fuse() → Filters → Paging → Package
```

**New Flow** (with Reranker):
```
Legs → DegradeHandler → RrfFusionStage.fuse() → [NEW] RerankerStage.rerank() → Filters → Paging → Package
```

**Hook Specification**:
```typescript
// In HybridSearchService.search() — after RRF fusion, before filters/paging
private async applyRerankIfEnabled(
  query: string,
  fusedCandidates: RankedCandidate[],
  context: SearchContext
): Promise<RankedCandidate[]> {
  if (!this.config.rerankEnabled) {
    return fusedCandidates;
  }

  const topK = this.config.rerankTopK ?? 50;
  const candidatesForRerank = fusedCandidates.slice(0, topK);

  try {
    const rerankResult = await this.rerankerService.rerank(query, candidatesForRerank, {
      topK,
      outputLimit: this.config.rerankOutputLimit ?? 10,
      timeoutMs: this.config.rerankTimeoutMs,
      useCache: this.config.rerankCacheEnabled ?? true
    });

    // Log audit info
    this.logger.warn?.('rerank_applied', {
      queryHash: rerankResult.queryHash,
      rerankLatencyMs: rerankResult.rerankLatencyMs,
      degraded: rerankResult.degraded,
      degradeReason: rerankResult.degradeReason,
      cacheHit: rerankResult.cacheHit,
      inputCount: candidatesForRerank.length,
      outputCount: rerankResult.results.length
    });

    if (rerankResult.degraded) {
      // Fallback: return original RRF order with degrade flags
      return fusedCandidates.map((c, i) => ({
        ...c,
        rerankScore: c.finalScore, // Preserve original score as proxy
        rerankLatencyMs: 0,
        degraded: true,
        degradeReason: rerankResult.degradeReason
      }));
    }

    // Merge reranked top-10 with remaining candidates (positions 11+)
    const rerankedTop = rerankResult.results;
    const remaining = fusedCandidates.slice(topK);
    return [...rerankedTop, ...remaining];

  } catch (error) {
    // Unexpected error → degrade with warning
    this.logger.warn?.('rerank_unexpected_error', {
      error: error.message,
      queryHash: hashQuery(query)
    });
    return fusedCandidates.map(c => ({
      ...c,
      degraded: true,
      degradeReason: 'RERANK_INFERENCE_ERROR' as RerankDegradeReason
    }));
  }
}
```

### 3.3 Configuration Schema Extension

```typescript
// backend/src/config/schema.ts — extend HybridSearchConfig

interface HybridSearchConfig {
  // ... existing fields ...
  
  // Reranker configuration (NEW)
  rerankEnabled: boolean;           // Default: true
  rerankModelId: string;            // e.g., "Xenova/ms-marco-MiniLM-L6-v2" (cross-encoder)
  rerankModelQuantization: 'q8' | 'fp32';  // Default: 'q8'
  rerankTopK: number;               // Default: 50 (input window)
  rerankOutputLimit: number;        // Default: 10 (output window)
  rerankTimeoutMs: number;          // Default: 500 (p95 budget, per Q1)
  rerankCacheEnabled: boolean;      // Default: true
  rerankCacheTtlMs: number;         // Default: 300000 (5 minutes)
  rerankBatchSize: number;          // Default: 16 (batch scoring)
  rerankCacheDir: string;           // Default: from ONNX loader pattern (env.cacheDir)
}
```

### 3.4 CLI / Tool Interface: Benchmark Harness

```bash
# Run offline benchmark (from repo root)
npm run benchmark:reranker

# Options
npm run benchmark:reranker -- --fixture=path/to/fixture.json --output=evidence/phase-1-reranker/
npm run benchmark:reranker -- --baseline-only   # Run baseline only (for comparison)
npm run benchmark:reranker -- --rerank-only     # Run reranked only
npm run benchmark:reranker -- --network-check   # Fail if any network call detected
```

**Fixture Schema** (`benchmark/fixtures/reranker-vi-paraphrase-v1.json`):
```json
{
  "version": "1.0",
  "description": "Vietnamese paraphrase questions for KB reranker evaluation",
  "questions": [
    {
      "id": "q-001",
      "query": "Làm thế nào để tìm kiếm tài liệu trong knowledge base?",
      "paraphrases": [
        "Cách search document trong KB",
        "Tìm kiếm văn bản trong knowledge base như thế nào"
      ],
      "groundTruth": [
        { "entryId": "entry-kb-search-guide", "chunkIds": ["chunk-001", "chunk-003"], "relevance": 3 },
        { "entryId": "entry-search-api", "chunkIds": ["chunk-012"], "relevance": 2 }
      ],
      "metadata": { "category": "kb-usage", "difficulty": "easy" }
    }
    // ... ≥ 30 questions total
  ]
}
```

**Output Report Schema** (`evidence/phase-1-reranker/reranker-report-<timestamp>.json`):
```json
{
  "timestamp": "2026-12-22T10:30:00.000Z",
  "gitCommit": "abc1234",
  "fixtureVersion": "1.0",
  "modelId": "Xenova/ms-marco-MiniLM-L6-v2",
  "config": {
    "rerankTopK": 50,
    "rerankOutputLimit": 10,
    "rerankTimeoutMs": 500,
    "rerankBatchSize": 16
  },
  "aggregate": {
    "baseline": { "recallAt10": 0.72, "ndcgAt10": 0.68, "mrr": 0.75 },
    "reranked": { "recallAt10": 0.73, "ndcgAt10": 0.76, "mrr": 0.81 },
    "delta": { "recallAt10": "+0.01", "ndcgAt10": "+0.08 (+11.8%)", "mrr": "+0.06" },
    "p95RerankLatencyMs": 342,
    "latencyThresholdMs": 500,
    "latencyPass": true,
    "ndcgGatePass": true,
    "recallGatePass": true
  },
  "perQuestion": [
    {
      "questionId": "q-001",
      "baseline": { "recallAt10": 1.0, "ndcgAt10": 0.85, "mrr": 1.0, "ranking": ["entry-kb-search-guide", "entry-search-api", ...] },
      "reranked": { "recallAt10": 1.0, "ndcgAt10": 0.92, "mrr": 1.0, "ranking": ["entry-kb-search-guide", "entry-search-api", ...] }
    }
    // ... all questions
  ],
  "gates": {
    "AC-C.1": "PASS",
    "AC-C.2": "PASS (NDCG@10 +11.8% ≥ +10%)",
    "AC-C.3": "PASS (recall@10 +1.4% ≥ -2%)",
    "AC-C.4": "PASS (p95 342ms ≤ 500ms)",
    "AC-C.5": "PASS (fallback verified)",
    "AC-C.6": "PASS (regression suite green)",
    "AC-C.7": "PASS (log hygiene scan clean)",
    "AC-C.8": "PASS (offline run verified)"
  }
}
```

### 3.5 Data Flow Diagram

![Reranker Data Flow](diagrams/reranker-business-flow.png)
*[Edit in draw.io](diagrams/reranker-business-flow.drawio)*

### 3.6 Benchmark Harness Data Flow

![Benchmark Harness Flow](diagrams/reranker-sequence.png)
*[Edit in draw.io](diagrams/reranker-sequence.drawio)*

---

## 4. Data Models

### 4.1 Extended Result Types

```typescript
// backend/src/modules/memory/engine/hybrid/types.ts — extensions

// Existing RankedCandidate (Wave 2)
interface RankedCandidate {
  id: string;
  entryId: string;
  chunkId?: string;
  score: number;                    // finalScore = fusedScore × compositeScore
  fusedScore: number;               // RRF score
  compositeScore: number;           // Heuristic composite
  source: 'bm25' | 'vector' | 'graph' | 'fused';
  metadata: CandidateMetadata;
}

// NEW: RerankedItem extends RankedCandidate
interface RerankedItem extends RankedCandidate {
  rerankScore: number;              // Cross-encoder relevance score (0-1)
  rerankLatencyMs: number;          // Approximate per-item latency
  degraded: boolean;                // True if fallback occurred
  degradeReason?: RerankDegradeReason;
}

// SearchResponse wrapper (extended)
interface HybridSearchResponse {
  results: RerankedItem[];
  totalCandidates: number;
  degraded: boolean;                // True if ANY stage degraded
  degradeReasons: string[];         // Aggregate degrade reasons
  latencyMs: number;                // Total search latency
  stages: {
    retrievalMs: number;
    fusionMs: number;
    rerankMs?: number;              // NEW: Rerank stage latency
    pagingMs: number;
  };
  cacheInfo?: {
    queryHash: string;
    cacheHit: boolean;
  };
}

// Query-hash cache entry
interface RerankCacheEntry {
  queryHash: string;                // SHA-256(query + modelId + configHash)
  rerankedIds: string[];            // Ordered chunk IDs (top-10)
  rerankScores: number[];           // Corresponding scores
  timestamp: number;                // Unix ms
  modelVersion: string;             // Model ID + quantization tag
  configHash: string;               // Hash of rerank config affecting output
}
```

### 4.2 Configuration Model

```typescript
// backend/src/config/schema.ts — RerankerConfig section

interface RerankerConfig {
  // Feature flag
  enabled: boolean;                 // Default: true
  
  // Model specification
  model: {
    id: string;                     // e.g., "Xenova/ms-marco-MiniLM-L6-v2"
    quantization: 'q8' | 'fp32';    // Default: 'q8'
    maxSequenceLength: number;      // Default: 512 (cross-encoder typical)
  };
  
  // Window sizing
  window: {
    inputTopK: number;              // Default: 50 (candidates to rerank)
    outputLimit: number;            // Default: 10 (results to return)
  };
  
  // Performance
  performance: {
    timeoutMs: number;              // Default: 500 (per Q1, SM+QA)
    batchSize: number;              // Default: 16
    warmupOnStart: boolean;         // Default: true
  };
  
  // Caching
  cache: {
    enabled: boolean;               // Default: true
    ttlMs: number;                  // Default: 300000 (5 min)
    maxEntries: number;             // Default: 1000
  };
  
  // Logging
  logging: {
    logScores: boolean;             // Default: true (before/after)
    logLatency: boolean;            // Default: true
    logCacheHits: boolean;          // Default: true
    redactQuery: boolean;           // Default: true (never log raw query)
  };
}
```

### 4.3 Benchmark Fixture Model

```typescript
// benchmark/fixtures/reranker-vi-paraphrase-v1.json schema

interface BenchmarkFixture {
  version: string;                  // "1.0"
  description: string;
  createdAt: string;                // ISO timestamp
  questions: BenchmarkQuestion[];
}

interface BenchmarkQuestion {
  id: string;                       // "q-001"
  query: string;                    // Canonical Vietnamese query
  paraphrases: string[];            // Alternative phrasings (for coverage)
  groundTruth: GroundTruthItem[];
  metadata: {
    category: string;               // "kb-usage", "troubleshooting", "api", etc.
    difficulty: 'easy' | 'medium' | 'hard';
    expectedRecall: number;         // Expected baseline recall@10 (for regression detection)
  };
}

interface GroundTruthItem {
  entryId: string;                  // KB entry ID
  chunkIds: string[];               // Relevant chunk IDs within entry
  relevance: number;                // Graded relevance: 3=highly relevant, 2=relevant, 1=marginal
}
```

### 4.4 Cache Storage

**In-Memory Cache** (default, short TTL):
- `Map<string, RerankCacheEntry>` with periodic cleanup
- Key: `queryHash` (SHA-256 of normalized query + modelId + configHash)
- No persistence across restarts (by design — offline tests use fresh process)

**Optional: Persistent Cache** (future, not in scope):
- SQLite table `rerank_cache` with columns: `query_hash`, `model_version`, `config_hash`, `reranked_ids`, `rerank_scores`, `created_at`, `expires_at`
- Would require migration (out of scope per X6)

---

## 5. Business Rules

| Rule ID | Rule | Enforcement Point | Source |
|---------|------|-------------------|--------|
| FR-BR-01 | Rerank executes **after** RRF fusion, **only** on KB document path | `HybridSearchService.applyRerankIfEnabled()` | BR-W3-01 |
| FR-BR-02 | Reranker never modifies scope/project filters, tenant isolation, or fail-closed posture | `HybridSearchService` — rerank stage receives pre-filtered candidates | BR-W3-02, K7 |
| FR-BR-03 | Model missing/load failure/timeout → RRF order returned + warning log, no 500, no lost results | `RerankerService.rerank()` catch block + `HybridSearchService` fallback | BR-W3-03, AC-C.5 |
| FR-BR-04 | Rerank window bounded: top-50 in → top-10 out | `RerankerConfig.window.inputTopK` / `outputLimit` | BR-W3-04 |
| FR-BR-05 | Results cached by query hash (SHA-256), short TTL (default 5 min), key never embeds raw query/text | `RerankCacheService.get/set()` | BR-W3-05 |
| FR-BR-06 | Logs carry: query hash, rerank latency, score delta, cache hit/miss — NO query text, passage content, PII | `RerankerService` audit logging + `HybridSearchService` integration log | BR-W3-06, AC-C.7 |
| FR-BR-07 | All tests run offline; model pre-cached in repo/CI artefact; network access = test failure | `benchmark:reranker` script + Jest config `testEnvironment: node` (no browser) | BR-W3-07, AC-C.8 |
| FR-BR-08 | Benchmark fixture (≥30 VI paraphrase Qs + ground truth) versioned in repo, reviewed by BA/SM before gate use | `benchmark/fixtures/reranker-vi-paraphrase-v1.json` + review checklist | BR-W3-08 |
| FR-BR-09 | If NDCG@10 target not met → reason + proposal recorded; assertions never lowered | Benchmark harness gate validator + `evidence/phase-1-reranker/` report | BR-W3-09, AC-C.2 |
| FR-BR-10 | Reranker reuses existing ONNX loader pattern (`OnnxEmbeddingBackend`); no new inference infra, no new persisted state | `RerankerService` implementation uses `OnnxEmbeddingBackend` pattern | BR-W3-10, X6 |
| FR-BR-11 | Rerank stage disableable via config flag (`rerankEnabled: false`) for emergency rollback | `HybridSearchService` config check at start of `applyRerankIfEnabled()` | FR-12, K8 |
| FR-BR-12 | Cross-encoder scoring uses batch processing; batch size configurable | `RerankerService.rerank()` implementation | FR-13 |
| FR-BR-13 | Quantization (q8/fp32) configurable per model; q8 default for latency | `RerankerConfig.model.quantization` | FR-14, Q2 |
| FR-BR-14 | p95 rerank latency threshold documented in config and evidence reports; agreed by SM+QA before DEV | `RerankerConfig.performance.timeoutMs` + benchmark report | AC-C.4, Q1 |

---

## 6. Constraints & Assumptions

### 6.1 Technical Constraints

| Constraint | Description | Impact |
|------------|-------------|--------|
| CON-01 | **ONNX Runtime + transformers.js** — must use existing pattern in `OnnxEmbeddingBackend` | Limits model choices to transformers.js-compatible ONNX models |
| CON-02 | **CPU-only inference** — no GPU/ONNX CUDA execution provider in current stack | Latency budget must account for CPU cross-encoder (50 pairs × ~5-10ms each) |
| CON-03 | **Single-process cache** — in-memory Map, no Redis/distributed cache | Cache invalidation on restart; acceptable for offline tests |
| CON-04 | **TypeScript/Node.js** — backend is Hono + TypeScript; no Python inference service | Cross-encoder must run in Node via ONNX Runtime Web/Node |
| CON-05 | **Frozen embedding model** — `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (384-dim) cannot change | Reranker consumes text, not vectors — compatible but model choice constrained |
| CON-06 | **Wave 2 hybrid contract immutable** — `HybridSearchError` codes, `PROJECT_CONTEXT_REQUIRED`, degrade flags | Reranker must be additive; cannot modify existing error semantics (K8) |
| CON-07 | **D41 code standards** — ≤200 lines/file, ≤20 SLOC/function, separate models | `RerankerService`, `RerankCacheService`, `RerankStage` each in own files |
| CON-08 | **D44 wave dossier** — FSD/TDD/STP/STC/TEST-REPORT shared across SA4E-469/470/471 | File placement and document organisation per SM decision (Q5) |

### 6.2 Assumptions

| Assumption | Validation |
|------------|------------|
| ASM-01 | A multilingual MiniLM cross-encoder compatible with transformers.js ONNX pipeline exists and can be cached offline | Pre-DEV spike (R-W3-01) |
| ASM-02 | Wave 2 `HybridSearchService` at `backend/src/modules/memory/engine/hybrid/` is stable and the hook point (`after RrfFusionStage.fuse()`) is correct | Code verified 2026-12-22 (BRD §3.6) |
| ASM-03 | `HYBRID_MAX_CANDIDATES = 200` provides sufficient candidates; top-50 window captures relevant set | Q3 — TDD can adjust, default 50 |
| ASM-04 | Cross-encoder scoring 50 pairs on CPU fits within 500ms p95 budget (q8, batch=16) | Benchmark will validate; threshold per Q1 |
| ASM-05 | No new DB schema needed; reranker adds no persisted state | X6 — if implementation proves otherwise, scope change |
| ASM-06 | Benchmark fixture (≥30 VI paraphrase Qs) can be curated and reviewed before gate | BR-W3-08 — BA/SM review required |
| ASM-07 | Parallel Wave 3 stories (SA4E-470 CRAG, SA4E-471 doc-graph) don't modify the fusion stage | SM file-zone rule (IMPLEMENTATION_PLAN §4) |

---

## 7. Traceability Matrix (BRD AC → FSD FR → Test → Evidence)

| BRD AC | FSD FR | Test ID (Reserved) | Evidence Path | Status |
|--------|--------|-------------------|---------------|--------|
| AC-C.1 | FR-08 | T-AC-C.1 | `evidence/phase-1-reranker/benchmark-report.json` | OPEN |
| AC-C.2 | FR-08, FR-BR-09 | T-AC-C.2 | `evidence/phase-1-reranker/ndcg-report.json` | OPEN |
| AC-C.3 | FR-08 | T-AC-C.3 | `evidence/phase-1-reranker/recall-report.json` | OPEN |
| AC-C.4 | FR-07, FR-BR-14 | T-AC-C.4 | `evidence/phase-1-reranker/latency-report.json` + threshold doc | OPEN |
| AC-C.5 | FR-04, FR-BR-03 | T-AC-C.5 | `evidence/phase-1-reranker/fallback-test.json` | OPEN |
| AC-C.6 | FR-10, FR-BR-01 | T-AC-C.6 | `evidence/phase-1-reranker/regression-test.log` | OPEN |
| AC-C.7 | FR-06, FR-BR-05, FR-BR-06 | T-AC-C.7 | `evidence/phase-1-reranker/log-hygiene-scan.json` | OPEN |
| AC-C.8 | FR-09, FR-BR-07 | T-AC-C.8 | `evidence/phase-1-reranker/offline-proof.json` | OPEN |

### 7.1 Detailed FR → Test Mapping

| FSD FR | Test Scenario | Test Type | Location (Planned) |
|--------|---------------|-----------|---------------------|
| FR-01 | Rerank stage invoked after RRF in KB path | Integration | `tests/integration/reranker/rerank-stage.test.ts` |
| FR-02 | Model loads via OnnxEmbeddingBackend pattern | Unit | `tests/unit/reranker/onnx-loader.test.ts` |
| FR-03 | Window sizing: 50 in → 10 out | Unit | `tests/unit/reranker/window-sizing.test.ts` |
| FR-04 | Fallback: model missing → RRF order + warn | Integration | `tests/integration/reranker/fallback-model-missing.test.ts` |
| FR-04 | Fallback: load error → RRF order + warn | Integration | `tests/integration/reranker/fallback-load-error.test.ts` |
| FR-04 | Fallback: timeout → RRF order + warn | Integration | `tests/integration/reranker/fallback-timeout.test.ts` |
| FR-05 | Cache hit returns cached order, logs hit | Unit | `tests/unit/reranker/cache-hit.test.ts` |
| FR-05 | Cache miss computes, stores, returns | Unit | `tests/unit/reranker/cache-miss.test.ts` |
| FR-05 | Cache TTL expiry invalidates entry | Unit | `tests/unit/reranker/cache-ttl.test.ts` |
| FR-06 | Log contains queryHash, latency, scores, cacheHit | Integration | `tests/integration/reranker/audit-logging.test.ts` |
| FR-06 | Log contains NO query text, passage, PII | Security/Unit | `tests/unit/reranker/log-redaction.test.ts` |
| FR-07 | p95 latency ≤ threshold (load test) | Performance | `tests/performance/reranker/latency-p95.test.ts` |
| FR-08 | Harness runs ≥30 questions, computes all metrics | E2E | `benchmark/harness.test.ts` |
| FR-09 | All tests pass with `--offline` / no network | CI | `package.json` scripts + Jest config |
| FR-10 | `search_symbols` / `get_curated_context` suites green | Regression | Existing test suites (Wave 2) |
| FR-11 | Result items include rerankScore, rerankLatencyMs, degraded, degradeReason | Integration | `tests/integration/reranker/response-schema.test.ts` |
| FR-12 | `rerankEnabled: false` disables stage completely | Integration | `tests/integration/reranker/disable-flag.test.ts` |
| FR-13 | Batch scoring processes all candidates | Unit | `tests/unit/reranker/batch-scoring.test.ts` |
| FR-14 | q8 vs fp32 quantization selectable | Unit | `tests/unit/reranker/quantization.test.ts` |

---

## Appendix A — Open Questions (from BRD §6.3)

| # | Question | Owner | Blocking? | FSD Impact |
|---|----------|-------|-----------|------------|
| Q1 | Numeric p95 latency threshold for AC-C.4 | SM + QA | **Yes** | Sets `RerankerConfig.performance.timeoutMs` default; gate verdict |
| Q2 | Cross-encoder model choice (id, quantization, cache location) | SA → SM | **Yes** | Sets `RerankerConfig.model.id`, `quantization`; affects FR-02, FR-14 |
| Q3 | Rerank input window: top-50 fixed or configurable from `HYBRID_MAX_CANDIDATES=200`? | SM + SA | No | Sets `RerankerConfig.window.inputTopK` default |
| Q4 | Composition with composite score: rerank replaces order OR rescores within window? | SA → SM | No | Affects `HybridSearchService.applyRerankIfEnabled()` merge logic |
| Q5 | Wave 3 D44 dossier: shared set vs per-story slices | SM | No | Affects file paths, document organisation |
| Q6 | File placement: `modules/memory/search/` (plan) vs `modules/memory/engine/hybrid/` (actual) | SA | No | Sets `RerankerService` location |

---

## Appendix B — Glossary

| Term | Definition |
|------|------------|
| Cross-encoder | Reranking model scoring (query, passage) pair jointly; more accurate than bi-encoder, more expensive |
| RRF | Reciprocal Rank Fusion — governed merge of BM25/vector/graph legs (`fuseRankedList`, RRF_K=60) |
| Composite score | Wave 2 heuristic multiplier (temporal × confidence × superseded × outcome) applied after RRF |
| NDCG@10 | Normalized Discounted Cumulative Gain at rank 10 — ranking quality metric |
| recall@10 | Share of 10 expected ground-truth hits returned in top 10 |
| MRR | Mean Reciprocal Rank — average of 1/rank of first relevant hit |
| Degrade-with-warning | Fallback contract: on model failure, keep RRF order + log warning — never fail request |
| Query hash | SHA-256(normalizedQuery + modelId + configHash) — cache key, no sensitive data |
| RRF_K | Reciprocal Rank Fusion constant = 60 (governed, BR-W2-04) |

---

## Appendix C — File Placement Plan (TDD Decision Q6)

| Component | Planned Location | Rationale |
|-----------|------------------|-----------|
| `RerankerService` | `backend/src/modules/memory/engine/hybrid/reranker/RerankerService.ts` | Beside `RrfFusionStage`, `CompositeScorer` |
| `RerankCacheService` | `backend/src/modules/memory/engine/hybrid/reranker/RerankCacheService.ts` | Single responsibility, testable |
| `RerankStage` (integration) | `backend/src/modules/memory/engine/hybrid/reranker/RerankStage.ts` | Hooks into `HybridSearchService` |
| Types | `backend/src/modules/memory/engine/hybrid/reranker/types.ts` | Co-located with reranker module |
| Config schema | `backend/src/config/schema.ts` (extend `HybridSearchConfig`) | Central config |
| Benchmark harness | `benchmark/reranker/` (CLI entry: `benchmark/reranker/cli.ts`) | Separate from source, runs offline |
| Fixture | `benchmark/fixtures/reranker-vi-paraphrase-v1.json` | Versioned in repo |
| Evidence output | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` | Per BRD §4.4 |
| Unit tests | `tests/unit/reranker/` | D41 structure |
| Integration tests | `tests/integration/reranker/` | D41 structure |
| Performance tests | `tests/performance/reranker/` | D41 structure |

---

## Appendix D — Configuration Defaults (Proposed)

```json
{
  "rerankEnabled": true,
  "rerankModelId": "Xenova/ms-marco-MiniLM-L6-v2",
  "rerankModelQuantization": "q8",
  "rerankTopK": 50,
  "rerankOutputLimit": 10,
  "rerankTimeoutMs": 500,
  "rerankCacheEnabled": true,
  "rerankCacheTtlMs": 300000,
  "rerankBatchSize": 16,
  "rerankCacheDir": "${CACHE_DIR}/onnx"
}
```

> **Note**: `rerankModelId` and `rerankTimeoutMs` are pending Q1/Q2 resolution.

---

*End of FSD — SA4E-469 v1.0 (2026-12-22) — TA Agent.*

## Addendum 2026-12-24 — hành vi chức năng as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Cấu hình người dùng thấy: kbRag.rerankerEnabled (mặc định TẮT), rerankerModelId (onnx-community/bge-reranker-v2-m3-ONNX, cần restart), rerankerTopIn 50, rerankerTopOut 10, rerankerTimeoutMs 3000, rerankerCacheTtlSec 300; trạng thái chỉ đọc kbRagStatus.rerankerModelPresent. Chỉ chạy khi hybridSearchEnabled cũng bật.
- Màn hình: trang admin backend → Configuration → nút **kbRag** / **kbRagStatus** (chỉ với các ticket có khóa kbRag).
- Hướng dẫn người dùng (ảnh thật từ bản build): `UG.md`.

![screenshot-config-kbrag-reranker.png](diagrams/screenshot-config-kbrag-reranker.png)

![screenshot-config-kbrag-status.png](diagrams/screenshot-config-kbrag-status.png)

