# Technical Design Document (TDD)
## SDLC-Agents-4-Enterprise — SA4E-471: [P1] KB Doc-Graph: Backfill knowledge_graph_edges + Edge Lifecycle Sync + Multi-hop Expansion

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-471 (Story) — [P1] KB Doc-Graph |
| Epic | SA4E-459 — KB RAG Pipeline |
| Wave | 3 (parallel with SA4E-469 reranker + SA4E-470 CRAG) |
| Priority / Component | High (P1) / backend |
| Author | SA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — Phase 3 Design |
| Related BRD | `documents/SA4E-471/BRD.md` |
| Related FSD | `documents/SA4E-471/FSD.md` |
| Document Set | Wave 3 D44 (shared with SA4E-469 + SA4E-470) |

---

## 1. Introduction

### 1.1 Purpose

This Technical Design Document (TDD) specifies the technical implementation for **SA4E-471: KB Doc-Graph** — the Wave 3 story that revives the Knowledge Base document-level graph by:

1. **Backfilling** `knowledge_graph_edges` for all existing entries (34,564 entries) using the existing `extractAndInsertIngestEdges` batch function
2. **Implementing a complete edge lifecycle** — ingest creates edges, entry update refreshes edges, entry delete removes edges
3. **Adding chunk-level edges** carrying `entry_id` + `chunk_id` (gated on SA4E-460 completion)
4. **Enabling configurable multi-hop traversal** (default depth=2, ceiling=3, node cap) using the existing `bfsGraph` engine
5. **Defining canonical relation vocabulary** for "same ticket / same document / same topic" discovery

### 1.2 Scope Alignment

| BRD Scope Item | FSD Feature | TDD Section |
|----------------|-------------|-------------|
| S1: Backfill | 3.1 KB Doc-Graph Backfill | §3.1, §4.1, §5.1 |
| S2: Edge Lifecycle | 3.2 Edge Lifecycle Management | §3.2, §4.2, §5.2 |
| S3: Chunk-level Edges | 3.3 Chunk-Level Edges | §3.3, §4.3, §4.1 (migration) |
| S4: Multi-hop | 3.4 KB Multi-Hop Traversal | §3.4, §5.3 |
| S5: Relations | 3.5 Entry Relations & Canonical Vocabulary | §3.5, §4.4 |
| S6: Cost Control | 3.6 Cost Control & Observability | §3.6, §8 |
| S7: SQLite/PG Parity | 3.7 SQLite + PostgreSQL Parity | §4.5, §9, §10 |

### 1.3 Technology Stack

| Layer | Technology | Version/Notes |
|-------|------------|---------------|
| Runtime | Node.js | 20+ (TypeScript) |
| HTTP Framework | Hono | 4.x |
| Database (SQLite) | better-sqlite3 | 9.x — WAL mode, 0600 perms |
| Database (PostgreSQL) | pg / pgvector | 8.x / 0.7+ |
| Database Adapter | Custom Strategy Pattern | `DatabaseAdapter` interface (ISP) |
| Migration System | Versioned MigrationRunner | `REGISTERED_MIGRATIONS` + `CONTROLLED_MIGRATIONS` |
| Logging | pino | Structured JSON |
| Testing | vitest | Unit + Integration + Property-based |
| CLI Pattern | PLAN → SM Gate → APPLY | `kb-vector` contract (SA4E-467) |

### 1.4 Design Principles & Constraints

| Principle | Application |
|-----------|-------------|
| **Reuse over Rewrite** | Reuse `extractAndInsertIngestEdges`, `bfsGraph`, `MigrationRunner`, existing edge strategies (BRD K5, FSD BR-BF-01, BR-MH-04) |
| **Idempotency by Design** | Unique index on `(source_id, target_id, relation)` + `INSERT OR IGNORE` / `ON CONFLICT DO NOTHING` (F3, BR-BF-05) |
| **PLAN → APPLY Gate** | All mutating CLIs follow dry-run → SM approval → execute (K3, BR-BF-06) |
| **Zero-Write Prod** | Prod `sa4e_db` read-only for KB/vector until user approval (K1) |
| **Dialect Parity** | Identical behavior on SQLite and PostgreSQL (AC-E.8, BR-PAR-01) |
| **Batch Processing** | Page size ≤ 1,000 to avoid table locks (K4, BR-BF-02) |
| **Cost Caps** | Edge cap/entry (default 50), node cap (default 100), depth ceiling (3) (BR-CC-01, BR-MH-02) |

### 1.5 Key Gaps Resolved (from BRD §3.5 / FSD §3.5)

| Gap | Resolution in TDD |
|-----|-------------------|
| **F9: Missing unique index** | Migration v11 adds `UNIQUE(source_id, target_id, relation)` on both dialects |
| **F5: Update path no edge refresh** | `refreshEdgesOnEntryUpdate` in `MemoryEngineCrud` — transactional delete + re-extract + insert |
| **F1: All strategies map to `reference`** | Canonical relation vocabulary (§3.5) — strategies emit canonical relations directly |
| **Note 5: Chunk_id schema** | Add nullable `source_chunk_id`, `target_chunk_id` columns in migration v11 (FK to `knowledge_chunks`) |

---

## 2. System Architecture

### 2.1 High-Level Architecture

```mermaid
graph TB
    subgraph "External Actors"
        User[User / Agent]
        SM[SM Agent]
        DevOps[DevOps]
    end

    subgraph "KB Doc-Graph System (SA4E-471)"
        BackfillCLI[Backfill CLI\n(kb-graph:backfill)]
        EdgeLifecycle[Edge Lifecycle Manager\n(MemoryEngineCrud)]
        MultiHop[Multi-Hop Traversal\n(expandKBGraph → bfsGraph)]
        EdgeStrategies[Edge Strategies\n(TicketRef, FilePathRef, ClassNameRef, BelongsTo)]
        ChunkSupport[Chunk-Level Edge Support\n(entry_id + chunk_id)]
        CostControl[Cost Control\n(edge cap, node cap, batch size)]
    end

    subgraph "Data Stores"
        KBEntries[(knowledge_entries\n34,564 entries)]
        KBEdges[(knowledge_graph_edges\n0 rows → target: >0)]
        KBChunks[(knowledge_chunks\nSA4E-460)]
    end

    subgraph "External Systems"
        CodeGraph[Code Graph\n(133K nodes, 117K edges)]
        SA4E460[SA4E-460 Chunking]
        SA4E461[SA4E-461 Hybrid Retrieval\n(consumer of multi-hop)]
    end

    User --> BackfillCLI
    SM --> BackfillCLI
    DevOps --> BackfillCLI

    BackfillCLI --> EdgeStrategies
    EdgeStrategies --> KBEdges

    EdgeLifecycle --> KBEdges
    EdgeLifecycle --> KBEntries

    MultiHop --> KBEdges
    MultiHop --> SA4E461

    ChunkSupport --> KBChunks
    ChunkSupport --> KBEdges

    SA4E460 --> ChunkSupport
    CostControl --> BackfillCLI
    CostControl --> MultiHop
```

### 2.2 Component Diagram

```mermaid
graph LR
    subgraph "Memory Module (backend/src/modules/memory)"
        direction TB
        
        subgraph "Engine"
            Crud[MemoryEngineCrud\n- insert()\n- deleteEntry()\n- updateTags()\n+ refreshEdgesOnEntryUpdate()\n+ addEdge()\n- getNeighbors()]
            EdgeOnIngest[edge-on-ingest.ts\n- extractIngestEdges()\n- extractAndInsertIngestEdges()\n- batchInsertIngestEdges()]
            Strategies[Edge Strategies\nTicketRefStrategy\nFilePathRefStrategy\nClassNameRefStrategy\nBelongsToStrategy]
        end

        subgraph "Retrieval"
            GraphTraversal[graph-traversal.ts\n- bfsGraph()]
            SnapshotRetrieval[snapshot-retrieval.ts\n- maxDepth configurable]
        end

        subgraph "Dispatchers"
            GraphFallback[graph-fallback.ts\n- executeGraphFallback()]
            Supersession[supersession.ts\n- createSupersessionChain()]
        end

        subgraph "Schema"
            Tables[tables.ts\n- knowledge_entries\n- knowledge_graph_edges\n- knowledge_chunks]
            Indexes[indexes.ts\n- idx_kge_source\n- idx_kge_target\n- idx_kge_relation]
            MigrationRunner[MigrationRunner.ts\n- REGISTERED_MIGRATIONS\n- CONTROLLED_MIGRATIONS]
        end
    end

    subgraph "Admin Routes"
        KBGraphRoutes[kb-graph.ts\n- POST /populate-edges\n- GET /graph]
    end

    subgraph "CLI"
        BackfillCLI[kb-graph:backfill\n- PLAN mode\n- APPLY mode\n- --project-filter\n- --offset]
    end

    Crud --> EdgeOnIngest
    EdgeOnIngest --> Strategies
    Crud --> GraphTraversal
    GraphFallback --> GraphTraversal
    Supersession --> Crud
    KBGraphRoutes --> EdgeOnIngest
    BackfillCLI --> EdgeOnIngest
    BackfillCLI --> MigrationRunner
```

### 2.3 Deployment Architecture

```mermaid
graph TB
    subgraph "Local Development"
        SQLite[(SQLite\n:memory: or file)]
        DevCLI[CLI: kb-graph:backfill]
        DevTests[vitest: unit + integration]
    end

    subgraph "UAT / sa4e-test"
        PostgreSQL_UAT[(PostgreSQL\nsa4e-test project)]
        UAT_CLI[CLI: kb-graph:backfill --apply]
        UAT_Tests[vitest: parity tests]
    end

    subgraph "Production (ZERO-WRITE)"
        PostgreSQL_Prod[(PostgreSQL\nsa4e_db)]
        Prod_Monitor[Read-only monitoring]
    end

    DevCLI --> SQLite
    DevTests --> SQLite
    UAT_CLI --> PostgreSQL_UAT
    UAT_Tests --> PostgreSQL_UAT
    Prod_Monitor -.-> PostgreSQL_Prod
```

