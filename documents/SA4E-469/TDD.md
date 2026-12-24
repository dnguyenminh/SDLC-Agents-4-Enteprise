# Technical Design Document (TDD)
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
| Author | SA Agent (Solution Architect) |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | **Draft** — awaiting SM verification |
| Source BRD | `documents/SA4E-469/BRD.md` v1.0 (2026-12-22) |
| Source FSD | `documents/SA4E-469/FSD.md` v1.0 (2026-12-22) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | SA Agent | Initial TDD from BRD v1.0 and FSD v1.0, with codebase-verified architecture |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| SM / Release Owner | ☐ Technical design and hook points confirmed |
| BA Agent | ☐ Business requirements correctly translated |
| QA Agent | ☐ Testability and evidence paths confirmed |
| Security Agent | ☐ Log/cache hygiene requirements accepted |
| DevOps Agent | ☐ Model cache artefact and deployment readiness confirmed |

---

## 1. Introduction

### 1.1 Purpose
This Technical Design Document (TDD) defines the complete technical implementation for **SA4E-469 KB Reranker**. The reranker inserts a cross-encoder semantic reranking stage after the existing Reciprocal Rank Fusion (RRF) in the KB document retrieval path, rescoring the top-50 fused candidates using an ONNX MiniLM cross-encoder and returning the top-10 semantically ordered results.

### 1.2 Scope
**In Scope:**
- ONNX cross-encoder reranker (MiniLM) reusing existing `OnnxEmbeddingBackend` pattern
- Post-RRF hook in `HybridSearchService` for KB document path only
- Offline benchmark harness (≥30 Vietnamese paraphrase questions)
- Degrade-with-warning fallback (model missing/load error/timeout → RRF order + warn log)
- Latency budget + query-hash cache + score logging
- All unit/integration tests run offline (no network)

**Out of Scope:**
- Rerank on code path (`search_symbols`, `get_curated_context`)
- Query rewrite / CRAG (`SA4E-470`)
- Replace RRF fusion
- New DB schema / migrations
- Production writes (`sa4e_db`)
- Version bump / tag / merge / push / VSIX

### 1.3 Technology Stack
- **Runtime**: Node.js 22.23.4 (ESM)
- **Framework**: Hono 4.13.14 (HTTP server)
- **ML Inference**: @huggingface/transformers 4.3.1 (ONNX Runtime Web/Node, CPU)
- **Database**: SQLite (test/UAT) / PostgreSQL (prod) via `DatabaseAdapter` abstraction
- **Testing**: vitest 4.1.9 (unit/integration), Playwright 1.60.0 (E2E-UI)
- **Logging**: pino 9.14.0 (structured JSON)
- **Config**: Zod 4.6.6 (schema validation)
- **Build**: TypeScript 5.5.0, tsx 4.0.0

### 1.4 Design Principles
1. **Additive, non-invasive**: The rerank stage is inserted after RRF fusion without modifying existing fusion, filtering, or paging logic.
2. **Reuse existing patterns**: ONNX model loading follows `OnnxEmbeddingBackend` (cache-first, memoized init, q8 quantization).
3. **Fail-safe by default**: Any reranker failure degrades to RRF order with warning log — never a 500, never lost results.
4. **Observability without sensitivity**: Logs carry query hash, latency, scores, cache hit/miss — never raw query text or passage content.
5. **Offline-first**: Model pre-cached in repo/CI artefact; tests run without network access.
6. **D41 Code Standards**: ≤200 lines/file, ≤20 SLOC/function, separate models/interfaces.

![Reranker Business Flow](diagrams/reranker-business-flow.png)
*[Edit in draw.io](diagrams/reranker-business-flow.drawio)*

---

## 2. System Architecture

### 2.1 High-Level Architecture

```mermaid
graph TB
    subgraph "Consumer Layer"
        A[search_symbols tool]
        B[get_curated_context tool]
        C[External API Consumer]
    end

    subgraph "Hybrid Search Pipeline (Wave 2 + Reranker)"
        D[HybridSearchService.search()]
        E[PROJECT_CONTEXT_REQUIRED Gate]
        F[Query Embedding Guard]
        G[BM25 Leg]
        H[Vector Leg]
        I[Graph Leg]
        J[DegradeHandler]
        K[RrfFusionStage.fuse()]
        L[CompositeScorer]
        M[RerankStage (NEW)]
        N[Query-Hash Cache]
        O[Audit Logger]
        P[HybridFilterPipeline]
        Q[Paging]
        R[ContextPackager]
    end

    subgraph "Reranker Components (NEW)"
        S[RerankerService]
        T[RerankCacheService]
        U[Cross-Encoder Model (ONNX)]
        V[Benchmark Harness]
    end

    A --> D
    B --> D
    C --> D
    D --> E
    E --> F
    F --> G
    F --> H
    F --> I
    G --> J
    H --> J
    I --> J
    J --> K
    K --> L
    L --> M
    M --> N
    M --> O
    M --> S
    S --> U
    S --> T
    M --> P
    P --> Q
    Q --> R
    V --> S
    V --> T
    V --> U
```

![Architecture Diagram](diagrams/architecture.png)
*[Edit in draw.io](diagrams/architecture.drawio)*

### 2.2 Component Responsibilities

| Component | Location | Responsibility |
|-----------|----------|----------------|
| `HybridSearchService` | `backend/src/modules/memory/engine/hybrid/HybridSearchService.ts` | Orchestrates the full hybrid search pipeline; integrates rerank stage after RRF fusion |
| `RrfFusionStage` | `backend/src/modules/memory/engine/hybrid/RrfFusionStage.ts` | Fuses three leg results via RRF (K=60), applies composite score |
| `RerankStage` | `backend/src/modules/memory/engine/hybrid/reranker/RerankStage.ts` (NEW) | Integration glue: calls `RerankerService`, handles fallback, merges results |
| `RerankerService` | `backend/src/modules/memory/engine/hybrid/reranker/RerankerService.ts` (NEW) | Core reranking logic: loads cross-encoder, scores (query, passage) pairs, batch processing |
| `RerankCacheService` | `backend/src/modules/memory/engine/hybrid/reranker/RerankCacheService.ts` (NEW) | In-memory query-hash cache with TTL, key = SHA-256(query + modelId + configHash) |
| `Cross-Encoder Model` | ONNX file in cache (`embeddingCacheDir`) | `Xenova/ms-marco-MiniLM-L6-v2` (q8 quantized) — scores query-passage relevance |
| `Benchmark Harness` | `benchmark/reranker/cli.ts` (NEW) | Offline evaluation: runs baseline + reranked, computes recall@10/NDCG@10/MRR/p95 latency |

### 2.3 Data Flow (KB Document Path with Reranker)

```mermaid
sequenceDiagram
    participant Consumer
    participant HybridSearchService
    participant RrfFusionStage
    participant RerankStage
    participant RerankerService
    participant RerankCacheService
    participant CrossEncoderModel
    participant AuditLogger

    Consumer->>HybridSearchService: search(query, scopeCtx, options)
    HybridSearchService->>HybridSearchService: PROJECT_CONTEXT_REQUIRED gate
    HybridSearchService->>HybridSearchService: Query embedding + guard
    par Parallel Legs
        HybridSearchService->>BM25Leg: search()
        HybridSearchService->>VectorLeg: search()
        HybridSearchService->>GraphLeg: search()
    end
    HybridSearchService->>DegradeHandler: resolveLegResults()
    HybridSearchService->>RrfFusionStage: fuse(legs)
    RrfFusionStage->>RrfFusionStage: RRF fusion + CompositeScorer
    RrfFusionStage-->>HybridSearchService: ranked candidates (fusedScore × compositeScore)
    HybridSearchService->>RerankStage: applyRerankIfEnabled(query, fusedCandidates)
    alt Rerank Enabled
        RerankStage->>RerankCacheService: get(queryHash)
        alt Cache Hit
            RerankCacheService-->>RerankStage: cached rerankedIds + scores
            RerankStage->>AuditLogger: log(cacheHit=true, latency=0)
        else Cache Miss
            RerankStage->>RerankerService: rerank(query, top50Candidates)
            RerankerService->>CrossEncoderModel: loadOnce() (memoized)
            CrossEncoderModel-->>RerankerService: FeatureExtractor (ONNX pipeline)
            loop Batch scoring (batchSize=16)
                RerankerService->>CrossEncoderModel: extractor([query, passage], ...)
                CrossEncoderModel-->>RerankerService: relevance scores (0-1)
            end
            RerankerService-->>RerankStage: RerankResult (top-10, scores, latency, degraded=false)
            RerankStage->>RerankCacheService: set(queryHash, rerankedIds, scores)
            RerankStage->>AuditLogger: log(queryHash, latency, scores, cacheHit=false)
        end
        RerankStage->>RerankStage: Merge reranked top-10 + remaining candidates
    else Rerank Disabled or Degraded
        RerankStage->>AuditLogger: log(degraded=true, degradeReason)
        RerankStage->>RerankStage: Return original RRF order with degraded flags
    end
    RerankStage-->>HybridSearchService: final candidates
    HybridSearchService->>HybridFilterPipeline: apply filters
    HybridSearchService->>HybridSearchService: Paging (limit=10)
    HybridSearchService-->>Consumer: HybridSearchResult (with rerank metadata)
```

![Sequence Diagram](diagrams/sequence.png)
*[Edit in draw.io](diagrams/sequence.drawio)*

### 2.4 Deployment Architecture

```mermaid
graph LR
    subgraph "Build / CI"
        A[Source Code]
        B[ONNX Model Cache\n(repo / CI artefact /\nbaked image)]
        C[Benchmark Fixture\n(benchmark/fixtures/)]
        D[npm run build]
        E[dist/]
    end

    subgraph "Test Stack (UAT)"
        F[SQLite Test DB\n(sa4e_db_test)]
        G[vitest Unit/Integration]
        H[Benchmark Harness]
        I[Evidence Output\n(documents/KB-RAG-PIPELINE/evidence/)]
    end

    subgraph "Production (sa4e_db - ZERO-WRITE)"
        J[PostgreSQL\n(knowledge_entries,\nknowledge_chunk_vector)]
        K[Hono Server\n(dist/index.js)]
        L[ONNX Runtime\n(CPU, transformers.js)]
    end

    A --> D
    B --> D
    C --> H
    D --> E
    E --> G
    E --> H
    E --> K
    F --> G
    G --> I
    H --> I
    J --> K
    B --> L
    L --> K
```

![Deployment Diagram](diagrams/deployment.png)
*[Edit in draw.io](diagrams/deployment.drawio)*

---

## 3. Detailed Design

### 3.1 Module Structure

```
backend/src/modules/memory/engine/hybrid/
├── reranker/
│   ├── types.ts                    # TypeScript interfaces (RerankCandidate, RerankResult, etc.)
│   ├── RerankerService.ts          # Core reranking logic (cross-encoder scoring)
│   ├── RerankCacheService.ts       # In-memory query-hash cache with TTL
│   ├── RerankStage.ts              # Integration glue for HybridSearchService
│   ├── RerankerConfig.ts           # Configuration schema + defaults
│   └── index.ts                    # Barrel export
├── RrfFusionStage.ts               # Existing — unchanged
├── HybridSearchService.ts          # Modified — integrates RerankStage
├── hybrid-config.ts                # Existing — HYBRID_SEARCH_ENV_VAR flag
├── types.ts                        # Extended — RerankedItem, HybridSearchResult additions
└── ...

backend/src/config/
├── schema.ts                       # Extended — RerankerConfig section

benchmark/
├── reranker/
│   ├── cli.ts                      # CLI entry point (npm run benchmark:reranker)
│   ├── harness.ts                  # Benchmark orchestration
│   ├── metrics.ts                  # recall@10, NDCG@10, MRR, p95 latency
│   ├── fixtures/
│   │   └── reranker-vi-paraphrase-v1.json  # ≥30 VI paraphrase Qs + ground truth
│   └── __tests__/
│       └── harness.test.ts         # Harness self-test

tests/
├── unit/reranker/
│   ├── onnx-loader.test.ts
│   ├── window-sizing.test.ts
│   ├── cache-hit.test.ts
│   ├── cache-miss.test.ts
│   ├── cache-ttl.test.ts
│   ├── batch-scoring.test.ts
│   ├── quantization.test.ts
│   └── log-redaction.test.ts
├── integration/reranker/
│   ├── rerank-stage.test.ts
│   ├── fallback-model-missing.test.ts
│   ├── fallback-load-error.test.ts
│   ├── fallback-timeout.test.ts
│   ├── audit-logging.test.ts
│   ├── response-schema.test.ts
│   └── disable-flag.test.ts
└── performance/reranker/
    └── latency-p95.test.ts
```

![Component Diagram](diagrams/component.png)
*[Edit in draw.io](diagrams/component.drawio)*

### 3.2 Key Interfaces and Types

#### 3.2.1 Reranker Types (`reranker/types.ts`)

```typescript
// backend/src/modules/memory/engine/hybrid/reranker/types.ts

import type { HybridResult } from '../types.js';

/** Input candidate for reranking — extends the fused HybridResult. */
export interface RerankCandidate {
  id: string;                    // Chunk/entry ID (stringified number)
  text: string;                  // Passage text for cross-encoder scoring
  fusedScore: number;            // RRF fused score (before composite)
  compositeScore: number;        // Heuristic composite score
  finalScore: number;            // fusedScore * compositeScore (Wave 2 order)
  metadata: Record<string, unknown>;
}

/** Configuration options for a single rerank call. */
export interface RerankOptions {
  topK?: number;                 // Default: 50 (input window)
  outputLimit?: number;          // Default: 10 (output window)
  timeoutMs?: number;            // Default: from config (latency budget)
  useCache?: boolean;            // Default: true
}

/** Output of the rerank operation. */
export interface RerankResult {
  results: RerankedItem[];
  degraded: boolean;
  degradeReason?: RerankDegradeReason;
  rerankLatencyMs: number;
  cacheHit: boolean;
  queryHash: string;
}

/** Reranked item with cross-encoder score. */
export interface RerankedItem extends RerankCandidate {
  rerankScore: number;           // Cross-encoder relevance score (0-1, higher = more relevant)
  rerankLatencyMs: number;       // Approximate per-item scoring latency
}

/** Degradation reasons — matches FSD §3.1 ALT-01/02/03/04. */
export type RerankDegradeReason =
  | 'RERANK_MODEL_UNAVAILABLE'
  | 'RERANK_TIMEOUT'
  | 'RERANK_INFERENCE_ERROR'
  | 'RERANK_DISABLED';

/** Cache entry stored by query hash. */
export interface RerankCacheEntry {
  queryHash: string;             // SHA-256(normalizedQuery + modelId + configHash)
  rerankedIds: string[];         // Ordered chunk IDs (top-10)
  rerankScores: number[];        // Corresponding rerankScore values
  timestamp: number;             // Unix ms
  modelVersion: string;          // Model ID + quantization tag (e.g., "Xenova/ms-marco-MiniLM-L6-v2:q8")
  configHash: string;            // Hash of rerank config affecting output (topK, outputLimit, batchSize)
}
```

#### 3.2.2 Extended Hybrid Types (`hybrid/types.ts` — additions)

```typescript
// Additions to existing HybridResult and HybridSearchResult

export interface HybridResult {
  // ... existing fields ...
  entry: KnowledgeEntry;
  score: number;                 // finalScore = fusedScore × compositeScore
  matchType: string;
  contributing: ReadonlyArray<{ source: string; rank: number }>;
  
  // NEW: Reranker metadata (populated by RerankStage)
  rerankScore?: number;          // Cross-encoder score (undefined if rerank disabled/degraded)
  rerankLatencyMs?: number;      // Per-item latency
  degraded?: boolean;            // True if this item went through fallback
  degradeReason?: RerankDegradeReason;
}

export interface HybridSearchResult {
  // ... existing fields ...
  results: readonly HybridResult[];
  degraded: boolean;             // True if ANY stage degraded (vector leg OR reranker)
  degrade_reason: string | null; // Aggregate: "VECTOR_LEG_FAILED;RERANK_MODEL_UNAVAILABLE"
  leg_errors: readonly LegError[];
  packaged: PackagedContext | null;
  total_candidates: number;
  
  // NEW: Rerank stage timing
  stages?: {
    retrievalMs: number;
    fusionMs: number;
    rerankMs?: number;           // Rerank stage latency (if enabled)
    pagingMs: number;
  };
  cacheInfo?: {
    queryHash: string;
    cacheHit: boolean;
  };
}
```

#### 3.2.3 Reranker Configuration (`reranker/RerankerConfig.ts`)

```typescript
// backend/src/modules/memory/engine/hybrid/reranker/RerankerConfig.ts

import { z } from 'zod';

/** Zod schema for reranker configuration (merged into HybridSearchConfig). */
export const RerankerConfigSchema = z.object({
  // Feature flag
  enabled: z.boolean().default(true),
  
  // Model specification
  model: z.object({
    id: z.string().default('Xenova/ms-marco-MiniLM-L6-v2'),
    quantization: z.enum(['q8', 'fp32']).default('q8'),
    maxSequenceLength: z.number().int().positive().default(512),
  }).default({}),
  
  // Window sizing
  window: z.object({
    inputTopK: z.number().int().positive().default(50),
    outputLimit: z.number().int().positive().default(10),
  }).default({}),
  
  // Performance
  performance: z.object({
    timeoutMs: z.number().int().positive().default(500),  // Per Q1: SM+QA agreed threshold
    batchSize: z.number().int().positive().default(16),
    warmupOnStart: z.boolean().default(true),
  }).default({}),
  
  // Caching
  cache: z.object({
    enabled: z.boolean().default(true),
    ttlMs: z.number().int().positive().default(300_000),  // 5 minutes
    maxEntries: z.number().int().positive().default(1000),
  }).default({}),
  
  // Logging
  logging: z.object({
    logScores: z.boolean().default(true),
    logLatency: z.boolean().default(true),
    logCacheHits: z.boolean().default(true),
    redactQuery: z.boolean().default(true),  // Never log raw query
  }).default({}),
});

export type RerankerConfig = z.infer<typeof RerankerConfigSchema>;

/** Default configuration (can be overridden via env / config file). */
export const DEFAULT_RERANKER_CONFIG: RerankerConfig = {
  enabled: true,
  model: { id: 'Xenova/ms-marco-MiniLM-L6-v2', quantization: 'q8', maxSequenceLength: 512 },
  window: { inputTopK: 50, outputLimit: 10 },
  performance: { timeoutMs: 500, batchSize: 16, warmupOnStart: true },
  cache: { enabled: true, ttlMs: 300_000, maxEntries: 1000 },
  logging: { logScores: true, logLatency: true, logCacheHits: true, redactQuery: true },
};

/** Merge user config with defaults (deep merge for nested objects). */
export function mergeRerankerConfig(userConfig: Partial<RerankerConfig>): RerankerConfig {
  return RerankerConfigSchema.parse({
    ...DEFAULT_RERANKER_CONFIG,
    ...userConfig,
    model: { ...DEFAULT_RERANKER_CONFIG.model, ...userConfig.model },
    window: { ...DEFAULT_RERANKER_CONFIG.window, ...userConfig.window },
    performance: { ...DEFAULT_RERANKER_CONFIG.performance, ...userConfig.performance },
    cache: { ...DEFAULT_RERANKER_CONFIG.cache, ...userConfig.cache },
    logging: { ...DEFAULT_RERANKER_CONFIG.logging, ...userConfig.logging },
  });
}
```