### 2.4 Communication Patterns

| Path | Pattern | Protocol | Notes |
|------|---------|----------|-------|
| CLI → DB | Synchronous | Direct DB adapter | Batch transactions |
| Ingest → Edge Creation | Async (non-blocking) | In-process call | Best-effort, ingest never fails |
| Update → Edge Refresh | Synchronous | Transaction | Rollback on edge failure |
| Retrieval → Multi-hop | Synchronous | Function call | `expandKBGraph()` → `bfsGraph()` |
| Admin API → Populate Edges | Async (background) | HTTP POST | `setImmediate` for long-running |
| SA4E-460 → Chunk Edges | Shared DB | Direct table write | Migration v10 creates `knowledge_chunks` |

---

## 3. Detailed Design

### 3.1 Backfill Engine Design

#### 3.1.1 CLI Contract (PLAN → APPLY)

Following the SA4E-467 CLI contract pattern:

```typescript
// File: backend/src/modules/memory/cli/kb-graph-backfill.ts

import { resolveMode, checkTargetDatabase, checkWriteGuards, buildHeader } from '../vector/cli-contract.js';
import { CONTROLLED_MIGRATIONS, runControlledMigration } from '../MigrationRunner.js';

interface BackfillOptions {
  projectFilter?: string;
  pageSize: number;        // default 1000, max 5000
  offset: number;          // default 0
  mode: 'PLAN' | 'APPLY';
}

interface BackfillResult {
  totalEntriesProcessed: number;
  totalEdgesCreated: number;
  edgesByStrategy: Record<string, number>;
  durationMs: number;
  batchesCompleted: number;
  errors: Array<{ batch: number; error: string }>;
}
```

**Mode Resolution:**
- Default: `PLAN` (dry-run, read-only)
- `APPLY` requires: `--apply` flag OR `KB_GRAPH_MODE=apply` env
- Conflict between flag and env → refuse (per SA4E-467)
- `APPLY` on prod requires: `KB_GRAPH_ALLOW_PROD=1` + `KB_GRAPH_BACKUP_VERIFIED=1`

#### 3.1.2 Backfill Processing Flow

```mermaid
sequenceDiagram
    actor DevOps
    actor SM
    participant CLI as Backfill CLI
    participant DB as Database
    participant EdgeStrat as Edge Strategies

    DevOps->>CLI: kb-graph:backfill --mode=PLAN --project-filter=SA4E
    CLI->>DB: Validate unique index exists
    alt Index missing
        CLI-->>DevOps: ERROR "Unique index required. Run migration v11 first."
    else Index exists
        CLI->>DB: Count entries, estimate edges/strategy
        CLI-->>DevOps: PLAN report (estimated counts)
    end

    DevOps->>SM: Request APPROVE
    SM->>CLI: Approve
    DevOps->>CLI: kb-graph:backfill --mode=APPLY --project-filter=SA4E
    
    loop For each batch (pageSize=1000)
        CLI->>DB: BEGIN TRANSACTION
        CLI->>DB: SELECT entries (LIMIT/OFFSET)
        CLI->>EdgeStrat: extractIngestEdges(entry, existingNodes)
        EdgeStrat-->>CLI: edges[]
        CLI->>DB: INSERT OR IGNORE / ON CONFLICT DO NOTHING
        CLI->>DB: COMMIT
        CLI->>Logger: Log per-strategy counts
    end
    
    CLI-->>DevOps: Final JSON report
```

#### 3.1.3 Idempotency Guarantee

The backfill is idempotent by design:

1. **Unique Index**: `UNIQUE(source_id, target_id, relation)` (migration v11)
2. **Insert Strategy**: 
   - SQLite: `INSERT OR IGNORE`
   - PostgreSQL: `INSERT ... ON CONFLICT (source_id, target_id, relation) DO NOTHING`
3. **Second Run**: Produces 0 new rows (duplicates silently ignored)
4. **Verification**: `SELECT COUNT(*) FROM knowledge_graph_edges GROUP BY source_id, target_id, relation HAVING COUNT(*) > 1` → must return 0

#### 3.1.4 Cost Control in Backfill

| Parameter | Default | Max | Enforcement |
|-----------|---------|-----|-------------|
| Page size | 1,000 | 5,000 | CLI validation |
| Edge cap per entry | 50 | Configurable | Strategy-level truncation |
| Batch timeout | 30s | Configurable | Retry with backoff (max 3) |
| Memory guard | — | — | Auto-reduce page size on OOM |

---

### 3.2 Edge Lifecycle Design

#### 3.2.1 Lifecycle Operations

```mermaid
stateDiagram-v2
    [*] --> EntryCreated: INSERT knowledge_entries
    EntryCreated --> EdgesCreated: extractAndInsertIngestEdges()
    EdgesCreated --> EntryUpdated: UPDATE knowledge_entries
    EntryUpdated --> OldEdgesDeleted: DELETE WHERE source_id=? OR target_id=?
    OldEdgesDeleted --> NewEdgesCreated: extractAndInsertIngestEdges()
    NewEdgesCreated --> EntryUpdated
    EntryUpdated --> EntryDeleted: DELETE knowledge_entries
    EntryDeleted --> EdgesRemoved: DELETE WHERE source_id=? OR target_id=? (existing F4)
    EdgesRemoved --> [*]
    
    note right of EntryUpdated
        Transactional: entry update + edge refresh
        rollback on edge failure
    end note
```

#### 3.2.2 Implementation: `refreshEdgesOnEntryUpdate`

**File:** `backend/src/modules/memory/engine/crud.ts`

```typescript
// Add to MemoryEngineCrud class

interface LifecycleResult {
  success: boolean;
  edgesDeleted: number;
  edgesCreated: number;
  edgesByStrategy: Record<string, number>;
  error?: string;
}

async refreshEdgesOnEntryUpdate(
  entryId: number,
  newContent: string,
  newTags: string,
  newSource?: string | null
): Promise<LifecycleResult> {
  const adapter = this.adapter;
  const engine = adapter.getEngine();
  
  // 1. Begin transaction
  await adapter.runAsync('BEGIN TRANSACTION');
  
  try {
    // 2. Update entry
    await adapter.runAsync(
      `UPDATE knowledge_entries SET content = ?, tags = ?, source = ?, updated_at = ${this.dialect.now()} WHERE id = ?`,
      [newContent, newTags, newSource ?? null, entryId],
    );

    // 3. Delete existing edges for this entry (source OR target)
    const deletedResult = await adapter.runAsync(
      'DELETE FROM knowledge_graph_edges WHERE source_id = ? OR target_id = ?',
      [entryId, entryId],
    );
    const edgesDeleted = deletedResult.changes ?? 0;

    // 4. Re-extract edges from new content
    // Fetch existing nodes for matching (project-scoped)
    const projectId = await adapter.getAsync<{ project_id: string | null }>(
      'SELECT project_id FROM knowledge_entries WHERE id = ?', [entryId]
    );
    
    const existingNodes = await this.fetchExistingNodesForEntry(entryId, projectId?.project_id ?? null);
    const edgeCtx: IngestEdgeContext = {
      entryId,
      content: newContent,
      source: newSource,
      tags: newTags,
      projectId: projectId?.project_id ?? null,
    };
    
    const extractedEdges = extractIngestEdges(edgeCtx, existingNodes);
    
    // Apply edge cap per entry (BR-CC-01)
    const cappedEdges = this.applyEdgeCap(extractedEdges, 50);

    // 5. Insert new edges idempotently
    const edgesCreated = await this.batchInsertEdgesIdempotent(cappedEdges);
    
    // 6. Commit transaction
    await adapter.runAsync('COMMIT');

    // 7. Log lifecycle event
    await this.logLifecycleEvent({
      entry_id: entryId,
      operation: 'UPDATE',
      edges_deleted: edgesDeleted,
      edges_created: edgesCreated.count,
      edges_by_strategy: edgesCreated.byStrategy,
    });

    return { 
      success: true, 
      edgesDeleted, 
      edgesCreated: edgesCreated.count,
      edgesByStrategy: edgesCreated.byStrategy,
    };
  } catch (error: any) {
    await adapter.runAsync('ROLLBACK');
    await this.logLifecycleEvent({
      entry_id: entryId,
      operation: 'UPDATE',
      edges_deleted: 0,
      edges_created: 0,
      error: error.message,
    });
    throw error;
  }
}

private async fetchExistingNodesForEntry(entryId: number, projectId: string | null): Promise<NodeInfo[]> {
  const adapter = this.adapter;
  const engine = adapter.getEngine();
  const pageSize = 1000;
  const allNodes: NodeInfo[] = [];
  let offset = 0;

  const baseWhere = projectId
    ? `WHERE project_id = ? AND id != ? AND archived = 0`
    : `WHERE id != ? AND archived = 0`;
  const paramsBase = projectId ? [projectId, entryId] : [entryId];

  while (true) {
    const sql = engine === 'sqlite'
      ? `SELECT id, content, source, tags FROM knowledge_entries ${baseWhere} ORDER BY id LIMIT ? OFFSET ?`
      : `SELECT id, content, source, tags FROM knowledge_entries ${baseWhere} ORDER BY id LIMIT $1 OFFSET $2`;
    
    const pageParams = engine === 'sqlite'
      ? [...paramsBase, pageSize, offset]
      : [...paramsBase, pageSize, offset];

    const nodes = await adapter.allAsync<NodeInfo>(sql, pageParams);
    if (nodes.length === 0) break;
    
    allNodes.push(...nodes);
    offset += pageSize;
    if (nodes.length < pageSize) break;
  }

  return allNodes;
}

private applyEdgeCap(edges: IngestGraphEdge[], cap: number): IngestGraphEdge[] {
  // Group by strategy, take top N per strategy by weight
  const byStrategy = new Map<string, IngestGraphEdge[]>();
  for (const edge of edges) {
    const arr = byStrategy.get(edge.label) ?? [];
    arr.push(edge);
    byStrategy.set(edge.label, arr);
  }

  const result: IngestGraphEdge[] = [];
  for (const [, strategyEdges] of byStrategy) {
    strategyEdges.sort((a, b) => b.weight - a.weight);
    result.push(...strategyEdges.slice(0, Math.ceil(cap / byStrategy.size)));
  }
  return result;
}

private async batchInsertEdgesIdempotent(edges: IngestGraphEdge[]): Promise<{ count: number; byStrategy: Record<string, number> }> {
  const adapter = this.adapter;
  const engine = adapter.getEngine();
  const byStrategy: Record<string, number> = {};
  let count = 0;

  const mapLabelToRelation = (label: string): string => {
    const l = label.toUpperCase();
    // Canonical relations — no longer mapping everything to 'reference'
    if (['DISCUSSES', 'REFERENCES', 'BELONGS_TO', 'SUPERSEDES', 'SAME_TICKET', 'SAME_DOCUMENT', 'SAME_TOPIC'].includes(l)) {
      return l;
    }
    return 'RELATES_TO';
  };

  const sql = engine === 'sqlite'
    ? `INSERT OR IGNORE INTO knowledge_graph_edges (source_id, target_id, relation, weight) VALUES (?, ?, ?, ?)`
    : `INSERT INTO knowledge_graph_edges (source_id, target_id, relation, weight) VALUES ($1, $2, $3, $4) ON CONFLICT (source_id, target_id, relation) DO NOTHING`;

  for (const edge of edges) {
    if (edge.sourceId === edge.targetId) continue;
    const relation = mapLabelToRelation(edge.label);
    const result = await adapter.runAsync(sql, [edge.sourceId, edge.targetId, relation, edge.weight]);
    if ((result.changes ?? 0) > 0) {
      count++;
      byStrategy[edge.label] = (byStrategy[edge.label] ?? 0) + 1;
    }
  }
  return { count, byStrategy };
}

private async logLifecycleEvent(event: {
  entry_id: number;
  operation: 'INGEST' | 'UPDATE' | 'DELETE';
  edges_deleted: number;
  edges_created: number;
  edges_by_strategy?: Record<string, number>;
  error?: string;
}): Promise<void> {
  await this.adapter.runAsync(
    `INSERT INTO memory_audit (operation, entry_id, agent_name, details, created_at) VALUES (?, ?, ?, ?, ${this.dialect.now()})`,
    [
      `EDGE_${event.operation}`,
      event.entry_id,
      'system',
      JSON.stringify({
        edges_deleted: event.edges_deleted,
        edges_created: event.edges_created,
        edges_by_strategy: event.edges_by_strategy ?? {},
        error: event.error,
      }),
    ],
  );
}
```