### 3.3 Core Component Designs

#### 3.3.1 RerankerService (`reranker/RerankerService.ts`)

```typescript
// backend/src/modules/memory/engine/hybrid/reranker/RerankerService.ts

import pino from 'pino';
import { createHash } from 'crypto';
import type { FeatureExtractor } from '../../../../engine/parsers/embedding/OnnxEmbeddingBackend.js';
import type {
  RerankCandidate,
  RerankOptions,
  RerankResult,
  RerankDegradeReason,
  RerankerConfig,
} from './types.js';

const logger = pino({ name: 'reranker-service' });

/** Transformers.js module surface for cross-encoder (text-classification task). */
interface TransformersModule {
  env: { cacheDir: string; allowLocalModels: boolean };
  pipeline: (
    task: 'text-classification',
    modelId: string,
    options: { dtype: string; device: string },
  ) => Promise<CrossEncoderPipeline>;
}

type CrossEncoderPipeline = (
  inputs: { text: string; text_pair: string }[],
  options: { topk?: number; function_to_apply?: 'sigmoid' | 'softmax' | 'none' },
) => Promise<Array<{ label: string; score: number }>>;

export class RerankerService {
  private readonly config: RerankerConfig;
  private readonly cacheDir: string;
  private readonly logger: pino.Logger;
  private initPromise?: Promise<CrossEncoderPipeline>;
  private pipeline?: CrossEncoderPipeline;

  constructor(config: RerankerConfig, cacheDir: string, logger?: pino.Logger) {
    this.config = config;
    this.cacheDir = cacheDir;
    this.logger = logger ?? pino({ name: 'reranker-service' });
  }

  /** Main rerank entry point — returns top-N reranked candidates. */
  async rerank(
    query: string,
    candidates: RerankCandidate[],
    options?: RerankOptions,
  ): Promise<RerankResult> {
    const startTime = Date.now();
    const topK = options?.topK ?? this.config.window.inputTopK;
    const outputLimit = options?.outputLimit ?? this.config.window.outputLimit;
    const timeoutMs = options?.timeoutMs ?? this.config.performance.timeoutMs;
    const useCache = options?.useCache ?? this.config.cache.enabled;

    // Input validation
    if (candidates.length < 2) {
      return this.buildNoopResult(candidates, startTime, 'RERANK_DISABLED');
    }

    const inputCandidates = candidates.slice(0, topK);
    const queryHash = this.computeQueryHash(query);

    // Check cache
    if (useCache) {
      const cached = await this.cacheGet(queryHash);
      if (cached) {
        const latencyMs = Date.now() - startTime;
        this.logAudit({ queryHash, cacheHit: true, latencyMs, degraded: false });
        return this.buildCachedResult(cached, inputCandidates, latencyMs);
      }
    }

    // Load model (memoized)
    let pipeline: CrossEncoderPipeline;
    try {
      pipeline = await this.loadModelWithTimeout(timeoutMs);
    } catch (err) {
      return this.buildDegradedResult(inputCandidates, startTime, 'RERANK_MODEL_UNAVAILABLE', err);
    }

    // Score candidates in batches
    let scores: number[];
    try {
      scores = await this.scoreInBatches(query, inputCandidates, pipeline, timeoutMs);
    } catch (err) {
      return this.buildDegradedResult(inputCandidates, startTime, 'RERANK_INFERENCE_ERROR', err);
    }

    // Re-rank by cross-encoder score (descending)
    const reranked = this.reorderByScore(inputCandidates, scores, outputLimit);
    const latencyMs = Date.now() - startTime;

    // Cache the result
    if (useCache) {
      await this.cacheSet(queryHash, reranked);
    }

    // Audit log
    this.logAudit({
      queryHash,
      cacheHit: false,
      latencyMs,
      degraded: false,
      inputCount: inputCandidates.length,
      outputCount: reranked.length,
      scoreDelta: this.computeScoreDelta(inputCandidates, reranked),
    });

    return {
      results: reranked,
      degraded: false,
      rerankLatencyMs: latencyMs,
      cacheHit: false,
      queryHash,
    };
  }

  /** Health check — attempts to load model. */
  async isHealthy(): Promise<boolean> {
    try {
      await this.loadModelWithTimeout(this.config.performance.timeoutMs);
      return true;
    } catch {
      return false;
    }
  }

  /** Warm up the model (pre-load into memory). */
  async warmup(): Promise<void> {
    await this.loadModelWithTimeout(this.config.performance.timeoutMs);
  }

  /** Memoized model loading with transformers.js pipeline (cross-encoder). */
  private async loadModelWithTimeout(timeoutMs: number): Promise<CrossEncoderPipeline> {
    if (this.pipeline) return this.pipeline;

    if (!this.initPromise) {
      this.initPromise = (async () => {
        const mod = (await import('@huggingface/transformers')) as unknown as TransformersModule;
        mod.env.cacheDir = this.cacheDir;
        mod.env.allowLocalModels = false;  // Cache-only, no workspace ./models/
        this.logger.info(
          { modelId: this.config.model.id, cacheDir: this.cacheDir, dtype: this.config.model.quantization },
          'Loading ONNX cross-encoder model',
        );
        return mod.pipeline('text-classification', this.config.model.id, {
          dtype: this.config.model.quantization,
          device: 'cpu',
        });
      })();
    }

    // Race against timeout
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`Model load timeout after ${timeoutMs}ms`)), timeoutMs),
    );

    this.pipeline = await Promise.race([this.initPromise, timeoutPromise]);
    return this.pipeline;
  }

  /** Score query-passage pairs in batches. */
  private async scoreInBatches(
    query: string,
    candidates: RerankCandidate[],
    pipeline: CrossEncoderPipeline,
    timeoutMs: number,
  ): Promise<number[]> {
    const batchSize = this.config.performance.batchSize;
    const allScores: number[] = [];

    for (let i = 0; i < candidates.length; i += batchSize) {
      const batch = candidates.slice(i, i + batchSize);
      const inputs = batch.map((c) => ({ text: query, text_pair: c.text }));

      const batchPromise = pipeline(inputs, {
        topk: 1,
        function_to_apply: 'sigmoid',  // Output 0-1 relevance probability
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Batch scoring timeout after ${timeoutMs}ms`)), timeoutMs),
      );

      const results = await Promise.race([batchPromise, timeoutPromise]);
      allScores.push(...results.map((r) => r.score));
    }

    return allScores;
  }

  /** Reorder candidates by cross-encoder score (descending), take top-N. */
  private reorderByScore(
    candidates: RerankCandidate[],
    scores: number[],
    outputLimit: number,
  ): RerankedItem[] {
    const withScores = candidates.map((c, i) => ({
      ...c,
      rerankScore: scores[i],
      rerankLatencyMs: 0,  // Per-item latency not tracked individually; use total / count if needed
    }));

    withScores.sort((a, b) => b.rerankScore - a.rerankScore);
    return withScores.slice(0, outputLimit);
  }

  /** Compute SHA-256 hash of normalized query + modelId + configHash. */
  private computeQueryHash(query: string): string {
    const normalized = query.trim().toLowerCase();
    const configHash = createHash('sha256')
      .update(`${this.config.model.id}:${this.config.model.quantization}:${this.config.window.inputTopK}:${this.config.window.outputLimit}:${this.config.performance.batchSize}`)
      .digest('hex')
      .slice(0, 16);
    return createHash('sha256').update(`${normalized}|${configHash}`).digest('hex');
  }

  /** Build result when rerank is no-op (too few candidates). */
  private buildNoopResult(
    candidates: RerankCandidate[],
    startTime: number,
    degradeReason: RerankDegradeReason,
  ): RerankResult {
    const latencyMs = Date.now() - startTime;
    return {
      results: candidates.slice(0, this.config.window.outputLimit).map((c) => ({
        ...c,
        rerankScore: c.finalScore,  // Preserve original score as proxy
        rerankLatencyMs: 0,
      })),
      degraded: true,
      degradeReason,
      rerankLatencyMs: latencyMs,
      cacheHit: false,
      queryHash: this.computeQueryHash(''),  // Empty query hash for noop
    };
  }

  /** Build degraded result (fallback to RRF order). */
  private buildDegradedResult(
    candidates: RerankCandidate[],
    startTime: number,
    degradeReason: RerankDegradeReason,
    error: unknown,
  ): RerankResult {
    const latencyMs = Date.now() - startTime;
    this.logger.warn(
      { err: (error as Error).message, degradeReason, queryHash: this.computeQueryHash('') },
      'Rerank degraded — returning RRF order',
    );
    return {
      results: candidates.slice(0, this.config.window.outputLimit).map((c) => ({
        ...c,
        rerankScore: c.finalScore,
        rerankLatencyMs: 0,
      })),
      degraded: true,
      degradeReason,
      rerankLatencyMs: latencyMs,
      cacheHit: false,
      queryHash: this.computeQueryHash(''),
    };
  }

  /** Build result from cache entry. */
  private buildCachedResult(
    cacheEntry: RerankCacheEntry,
    inputCandidates: RerankCandidate[],
    latencyMs: number,
  ): RerankResult {
    const idToCandidate = new Map(inputCandidates.map((c) => [c.id, c]));
    const results: RerankedItem[] = cacheEntry.rerankedIds
      .map((id, idx) => {
        const candidate = idToCandidate.get(id);
        if (!candidate) return null;
        return {
          ...candidate,
          rerankScore: cacheEntry.rerankScores[idx],
          rerankLatencyMs: 0,
        };
      })
      .filter((r): r is RerankedItem => r !== null);

    return {
      results,
      degraded: false,
      rerankLatencyMs: latencyMs,
      cacheHit: true,
      queryHash: cacheEntry.queryHash,
    };
  }

  /** Cache operations (delegated to RerankCacheService in production). */
  private async cacheGet(queryHash: string): Promise<RerankCacheEntry | null> {
    // Implemented in RerankCacheService — placeholder for standalone testing
    return null;
  }

  private async cacheSet(queryHash: string, results: RerankedItem[]): Promise<void> {
    // Implemented in RerankCacheService
  }

  /** Structured audit logging (no sensitive content). */
  private logAudit(data: {
    queryHash: string;
    cacheHit: boolean;
    latencyMs: number;
    degraded: boolean;
    degradeReason?: RerankDegradeReason;
    inputCount?: number;
    outputCount?: number;
    scoreDelta?: { before: number[]; after: number[] };
  }): void {
    if (!this.config.logging.logLatency && !this.config.logging.logScores && !this.config.logging.logCacheHits) return;

    const logData: Record<string, unknown> = {
      queryHash: data.queryHash,
      cacheHit: data.cacheHit,
    };

    if (this.config.logging.logLatency) logData.rerankLatencyMs = data.latencyMs;
    if (this.config.logging.logCacheHits) logData.cacheHit = data.cacheHit;
    if (this.config.logging.logScores && data.scoreDelta) {
      logData.scoreBefore = data.scoreDelta.before.slice(0, 5);  // Top-5 only
      logData.scoreAfter = data.scoreDelta.after.slice(0, 5);
    }
    if (data.degraded) logData.degradeReason = data.degradeReason;

    this.logger.info(logData, 'rerank_audit');
  }

  /** Compute score delta for audit (top-5 before vs after). */
  private computeScoreDelta(
    input: RerankCandidate[],
    output: RerankedItem[],
  ): { before: number[]; after: number[] } {
    const before = input.slice(0, 5).map((c) => c.finalScore);
    const after = output.slice(0, 5).map((c) => c.rerankScore);
    return { before, after };
  }
}
```

#### 3.3.2 RerankCacheService (`reranker/RerankCacheService.ts`)

```typescript
// backend/src/modules/memory/engine/hybrid/reranker/RerankCacheService.ts