#### 3.2.3 Integration Points

| Mutation Path | Current Behavior | New Behavior |
|---------------|------------------|--------------|
| `mem_ingest` (create) | Creates entry, calls `extractAndInsertIngestEdges` | Unchanged (already works) |
| `mem_ingest` (upsert) | Updates entry, **no edge refresh** | Calls `refreshEdgesOnEntryUpdate` |
| `updateTags` | Updates tags only | Calls `refreshEdgesOnEntryUpdate` |
| Admin edit API | Updates entry fields | Calls `refreshEdgesOnEntryUpdate` |
| `deleteEntry` | Deletes entry + edges (F4) | Unchanged (already works) |
| Supersession dispatcher | Creates `SUPERSEDES` edge | Covered by lifecycle (BR-LC-06) |
| Admin populate-edges | Bulk edge creation | Uses same idempotent insert |

---

### 3.3 Chunk-Level Edge Design

#### 3.3.1 Schema Changes (Migration v11)

The `knowledge_graph_edges` table gets two new nullable columns:

```sql
-- SQLite
ALTER TABLE knowledge_graph_edges ADD COLUMN source_chunk_id INTEGER DEFAULT NULL;
ALTER TABLE knowledge_graph_edges ADD COLUMN target_chunk_id INTEGER DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_kge_source_chunk ON knowledge_graph_edges(source_chunk_id);
CREATE INDEX IF NOT EXISTS idx_kge_target_chunk ON knowledge_graph_edges(target_chunk_id);
-- FK added after SA4E-460 creates knowledge_chunks (migration v10)
-- ALTER TABLE knowledge_graph_edges ADD FOREIGN KEY (source_chunk_id) REFERENCES knowledge_chunks(chunk_id) ON DELETE SET NULL;
-- ALTER TABLE knowledge_graph_edges ADD FOREIGN KEY (target_chunk_id) REFERENCES knowledge_chunks(chunk_id) ON DELETE SET NULL;

-- PostgreSQL
ALTER TABLE knowledge_graph_edges ADD COLUMN source_chunk_id INTEGER DEFAULT NULL;
ALTER TABLE knowledge_graph_edges ADD COLUMN target_chunk_id INTEGER DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_kge_source_chunk ON knowledge_graph_edges(source_chunk_id);
CREATE INDEX IF NOT EXISTS idx_kge_target_chunk ON knowledge_graph_edges(target_chunk_id);
-- FK:
-- ALTER TABLE knowledge_graph_edges ADD CONSTRAINT fk_kge_source_chunk FOREIGN KEY (source_chunk_id) REFERENCES knowledge_chunks(chunk_id) ON DELETE SET NULL;
-- ALTER TABLE knowledge_graph_edges ADD CONSTRAINT fk_kge_target_chunk FOREIGN KEY (target_chunk_id) REFERENCES knowledge_chunks(chunk_id) ON DELETE SET NULL;
```

**Note:** FK constraints are added in a subsequent step after SA4E-460 migration (v10) runs, since `knowledge_chunks` table doesn't exist yet.

#### 3.3.2 Edge Extraction with Chunk Awareness

After SA4E-460, the edge extraction receives chunk information:

```typescript
// Extended IngestEdgeContext (edge-on-ingest.ts)
export interface IngestEdgeContext {
  entryId: number;
  content: string;
  source?: string | null;
  tags?: string;
  type?: string;
  projectId?: string | null;
  // NEW: chunk context for chunk-level edges
  sourceChunkId?: number | null;
  targetChunkIds?: number[];  // chunks referenced in content
}

// Strategy extract signature updated
export interface IngestEdgeStrategy {
  extract(ctx: IngestEdgeContext, existingNodes: NodeInfo[]): IngestGraphEdge[];
}

// IngestGraphEdge extended
export interface IngestGraphEdge {
  sourceId: number;
  targetId: number;
  label: string;
  weight: number;
  sourceChunkId?: number | null;  // NEW
  targetChunkId?: number | null;  // NEW
}
```

**Batch Insert Updated:**
```typescript
// batchInsertIngestEdges updated to include chunk_id columns
const sql = engine === 'sqlite'
  ? `INSERT OR IGNORE INTO knowledge_graph_edges (source_id, target_id, relation, weight, source_chunk_id, target_chunk_id) VALUES (?, ?, ?, ?, ?, ?)`
  : `INSERT INTO knowledge_graph_edges (source_id, target_id, relation, weight, source_chunk_id, target_chunk_id) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (source_id, target_id, relation) DO NOTHING`;

for (const edge of edges) {
  await adapter.runAsync(sql, [
    edge.sourceId, 
    edge.targetId, 
    relation, 
    edge.weight,
    edge.sourceChunkId ?? null,
    edge.targetChunkId ?? null,
  ]);
}
```

#### 3.3.3 Backfill for Chunk Edges (Post-SA4E-460)

Separate CLI command: `kb-graph:backfill-chunks`

```typescript
async function backfillChunkEdges(adapter: DatabaseAdapter, projectFilter?: string): Promise<number> {
  // 1. Fetch entries with their chunks
  // 2. For each entry, map content segments to chunk_ids
  // 3. Re-extract edges with chunk_id context
  // 4. Update existing edges with chunk_id (or insert new)
  // 5. Log results
}
```

---

### 3.4 Multi-Hop Traversal Design

#### 3.4.1 Reusing `bfsGraph`

The existing `bfsGraph` in `backend/src/modules/memory/engine/retrieval/graph-traversal.ts` (verified in BRD F8) supports:
- `maxDepth` (default 2, tests up to 5)
- `nodeCap` 
- Custom `edgeWeightFn` and `getNeighbors`

**No new traversal code needed** — wrap `bfsGraph` for KB path.

#### 3.4.2 KB Multi-Hop API

**File:** `backend/src/modules/memory/engine/retrieval/kb-multi-hop.ts` (NEW)

```typescript
import { bfsGraph } from './graph-traversal.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import pino from 'pino';

const logger = pino({ name: 'kb-multi-hop' });

export interface KBGraphConfig {
  maxDepth: number;        // default 2, ceiling 3
  nodeCap: number;         // default 100
  relationWeights?: Record<string, number>;  // per-relation priority
}

export interface KBGraphResult {
  expandedEntryIds: number[];
  depthReached: number;
  nodesVisited: number;
  branchesCut: number;
  warnings: string[];
}

const DEFAULT_RELATION_WEIGHTS: Record<string, number> = {
  'SUPERSEDES': 1.0,
  'DISCUSSES': 0.8,
  'REFERENCES': 0.7,
  'BELONGS_TO': 0.7,
  'SAME_TICKET': 0.7,
  'SAME_DOCUMENT': 0.7,
  'SAME_TOPIC': 0.5,
  'RELATES_TO': 0.5,
};

export async function expandKBGraph(
  seedEntryIds: number[],
  config: Partial<KBGraphConfig> = {},
  adapter: DatabaseAdapter,
): Promise<KBGraphResult> {
  // 1. Validate & clamp config
  const maxDepth = Math.min(Math.max(config.maxDepth ?? 2, 1), 3); // ceiling 3
  const nodeCap = Math.max(config.nodeCap ?? 100, 10);
  const weights = config.relationWeights ?? DEFAULT_RELATION_WEIGHTS;

  const warnings: string[] = [];
  if (config.maxDepth && config.maxDepth > 3) {
    warnings.push(`maxDepth clamped from ${config.maxDepth} to 3`);
  }

  // 2. Call existing bfsGraph
  const { visited, depthReached, branchesCut } = await bfsGraph({
    startNodes: seedEntryIds,
    maxDepth,
    nodeCap,
    edgeWeightFn: (edge: { relation: string; weight: number }) => 
      weights[edge.relation] ?? edge.weight,
    getNeighbors: async (nodeId: number) => {
      const engine = adapter.getEngine();
      const sql = engine === 'sqlite'
        ? `SELECT target_id as neighbor_id, relation, weight FROM knowledge_graph_edges WHERE source_id = ?
           UNION
           SELECT source_id as neighbor_id, relation, weight FROM knowledge_graph_edges WHERE target_id = ?`
        : `SELECT target_id as neighbor_id, relation, weight FROM knowledge_graph_edges WHERE source_id = $1
           UNION
           SELECT source_id as neighbor_id, relation, weight FROM knowledge_graph_edges WHERE target_id = $1`;
      
      const params = engine === 'sqlite' ? [nodeId, nodeId] : [nodeId, nodeId];
      const edges = await adapter.allAsync<{ neighbor_id: number; relation: string; weight: number }>(sql, params);
      return edges.map(e => ({ id: e.neighbor_id, relation: e.relation, weight: e.weight }));
    },
  });

  // 3. Log branch cuts (BR-MH-03)
  if (branchesCut > 0) {
    const warn = `Node cap reached at depth ${depthReached}, ${branchesCut} branches cut`;
    warnings.push(warn);
    logger.warn({ seedEntryIds, maxDepth, nodeCap, branchesCut }, warn);
  }

  // 4. Return unique expanded entry IDs (excluding seeds)
  const expandedIds = [...new Set(visited.filter(id => !seedEntryIds.includes(id)))];

  return {
    expanded_entry_ids: expandedIds,
    depth_reached: depthReached,
    nodes_visited: visited.length,
    branches_cut: branchesCut,
    warnings,
  };
}
```

#### 3.4.3 Integration with Retrieval

**File:** `backend/src/modules/memory/engine/retrieval/snapshot-retrieval.ts` (MODIFY)

```typescript
// Replace hard-coded maxDepth: 1 with configurable
const kbGraphConfig = {
  maxDepth: this.config.kbGraphMaxDepth ?? 2,
  nodeCap: this.config.kbGraphNodeCap ?? 100,
  relationWeights: this.config.kbGraphRelationWeights,
};

const multiHopResult = await expandKBGraph(seedEntryIds, kbGraphConfig, this.adapter);
// Use multiHopResult.expanded_entry_ids for context expansion
```

**Configuration (config.ts or env):**
```typescript
export const KB_GRAPH_DEFAULTS = {
  maxDepth: 2,
  nodeCap: 100,
  ceiling: 3,
};
```

---

### 3.5 Canonical Relation Vocabulary

#### 3.5.1 Defined Relation Set

Per BRD §3.5 Note 4 and FSD §3.5, the canonical relations are:

| Relation | Source | Weight | Semantic Meaning | Derived |
|----------|--------|--------|------------------|---------|
| `DISCUSSES` | TicketRefStrategy | 0.5 | Entry references a ticket ID (e.g., "SA4E-471") | No |
| `REFERENCES` | FilePathRefStrategy, ClassNameRefStrategy | 0.6 | Entry references a file path or class name | No |
| `BELONGS_TO` | BelongsToStrategy | 0.6 | Entry belongs to a parent document/source | No |
| `SUPERSEDES` | Supersession dispatcher | 0.8 | Entry supersedes another (versioning) | No |
| `SAME_TICKET` | Post-process / Query-time | 0.7 | Two entries reference the same ticket ID | Yes (query-time) |
| `SAME_DOCUMENT` | Post-process / Query-time | 0.7 | Two entries from same source document | Yes (query-time) |
| `SAME_TOPIC` | Post-process / Query-time | 0.5 | Two entries share topic tags | Yes (query-time) |
| `RELATES_TO` | `crud.addEdge` default / fallback | 0.5 | Generic relation | No |

#### 3.5.2 Strategy Mapping Update

**File:** `backend/src/modules/memory/engine/edge-on-ingest.ts`

```typescript
// REPLACE mapLabelToType (lines 197-202) with canonical mapping
const mapLabelToRelation = (label: string): string => {
  const l = label.toUpperCase();
  // Return canonical relation directly — no more collapsing to 'reference'
  if (['DISCUSSES', 'REFERENCES', 'BELONGS_TO', 'SUPERSEDES', 'SAME_TICKET', 'SAME_DOCUMENT', 'SAME_TOPIC'].includes(l)) {
    return l;
  }
  return 'RELATES_TO';
};

// Update batchInsertIngestEdges to use mapLabelToRelation
const relation = mapLabelToRelation(edge.label);
```

**Impact:** 
- Existing edges with `relation='reference'` remain (read-only)
- New edges use canonical relations
- Queries can filter/weight by relation type

#### 3.5.3 Derived Relations (Query-Time)

`SAME_TICKET`, `SAME_DOCUMENT`, `SAME_TOPIC` are **not stored as edges** but computed at query time:

```typescript
// In expandKBGraph or a dedicated query function
async function findSameTicketEntries(entryId: number, adapter: DatabaseAdapter): Promise<number[]> {
  // 1. Get ticket keys from entry content
  // 2. Find other entries with same ticket keys
  // 3. Return entry IDs
}

async function findSameDocumentEntries(entryId: number, adapter: DatabaseAdapter): Promise<number[]> {
  // Match by source field
}

async function findSameTopicEntries(entryId: number, adapter: DatabaseAdapter): Promise<number[]> {
  // Match by tags overlap
}
```

---

### 3.6 Cost Control & Observability Design

#### 3.6.1 Edge Cap Per Entry

```typescript
// In extractIngestEdges or batchInsertIngestEdges
const EDGE_CAP_PER_ENTRY = 50; // configurable via env KB_GRAPH_EDGE_CAP

function applyEdgeCap(edges: IngestGraphEdge[], cap: number): IngestGraphEdge[] {
  const byStrategy = new Map<string, IngestGraphEdge[]>();
  for (const edge of edges) {
    const arr = byStrategy.get(edge.label) ?? [];
    arr.push(edge);
    byStrategy.set(edge.label, arr);
  }

  const result: IngestGraphEdge[] = [];
  const perStrategyCap = Math.ceil(cap / byStrategy.size);
  for (const [, strategyEdges] of byStrategy) {
    strategyEdges.sort((a, b) => b.weight - a.weight);
    result.push(...strategyEdges.slice(0, perStrategyCap));
  }
  return result;
}
```

#### 3.6.2 Structured Logging

All operations emit structured JSON logs via pino:

```typescript
// Backfill batch log
logger.info({
  batch: batchNum,
  entriesProcessed: batchSize,
  edgesCreated: batchEdges,
  edgesByStrategy: { TicketRef: 10, FilePathRef: 5, ClassNameRef: 3, BelongsTo: 2 },
  durationMs: batchDuration,
}, 'Backfill batch completed');

// Lifecycle event log
logger.info({
  entryId,
  operation: 'UPDATE',
  edgesDeleted: 5,
  edgesCreated: 7,
  edgesByStrategy: { DISCUSSES: 2, REFERENCES: 3, BELONGS_TO: 2 },
}, 'Edge lifecycle event');

// Multi-hop log
logger.info({
  seedEntryIds,
  maxDepth,
  nodeCap,
  expandedCount: result.expanded_entry_ids.length,
  depthReached: result.depth_reached,
  branchesCut: result.branches_cut,
}, 'KB multi-hop expansion');
```

---

## 4. Data Design

### 4.1 Physical Schema (Live — `schema/tables.ts` + Migration v11)

#### 4.1.1 Current `knowledge_graph_edges` (Pre-Migration)

```sql
CREATE TABLE IF NOT EXISTS knowledge_graph_edges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id INTEGER NOT NULL,
  target_id INTEGER NOT NULL,
  relation TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 1.0,
  metadata TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (source_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE,
  FOREIGN KEY (target_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE
);

-- Current indexes (schema/indexes.ts:22-24)
CREATE INDEX IF NOT EXISTS idx_kge_source ON knowledge_graph_edges(source_id);
CREATE INDEX IF NOT EXISTS idx_kge_target ON knowledge_graph_edges(target_id);
CREATE INDEX IF NOT EXISTS idx_kge_relation ON knowledge_graph_edges(relation);
```

**Gap:** No `UNIQUE(source_id, target_id, relation)` — required for AC-E.2 idempotency.

#### 4.1.2 Migration v11: Unique Index + Chunk Columns

**File:** `backend/src/modules/memory/migrations/011-kb-graph-unique-index.ts` (NEW)