import pino from 'pino';
import type { RerankCacheEntry, RerankerConfig } from './types.js';

const logger = pino({ name: 'rerank-cache' });

/** In-memory query-hash cache with TTL and LRU eviction. */
export class RerankCacheService {
  private readonly cache = new Map<string, RerankCacheEntry>();
  private readonly config: RerankerConfig['cache'];
  private readonly modelVersion: string;
  private readonly configHash: string;
  private cleanupInterval?: NodeJS.Timeout;

  constructor(config: RerankerConfig, modelVersion: string, configHash: string) {
    this.config = config.cache;
    this.modelVersion = modelVersion;
    this.configHash = configHash;
    if (this.config.enabled) {
      this.startCleanupTimer();
    }
  }

  /** Get cache entry if not expired. */
  get(queryHash: string): RerankCacheEntry | null {
    if (!this.config.enabled) return null;
    const entry = this.cache.get(queryHash);
    if (!entry) return null;
    if (Date.now() > entry.timestamp + this.config.ttlMs) {
      this.cache.delete(queryHash);
      return null;
    }
    return entry;
  }

  /** Set cache entry (with LRU eviction if over maxEntries). */
  set(entry: RerankCacheEntry): void {
    if (!this.config.enabled) return;
    if (this.cache.size >= this.config.maxEntries) {
      this.evictOldest();
    }
    this.cache.set(entry.queryHash, entry);
  }

  /** Invalidate a specific entry. */
  invalidate(queryHash: string): boolean {
    return this.cache.delete(queryHash);
  }

  /** Clear all entries. */
  clear(): void {
    this.cache.clear();
  }

  /** Get cache stats for monitoring. */
  getStats(): { size: number; maxEntries: number; ttlMs: number; hitRate?: number } {
    return { size: this.cache.size, maxEntries: this.config.maxEntries, ttlMs: this.config.ttlMs };
  }

  /** Stop cleanup timer (for testing/shutdown). */
  stop(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = undefined;
    }
  }

  private evictOldest(): void {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [key, entry] of this.cache.entries()) {
      if (entry.timestamp < oldestTime) {
        oldestTime = entry.timestamp;
        oldestKey = key;
      }
    }
    if (oldestKey) this.cache.delete(oldestKey);
  }

  private startCleanupTimer(): void {
    // Run cleanup every TTL period (or 1 minute, whichever is smaller)
    const interval = Math.min(this.config.ttlMs, 60_000);
    this.cleanupInterval = setInterval(() => {
      const now = Date.now();
      for (const [key, entry] of this.cache.entries()) {
        if (now > entry.timestamp + this.config.ttlMs) {
          this.cache.delete(key);
        }
      }
    }, interval);
    // Don't prevent process exit
    this.cleanupInterval.unref?.();
  }
}

/** Factory to create cache service with computed config hash. */
export function createRerankCacheService(config: RerankerConfig): RerankCacheService {
  const modelVersion = `${config.model.id}:${config.model.quantization}`;
  const configHash = `${config.window.inputTopK}:${config.window.outputLimit}:${config.performance.batchSize}`;
  return new RerankCacheService(config, modelVersion, configHash);
}
```

#### 3.3.3 RerankStage (`reranker/RerankStage.ts`)

```typescript
// backend/src/modules/memory/engine/hybrid/reranker/RerankStage.ts

import type { HybridResult } from '../types.js';
import type { RerankerService } from './RerankerService.js';
import type { RerankCacheService } from './RerankCacheService.js';
import type { RerankerConfig, RerankCandidate, RerankDegradeReason } from './types.js';
import pino from 'pino';

const logger = pino({ name: 'rerank-stage' });

/** Convert HybridResult to RerankCandidate for the reranker. */
function toRerankCandidate(result: HybridResult): RerankCandidate {
  return {
    id: String(result.entry.id),
    text: result.entry.content ?? result.entry.summary ?? '',
    fusedScore: (result as any).fusedScore ?? result.score,  // Fallback to final score if fusedScore not stored
    compositeScore: (result as any).compositeScore ?? 1,
    finalScore: result.score,
    metadata: { entryId: result.entry.id, matchType: result.matchType },
  };
}

/** Convert RerankedItem back to HybridResult with rerank metadata. */
function toHybridResult(item: RerankedItem, originalEntry: HybridResult['entry']): HybridResult {
  return {
    entry: originalEntry,
    score: item.rerankScore,  // Rerank score becomes the new primary score
    matchType: 'hybrid-rrf-reranked',
    contributing: (originalEntry as any).contributing ?? [],
    rerankScore: item.rerankScore,
    rerankLatencyMs: item.rerankLatencyMs,
    degraded: item.degraded ?? false,
    degradeReason: item.degradeReason,
  };
}

/**
 * Integration stage: applies reranking after RRF fusion, before filtering/paging.
 * This is called from HybridSearchService.search() after RrfFusionStage.fuse().
 */
export class RerankStage {
  private readonly reranker: RerankerService;
  private readonly cache: RerankCacheService;
  private readonly config: RerankerConfig;

  constructor(
    reranker: RerankerService,
    cache: RerankCacheService,
    config: RerankerConfig,
  ) {
    this.reranker = reranker;
    this.cache = cache;
    this.config = config;
  }