```typescript
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';

export const MIGRATION_V11_NAME = 'kb_graph_unique_index_and_chunk_cols';
export const MIGRATION_V11_VERSION = 11;

export async function applyMigrationV11(db: DatabaseAdapter): Promise<void> {
  const engine = db.getEngine();
  
  // 1. Add chunk columns (nullable, no FK yet — SA4E-460 creates knowledge_chunks in v10)
  if (engine === 'sqlite') {
    // SQLite: ALTER TABLE ADD COLUMN
    try { await db.runAsync('ALTER TABLE knowledge_graph_edges ADD COLUMN source_chunk_id INTEGER DEFAULT NULL'); } catch (e) { if (!String(e).includes('duplicate column')) throw e; }
    try { await db.runAsync('ALTER TABLE knowledge_graph_edges ADD COLUMN target_chunk_id INTEGER DEFAULT NULL'); } catch (e) { if (!String(e).includes('duplicate column')) throw e; }
    
    // Indexes for chunk columns
    await db.runAsync('CREATE INDEX IF NOT EXISTS idx_kge_source_chunk ON knowledge_graph_edges(source_chunk_id)');
    await db.runAsync('CREATE INDEX IF NOT EXISTS idx_kge_target_chunk ON knowledge_graph_edges(target_chunk_id)');
    
    // UNIQUE INDEX for idempotency (AC-E.2)
    // SQLite: CREATE UNIQUE INDEX
    await db.runAsync(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_kge_source_target_relation 
      ON knowledge_graph_edges(source_id, target_id, relation)
    `);
    
  } else {
    // PostgreSQL
    await db.runAsync('ALTER TABLE knowledge_graph_edges ADD COLUMN IF NOT EXISTS source_chunk_id INTEGER DEFAULT NULL');
    await db.runAsync('ALTER TABLE knowledge_graph_edges ADD COLUMN IF NOT EXISTS target_chunk_id INTEGER DEFAULT NULL');
    
    await db.runAsync('CREATE INDEX IF NOT EXISTS idx_kge_source_chunk ON knowledge_graph_edges(source_chunk_id)');
    await db.runAsync('CREATE INDEX IF NOT EXISTS idx_kge_target_chunk ON knowledge_graph_edges(target_chunk_id)');
    
    // UNIQUE CONSTRAINT (enables ON CONFLICT)
    await db.runAsync(`
      ALTER TABLE knowledge_graph_edges 
      ADD CONSTRAINT uq_kge_source_target_relation 
      UNIQUE (source_id, target_id, relation)
    `);
    
    // FK constraints (after SA4E-460 v10 creates knowledge_chunks)
    // These will be added in a follow-up or via SA4E-460 migration
  }
  
  // Record migration
  await db.runAsync(
    'INSERT INTO schema_migrations (version, name, applied_at, checksum) VALUES (?, ?, ?, ?)',
    [11, MIGRATION_V11_NAME, new Date().toISOString(), null],
  );
}
```

**Registration in `MigrationRunner.ts`:**

```typescript
// Add to REGISTERED_MIGRATIONS (since this is a boot-safe schema migration)
export const REGISTERED_MIGRATIONS: readonly Migration[] = [
  // ... existing v1, v2 ...
  {
    version: 11,
    name: 'kb_graph_unique_index_and_chunk_cols',
    up: `/* Handled by applyMigrationV11 function */`,
  },
];

// But since it needs async DB operations, better to add as controlled migration:
// Actually, since it's a schema change needed for backfill idempotency, it should run on boot.
// Use the async migration pattern like v9/v10.

// In CONTROLLED_MIGRATIONS:
{
  version: 11,
  name: 'kb_graph_unique_index_and_chunk_cols',
  owner: 'SA4E-471',
  apply: (db: DatabaseAdapter) => applyMigrationV11(db),
}
```

**Wait — per MigrationRunner design, controlled migrations (v9, v10) are CLI-only. But v11 is a schema fix needed for the backfill to work. It should be in REGISTERED_MIGRATIONS but the async operations need a different approach.**

**Resolution:** Since the migration needs `ALTER TABLE` + `CREATE UNIQUE INDEX` which are DDL statements, they can be in the `up` SQL string. But `CREATE UNIQUE INDEX` on a table with 0 rows is safe. Let's use the standard `up` string approach:

```typescript
{
  version: 11,
  name: 'kb_graph_unique_index_and_chunk_cols',
  up: engine === 'sqlite'
    ? `ALTER TABLE knowledge_graph_edges ADD COLUMN source_chunk_id INTEGER DEFAULT NULL;
       ALTER TABLE knowledge_graph_edges ADD COLUMN target_chunk_id INTEGER DEFAULT NULL;
       CREATE INDEX IF NOT EXISTS idx_kge_source_chunk ON knowledge_graph_edges(source_chunk_id);
       CREATE INDEX IF NOT EXISTS idx_kge_target_chunk ON knowledge_graph_edges(target_chunk_id);
       CREATE UNIQUE INDEX IF NOT EXISTS uq_kge_source_target_relation ON knowledge_graph_edges(source_id, target_id, relation);`
    : `ALTER TABLE knowledge_graph_edges ADD COLUMN IF NOT EXISTS source_chunk_id INTEGER DEFAULT NULL;
       ALTER TABLE knowledge_graph_edges ADD COLUMN IF NOT EXISTS target_chunk_id INTEGER DEFAULT NULL;
       CREATE INDEX IF NOT EXISTS idx_kge_source_chunk ON knowledge_graph_edges(source_chunk_id);
       CREATE INDEX IF NOT EXISTS idx_kge_target_chunk ON knowledge_graph_edges(target_chunk_id);
       ALTER TABLE knowledge_graph_edges ADD CONSTRAINT uq_kge_source_target_relation UNIQUE (source_id, target_id, relation);`,
}
```

**But MigrationRunner uses SyncDatabaseAdapter for REGISTERED_MIGRATIONS. DDL works fine.**

**Final Decision:** Add v11 to `REGISTERED_MIGRATIONS` with dialect-aware `up` string. The `MigrationRunner.run()` executes on boot.

#### 4.1.3 Post-Migration Schema

```sql
CREATE TABLE knowledge_graph_edges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id INTEGER NOT NULL,
  target_id INTEGER NOT NULL,
  relation TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 1.0,
  metadata TEXT,
  source_chunk_id INTEGER DEFAULT NULL,     -- NEW v11
  target_chunk_id INTEGER DEFAULT NULL,     -- NEW v11
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (source_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE,
  FOREIGN KEY (target_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE,
  -- FK for chunk columns added after SA4E-460 (v10)
  -- FOREIGN KEY (source_chunk_id) REFERENCES knowledge_chunks(chunk_id) ON DELETE SET NULL,
  -- FOREIGN KEY (target_chunk_id) REFERENCES knowledge_chunks(chunk_id) ON DELETE SET NULL,
  UNIQUE(source_id, target_id, relation)   -- NEW v11 (AC-E.2)
);

-- Indexes
CREATE INDEX idx_kge_source ON knowledge_graph_edges(source_id);
CREATE INDEX idx_kge_target ON knowledge_graph_edges(target_id);
CREATE INDEX idx_kge_relation ON knowledge_graph_edges(relation);
CREATE INDEX idx_kge_source_chunk ON knowledge_graph_edges(source_chunk_id);  -- NEW v11
CREATE INDEX idx_kge_target_chunk ON knowledge_graph_edges(target_chunk_id);  -- NEW v11
CREATE UNIQUE INDEX uq_kge_source_target_relation ON knowledge_graph_edges(source_id, target_id, relation);  -- NEW v11
```

### 4.2 Data Volume Estimates

| Metric | Current (2026-12-15) | Post-Backfill Estimate | Growth Projection (1yr) |
|--------|---------------------|------------------------|-------------------------|
| `knowledge_entries` | 34,564 | 34,564 | 100,000 |
| `knowledge_graph_edges` | 0 | ~150,000–300,000 | 500,000–1,000,000 |
| Edges per entry (avg) | 0 | 4–8 | 5–10 |
| Edges per entry (max, capped) | 0 | 50 | 50 |

**Assumptions:**
- 4 strategies, each matching ~1-2 targets per entry
- Edge cap 50/entry prevents explosion
- `SAME_TICKET`/`SAME_DOCUMENT`/`SAME_TOPIC` are query-time, not stored

### 4.3 Index Strategy

| Index | Columns | Purpose | Created By |
|-------|---------|---------|------------|
| `idx_kge_source` | `source_id` | Outbound neighbor lookup | `indexes.ts` (existing) |
| `idx_kge_target` | `target_id` | Inbound neighbor lookup | `indexes.ts` (existing) |
| `idx_kge_relation` | `relation` | Filter by relation type | `indexes.ts` (existing) |
| `idx_kge_source_chunk` | `source_chunk_id` | Chunk-level outbound | Migration v11 |
| `idx_kge_target_chunk` | `target_chunk_id` | Chunk-level inbound | Migration v11 |
| `uq_kge_source_target_relation` | `source_id, target_id, relation` | **Idempotency (AC-E.2)** | Migration v11 |

**Query Patterns & Index Usage:**

| Query | Index Used |
|-------|------------|
| `SELECT * FROM knowledge_graph_edges WHERE source_id = ?` | `idx_kge_source` |
| `SELECT * FROM knowledge_graph_edges WHERE target_id = ?` | `idx_kge_target` |
| `SELECT * FROM knowledge_graph_edges WHERE relation = ?` | `idx_kge_relation` |
| `INSERT ... ON CONFLICT (source_id, target_id, relation)` | `uq_kge_source_target_relation` |
| `SELECT * FROM knowledge_graph_edges WHERE source_chunk_id = ?` | `idx_kge_source_chunk` |

---

### 4.4 Migration Plan

| Migration | Version | Owner | Type | Description |
|-----------|---------|-------|------|-------------|
| Add `project_id` + indexes | 1 | SA4E-27 | Registered (boot) | Project isolation |
| Add `workspace_id` + indexes | 2 | SA4E-27 | Registered (boot) | Workspace isolation |
| ... | 3-8 | Various | Registered/Controlled | Various |
| Pending task backlog | 9 | SA4E-468 | Controlled (CLI) | Background tasks |
| Add `knowledge_chunks` | 10 | SA4E-460 | Controlled (CLI) | Document chunking |
| **KB Graph unique index + chunk cols** | **11** | **SA4E-471** | **Registered (boot)** | **Idempotency + chunk support** |
| Add FK for chunk columns | 12 | SA4E-471/460 | Controlled (CLI) | After v10 runs |

**Execution Order:**
1. Boot runs v1–v8, v11 (registered)
2. CLI runs v9 (SA4E-468), v10 (SA4E-460)
3. After v10, CLI runs v12 (FK constraints for chunk columns)

**Rollback:**
- v11: `DROP INDEX uq_kge_source_target_relation; DROP INDEX idx_kge_source_chunk; DROP INDEX idx_kge_target_chunk; ALTER TABLE DROP COLUMN source_chunk_id; ALTER TABLE DROP COLUMN target_chunk_id;`
- Record rollback in `schema_migrations` (manual)

---

### 4.5 Dialect Parity (SQLite ↔ PostgreSQL)

| Feature | SQLite | PostgreSQL | Parity Strategy |
|---------|--------|------------|-----------------|
| Idempotent Insert | `INSERT OR IGNORE` | `ON CONFLICT DO NOTHING` | Dialect-aware SQL in `batchInsertIngestEdges` |
| Unique Constraint | `CREATE UNIQUE INDEX` | `ALTER TABLE ADD CONSTRAINT UNIQUE` | Migration v11 dialect-specific DDL |
| `NOW()` | `datetime('now')` | `NOW()` | `DialectHelper.now()` |
| `LIMIT/OFFSET` | `LIMIT ? OFFSET ?` | `LIMIT $1 OFFSET $2` | Dialect-aware query building |
| `RETURNING id` | `lastInsertRowid` | `RETURNING id` | `DialectHelper` + adapter |
| Transactions | `BEGIN/COMMIT/ROLLBACK` | Same | Standard SQL |
| FK `ON DELETE CASCADE` | Supported (with pragma) | Supported | Enabled in schema |

**Test Matrix (AC-E.8):**

| Test | SQLite | PostgreSQL |
|------|--------|------------|
| Backfill PLAN mode | ✅ | ✅ |
| Backfill APPLY (first run) | ✅ | ✅ |
| Backfill idempotency (second run) | ✅ | ✅ |
| Ingest creates edges | ✅ | ✅ |
| Update refreshes edges | ✅ | ✅ |
| Delete removes edges | ✅ | ✅ |
| Orphan edge scan | ✅ | ✅ |
| Multi-hop depth=1 | ✅ | ✅ |
| Multi-hop depth=2 | ✅ | ✅ |
| Multi-hop node cap | ✅ | ✅ |
| Chunk-level edges (post-SA4E-460) | ✅ | ✅ |

---

## 5. Interface Design

### 5.1 Admin API: Backfill Endpoint

**Endpoint:** `POST /api/admin/kb/graph/backfill`

```typescript
// Request
interface BackfillRequest {
  project_filter?: string;
  page_size?: number;     // 100-5000, default 1000
  offset?: number;        // >= 0, default 0
  mode: 'PLAN' | 'APPLY'; // Required
}

// Response (PLAN mode)
interface BackfillPlanResponse {
  job_id: string;
  status: 'PENDING';
  plan: {
    estimated_entries: number;
    estimated_edges_by_strategy: Record<string, number>;
    estimated_batches: number;
    estimated_duration_ms: number;
  };
}

// Response (APPLY mode - async job)
interface BackfillApplyResponse {
  job_id: string;
  status: 'RUNNING';
  progress: {
    current_batch: number;
    total_batches: number;
    entries_processed: number;
    edges_created: number;
  };
}

// Response (Job Status - GET /api/admin/kb/graph/backfill/:jobId)
interface BackfillStatusResponse {
  job_id: string;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  progress?: {
    current_batch: number;
    total_batches: number;
    entries_processed: number;
    edges_created: number;
  };
  result?: {
    total_entries_processed: number;
    total_edges_created: number;
    edges_by_strategy: Record<string, number>;
    duration_ms: number;
    batches_completed: number;
    errors: Array<{ batch: number; error: string }>;
  };
  error?: string;
}
```

**Authorization:** `GRAPH_MAINTAIN` permission (same as populate-edges)

**Concurrency:** Only one APPLY job at a time (in-memory mutex + DB lock)

---

### 5.2 Admin API: Populate Edges (Existing — Enhanced)

**Endpoint:** `POST /api/admin/kb/graph/populate-edges` (already exists)

**Enhancements for SA4E-471:**
- Use canonical relations (not collapsed to `reference`)
- Log per-strategy counts
- Support chunk_id when SA4E-460 complete
- Return detailed summary

---

### 5.3 Internal API: Edge Lifecycle

```typescript
// MemoryEngineCrud additions
interface MemoryEngineCrud {
  // ... existing ...
  
  // NEW: Refresh edges on entry update
  refreshEdgesOnEntryUpdate(
    entryId: number,
    newContent: string,
    newTags: string,
    newSource?: string | null
  ): Promise<LifecycleResult>;
  
  // NEW: Fetch existing nodes for edge matching (project-scoped)
  fetchExistingNodesForEntry(entryId: number, projectId: string | null): Promise<NodeInfo[]>;
  
  // NEW: Batch insert edges with idempotency
  batchInsertEdgesIdempotent(edges: IngestGraphEdge[]): Promise<{ count: number; byStrategy: Record<string, number> }>;
  
  // NEW: Apply edge cap per entry
  applyEdgeCap(edges: IngestGraphEdge[], cap: number): IngestGraphEdge[];
  
  // NEW: Log lifecycle event to memory_audit
  logLifecycleEvent(event: LifecycleEvent): Promise<void>;
}
```

---

### 5.4 Internal API: Multi-Hop Expansion

```typescript
// backend/src/modules/memory/engine/retrieval/kb-multi-hop.ts
interface KBGraphConfig {
  maxDepth: number;        // default 2, ceiling 3
  nodeCap: number;         // default 100
  relationWeights?: Record<string, number>;
}

interface KBGraphResult {
  expanded_entry_ids: number[];
  depth_reached: number;
  nodes_visited: number;
  branches_cut: number;
  warnings: string[];
}

function expandKBGraph(
  seedEntryIds: number[],
  config: Partial<KBGraphConfig>,
  adapter: DatabaseAdapter
): Promise<KBGraphResult>;
```

**Consumer:** SA4E-461 Hybrid Retrieval calls `expandKBGraph(seedIds, config, adapter)`

---

### 5.5 CLI Interface

```bash
# Backfill command
kb-graph:backfill [options]

Options:
  --mode <PLAN|APPLY>       Execution mode (default: PLAN)
  --project-filter <str>    Limit to project prefix (e.g., SA4E)
  --page-size <int>         Batch size 100-5000 (default: 1000)
  --offset <int>            Resume offset (default: 0)
  --edge-cap <int>          Max edges per entry (default: 50)
  --help                    Show help

# Examples:
kb-graph:backfill --mode=PLAN --project-filter=SA4E
kb-graph:backfill --mode=APPLY --project-filter=SA4E --page-size=500
KB_GRAPH_MODE=apply kb-graph:backfill --project-filter=SA4E

# Chunk backfill (post-SA4E-460)
kb-graph:backfill-chunks [options]
```

**Environment Variables:**
| Variable | Purpose | Default |
|----------|---------|---------|
| `KB_GRAPH_MODE` | PLAN/APPLY signal | PLAN |
| `KB_GRAPH_TARGET_DB` | Target database | sa4e_db_uat |
| `KB_GRAPH_ALLOW_WRITE` | Enable writes | 0 |
| `KB_GRAPH_ALLOW_PROD` | Allow prod writes | 0 |
| `KB_GRAPH_BACKUP_VERIFIED` | Backup verified | 0 |
| `KB_GRAPH_EDGE_CAP` | Edge cap per entry | 50 |

---

## 6. Security Design

### 6.1 Authentication & Authorization

| Role | Permissions | Features |
|------|-------------|----------|
| DevOps | `GRAPH_MAINTAIN` | Execute backfill CLI (PLAN/APPLY), populate-edges |
| SM Agent | `RBAC_MANAGE` | Approve backfill PLAN→APPLY |
| System (ingest) | Internal | Automatic lifecycle (create/update/delete edges) |
| Admin API | `KB_WRITE`, `GRAPH_MAINTAIN` | CRUD entries, populate edges |
| Retrieval Engine | Internal | Read edges, expand graph (multi-hop) |

### 6.2 Data Sensitivity

| Data Type | Classification | Protection |
|-----------|---------------|------------|
| `knowledge_entries.content` | Internal | Project-scoped access, RBAC tiers |
| `knowledge_entries.tags` | Internal | Project-scoped |
| `knowledge_graph_edges` | Internal | Derived relationships, no direct PII |
| `knowledge_chunks.content` | Internal | Chunked document content (SA4E-460) |
| Backfill logs | Internal | Audit trail, 1yr retention |

### 6.3 Input Validation

| Input | Validation |
|-------|------------|
| `project_filter` | Alphanumeric + hyphen, max 50 chars |
| `page_size` | Integer 100-5000 |
| `offset` | Integer >= 0 |
| `mode` | Enum: PLAN, APPLY |
| `maxDepth` | Integer 1-3 |
| `nodeCap` | Integer 10-1000 |
| `relationWeights` | Object with string keys, numeric values 0-1 |

### 6.4 Audit Trail

Per FSD §7.3, all mutating operations logged to `memory_audit`:

| Event | Operation | Details |
|-------|-----------|---------|
| Backfill PLAN | `EDGE_BACKFILL_PLAN` | project_filter, estimated_counts |
| Backfill APPLY | `EDGE_BACKFILL_APPLY` | actual_counts, duration, per-strategy |
| Entry ingest | `EDGE_INGEST` | entry_id, edges_by_strategy |
| Entry update | `EDGE_UPDATE` | entry_id, edges_deleted, edges_created, by_strategy |
| Entry delete | `EDGE_DELETE` | entry_id, edges_removed |
| Multi-hop query | `EDGE_MULTIHOP_QUERY` | seed_ids, depth, node_cap, expanded_count |

---

## 7. Deployment Design

### 7.1 Runtime Profile

| Attribute | Value |
|-----------|-------|
| Start Command | `npm run start` (Hono server) / `npx tsx cli.ts kb-graph:backfill` (CLI) |
| Port | 3000 (HTTP), n/a (CLI) |
| Health Endpoint | `GET /health` |
| Config File | `.env` + `config/*.ts` |
| Detect Running Instance | `lsof -i :3000` or `curl -f http://localhost:3000/health` |

### 7.2 Environment Configuration

```bash
# .env (UAT)
KB_GRAPH_MODE=plan
KB_GRAPH_TARGET_DB=sa4e_db_uat
KB_GRAPH_ALLOW_WRITE=0
KB_GRAPH_ALLOW_PROD=0
KB_GRAPH_BACKUP_VERIFIED=0
KB_GRAPH_EDGE_CAP=50
KB_GRAPH_MAX_DEPTH=2
KB_GRAPH_NODE_CAP=100

# .env (Production - ZERO-WRITE)
KB_GRAPH_MODE=plan
KB_GRAPH_TARGET_DB=sa4e_db
KB_GRAPH_ALLOW_WRITE=0
KB_GRAPH_ALLOW_PROD=0
KB_GRAPH_BACKUP_VERIFIED=0
```

### 7.3 Deployment Steps

1. **Code Deploy**: Merge feature branch → main (no version bump per K2)
2. **Migration**: Boot runs v11 automatically (registered migration)
3. **Verification**: `npm run test:unit` + `npm run test:integration` on UAT
4. **Backfill Dry-Run**: `kb-graph:backfill --mode=PLAN` on UAT
5. **SM Gate**: Review PLAN report → Approve
6. **Backfill Apply**: `kb-graph:backfill --mode=APPLY` on UAT
7. **Parity Tests**: Run integration tests on both SQLite and PostgreSQL
8. **Production**: Read-only monitoring (no writes per K1)

### 7.4 Feature Flags

| Flag | Default | Purpose |
|------|---------|---------|
| `KB_GRAPH_MULTIHOP_ENABLED` | `true` | Enable multi-hop in retrieval |
| `KB_GRAPH_EDGE_CAP` | `50` | Max edges per entry |
| `KB_GRAPH_MAX_DEPTH` | `2` | Default multi-hop depth |
| `KB_GRAPH_NODE_CAP` | `100` | Multi-hop node cap |

---

## 8. Operational Design

### 8.1 Monitoring & Observability

#### 8.1.1 Key Metrics

| Metric | Source | Alert Threshold |
|--------|--------|-----------------|
| `kb_graph_backfill_duration_ms` | Backfill CLI | > 30 min (1800000 ms) |
| `kb_graph_edges_created_total` | Backfill/Lifecycle | Sudden drop to 0 |
| `kb_graph_edge_cap_hits` | Ingest/Update | > 10% of operations |
| `kb_graph_multihop_latency_ms` | Retrieval | p95 > 100ms |
| `kb_graph_multihop_branches_cut` | Retrieval | > 0 (warning) |
| `kb_graph_orphan_edges` | Daily scan | > 0 (critical) |
| `kb_graph_backfill_job_status` | CLI | FAILED |

#### 8.1.2 Health Checks

| Check | Endpoint | Expected |
|-------|----------|----------|
| Server health | `GET /health` | 200 OK |
| DB connectivity | `SELECT 1` | < 100ms |
| Graph edges table | `SELECT COUNT(*) FROM knowledge_graph_edges` | > 0 (post-backfill) |
| Unique index exists | `PRAGMA index_list(knowledge_graph_edges)` / `\d knowledge_graph_edges` | `uq_kge_source_target_relation` present |

### 8.2 Logging Standards

- **Format**: JSON (pino)
- **Levels**: `debug`, `info`, `warn`, `error`
- **Fields**: `timestamp`, `level`, `name`, `message`, `context...`
- **Correlation**: `traceId` for request tracing

### 8.3 Backup & Recovery

- **Before backfill APPLY**: `npm run db:backup` (pg_dump + sqlite dump)
- **Retention**: 7 backups in `backend/backups/`
- **Scheduler**: Daily 02:00 (Task Scheduler `SA4E-PG-Backup`)

### 8.4 Incident Response

| Scenario | Runbook |
|----------|---------|
| Backfill hangs | Check DB locks, cancel job, resume from offset |
| Orphan edges detected | Run orphan scan, delete orphans, investigate root cause |
| Multi-hop latency spike | Check node cap, reduce depth, analyze edge density |
| Unique constraint violation | Should not happen (idempotent insert); check for race condition |

---

## 9. Testing Strategy

### 9.1 Test Pyramid

```
                    ┌─────────────┐
                    │  E2E Tests  │  ← Backfill CLI, Multi-hop integration
                    │   (Few)     │
               ┌────┴──────┬──────┴────┐
               │ Integration Tests      │  ← SQLite + PG parity, Lifecycle
               │   (Several)            │
        ┌──────┴────┬───────┴──────┬────┴──────┐
        │ Unit Tests │ Unit Tests  │ Unit Tests │  ← Strategies, bfsGraph, Config
        │ (Many)     │ (Many)      │ (Many)     │
        └────────────┴─────────────┴────────────┘
```

### 9.2 Test Files (Planned)

| Test File | Scope | AC Coverage |
|-----------|-------|-------------|
| `edge-on-ingest.test.ts` | Unit: 4 strategies, aggregator, idempotency | AC-E.1, E.2, E.9 |
| `crud-lifecycle.test.ts` | Unit: refreshEdgesOnEntryUpdate, transactional rollback | AC-E.3, E.9 |
| `kb-multi-hop.test.ts` | Unit: expandKBGraph, depth clamp, node cap, weights | AC-E.4, E.7, E.9 |
| `kb-graph-backfill.it.test.ts` | Integration: Full backfill PLAN/APPLY, project filter, resume | AC-E.1, E.2, E.8, E.9 |
| `doc-graph-lifecycle.it.test.ts` | Integration: Ingest→Update→Delete, orphan scan | AC-E.3, E.8, E.9 |
| `doc-graph-multihop.it.test.ts` | Integration: Depth 1 vs 2, ceiling 3, node cap | AC-E.4, E.7, E.8, E.9 |
| `doc-graph-ground-truth.it.test.ts` | Integration: "docs related to decision Y" | AC-E.5, E.9 |
| `kb-graph-parity.it.test.ts` | Integration: All above on SQLite + PG | AC-E.8, E.9 |
| `migration-v11.test.ts` | Unit: Unique index + chunk columns applied | AC-E.2 |

### 9.3 Ground Truth Fixture

**File:** `backend/src/modules/memory/__tests__/fixtures/doc-graph-ground-truth.json`

```json
{
  "queries": [
    {
      "question": "tài liệu nào liên quan tới quyết định SA4E-459",
      "expected_entry_ids": [101, 102, 105, 110],
      "relation_types": ["DISCUSSES", "SAME_TICKET"],
      "min_depth": 1,
      "max_depth": 2
    }
  ],
  "entries": [
    { "id": 101, "title": "SA4E-459 Epic BRD", "content": "Epic SA4E-459 covers KB RAG Pipeline..." },
    { "id": 102, "title": "SA4E-459 Implementation Plan", "content": "Implementation plan for SA4E-459..." },
    { "id": 105, "title": "SA4E-460 Chunking Design", "content": "Chunking for SA4E-459 epic..." },
    { "id": 110, "title": "SA4E-461 Hybrid Retrieval", "content": "Hybrid retrieval consumes SA4E-459..." }
  ]
}
```

### 9.4 Test Execution

```bash
# Unit tests
npm run test:unit -- --filter="**/memory/**"

# Integration tests (SQLite)
npm run test:integration -- --filter="**/memory/**"

# Integration tests (PostgreSQL)
KB_VECTOR_TARGET_DB=sa4e_db_uat npm run test:integration -- --filter="**/memory/**"

# Parity check (both)
npm run test:parity
```

---

## 10. Migration & Rollback

### 10.1 Migration v11 Details

**File:** `backend/src/modules/memory/migrations/011-kb-graph-unique-index.ts`

**Up (SQLite):**
```sql
ALTER TABLE knowledge_graph_edges ADD COLUMN source_chunk_id INTEGER DEFAULT NULL;
ALTER TABLE knowledge_graph_edges ADD COLUMN target_chunk_id INTEGER DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_kge_source_chunk ON knowledge_graph_edges(source_chunk_id);
CREATE INDEX IF NOT EXISTS idx_kge_target_chunk ON knowledge_graph_edges(target_chunk_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_kge_source_target_relation ON knowledge_graph_edges(source_id, target_id, relation);
```

**Up (PostgreSQL):**
```sql
ALTER TABLE knowledge_graph_edges ADD COLUMN IF NOT EXISTS source_chunk_id INTEGER DEFAULT NULL;
ALTER TABLE knowledge_graph_edges ADD COLUMN IF NOT EXISTS target_chunk_id INTEGER DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_kge_source_chunk ON knowledge_graph_edges(source_chunk_id);
CREATE INDEX IF NOT EXISTS idx_kge_target_chunk ON knowledge_graph_edges(target_chunk_id);
ALTER TABLE knowledge_graph_edges ADD CONSTRAINT uq_kge_source_target_relation UNIQUE (source_id, target_id, relation);
```

**Down (Rollback):**
```sql
-- SQLite
DROP INDEX IF EXISTS uq_kge_source_target_relation;
DROP INDEX IF EXISTS idx_kge_source_chunk;
DROP INDEX IF EXISTS idx_kge_target_chunk;
-- SQLite doesn't support DROP COLUMN easily; use table recreation or leave columns

-- PostgreSQL
ALTER TABLE knowledge_graph_edges DROP CONSTRAINT IF EXISTS uq_kge_source_target_relation;
DROP INDEX IF EXISTS idx_kge_source_chunk;
DROP INDEX IF EXISTS idx_kge_target_chunk;
ALTER TABLE knowledge_graph_edges DROP COLUMN IF EXISTS source_chunk_id;
ALTER TABLE knowledge_graph_edges DROP COLUMN IF EXISTS target_chunk_id;
```

### 10.2 Migration v12 (FK for Chunk Columns — Post-SA4E-460)

**Controlled Migration (CLI-only, after v10):**
```typescript
{
  version: 12,
  name: 'kb_graph_chunk_fk_constraints',
  owner: 'SA4E-471',
  apply: async (db: DatabaseAdapter) => {
    const engine = db.getEngine();
    if (engine === 'postgresql') {
      await db.runAsync(`
        ALTER TABLE knowledge_graph_edges 
        ADD CONSTRAINT fk_kge_source_chunk FOREIGN KEY (source_chunk_id) REFERENCES knowledge_chunks(chunk_id) ON DELETE SET NULL;
      `);
      await db.runAsync(`
        ALTER TABLE knowledge_graph_edges 
        ADD CONSTRAINT fk_kge_target_chunk FOREIGN KEY (target_chunk_id) REFERENCES knowledge_chunks(chunk_id) ON DELETE SET NULL;
      `);
    } else {
      // SQLite: FK enforced via triggers or PRAGMA foreign_keys=ON
      // Columns already have indexes; FK enforcement is best-effort
    }
  },
}
```

### 10.3 Rollback Procedures

| Scenario | Action |
|----------|--------|
| Migration v11 fails | Fix DDL, re-run boot (idempotent via `IF NOT EXISTS`) |
| Backfill produces bad edges | Run orphan scan, delete bad edges, re-run backfill with corrected logic |
| Multi-hop causes latency | Disable via `KB_GRAPH_MULTIHOP_ENABLED=false`, reduce node cap |
| Unique constraint violation in prod | Should not occur (idempotent insert); if race, add application-level lock |

---

## 11. Traceability Matrix (FSD FR → TDD Components)

| FSD Section | Feature | TDD Section(s) | Key Components |
|-------------|---------|----------------|----------------|
| 3.1 | KB Doc-Graph Backfill | 3.1, 4.1, 5.1, 10.1 | Backfill CLI, Migration v11, Admin API |
| 3.2 | Edge Lifecycle Management | 3.2, 5.3 | `refreshEdgesOnEntryUpdate`, `MemoryEngineCrud` |
| 3.3 | Chunk-Level Edges | 3.3, 4.1, 4.3, 10.2 | Migration v11 (columns), v12 (FK), extended interfaces |
| 3.4 | KB Multi-Hop Traversal | 3.4, 5.4 | `expandKBGraph`, `kb-multi-hop.ts`, `bfsGraph` reuse |
| 3.5 | Entry Relations & Vocabulary | 3.5, 4.4 | Canonical relations, strategy mapping update |
| 3.6 | Cost Control & Observability | 3.6, 8.1 | Edge cap, node cap, structured logging |
| 3.7 | SQLite + PostgreSQL Parity | 4.5, 9.4 | Dialect-aware SQL, dual-engine test matrix |

| BRD AC | TDD Coverage |
|--------|--------------|
| AC-E.1: Backfill > 0 edges, per-strategy logs | §3.1.2 (flow), §3.1.4 (idempotency), §5.1 (API), §8.1 (metrics) |
| AC-E.2: Idempotent backfill | §3.1.3, §4.1.2 (migration v11 unique index), §10.1 |
| AC-E.3: Full lifecycle tested | §3.2.2 (state diagram), §3.2.2 (implementation), §9.2 (test files) |
| AC-E.4: Multi-hop depth configurable | §3.4.2 (config), §3.4.3 (integration), §5.4 (API) |
| AC-E.5: Ground truth "docs related to decision Y" | §3.5.3 (derived relations), §9.3 (fixture), §9.2 (test) |
| AC-E.6: Chunk-level edges | §3.3, §4.1.2 (migration), §4.3 (post-SA4E-460) |
| AC-E.7: Node cap + warning logs | §3.4.2 (branchesCut), §3.6.2 (logging), §5.4 (result) |
| AC-E.8: SQLite + PG parity | §4.5 (dialect matrix), §9.4 (execution), §10.1 (migration) |
| AC-E.9: Unit + integration + evidence | §9.1 (pyramid), §9.2 (test files), §9.3 (fixture) |

---

## Appendix A: Sequence Diagrams

### A.1 Backfill APPLY Flow

```mermaid
sequenceDiagram
    participant DevOps
    participant CLI
    participant DB
    participant Strategies
    participant Logger
    
    DevOps->>CLI: kb-graph:backfill --mode=APPLY --project-filter=SA4E
    CLI->>DB: Check unique index exists
    CLI->>DB: BEGIN (batch 1)
    loop For each entry in batch
        CLI->>DB: SELECT existing nodes (project-scoped)
        CLI->>Strategies: extractIngestEdges(entry, nodes)
        Strategies-->>CLI: edges[]
        CLI->>CLI: applyEdgeCap(edges, 50)
        CLI->>DB: INSERT OR IGNORE / ON CONFLICT DO NOTHING
    end
    CLI->>DB: COMMIT
    CLI->>Logger: info {batch, edgesByStrategy, duration}
    CLI->>DB: BEGIN (batch 2)...
    CLI-->>DevOps: Final JSON report
```

### A.2 Edge Update Lifecycle

```mermaid
sequenceDiagram
    participant User
    participant API
    participant Crud as MemoryEngineCrud
    participant DB
    participant Strategies
    participant Audit
    
    User->>API: PUT /entries/123 {content, tags}
    API->>Crud: refreshEdgesOnEntryUpdate(123, newContent, newTags)
    Crud->>DB: BEGIN TRANSACTION
    Crud->>DB: UPDATE knowledge_entries SET ...
    Crud->>DB: DELETE FROM knowledge_graph_edges WHERE source_id=123 OR target_id=123
    Crud->>DB: SELECT existing nodes (project-scoped)
    Crud->>Strategies: extractIngestEdges(newContent, nodes)
    Strategies-->>Crud: newEdges[]
    Crud->>Crud: applyEdgeCap(newEdges, 50)
    Crud->>DB: INSERT OR IGNORE new edges
    Crud->>DB: COMMIT
    Crud->>Audit: INSERT memory_audit (EDGE_UPDATE, ...)
    Crud-->>API: LifecycleResult
    API-->>User: 200 OK
```

### A.3 Multi-Hop Expansion

```mermaid
sequenceDiagram
    participant Retrieval as SA4E-461 Retrieval
    participant MultiHop as expandKBGraph
    participant BFS as bfsGraph
    participant DB
    
    Retrieval->>MultiHop: expandKBGraph([101, 102], {maxDepth: 2, nodeCap: 100})
    MultiHop->>MultiHop: Validate & clamp config
    MultiHop->>BFS: bfsGraph({startNodes: [101,102], maxDepth: 2, nodeCap: 100, getNeighbors})
    loop BFS traversal
        BFS->>DB: SELECT neighbors (source_id=X UNION target_id=X)
        DB-->>BFS: edges[]
        BFS->>BFS: Apply edgeWeightFn, track visited, depth
    end
    BFS-->>MultiHop: {visited, depthReached, branchesCut}
    MultiHop->>Logger: warn if branchesCut > 0
    MultiHop-->>Retrieval: {expanded_entry_ids, depthReached, branchesCut, warnings}
```

---

## Appendix B: Configuration Reference

```typescript
// backend/src/config/kb-graph.ts
export const KB_GRAPH_CONFIG = {
  // Backfill
  backfill: {
    defaultPageSize: 1000,
    maxPageSize: 5000,
    defaultEdgeCap: 50,
    batchTimeoutMs: 30000,
    maxRetries: 3,
  },
  
  // Multi-hop
  multiHop: {
    defaultMaxDepth: 2,
    maxDepthCeiling: 3,
    defaultNodeCap: 100,
    minNodeCap: 10,
    defaultRelationWeights: {
      SUPERSEDES: 1.0,
      DISCUSSES: 0.8,
      REFERENCES: 0.7,
      BELONGS_TO: 0.7,
      SAME_TICKET: 0.7,
      SAME_DOCUMENT: 0.7,
      SAME_TOPIC: 0.5,
      RELATES_TO: 0.5,
    },
  },
  
  // Lifecycle
  lifecycle: {
    edgeCapPerEntry: 50,
    logLifecycleEvents: true,
  },
  
  // Feature flags
  flags: {
    multiHopEnabled: true,
    chunkEdgesEnabled: false, // becomes true after SA4E-460
  },
};
```

---

## Appendix C: Draw.io Diagrams (Exported PNG)

| Diagram | PNG | Draw.io Source | Description |
|---------|-----|----------------|-------------|
| System Architecture | ![System Architecture](diagrams/architecture.png) | *[Edit in draw.io](diagrams/architecture.drawio)* | High-level system context with actors, components, data stores, and external systems |
| Component Diagram | ![Component Diagram](diagrams/component.png) | *[Edit in draw.io](diagrams/component.drawio)* | Internal module structure, classes, and dependencies within `backend/src/modules/memory` |
| Deployment Diagram | ![Deployment Diagram](diagrams/deployment.png) | *[Edit in draw.io](diagrams/deployment.drawio)* | Local, UAT, and Production environments with CI/CD pipeline |
| Backfill Sequence | ![Backfill Sequence](diagrams/api-sequence-backfill.png) | *[Edit in draw.io](diagrams/api-sequence-backfill.drawio)* | PLAN→APPLY gate, batch loop, strategy extraction, idempotent insert |
| Database Schema | ![Database Schema](diagrams/db-schema.png) | *[Edit in draw.io](diagrams/db-schema.drawio)* | Enhanced ER diagram with all columns, constraints, indexes, and migration notes |

---

*End of TDD — SA4E-471 v1.0, generated by SA Agent on 2026-12-22.*

## Addendum 2026-12-24 — thiết kế as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Module: `M/doc-graph/*, M/engine/edge-on-ingest.ts, M/engine/hybrid/HybridPostStages.ts, migrations 011, scripts/kb-doc-graph/backfill.mjs` (`M/` = `backend/src/modules/memory/`).
- Wave B1 (3a666c5e): sửa ON CONFLICT không có unique constraint (cạnh luôn = 0 trên production).
- Mọi tính năng kbRag đọc cấu hình qua `getKbRag()` (không đọc `process.env` trực tiếp); thứ tự ưu tiên env > admin > default.

![Luồng cấu hình kbRag](diagrams/kbrag-config-flow.png)

### Diagram Index (Addendum)

| # | Diagram | Image | Source (editable) |
|---|---|---|---|
| 1 | Luồng cấu hình kbRag (màn hình → PATCH → history/audit → EventBus → store → tính năng) | [kbrag-config-flow.png](diagrams/kbrag-config-flow.png) | [kbrag-config-flow.drawio](diagrams/kbrag-config-flow.drawio) |