  /** Main entry point — called from HybridSearchService after RRF fusion. */
  async apply(
    query: string,
    fusedCandidates: readonly HybridResult[],
    scopeCtx: { projectId: string; userId: string },
  ): Promise<{ results: HybridResult[]; degraded: boolean; degradeReason?: string; rerankLatencyMs: number; cacheHit: boolean; queryHash: string }> {
    // Feature flag check
    if (!this.config.enabled) {
      return this.buildDisabledResult(fusedCandidates);
    }

    // Convert to rerank candidates (need passage text)
    const candidates = fusedCandidates.map(toRerankCandidate).filter((c) => c.text.length > 0);

    if (candidates.length < 2) {
      return this.buildNoopResult(fusedCandidates, 'RERANK_DISABLED');
    }

    try {
      const rerankResult = await this.reranker.rerank(query, candidates, {
        topK: this.config.window.inputTopK,
        outputLimit: this.config.window.outputLimit,
        timeoutMs: this.config.performance.timeoutMs,
        useCache: this.config.cache.enabled,
      });

      // Merge reranked top-N with remaining candidates (positions N+1 onwards)
      const rerankedTop = rerankResult.results.map((item, idx) => {
        const originalEntry = fusedCandidates[idx]?.entry ?? candidates[idx]?.metadata.entryId
          ? fusedCandidates.find((fc) => fc.entry.id === candidates[idx].metadata.entryId)
          : undefined;
        return toHybridResult(item, originalEntry ?? candidates[idx].metadata.entryId as any);
      });

      const remaining = fusedCandidates.slice(this.config.window.inputTopK);
      const merged = [...rerankedTop, ...remaining];

      // Log at stage level (HybridSearchService also logs)
      logger.info(
        { queryHash: rerankResult.queryHash, rerankLatencyMs: rerankResult.rerankLatencyMs, degraded: rerankResult.degraded, cacheHit: rerankResult.cacheHit },
        'rerank_stage_complete',
      );

      return {
        results: merged,
        degraded: rerankResult.degraded,
        degradeReason: rerankResult.degradeReason,
        rerankLatencyMs: rerankResult.rerankLatencyMs,
        cacheHit: rerankResult.cacheHit,
        queryHash: rerankResult.queryHash,
      };
    } catch (error) {
      // Unexpected error → degrade with warning
      logger.warn({ err: (error as Error).message }, 'rerank_stage_unexpected_error');
      return this.buildDegradedResult(fusedCandidates, 'RERANK_INFERENCE_ERROR');
    }
  }

  /** Warm up the reranker (model load). */
  async warmup(): Promise<void> {
    await this.reranker.warmup();
  }

  /** Health check. */
  async isHealthy(): Promise<boolean> {
    return this.reranker.isHealthy();
  }

  private buildDisabledResult(fusedCandidates: readonly HybridResult[]) {
    return {
      results: [...fusedCandidates],
      degraded: true,
      degradeReason: 'RERANK_DISABLED' as RerankDegradeReason,
      rerankLatencyMs: 0,
      cacheHit: false,
      queryHash: '',
    };
  }

  private buildNoopResult(fusedCandidates: readonly HybridResult[], degradeReason: RerankDegradeReason) {
    return {
      results: [...fusedCandidates],
      degraded: true,
      degradeReason,
      rerankLatencyMs: 0,
      cacheHit: false,
      queryHash: '',
    };
  }

  private buildDegradedResult(fusedCandidates: readonly HybridResult[], degradeReason: RerankDegradeReason) {
    return {
      results: [...fusedCandidates].map((c) => ({
        ...c,
        degraded: true,
        degradeReason,
        rerankScore: c.score,
        rerankLatencyMs: 0,
      })),
      degraded: true,
      degradeReason,
      rerankLatencyMs: 0,
      cacheHit: false,
      queryHash: '',
    };
  }
}
```

### 3.4 HybridSearchService Integration

The `HybridSearchService` is modified to integrate the `RerankStage` after RRF fusion and before the filter pipeline.

```typescript
// backend/src/modules/memory/engine/hybrid/HybridSearchService.ts — MODIFIED SECTION

import { RerankStage } from './reranker/RerankStage.js';
import { RerankerService } from './reranker/RerankerService.js';
import { RerankCacheService, createRerankCacheService } from './reranker/RerankCacheService.js';
import { mergeRerankerConfig, type RerankerConfig, DEFAULT_RERANKER_CONFIG } from './reranker/RerankerConfig.js';
import type { HybridSearchOptions, HybridSearchResult, HybridResult } from './types.js';

export class HybridSearchService {
  // ... existing fields ...
  private readonly rerankStage: RerankStage;

  constructor(private readonly deps: HybridSearchDeps, rerankerConfig?: Partial<RerankerConfig>) {
    // ... existing initialization ...
    
    // Initialize reranker components
    const config = mergeRerankerConfig(rerankerConfig ?? {});
    const cacheDir = deps.engine?.getCacheDir?.() ?? process.env.KB_ONNX_CACHE_DIR ?? './.onnx-cache';
    const reranker = new RerankerService(config, cacheDir);
    const cache = createRerankCacheService(config);
    this.rerankStage = new RerankStage(reranker, cache, config);
  }

  async search(options: HybridSearchOptions): Promise<HybridSearchResult> {
    // ... existing Steps 0-5 (gate, embed, legs, degrade, fusion) ...
    
    // Step 6 (NEW): Rerank stage — after fusion, before filters/paging
    let rerankLatencyMs = 0;
    let rerankDegraded = false;
    let rerankDegradeReason: string | null = null;
    let rerankCacheHit = false;
    let rerankQueryHash = '';

    if (this.config.rerankEnabled ?? true) {
      const rerankResult = await this.rerankStage.apply(query, ranked, { projectId, userId: scopeCtx.userId });
      
      ranked = rerankResult.results;
      rerankLatencyMs = rerankResult.rerankLatencyMs;
      rerankDegraded = rerankResult.degraded;
      rerankDegradeReason = rerankResult.degradeReason ?? null;
      rerankCacheHit = rerankResult.cacheHit;
      rerankQueryHash = rerankResult.queryHash;
    }

    // Step 7: Filters (existing)
    const filtered = hasOptionalFilters ? await this.filterPipeline.apply(ranked, filterParams) : ranked;
    
    // Step 8: Anti-starvation loop (existing)
    // ... existing loop logic ...

    // Step 9: Build result with rerank metadata
    return this.buildResult(filtered, paged, resolved, options, {
      rerankLatencyMs,
      rerankDegraded,
      rerankDegradeReason,
      rerankCacheHit,
      rerankQueryHash,
    });
  }

  private async buildResult(
    filtered: readonly HybridResult[],
    paged: readonly HybridResult[],
    resolved: ResolvedLegs,
    options: HybridSearchOptions,
    rerankMeta: { rerankLatencyMs: number; rerankDegraded: boolean; rerankDegradeReason: string | null; rerankCacheHit: boolean; rerankQueryHash: string },
  ): Promise<HybridSearchResult> {
    const packaged = options.budgetTokens !== undefined
      ? await this.packager.package(paged as HybridResult[], options.budgetTokens)
      : null;

    const degradeReasons: string[] = [];
    if (resolved.degraded) degradeReasons.push(resolved.degradeReason!);
    if (rerankMeta.rerankDegraded) degradeReasons.push(rerankMeta.rerankDegradeReason!);

    return {
      results: paged as HybridResult[],
      degraded: resolved.degraded || rerankMeta.rerankDegraded,
      degrade_reason: degradeReasons.length > 0 ? degradeReasons.join(';') : null,
      leg_errors: resolved.legErrors,
      packaged,
      total_candidates: filtered.length,
      stages: {
        retrievalMs: 0,  // TODO: add timing instrumentation
        fusionMs: 0,
        rerankMs: rerankMeta.rerankLatencyMs,
        pagingMs: 0,
      },
      cacheInfo: rerankMeta.rerankCacheHit ? {
        queryHash: rerankMeta.rerankQueryHash,
        cacheHit: true,
      } : undefined,
    };
  }
}
```

### 3.5 Configuration Integration (`config/schema.ts` extension)

```typescript
// backend/src/config/schema.ts — ADDITIONS to UnifiedConfigSchema

export const UnifiedConfigSchema = z.object({
  // ... existing fields ...
  
  // SA4E-469: Reranker configuration
  rerankEnabled: z.boolean().default(true),
  rerankModelId: z.string().default('Xenova/ms-marco-MiniLM-L6-v2'),
  rerankModelQuantization: z.enum(['q8', 'fp32']).default('q8'),
  rerankTopK: z.number().int().positive().default(50),
  rerankOutputLimit: z.number().int().positive().default(10),
  rerankTimeoutMs: z.number().int().positive().default(500),  // Per Q1: SM+QA agreed threshold
  rerankCacheEnabled: z.boolean().default(true),
  rerankCacheTtlMs: z.number().int().positive().default(300_000),
  rerankBatchSize: z.number().int().positive().default(16),
  rerankCacheDir: z.string().default('${embeddingCacheDir}'),  // Reuse embedding cache dir
});

// Type inference includes new fields
export type UnifiedConfig = z.infer<typeof UnifiedConfigSchema>;
```

---

## 4. Data Design

### 4.1 Data Models Summary

| Model | Storage | Description |
|-------|---------|-------------|
| `RerankCandidate` | In-memory (transient) | Input to reranker: query + passage text + fused/composite scores |
| `RerankedItem` | In-memory (transient) | Output from reranker: adds `rerankScore`, `rerankLatencyMs` |
| `RerankCacheEntry` | In-memory Map (TTL) | Cached rerank results keyed by query hash |
| `HybridResult (extended)` | In-memory (response) | Adds `rerankScore`, `rerankLatencyMs`, `degraded`, `degradeReason` |
| `HybridSearchResult (extended)` | In-memory (response) | Adds `stages.rerankMs`, `cacheInfo`, aggregate `degraded` flags |
| Benchmark Fixture | File (JSON) | `benchmark/fixtures/reranker-vi-paraphrase-v1.json` — ≥30 Qs + ground truth |
| Benchmark Report | File (JSON/MD) | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` — measurement evidence |

### 4.2 Cache Design

**In-Memory Query-Hash Cache:**
- **Key**: SHA-256(normalizedQuery + modelId + quantization + windowConfig)
- **Value**: `RerankCacheEntry` { queryHash, rerankedIds[], rerankScores[], timestamp, modelVersion, configHash }
- **TTL**: 5 minutes (configurable via `rerankCacheTtlMs`)
- **Max Entries**: 1000 (LRU eviction)
- **Persistence**: None (by design — offline tests use fresh process; production can survive restart with cold cache)
- **Thread Safety**: Single-threaded Node.js event loop — no locks needed

**Cache Invalidation Triggers:**
- TTL expiry (periodic cleanup timer)
- Model version change (configHash includes modelId + quantization)
- Config change affecting output (topK, outputLimit, batchSize)
- Manual `cache.invalidate(queryHash)` or `cache.clear()`

### 4.3 Benchmark Fixture Schema

```json
{
  "version": "1.0",
  "description": "Vietnamese paraphrase questions for KB reranker evaluation",
  "createdAt": "2026-12-22T00:00:00.000Z",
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
      "metadata": { "category": "kb-usage", "difficulty": "easy", "expectedRecall": 0.8 }
    }
  ]
}
```

### 4.4 Database Schema Impact

**No database schema changes required.** The reranker adds no persisted state. All caching is in-memory. The existing `knowledge_entries` and `knowledge_chunk_vector` tables remain unchanged.

![Database Schema Diagram](diagrams/db-schema.png)
*[Edit in draw.io](diagrams/db-schema.drawio)*

---

## 5. Interface Design

### 5.1 Internal API: RerankerService

```typescript
// backend/src/modules/memory/engine/hybrid/reranker/RerankerService.ts

interface RerankerService {
  rerank(
    query: string,
    candidates: RerankCandidate[],
    options?: RerankOptions
  ): Promise<RerankResult>;

  isHealthy(): Promise<boolean>;
  warmup(): Promise<void>;
}
```

**Request:** `RerankCandidate[]` (max 50, each with `text`, `fusedScore`, `compositeScore`, `finalScore`)
**Response:** `RerankResult` { results: `RerankedItem[]` (top-10), degraded, degradeReason?, rerankLatencyMs, cacheHit, queryHash }
**Errors:** Never throws — returns degraded result with `degraded: true` and `degradeReason`

### 5.2 Integration Point: HybridSearchService

**Modified Method:** `search(options: HybridSearchOptions): Promise<HybridSearchResult>`

**New Response Fields:**
- `stages.rerankMs`: number — rerank stage latency
- `cacheInfo`: { queryHash: string; cacheHit: boolean } | undefined
- `results[].rerankScore`: number — cross-encoder score
- `results[].rerankLatencyMs`: number
- `results[].degraded`: boolean
- `results[].degradeReason`: RerankDegradeReason | undefined
- `degrade_reason`: string | null — aggregate (e.g., "VECTOR_LEG_FAILED;RERANK_MODEL_UNAVAILABLE")

### 5.3 CLI: Benchmark Harness

```bash
# Run full benchmark (baseline + reranked)
npm run benchmark:reranker

# Options
npm run benchmark:reranker -- --fixture=benchmark/fixtures/reranker-vi-paraphrase-v1.json
npm run benchmark:reranker -- --output=documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/
npm run benchmark:reranker -- --baseline-only   # Baseline only
npm run benchmark:reranker -- --rerank-only     # Reranked only
npm run benchmark:reranker -- --network-check   # Fail if network detected
npm run benchmark:reranker -- --threshold=500   # Override p95 threshold (ms)
```

**Exit Codes:**
- 0: All gates pass
- 1: Gate failure (report written)
- 2: Fixture/network/environment error

### 5.4 Configuration (Environment Variables)

| Env Var | Default | Description |
|---------|---------|-------------|
| `KB_RERANK_ENABLED` | `true` | Feature flag |
| `KB_RERANK_MODEL_ID` | `Xenova/ms-marco-MiniLM-L6-v2` | Cross-encoder model |
| `KB_RERANK_QUANTIZATION` | `q8` | `q8` or `fp32` |
| `KB_RERANK_TOP_K` | `50` | Input window |
| `KB_RERANK_OUTPUT_LIMIT` | `10` | Output window |
| `KB_RERANK_TIMEOUT_MS` | `500` | p95 budget (per Q1) |
| `KB_RERANK_CACHE_ENABLED` | `true` | Cache flag |
| `KB_RERANK_CACHE_TTL_MS` | `300000` | Cache TTL (5 min) |
| `KB_RERANK_BATCH_SIZE` | `16` | Batch scoring size |
| `KB_ONNX_CACHE_DIR` | `./.onnx-cache` | Model cache directory |

---

## 6. Security Design

### 6.1 Data Protection

| Requirement | Implementation |
|-------------|----------------|
| No sensitive content in logs | Query hash only (SHA-256); never raw query, passage text, or PII |
| No sensitive content in cache | Cache key = query hash; values = chunk IDs + scores only |
| Model cache isolation | `allowLocalModels = false`; only pre-cached ONNX files loaded |
| Offline operation | No network calls in tests; model pre-cached in repo/CI artefact |

### 6.2 Audit Logging

**Log Event:** `rerank_audit` (pino info level)
**Fields:**
- `queryHash`: string (SHA-256, no raw query)
- `rerankLatencyMs`: number
- `cacheHit`: boolean
- `degraded`: boolean (if true, includes `degradeReason`)
- `scoreBefore`: number[] (top-5 fused finalScore)
- `scoreAfter`: number[] (top-5 rerankScore)
- `inputCount`: number
- `outputCount`: number

**Log Hygiene Scan (AC-C.7):** Automated test scans all rerank log lines for:
- Raw query text (regex: `query["\s:]+[^"\s]+`)
- Passage content (regex: `text["\s:]+[^"\s]+`)
- PII patterns (email, phone, ID patterns)
- **Gate**: 0 findings = PASS

### 6.3 Failure Mode Security

| Failure Mode | Behavior | Security Property |
|--------------|----------|-------------------|
| Model missing | Degrade to RRF + warn log | Availability preserved; no error info leak |
| Load error | Degrade to RRF + warn log | No stack trace in response |
| Timeout | Degrade to RRF + warn log | Bounded latency; no hanging |
| Cache corruption | Invalidate entry, recompute | No stale/poisoned results served |
| OOM during batch | Degrade to RRF + warn log | Memory pressure contained |

---

## 7. Deployment Design

### 7.1 Runtime Profile (for UG Evidence)

| Aspect | Detail |
|--------|--------|
| **Start Command** | `npm run start` (runs `node dist/index.js`) |
| **Port** | Configurable via `PORT` env or config `port` (default 48721) |
| **Health Endpoint** | `GET /health` → { status: "ok", version: "1.56.0", modules: ["memory", "knowledge", ...] } |
| **Config File** | `config.json` at workspace root (loaded by `index.ts`) |
| **Detect Running Instance** | `lsof -i :48721` or `curl -s http://localhost:48721/health` |
| **Model Cache** | `KB_ONNX_CACHE_DIR` (default `./.onnx-cache`) — must be pre-populated |
| **Reuse Policy** | If health endpoint responds 200 with correct version → reuse; else restart |

### 7.2 Screen Inventory (for UG Evidence)

| Screen / Route | Type | Description |
|----------------|------|-------------|
| `GET /health` | API | Health check endpoint |
| `POST /api/v1/memory/search` | API | Hybrid search with reranker (KB path) |
| `npm run benchmark:reranker` | CLI | Offline benchmark harness |
| `search_symbols` | MCP Tool | Code search (code path — no reranker) |
| `get_curated_context` | MCP Tool | KB search with reranker (KB path) |

### 7.3 Feature Verification Points

| Feature | Verification Method |
|---------|---------------------|
| Reranker enabled | `GET /health` shows `reranker: "enabled"` in modules; `KB_RERANK_ENABLED=true` |
| Cross-encoder model loaded | Logs show `Loading ONNX cross-encoder model` on first request; `warmup()` completes |
| Rerank applied | Search response includes `rerankScore`, `rerankLatencyMs`, `stages.rerankMs` |
| Cache working | Second identical query shows `cacheHit: true`, `rerankLatencyMs ≈ 0` |
| Fallback works | Rename model file → search returns `degraded: true`, `degradeReason: "RERANK_MODEL_UNAVAILABLE"`, results in RRF order |
| Benchmark runs | `npm run benchmark:reranker` exits 0, writes report to evidence dir |

### 7.4 Model Cache Deployment

**Pre-caching Strategy (K3, AC-C.8):**
1. **CI Artefact**: GitHub Actions workflow downloads model on `push` to main, uploads as artefact
2. **Baked Image**: Docker build copies model cache into image (`COPY .onnx-cache /app/.onnx-cache`)
3. **Repo Cache (fallback)**: Small models committed to `backend/.onnx-cache/` (git-lfs if needed)

**Deployment Steps:**
1. Ensure `KB_ONNX_CACHE_DIR` exists and contains `Xenova/ms-marco-MiniLM-L6-v2` (q8)
2. Set `KB_RERANK_ENABLED=1` to enable feature
3. Run `npm run benchmark:reranker` on UAT stack to verify gates
4. Deploy to prod (ZERO-WRITE for vector/KB data — read-only verification)

### 7.5 Rollback Strategy

| Trigger | Action |
|---------|--------|
| NDCG@10 < +10% relative | Set `KB_RERANK_ENABLED=0` (instant disable via config) |
| p95 latency > threshold | Set `KB_RERANK_TIMEOUT_MS` lower or disable |
| Model load failures in prod | `KB_RERANK_ENABLED=0` — fallback is automatic |
| Cache issues | `KB_RERANK_CACHE_ENABLED=0` — bypass cache |

**No code rollback needed** — feature flags provide instant disable.

---

## 8. Operational Design

### 8.1 Monitoring & Observability

| Metric | Source | Alert Threshold |
|--------|--------|-----------------|
| `rerank_latency_ms_p95` | `rerank_audit` log aggregation | > configured `rerankTimeoutMs` |
| `rerank_cache_hit_rate` | `rerank_audit` log aggregation | < 50% (unexpected) |
| `rerank_degrade_rate` | `rerank_audit` log aggregation | > 5% of requests |
| `rerank_score_delta` | `rerank_audit` log aggregation | Monitor for drift |

**Structured Log Format (pino JSON):**
```json
{
  "level": 30,
  "time": 1703251200000,
  "name": "reranker-service",
  "queryHash": "a1b2c3d4...",
  "rerankLatencyMs": 342,
  "cacheHit": false,
  "degraded": false,
  "scoreBefore": [0.85, 0.82, 0.79, 0.77, 0.75],
  "scoreAfter": [0.94, 0.91, 0.88, 0.85, 0.83],
  "inputCount": 50,
  "outputCount": 10,
  "msg": "rerank_audit"
}
```

### 8.2 Health Checks

- **Liveness**: `GET /health` — returns 200 if server running
- **Readiness**: `GET /health` — checks `reranker.isHealthy()` if enabled; returns degraded status if model unavailable
- **Model Health**: `RerankerService.isHealthy()` — attempts model load with timeout

### 8.3 Alerting

| Alert | Condition | Severity |
|-------|-----------|----------|
| RerankerDegradedHigh | `rerank_degrade_rate` > 10% over 5 min | Warning |
| RerankerLatencyHigh | `rerank_latency_ms_p95` > threshold over 10 min | Warning |
| RerankerModelUnavailable | `rerank_degrade_reason` = "RERANK_MODEL_UNAVAILABLE" > 5/min | Critical |
| RerankerCacheLowHitRate | `rerank_cache_hit_rate` < 30% over 1 hour | Info |

---

## 9. Testing Strategy

### 9.1 Test Pyramid

```mermaid
graph TB
    A[E2E: Benchmark Harness\n(offline, ≥30 Qs, gates)]
    B[Integration: RerankStage\nfallback, audit, disable flag]
    C[Unit: RerankerService\nonnx-loader, batch, cache, quantization]
    D[Unit: RerankCacheService\nTTL, LRU, eviction]
    E[Performance: p95 Latency\nload test 100 queries]
    F[Regression: Wave 2 suites\ngreen with reranker enabled]
    
    A --> B
    B --> C
    C --> D
    D --> E
    E --> F
```

### 9.2 Test Coverage Mapping (FSD FR → Test)

| FSD FR | Test File | Type | Key Scenarios |
|--------|-----------|------|---------------|
| FR-01 | `tests/integration/reranker/rerank-stage.test.ts` | Integration | Invoked after RRF, KB path only |
| FR-02 | `tests/unit/reranker/onnx-loader.test.ts` | Unit | Model loads via OnnxEmbeddingBackend pattern |
| FR-03 | `tests/unit/reranker/window-sizing.test.ts` | Unit | 50 in → 10 out |
| FR-04 | `tests/integration/reranker/fallback-*.test.ts` | Integration | Model missing, load error, timeout → RRF + warn |
| FR-05 | `tests/unit/reranker/cache-*.test.ts` | Unit | Hit, miss, TTL expiry |
| FR-06 | `tests/integration/reranker/audit-logging.test.ts` | Integration | Logs queryHash, latency, scores, cacheHit; NO raw query/passage |
| FR-07 | `tests/performance/reranker/latency-p95.test.ts` | Performance | p95 ≤ threshold under load |
| FR-08 | `benchmark/reranker/__tests__/harness.test.ts` | E2E | ≥30 Qs, all metrics computed |
| FR-09 | `package.json` scripts + vitest config | CI | `test:unit`, `test:integration` pass with `--offline` |
| FR-10 | Existing Wave 2 suites | Regression | `search_symbols`, `get_curated_context` green |
| FR-11 | `tests/integration/reranker/response-schema.test.ts` | Integration | Response includes rerankScore, rerankLatencyMs, degraded, degradeReason |
| FR-12 | `tests/integration/reranker/disable-flag.test.ts` | Integration | `rerankEnabled: false` disables completely |
| FR-13 | `tests/unit/reranker/batch-scoring.test.ts` | Unit | Batch size 16 processes all candidates |
| FR-14 | `tests/unit/reranker/quantization.test.ts` | Unit | q8 vs fp32 selectable |

### 9.3 Offline Test Guarantees

- **No network in tests**: `vitest` config with `testEnvironment: 'node'` (no browser); `allowLocalModels = false`; model loaded from cache dir only
- **CI Network Check**: `npm run benchmark:reranker -- --network-check` fails if any outbound connection detected
- **Fixture in Repo**: `benchmark/fixtures/reranker-vi-paraphrase-v1.json` versioned, reviewed by BA/SM
- **Pinned Corpus**: Test DB snapshot (`makeHybridDb()`) seeded deterministically

### 9.4 Benchmark Harness Gates (AC-C.1 through AC-C.8)

| Gate | Metric | Pass Condition | Evidence |
|------|--------|----------------|----------|
| AC-C.1 | Harness runs | Exit 0, report generated | `evidence/phase-1-reranker/benchmark-report.json` |
| AC-C.2 | NDCG@10 gain | ≥ +10% relative | `evidence/phase-1-reranker/ndcg-report.json` |
| AC-C.3 | recall@10 drop | ≤ 2% | `evidence/phase-1-reranker/recall-report.json` |
| AC-C.4 | p95 latency | ≤ SM+QA threshold (500ms default) | `evidence/phase-1-reranker/latency-report.json` |
| AC-C.5 | Fallback | Model missing → RRF + warn | `evidence/phase-1-reranker/fallback-test.json` |
| AC-C.6 | Regression | Wave 2 suites green | `evidence/phase-1-reranker/regression-test.log` |
| AC-C.7 | Log hygiene | 0 sensitive findings | `evidence/phase-1-reranker/log-hygiene-scan.json` |
| AC-C.8 | Offline | 0 network calls | `evidence/phase-1-reranker/offline-proof.json` |

---

## 10. Migration & Rollback

### 10.1 Migration Plan

**No database migration required.** The reranker adds no schema changes.

**Config Migration:**
1. Add reranker config section to `config.json` (or env vars)
2. Default values are safe (enabled=true, q8, 500ms timeout)
3. Feature flag `KB_RERANK_ENABLED` controls rollout

**Model Cache Preparation:**
1. Download `Xenova/ms-marco-MiniLM-L6-v2` (q8) to `KB_ONNX_CACHE_DIR`
2. Verify `npm run benchmark:reranker` passes on UAT stack
3. Enable in prod via `KB_RERANK_ENABLED=1`

### 10.2 Rollback Procedures

| Scenario | Rollback Action | Time |
|----------|-----------------|------|
| NDCG gate fails | `KB_RERANK_ENABLED=0` | < 30 sec (config reload) |
| Latency SLA breach | `KB_RERANK_TIMEOUT_MS=100` or disable | < 30 sec |
| Model corruption | `KB_RERANK_ENABLED=0` | < 30 sec |
| Cache issues | `KB_RERANK_CACHE_ENABLED=0` | < 30 sec |
| Full revert | Git revert commit; redeploy | ~5 min |

**No data migration rollback needed** — zero persisted state.

---

## 11. Traceability Matrix (FSD FR → TDD Components)

| FSD FR | TDD Component | Section | Verification |
|--------|---------------|---------|--------------|
| FR-01 | `RerankStage.apply()` in `HybridSearchService.search()` | 3.3.3, 3.4 | Integration test: rerank-stage.test.ts |
| FR-02 | `RerankerService.loadModelWithTimeout()` using transformers.js pipeline | 3.3.1 | Unit test: onnx-loader.test.ts |
| FR-03 | `RerankerConfig.window.inputTopK=50`, `outputLimit=10` | 3.2.3, 3.3.1 | Unit test: window-sizing.test.ts |
| FR-04 | `RerankerService.rerank()` catch blocks → degraded result | 3.3.1 | Integration tests: fallback-*.test.ts |
| FR-05 | `RerankCacheService` (Map + TTL + LRU) | 3.3.2, 4.2 | Unit tests: cache-*.test.ts |
| FR-06 | `RerankerService.logAudit()` — structured, redacted | 3.3.1, 6.2 | Integration test: audit-logging.test.ts; Security scan |
| FR-07 | `RerankerConfig.performance.timeoutMs=500` + benchmark | 3.2.3, 9.4 | Perf test: latency-p95.test.ts; Benchmark gate |
| FR-08 | `benchmark/reranker/cli.ts` + `harness.ts` + `metrics.ts` | 5.3, 9.2 | E2E test: harness.test.ts; Evidence reports |
| FR-09 | `vitest` config `testEnvironment: node`; `allowLocalModels=false` | 9.3 | CI: `test:unit`, `test:integration` with `--network-check` |
| FR-10 | No changes to `search_symbols`/`get_curated_context` paths | 3.4 | Regression: existing Wave 2 suites |
| FR-11 | `RerankStage.toHybridResult()` adds fields | 3.3.3, 5.2 | Integration test: response-schema.test.ts |
| FR-12 | `RerankStage.apply()` checks `config.enabled` first | 3.3.3 | Integration test: disable-flag.test.ts |
| FR-13 | `RerankerService.scoreInBatches()` with `batchSize=16` | 3.3.1 | Unit test: batch-scoring.test.ts |
| FR-14 | `RerankerConfig.model.quantization` (q8/fp32) | 3.2.3, 3.3.1 | Unit test: quantization.test.ts |

---

## 12. E2E Test Architecture

### 12.1 Framework & Language
- **Framework**: vitest (E2E-API) + Playwright (E2E-UI)
- **Language**: TypeScript (match project's main language)
- **API test client**: fetch / Hono `app.request()` against running server
- **Note**: Tests live in `backend/tests/`. All test code MUST use TypeScript to share types and utilities.

### 12.2 Test Structure
- Unit tests: `backend/src/**/*.test.ts`
- Integration tests: `backend/tests/integration/*.it.test.ts`
- E2E-API tests: `backend/tests/e2e/*.e2e.test.ts`
- E2E-UI tests: `backend/tests/e2e/*.ui.e2e.test.ts` (Playwright)
- Benchmark tests: `benchmark/reranker/__tests__/harness.test.ts`

### 12.3 Reusable Components
- **E2E Setup**: `backend/tests/e2e/setup/global-setup.ts` — starts server, seeds test DB, generates auth tokens
- **Helpers**: `backend/tests/e2e/setup/helpers.ts` — `login()`, `search()`, `assertRerankMetadata()`, `waitForHealth()`
- **Fixtures**: `backend/tests/e2e/setup/fixtures.ts` — test corpus, benchmark questions

### 12.4 E2E-API Test Design for Reranker
- **File**: `backend/tests/e2e/reranker.e2e.test.ts`
- **Test Cases**:
  1. Rerank enabled → response includes `rerankScore`, `rerankLatencyMs`, `stages.rerankMs`
  2. Cache hit → second identical query has `cacheHit: true`, near-zero `rerankLatencyMs`
  3. Fallback: rename model file → `degraded: true`, `degradeReason: "RERANK_MODEL_UNAVAILABLE"`, results in RRF order
  4. Disable flag: `KB_RERANK_ENABLED=0` → no rerank metadata, `stages.rerankMs` undefined
  5. Log hygiene: scan logs for raw query/passage — 0 findings
- **Auth Setup**: `helpers.login('admin')` → JWT with workspace claim
- **Data Cleanup**: `globalSetup.ts` seeds fresh SQLite per test run; `afterAll` disconnects DB

### 12.5 E2E-UI Test Design for Reranker
- **File**: `backend/tests/e2e/reranker.ui.e2e.test.ts` (if admin UI shows search results)
- **New Helpers Needed**: `navigateToSearch()`, `assertRerankScoreVisible()`
- **Reused Helpers**: `login()`, `waitForHealth()`
- **CSS Selectors**: `[data-testid="rerank-score"]`, `[data-testid="search-results"]`, `[data-testid="degraded-badge"]`

---

## 13. Open Questions & Decisions

| # | Question | Decision | Rationale |
|---|----------|----------|-----------|
| Q1 | p95 latency threshold | **500ms** (default in config) | CPU cross-encoder q8 batch=16 on 50 pairs ≈ 300-400ms p95; 500ms provides headroom. SM+QA to confirm before DEV. |
| Q2 | Cross-encoder model | **Xenova/ms-marco-MiniLM-L6-v2 (q8)** | Multilingual, transformers.js compatible, ~25MB q8, proven on MS MARCO. Alternative: `Xenova/multilingual-MiniLM-L6-v2` if VI-specific needed. |
| Q3 | Rerank input window | **Top-50 fixed** (configurable default) | Jira contract says top-50; `HYBRID_MAX_CANDIDATES=200` provides headroom. Configurable for tuning. |
| Q4 | Composition with composite score | **Rerank replaces order** for top-10; remaining candidates keep RRF order | Clean separation: rerank is semantic reorder of top window; composite score already applied in RRF stage. Fallback preserves RRF+composite order. |
| Q5 | Wave 3 D44 dossier | **Per-story slices** (this TDD at `documents/SA4E-469/TDD.md`) | SM dispatch 2026-12-22 filed BRD/FSD under `documents/SA4E-469/`. TDD follows same pattern. |
| Q6 | File placement | **`modules/memory/engine/hybrid/reranker/`** | Beside `RrfFusionStage`, `CompositeScorer` — co-located with hybrid pipeline. |

---

## Appendix A — Mermaid Diagram Sources

### Architecture Diagram (Section 2.1)
```mermaid
graph TB
    subgraph "Consumer Layer"
        A[search_symbols tool]
        B[get_curated_context tool]
        C[External API Consumer]
    end

    subgraph "Hybrid Search Pipeline (Wave 2 + Reranker)"
        D[HybridSearchService.search()]
        E[PROJECT_CONTEXT_REQUIRED Gate]
        F[Query Embedding Guard]
        G[BM25 Leg]
        H[Vector Leg]
        I[Graph Leg]
        J[DegradeHandler]
        K[RrfFusionStage.fuse()]
        L[CompositeScorer]
        M[RerankStage (NEW)]
        N[Query-Hash Cache]
        O[Audit Logger]
        P[HybridFilterPipeline]
        Q[Paging]
        R[ContextPackager]
    end

    subgraph "Reranker Components (NEW)"
        S[RerankerService]
        T[RerankCacheService]
        U[Cross-Encoder Model (ONNX)]
        V[Benchmark Harness]
    end

    A --> D
    B --> D
    C --> D
    D --> E
    E --> F
    F --> G
    F --> H
    F --> I
    G --> J
    H --> J
    I --> J
    J --> K
    K --> L
    L --> M
    M --> N
    M --> O
    M --> S
    S --> U
    S --> T
    M --> P
    P --> Q
    Q --> R
    V --> S
    V --> T
    V --> U
```

### Sequence Diagram (Section 2.3)
```mermaid
sequenceDiagram
    participant Consumer
    participant HybridSearchService
    participant RrfFusionStage
    participant RerankStage
    participant RerankerService
    participant RerankCacheService
    participant CrossEncoderModel
    participant AuditLogger

    Consumer->>HybridSearchService: search(query, scopeCtx, options)
    HybridSearchService->>HybridSearchService: PROJECT_CONTEXT_REQUIRED gate
    HybridSearchService->>HybridSearchService: Query embedding + guard
    par Parallel Legs
        HybridSearchService->>BM25Leg: search()
        HybridSearchService->>VectorLeg: search()
        HybridSearchService->>GraphLeg: search()
    end
    HybridSearchService->>DegradeHandler: resolveLegResults()
    HybridSearchService->>RrfFusionStage: fuse(legs)
    RrfFusionStage->>RrfFusionStage: RRF fusion + CompositeScorer
    RrfFusionStage-->>HybridSearchService: ranked candidates (fusedScore × compositeScore)
    HybridSearchService->>RerankStage: applyRerankIfEnabled(query, fusedCandidates)
    alt Rerank Enabled
        RerankStage->>RerankCacheService: get(queryHash)
        alt Cache Hit
            RerankCacheService-->>RerankStage: cached rerankedIds + scores
            RerankStage->>AuditLogger: log(cacheHit=true, latency=0)
        else Cache Miss
            RerankStage->>RerankerService: rerank(query, top50Candidates)
            RerankerService->>CrossEncoderModel: loadOnce() (memoized)
            CrossEncoderModel-->>RerankerService: FeatureExtractor (ONNX pipeline)
            loop Batch scoring (batchSize=16)
                RerankerService->>CrossEncoderModel: extractor([query, passage], ...)
                CrossEncoderModel-->>RerankerService: relevance scores (0-1)
            end
            RerankerService-->>RerankStage: RerankResult (top-10, scores, latency, degraded=false)
            RerankStage->>RerankCacheService: set(queryHash, rerankedIds, scores)
            RerankStage->>AuditLogger: log(queryHash, latency, scores, cacheHit=false)
        end
        RerankStage->>RerankStage: Merge reranked top-10 + remaining candidates
    else Rerank Disabled or Degraded
        RerankStage->>AuditLogger: log(degraded=true, degradeReason)
        RerankStage->>RerankStage: Return original RRF order with degraded flags
    end
    RerankStage-->>HybridSearchService: final candidates
    HybridSearchService->>HybridFilterPipeline: apply filters
    HybridSearchService->>HybridSearchService: Paging (limit=10)
    HybridSearchService-->>Consumer: HybridSearchResult (with rerank metadata)
```

---

*End of TDD — SA4E-469 v1.0 (2026-12-22) — SA Agent.*

## Addendum 2026-12-24 — thiết kế as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Module: `M/rerank/*, M/engine/hybrid/HybridPostStages.ts, scripts/kb-reranker/*` (`M/` = `backend/src/modules/memory/`).
- Wave B1 (3a666c5e). Mô hình đổi từ MiniLM (tiếng Anh, −3,2 % NDCG) sang bge-reranker-v2-m3 (+14,7 %).
- Mọi tính năng kbRag đọc cấu hình qua `getKbRag()` (không đọc `process.env` trực tiếp); thứ tự ưu tiên env > admin > default.

![Luồng cấu hình kbRag](diagrams/kbrag-config-flow.png)

### Diagram Index (Addendum)

| # | Diagram | Image | Source (editable) |
|---|---|---|---|
| 1 | Luồng cấu hình kbRag (màn hình → PATCH → history/audit → EventBus → store → tính năng) | [kbrag-config-flow.png](diagrams/kbrag-config-flow.png) | [kbrag-config-flow.drawio](diagrams/kbrag-config-flow.drawio) |

