# Functional Specification Document (FSD)
## SDLC-Agents-4-Enterprise — SA4E-471: [P1] KB Doc-Graph: Backfill knowledge_graph_edges + Edge Lifecycle Sync + Multi-hop Expansion

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-471 |
| Title | [P1] KB Doc-Graph: Backfill knowledge_graph_edges + Edge Lifecycle Sync + Multi-hop Expansion |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related BRD | documents/SA4E-471/BRD.md |
| Epic | SA4E-459 — KB RAG Pipeline |
| Wave | 3 (parallel with SA4E-469 + SA4E-470) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent | Initiate document — created from BRD SA4E-471 v1.0 |

---

## 1. Introduction

### 1.1 Purpose

This Functional Specification Document (FSD) defines the functional requirements for **SA4E-471: KB Doc-Graph** — the Wave 3 story that revives the Knowledge Base document-level graph by backfilling the `knowledge_graph_edges` table, implementing a complete edge lifecycle (create on ingest, refresh on update, remove on delete), enabling chunk-level edges, and adding configurable multi-hop traversal for the KB retrieval path.

The KB doc-graph is currently a dead feature: the `knowledge_graph_edges` table holds **0 rows** despite the codebase shipping four edge-creation strategies and a batch backfill function. This FSD specifies the functional behavior to bring the doc-graph to parity with the code graph (which has 133,216 nodes / 117,924 edges) for the KB document corpus (34,564 entries).

### 1.2 Scope

**In Scope (per BRD §3.1):**
- S1: Backfill `knowledge_graph_edges` for all existing entries using existing `extractAndInsertIngestEdges` batch function
- S2: Full edge lifecycle — ingest creates edges, entry update refreshes edges, entry delete removes edges; tests for all three; no orphan edges
- S3: Chunk-level edges carrying `entry_id` + `chunk_id` (gated on SA4E-460 completion)
- S4: KB multi-hop with configurable depth (default 2, ceiling 3) + node cap, replacing hard-coded 1 hop
- S5: Relations between entries (same ticket / same document / same topic)
- S6: Cost control — cap edges per entry, log edges created, batch backfill to avoid table locks
- S7: SQLite + PostgreSQL parity for edge insert/update/delete; unit + integration tests with real-run evidence

**Out of Scope (per BRD §3.2):**
- Code-graph expansion (already strong)
- Multi-hop on the code path (keeps current `maxDepth`)
- Vector/semantic leg (owned by SA4E-461)
- Production writes (prod `sa4e_db` stays ZERO-WRITE per epic constraint K1)
- Release engineering (no version bump, release stays 1.56.0 per K2)

### 1.3 Definitions & Acronyms

| Term | Definition |
|------|------------|
| KB | Knowledge Base — the document corpus stored in `knowledge_entries` |
| Doc-Graph | Document-level knowledge graph using `knowledge_graph_edges` table |
| Code Graph | Code-level knowledge graph using `graph_nodes` / `graph_edges` tables |
| Edge Strategy | One of four strategies that derive edges from entry content: TicketRefStrategy, FilePathRefStrategy, ClassNameRefStrategy, BelongsToStrategy |
| BFS | Breadth-First Search — used by `bfsGraph` for multi-hop traversal |
| SA4E-460 | Document Chunking + Per-Chunk Embedding story (Wave 1, In Progress) |
| SA4E-461 | Hybrid Retrieval story (Wave 2) |
| ZERO-WRITE | Epic constraint: prod DB is read-only for vector/KB data until user approves final deploy |
| PLAN→APPLY | CLI pattern: dry-run (read-only) → SM gate → approved apply |
| Chunk | A segment of a document entry produced by SA4E-460 chunking |

### 1.4 References

| Document | Location |
|----------|----------|
| BRD | documents/SA4E-471/BRD.md |
| Epic BRD | documents/SA4E-459/BRD.md |
| Implementation Plan §3.5.7 | documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md |
| Workstream Status | documents/KB-RAG-PIPELINE/STATUS.json |
| Architecture (stale schema note) | documents/ARCHITECTURE.md line 246 |
| Live Schema | backend/src/modules/memory/schema/tables.ts:70-80 |

---

## 2. System Overview

### 2.1 System Context Diagram

![System Context Diagram](diagrams/system-context.png)
*[Edit in draw.io](diagrams/system-context.drawio)*

### 2.2 System Architecture

The KB Doc-Graph system integrates into the existing memory module (`backend/src/modules/memory/`) and retrieval engine (`backend/src/modules/memory/engine/retrieval/`). Key architectural elements:

| Component | Location | Responsibility |
|-----------|----------|----------------|
| **Edge Strategies** | `engine/edge-on-ingest.ts:43-131` | Four strategies deriving edges from entry content: TicketRef (DISCUSSES), FilePathRef (REFERENCES), ClassNameRef (REFERENCES), BelongsTo (BELONGS_TO) |
| **Batch Backfill** | `engine/edge-on-ingest.ts:155-190` | `extractAndInsertIngestEdges(projectFilter?, pageSize=1000)` — paginated, idempotent insert |
| **Edge Insert** | `engine/edge-on-ingest.ts:203-205` | Idempotent `INSERT OR IGNORE` / `ON CONFLICT DO NOTHING` |
| **Entry CRUD** | `engine/crud.ts` | Ingest (creates edges), `updateTags` (tags only, no edge refresh — **gap**), delete (removes edges — F4) |
| **Graph Fallback** | `dispatchers/graph-fallback.ts:102-106` | Current 1-hop expansion — **to be replaced** |
| **Snapshot Retrieval** | `engine/retrieval/snapshot-retrieval.ts:183` | Hard-coded `maxDepth: 1` — **to be made configurable** |
| **BFS Traversal** | `engine/retrieval/graph-traversal.ts:77` | Generic `bfsGraph` supporting `maxDepth` (default 2, tests up to 5) — **reused for KB** |
| **Supersession Dispatcher** | `dispatchers/supersession.ts:42` | Writes `SUPERSEDES` edges — lifecycle must cover |
| **Admin Route** | `routes/admin/kb-graph.ts:121-122` | Populate edges endpoint — lifecycle must cover |

**Data Stores (Live Schema — `schema/tables.ts:70-80`):**
- `knowledge_entries`: 34,564 entries (id, project, title, content, tags, created_at, updated_at)
- `knowledge_graph_edges`: (id INTEGER PK, source_id INTEGER, target_id INTEGER, relation TEXT, weight REAL, created_at) — **currently 0 rows**
- `knowledge_chunks`: (SA4E-460) — chunk_id, entry_id, content, embedding, chunk_index

---

## 3. Functional Requirements

### 3.1 Feature: KB Doc-Graph Backfill

**Source:** BRD SA4E-471 — Scope S1, AC-E.1, AC-E.2, AC-E.9

#### 3.1.1 Description

Execute a batch backfill of `knowledge_graph_edges` over the entire existing `knowledge_entries` corpus (34,564 entries as of 2026-12-15 baseline). The backfill **reuses** the existing `extractAndInsertIngestEdges` function (F2) with project filter and pagination (page size 1,000). No duplicate implementation. The backfill logs the number of edges created per strategy for auditability (AC-E.1).

#### 3.1.2 Use Case

**Use Case ID:** UC-001
**Actor:** DevOps / SM Agent (via CLI)
**Preconditions:**
- Database accessible (SQLite for local/test, PostgreSQL for UAT)
- `knowledge_entries` table populated
- `knowledge_graph_edges` table exists (schema current)
- Unique index on `(source_id, target_id, relation)` exists (required for AC-E.2 idempotency — see §3.5 Note 1)

**Postconditions:**
- `knowledge_graph_edges` row count > 0
- Per-strategy edge counts logged
- Second run produces 0 new edges (idempotent)

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | DevOps | | Runs backfill CLI in PLAN mode (read-only dry-run) |
| 2 | | System | Shows estimated entries to process, estimated edges per strategy |
| 3 | SM | | Approves PLAN → APPLY |
| 4 | DevOps | | Runs backfill CLI in APPLY mode |
| 5 | | System | Iterates entries in batches of 1,000 (pagination) |
| 6 | | System | For each batch, calls `extractAndInsertIngestEdges` with project filter |
| 7 | | System | Strategies extract edges: TicketRef, FilePathRef, ClassNameRef, BelongsTo |
| 8 | | System | Edges inserted idempotently via `INSERT OR IGNORE` / `ON CONFLICT DO NOTHING` |
| 9 | | System | Logs edges created per strategy per batch |
| 10 | | System | Commits batch, proceeds to next page |
| 11 | | System | Outputs final summary: total edges, per-strategy counts, duration |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Project filter provided | Backfill only entries matching project (e.g., `SA4E`) |
| AF-2 | Resume from checkpoint | CLI accepts `--offset` to resume interrupted backfill |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Unique constraint violation | Log warning, continue (idempotent insert handles via `DO NOTHING`) |
| EF-2 | Database lock / timeout | Retry with exponential backoff (max 3 retries), then fail batch |
| EF-3 | Out of memory | Reduce batch size automatically, log warning, continue |

#### 3.1.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-BF-01 | Backfill MUST reuse `extractAndInsertIngestEdges` — no duplicate implementation | BRD S1, K5 |
| BR-BF-02 | Backfill MUST run in batches (page size ≤ 1,000) to avoid table locks | BRD S6, K4 |
| BR-BF-03 | Backfill MUST log edges created per strategy for auditability | AC-E.1 |
| BR-BF-04 | Backfill MUST be idempotent — second run produces 0 new edges | AC-E.2 |
| BR-BF-05 | Idempotency enforced by unique index on `(source_id, target_id, relation)` | F9, BRD §3.5 Note 1 |
| BR-BF-06 | Backfill CLI follows PLAN → SM gate → APPLY pattern | K3 |
| BR-BF-07 | Backfill runs on UAT/`sa4e-test` first; prod only after user approval | K1 |

#### 3.1.4 Data Specifications

**Input Data:**

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| project_filter | string | N | Valid project prefix | Limit backfill to specific project (e.g., "SA4E") |
| page_size | integer | N | 100–5000, default 1000 | Batch size for pagination |
| offset | integer | N | ≥ 0 | Resume offset for interrupted runs |
| dry_run | boolean | N | — | PLAN mode: read-only, no writes |
| apply | boolean | N | — | APPLY mode: executes writes |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| total_entries_processed | integer | Number of `knowledge_entries` scanned |
| total_edges_created | integer | Total rows inserted into `knowledge_graph_edges` |
| edges_by_strategy | object | Count per strategy: {TicketRef: N, FilePathRef: N, ClassNameRef: N, BelongsTo: N} |
| duration_ms | integer | Total execution time |
| batches_completed | integer | Number of batches processed |
| errors | array | Any batch-level errors encountered |

#### 3.1.5 API Contract (Functional View)

> **Note:** Technical details (headers, rate limits, JSON schema, retry policies) in TDD §3.

**Endpoint:** `POST /admin/kb-graph/backfill`
**Purpose:** Trigger or monitor the KB doc-graph backfill job

**Input Parameters:**

| Parameter | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| project_filter | string | N | BR-BF-01 | Project prefix to limit backfill |
| page_size | integer | N | BR-BF-02 | Batch size (default 1000, max 5000) |
| offset | integer | N | BR-BF-02 | Resume offset |
| mode | enum(PLAN, APPLY) | Y | BR-BF-06 | PLAN = dry-run, APPLY = execute |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| job_id | string | Unique job identifier |
| status | enum(PENDING, RUNNING, COMPLETED, FAILED) | Job status |
| progress | object | { current_batch, total_batches, entries_processed, edges_created } |
| result | object | Final summary (see Output Data above) |

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| Invalid mode | "Mode must be PLAN or APPLY" | mode not in {PLAN, APPLY} |
| Page size out of range | "Page size must be 100–5000" | page_size < 100 or > 5000 |
| Job already running | "A backfill job is already running" | Concurrent APPLY attempt |
| DB not accessible | "Database connection failed" | Connection pool exhausted / DB down |

---

### 3.2 Feature: Edge Lifecycle Management

**Source:** BRD SA4E-471 — Scope S2, AC-E.3, AC-E.9

#### 3.2.1 Description

Guarantee a complete edge lifecycle across all entry mutation paths:
- **Ingest/Create**: When a new `knowledge_entry` is created, edges are extracted and inserted via the four strategies
- **Update**: When an entry's content/tags change, edges are refreshed (old edges for that entry deleted, new edges extracted and inserted)
- **Delete**: When an entry is deleted, all edges where it is source OR target are removed (already implemented — F4)

The update path (`updateTags`, admin edit, `mem_ingest` upsert) currently does **not** refresh edges (F5) — this is the primary gap to close.

#### 3.2.2 Use Case: Ingest Creates Edges

**Use Case ID:** UC-002
**Actor:** System (automatic on `mem_ingest` / admin ingest)
**Preconditions:** Entry does not exist; `knowledge_graph_edges` table has unique index
**Postconditions:** Entry created; edges inserted for all four strategies

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | | System | `mem_ingest` or admin API creates `knowledge_entry` |
| 2 | | System | On successful insert, calls `extractEdgesForEntry(entry)` |
| 3 | | System | Four strategies run against entry content |
| 4 | | System | Edges inserted idempotently via `INSERT OR IGNORE` |
| 5 | | System | Logs edges created per strategy |

#### 3.2.3 Use Case: Entry Update Refreshes Edges

**Use Case ID:** UC-003
**Actor:** User / System (via `updateTags`, admin edit, `mem_ingest` upsert)
**Preconditions:** Entry exists; edges may exist for this entry
**Postconditions:** Entry updated; old edges for this entry removed; new edges extracted and inserted

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | User | | Updates entry content/tags via API or `updateTags` |
| 2 | | System | Validates update, updates `knowledge_entry` row |
| 3 | | System | **NEW**: Calls `refreshEdgesForEntry(entryId)` |
| 4 | | System | Deletes existing edges where `source_id = entryId OR target_id = entryId` |
| 5 | | System | Re-extracts edges via four strategies against new content |
| 6 | | System | Inserts new edges idempotently |
| 7 | | System | Logs: deleted count, created count per strategy |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Edge delete fails | Rollback entry update, return error |
| EF-2 | Edge re-extract fails | Log error, keep old edges deleted (entry updated but edges stale — alert) |

#### 3.2.4 Use Case: Entry Delete Removes Edges

**Use Case ID:** UC-004
**Actor:** User / System (via admin delete, `mem_ingest` delete)
**Preconditions:** Entry exists
**Postconditions:** Entry deleted; all edges where entry is source OR target removed

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | User | | Deletes entry via API |
| 2 | | System | **EXISTING (F4)**: `DELETE FROM knowledge_graph_edges WHERE source_id = ? OR target_id = ?` |
| 3 | | System | Deletes `knowledge_entry` row |
| 4 | | System | Logs edges removed count |

#### 3.2.5 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-LC-01 | Ingest MUST create edges via all four strategies | AC-E.3, F1 |
| BR-LC-02 | Entry update MUST refresh edges (delete old, extract new) | AC-E.3, F5 gap |
| BR-LC-03 | Entry delete MUST remove edges where entry is source OR target | AC-E.3, F4 |
| BR-LC-04 | Orphan edges (source_id or target_id not in knowledge_entries) MUST NOT exist | AC-E.3 |
| BR-LC-05 | All three lifecycle paths MUST have automated tests | AC-E.3, AC-E.9 |
| BR-LC-06 | Supersession dispatcher (`SUPERSEDES`) and admin populate-edges also covered by lifecycle | F10 |
| BR-LC-07 | Edge refresh on update MUST be transactional with entry update | AC-E.3 |

#### 3.2.6 Data Specifications

**Input Data (Update):**

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| entry_id | integer | Y | Exists in knowledge_entries | Entry to update |
| content | string | N | — | New content (triggers edge re-extraction) |
| tags | string[] | N | — | New tags |
| title | string | N | — | New title |

**Output Data (Lifecycle Events):**

| Field | Type | Description |
|-------|------|-------------|
| entry_id | integer | Affected entry |
| operation | enum(INGEST, UPDATE, DELETE) | Lifecycle operation |
| edges_deleted | integer | Count of edges removed |
| edges_created | integer | Count of edges inserted |
| edges_by_strategy | object | Per-strategy breakdown |
| timestamp | datetime | Operation timestamp |

---

### 3.3 Feature: Chunk-Level Edges

**Source:** BRD SA4E-471 — Scope S3, AC-E.5, AC-E.6

#### 3.3.1 Description

After SA4E-460 (Document Chunking) completes, edges carry both `entry_id` and `chunk_id` so citations can point to the exact document chunk. This enables the question "which documents are related to decision Y" to be answered with chunk-level precision (AC-E.5).

**Gated on SA4E-460** — entry-level backfill (AC-E.1–AC-E.5) proceeds first; chunk edges are additive.

#### 3.3.2 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-CH-01 | Edges MUST carry `entry_id` + `chunk_id` after SA4E-460 | AC-E.6 |
| BR-CH-02 | `chunk_id` is nullable until SA4E-460 completes | BRD §3.5 Note 5 |
| BR-CH-03 | Chunk-level edges enable citation contract (SA4E-462) to point to exact chunk | AC-E.6 |
| BR-CH-04 | Backfill for chunk edges runs after SA4E-460 migration | BRD §3.1 S3 |

#### 3.3.3 Data Specifications

**Edge Row (Post-SA4E-460):**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| id | integer | Y | Primary key |
| source_id | integer | Y | FK → knowledge_entries.id |
| target_id | integer | Y | FK → knowledge_entries.id |
| source_chunk_id | integer | N | FK → knowledge_chunks.chunk_id (nullable pre-SA4E-460) |
| target_chunk_id | integer | N | FK → knowledge_chunks.chunk_id (nullable pre-SA4E-460) |
| relation | text | Y | Canonical relation type (see §3.5) |
| weight | real | Y | Strategy weight (0.5–0.6) |
| created_at | datetime | Y | Insertion timestamp |

---

### 3.4 Feature: KB Multi-Hop Traversal

**Source:** BRD SA4E-471 — Scope S4, AC-E.4, AC-E.7

#### 3.4.1 Description

Replace the hard-coded 1-hop KB graph expansion (F6, F7) with a configurable multi-hop traversal using the existing `bfsGraph` engine (F8). Default depth = 2, ceiling = 3, with a node cap to bound cost. Branch cuts are logged as warnings (AC-E.7).

**Reuses `bfsGraph`** — no new traversal implementation (K5, BRD S4).

#### 3.4.2 Use Case: Multi-Hop KB Retrieval

**Use Case ID:** UC-005
**Actor:** Retrieval Engine (consumer: SA4E-461 Hybrid Retrieval)
**Preconditions:** `knowledge_graph_edges` populated; config parameters set
**Postconditions:** Neighbor entries returned up to configured depth; node cap enforced; cuts logged

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Retrieval | | Calls `expandKBGraph(entryIds, config)` |
| 2 | | System | Reads config: `maxDepth` (default 2, max 3), `nodeCap` (default 100) |
| 3 | | System | Calls `bfsGraph` with `maxDepth`, `nodeCap` |
| 4 | | System | `bfsGraph` traverses `knowledge_graph_edges` from seed entries |
| 5 | | System | Returns neighbor entry IDs up to depth |
| 6 | | System | If node cap reached, logs warning: "Node cap reached at depth X, Y branches cut" |
| 7 | | System | Returns expanded entry set to retrieval |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Depth = 1 (legacy compat) | Behaves as current 1-hop fallback |
| AF-2 | Depth = 3 (ceiling) | Max expansion for complex queries |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Node cap = 0 or negative | Use default (100), log warning |
| EF-2 | maxDepth > 3 | Clamp to 3, log warning |
| EF-3 | Graph cycle detected | `bfsGraph` handles via visited set; no infinite loop |

#### 3.4.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-MH-01 | KB multi-hop depth configurable (default 2, ceiling 3) | AC-E.4 |
| BR-MH-02 | Node cap enforced (default 100, configurable) | AC-E.7 |
| BR-MH-03 | Branch cuts MUST be logged as warnings | AC-E.7 |
| BR-MH-04 | MUST reuse `bfsGraph` — no new traversal code | K5, F8 |
| BR-MH-05 | Code path keeps current `maxDepth` (out of scope) | BRD §3.2 |
| BR-MH-06 | Depth 1 and Depth 2 MUST have automated tests | AC-E.4, AC-E.9 |

#### 3.4.4 Data Specifications

**Config Input:**

| Field | Type | Required | Default | Validation | Description |
|-------|------|----------|---------|------------|-------------|
| max_depth | integer | N | 2 | 1–3 | Traversal depth |
| node_cap | integer | N | 100 | 10–1000 | Max nodes to visit |
| relation_weights | object | N | — | — | Optional per-relation weight for traversal priority |

**Output:**

| Field | Type | Description |
|-------|------|-------------|
| expanded_entry_ids | integer[] | Unique entry IDs from multi-hop expansion |
| depth_reached | integer | Actual max depth traversed |
| nodes_visited | integer | Total nodes visited |
| branches_cut | integer | Number of branches cut due to node cap |
| warnings | string[] | Any warnings (cap reached, depth clamped) |

---

### 3.5 Feature: Entry Relations & Canonical Vocabulary

**Source:** BRD SA4E-471 — Scope S5, AC-E.1, AC-E.5, BRD §3.5 Note 4

#### 3.5.1 Description

Define the canonical relation vocabulary for edges between entries to support "same ticket / same document / same topic" discovery (S5). Current state: ingest strategies map all labels to `relation='reference'` (F1), supersession writes `SUPERSEDES`, `crud.addEdge` defaults to `RELATES_TO`. The SA must define the canonical set (BRD §3.5 Note 4).

#### 3.5.2 Proposed Canonical Relations (for SA confirmation in TDD)

| Relation | Source | Weight | Semantic Meaning |
|----------|--------|--------|------------------|
| `DISCUSSES` | TicketRefStrategy | 0.5 | Entry references a ticket ID (e.g., "SA4E-471") |
| `REFERENCES` | FilePathRefStrategy, ClassNameRefStrategy | 0.6 | Entry references a file path or class name |
| `BELONGS_TO` | BelongsToStrategy | 0.6 | Entry belongs to a parent document/topic |
| `SUPERSEDES` | Supersession dispatcher | 0.8 | Entry supersedes another (versioning) |
| `SAME_TICKET` | Derived (post-process) | 0.7 | Two entries reference the same ticket ID |
| `SAME_DOCUMENT` | Derived (post-process) | 0.7 | Two entries from same source document |
| `SAME_TOPIC` | Derived (post-process) | 0.5 | Two entries share topic tags |

> **SA Decision Required:** Confirm canonical relation set, weights, and whether `SAME_TICKET`/`SAME_DOCUMENT`/`SAME_TOPIC` are derived at ingest-time or query-time.

#### 3.5.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-REL-01 | Canonical relation vocabulary MUST be defined in TDD | BRD §3.5 Note 4 |
| BR-REL-02 | Relations enable "same ticket / same document / same topic" queries | AC-E.5, S5 |
| BR-REL-03 | Weights MUST be configurable per relation | AC-E.4, AC-E.7 |
| BR-REL-04 | Ingest strategies MUST map to canonical relations (not generic 'reference') | F1 gap |

---

### 3.6 Feature: Cost Control & Observability

**Source:** BRD SA4E-471 — Scope S6, AC-E.1, AC-E.7

#### 3.6.1 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-CC-01 | Cap edges per entry (configurable, default 50) | S6, AC-E.7 |
| BR-CC-02 | Log edges created per strategy per batch | AC-E.1 |
| BR-CC-03 | Backfill batch size ≤ 1,000 to avoid table locks | K4, S6 |
| BR-CC-04 | Multi-hop node cap enforced with warning logs | AC-E.7 |
| BR-CC-05 | Backfill duration and per-batch timing logged | AC-E.9 |

---

### 3.7 Feature: SQLite + PostgreSQL Parity

**Source:** BRD SA4E-471 — Scope S7, AC-E.8, AC-E.9

#### 3.7.1 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-PAR-01 | Edge insert/update/delete MUST behave identically on SQLite and PostgreSQL | AC-E.8 |
| BR-PAR-02 | Unique index migration applied to both dialects | F9, BRD §3.5 Note 1 |
| BR-PAR-03 | Integration tests run on both engines with identical assertions | AC-E.8, AC-E.9 |
| BR-PAR-04 | `ON CONFLICT` (PG) / `INSERT OR IGNORE` (SQLite) idempotency verified | F3 |

---

## 4. Data Model

> **Note:** Logical model here; physical DDL, indexes, migration plans in TDD §4.

### 4.1 Entity Relationship Diagram

![ER Diagram](diagrams/er-diagram.png)
*[Edit in draw.io](diagrams/er-diagram.drawio)*

### 4.2 Logical Entities

#### Entity: knowledge_entries

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| id | INTEGER | Y | PK, auto-increment | Primary key |
| project | TEXT | Y | BR-BF-01 | Project prefix (e.g., "SA4E") |
| title | TEXT | Y | — | Entry title |
| content | TEXT | Y | BR-LC-01, BR-LC-02 | Full document content (source for edge extraction) |
| tags | TEXT[] | N | — | Array of tags |
| created_at | DATETIME | Y | — | Creation timestamp |
| updated_at | DATETIME | Y | BR-LC-02 | Last update timestamp (triggers edge refresh on change) |

**Relationships:**

| From Entity | To Entity | Cardinality | Description |
|-------------|-----------|-------------|-------------|
| knowledge_entries | knowledge_graph_edges | 1:N (source) | Entry is source of edges |
| knowledge_entries | knowledge_graph_edges | 1:N (target) | Entry is target of edges |
| knowledge_entries | knowledge_chunks | 1:N | Entry has multiple chunks (SA4E-460) |

#### Entity: knowledge_graph_edges

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| id | INTEGER | Y | PK, auto-increment | Primary key |
| source_id | INTEGER | Y | FK → knowledge_entries.id, BR-LC-03 | Source entry |
| target_id | INTEGER | Y | FK → knowledge_entries.id, BR-LC-03 | Target entry |
| source_chunk_id | INTEGER | N | FK → knowledge_chunks.chunk_id, BR-CH-02 | Source chunk (nullable pre-SA4E-460) |
| target_chunk_id | INTEGER | N | FK → knowledge_chunks.chunk_id, BR-CH-02 | Target chunk (nullable pre-SA4E-460) |
| relation | TEXT | Y | BR-REL-01, BR-REL-04 | Canonical relation type |
| weight | REAL | Y | F1, BR-REL-03 | Edge weight (0.5–0.8) |
| created_at | DATETIME | Y | — | Insertion timestamp |

**Constraints (SA Must Implement — BRD §3.5 Note 1):**
- **UNIQUE(source_id, target_id, relation)** — required for AC-E.2 idempotency (F9 gap)
- FK constraints on source_id, target_id → knowledge_entries.id (ON DELETE CASCADE)
- FK constraints on source_chunk_id, target_chunk_id → knowledge_chunks.chunk_id (ON DELETE SET NULL, SA4E-460)

**Relationships:**

| From Entity | To Entity | Cardinality | Description |
|-------------|-----------|-------------|-------------|
| knowledge_graph_edges | knowledge_entries | N:1 (source) | Edge originates from entry |
| knowledge_graph_edges | knowledge_entries | N:1 (target) | Edge points to entry |
| knowledge_graph_edges | knowledge_chunks | N:1 (source_chunk) | Edge originates from chunk (SA4E-460) |
| knowledge_graph_edges | knowledge_chunks | N:1 (target_chunk) | Edge points to chunk (SA4E-460) |

#### Entity: knowledge_chunks (SA4E-460)

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| chunk_id | INTEGER | Y | PK | Primary key |
| entry_id | INTEGER | Y | FK → knowledge_entries.id | Parent entry |
| content | TEXT | Y | — | Chunk text content |
| embedding | VECTOR | Y | — | Vector embedding for semantic search |
| chunk_index | INTEGER | Y | — | Position within entry |

---

## 5. Integration Specifications

> **Note:** Technical details (timeouts, retry, circuit breaker, connection strings) in TDD §6.

### 5.1 External System: SA4E-460 Document Chunking

| Attribute | Value |
|-----------|-------|
| Purpose | Provides chunk_id for chunk-level edges (AC-E.6) |
| Direction | Inbound (SA4E-460 writes chunks; this story reads chunk_id) |
| Data Format | SQLite/PostgreSQL tables (shared DB) |
| Frequency | Batch (after SA4E-460 migration) |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|---------------|-----------|---------------|
| knowledge_graph_edges.source_chunk_id | knowledge_chunks.chunk_id | Receive | BR-CH-01, BR-CH-02 |
| knowledge_graph_edges.target_chunk_id | knowledge_chunks.chunk_id | Receive | BR-CH-01, BR-CH-02 |

### 5.2 External System: SA4E-461 Hybrid Retrieval

| Attribute | Value |
|-----------|-------|
| Purpose | Consumer of multi-hop KB graph expansion |
| Direction | Outbound (this story provides expanded entry IDs) |
| Data Format | TypeScript function call / internal API |
| Frequency | Real-time (per query) |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|---------------|-----------|---------------|
| expandKBGraph(entryIds, config) | entryIds[] | Send | BR-MH-01, BR-MH-02 |
| expanded_entry_ids[] | Retrieval context | Receive | BR-MH-04 |

### 5.3 External System: Code Graph (Existing)

| Attribute | Value |
|-----------|-------|
| Purpose | Separate graph (code-level) — not modified by this story |
| Direction | None (reference only) |
| Data Format | graph_nodes / graph_edges tables |
| Frequency | N/A |

**Data Exchange:** None — code graph remains independent (133K nodes, 117K edges).

---

## 6. Processing Logic

### 6.1 Backfill Processing

**Trigger:** CLI command `kb-graph:backfill --mode=APPLY`
**Schedule:** On-demand (PLAN→APPLY gate)
**Input:** project_filter (optional), page_size, offset
**Output:** Backfill summary report

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Validate CLI args; check unique index exists | Fail fast if unique index missing (AC-E.2 prerequisite) |
| 2 | PLAN mode: count entries, estimate edges/strategy, show preview | Log estimate; no writes |
| 3 | SM gate: wait for APPROVE | Block until SM approval or timeout (5 min) |
| 4 | APPLY mode: open DB transaction per batch | Rollback batch on error |
| 5 | Fetch page of entries (LIMIT page_size OFFSET offset) | Retry on lock (max 3) |
| 6 | For each entry, call `extractEdgesForEntry` (4 strategies) | Continue on single-entry failure; log error |
| 7 | Bulk insert edges via `INSERT OR IGNORE` / `ON CONFLICT DO NOTHING` | Duplicate key → ignore (idempotent) |
| 8 | Accumulate per-strategy counts | — |
| 9 | Commit batch; log progress | — |
| 10 | Loop to next page until no more entries | — |
| 11 | Output final JSON report | — |

**Activity Diagram:**

![Backfill Process Flow](diagrams/backfill-process.png)
*[Edit in draw.io](diagrams/backfill-process.drawio)*

### 6.2 Edge Lifecycle: Update Path

**Trigger:** `updateTags`, admin edit API, `mem_ingest` upsert
**Input:** entry_id, new content/tags
**Output:** Updated entry + refreshed edges

**Pseudocode:**
```typescript
// Pseudocode for BR-LC-02, BR-LC-07
async function refreshEdgesOnEntryUpdate(entryId: number, newContent: string, newTags: string[]): Promise<LifecycleResult> {
  // 1. Begin transaction
  await db.beginTransaction();
  
  try {
    // 2. Update entry
    await db.update('knowledge_entries', { 
      content: newContent, 
      tags: newTags, 
      updated_at: new Date() 
    }, { id: entryId });
    
    // 3. Delete existing edges for this entry (source OR target)
    const deleted = await db.delete('knowledge_graph_edges', {
      where: 'source_id = ? OR target_id = ?',
      params: [entryId, entryId]
    });
    
    // 4. Re-extract edges from new content
    const extractedEdges = await extractEdgesForEntry({
      id: entryId,
      content: newContent,
      tags: newTags
    });
    
    // 5. Insert new edges idempotently
    const created = await bulkInsertEdgesIdempotent(extractedEdges);
    
    // 6. Commit transaction
    await db.commit();
    
    // 7. Log lifecycle event
    await logLifecycleEvent({
      entry_id: entryId,
      operation: 'UPDATE',
      edges_deleted: deleted.count,
      edges_created: created.count,
      edges_by_strategy: created.byStrategy
    });
    
    return { success: true, deleted: deleted.count, created: created.count };
  } catch (error) {
    await db.rollback();
    await logLifecycleEvent({
      entry_id: entryId,
      operation: 'UPDATE',
      edges_deleted: 0,
      edges_created: 0,
      error: error.message
    });
    throw error;
  }
}
```

### 6.3 Multi-Hop Expansion

**Trigger:** Retrieval engine calls `expandKBGraph(seedEntryIds, config)`
**Input:** seedEntryIds[], config{maxDepth, nodeCap, relationWeights}
**Output:** expandedEntryIds[], metadata

**Pseudocode:**
```typescript
// Pseudocode for BR-MH-01, BR-MH-02, BR-MH-03, BR-MH-04
async function expandKBGraph(
  seedIds: number[], 
  config: { maxDepth: number; nodeCap: number; relationWeights?: Record<string, number> }
): Promise<MultiHopResult> {
  // 1. Validate & clamp config
  const maxDepth = Math.min(Math.max(config.maxDepth ?? 2, 1), 3); // ceiling 3
  const nodeCap = Math.max(config.nodeCap ?? 100, 10);
  const weights = config.relationWeights ?? defaultRelationWeights;
  
  const warnings: string[] = [];
  if (config.maxDepth && config.maxDepth > 3) {
    warnings.push(`maxDepth clamped from ${config.maxDepth} to 3`);
  }
  
  // 2. Call existing bfsGraph (reused from engine/retrieval/graph-traversal.ts)
  const { visited, depthReached, branchesCut } = await bfsGraph({
    startNodes: seedIds,
    maxDepth,
    nodeCap,
    edgeWeightFn: (edge) => weights[edge.relation] ?? 1.0,
    getNeighbors: async (nodeId) => {
      // Query knowledge_graph_edges for both directions
      const edges = await db.query(`
        SELECT target_id as neighbor_id, relation, weight 
        FROM knowledge_graph_edges WHERE source_id = ?
        UNION
        SELECT source_id as neighbor_id, relation, weight 
        FROM knowledge_graph_edges WHERE target_id = ?
      `, [nodeId, nodeId]);
      return edges.map(e => ({ id: e.neighbor_id, relation: e.relation, weight: e.weight }));
    }
  });
  
  // 3. Log branch cuts (BR-MH-03)
  if (branchesCut > 0) {
    const warn = `Node cap reached at depth ${depthReached}, ${branchesCut} branches cut`;
    warnings.push(warn);
    logger.warn(warn, { seedIds, maxDepth, nodeCap, branchesCut });
  }
  
  // 4. Return unique expanded entry IDs (excluding seeds)
  const expandedIds = [...new Set(visited.filter(id => !seedIds.includes(id)))];
  
  return {
    expanded_entry_ids: expandedIds,
    depth_reached: depthReached,
    nodes_visited: visited.length,
    branches_cut: branchesCut,
    warnings
  };
}
```

---

## 7. Security Requirements

> **Note:** Technical implementation (JWT, encryption, input validation) in TDD §7.

### 7.1 Authentication & Authorization

| Role | Permissions | Features |
|------|-------------|----------|
| DevOps | Execute backfill CLI (PLAN/APPLY) | Backfill job trigger, monitoring |
| SM Agent | Approve backfill PLAN→APPLY | Gate control |
| System (ingest) | Create/update/delete entries + edges | Automatic lifecycle |
| Admin API | CRUD entries, populate edges | Manual management |
| Retrieval Engine | Read edges, expand graph | Multi-hop query |

### 7.2 Data Sensitivity Classification

| Data Type | Classification | Business Requirement |
|-----------|---------------|---------------------|
| knowledge_entries.content | Internal | May contain proprietary project info |
| knowledge_entries.tags | Internal | Project metadata |
| knowledge_graph_edges | Internal | Derived relationships, no direct sensitive data |
| knowledge_chunks.content | Internal | Chunked document content (SA4E-460) |
| Backfill logs | Internal | Audit trail for data mutations |

### 7.3 Audit Trail

| Event | Logged Fields | Retention | Business Reason |
|-------|--------------|-----------|-----------------|
| Backfill PLAN run | timestamp, user, project_filter, estimated_counts | 1 year | Compliance, rollback planning |
| Backfill APPLY run | timestamp, user, project_filter, actual_counts, duration | 1 year | Audit, debugging |
| Entry ingest | timestamp, entry_id, edges_created_by_strategy | 1 year | Data lineage |
| Entry update | timestamp, entry_id, edges_deleted, edges_created_by_strategy | 1 year | Data lineage, orphan detection |
| Entry delete | timestamp, entry_id, edges_removed | 1 year | Data lineage, orphan detection |
| Multi-hop query | timestamp, seed_ids, depth, node_cap, expanded_count | 90 days | Performance monitoring |

---

## 8. Non-Functional Requirements

> **Note:** Technical implementation (caching, pooling, monitoring) in TDD §8–§9.

| Category | Business Requirement | Acceptance Criteria |
|----------|---------------------|---------------------|
| Performance | Backfill completes within maintenance window | 34,564 entries backfilled in < 30 min (batch size 1000) |
| Performance | Multi-hop expansion adds < 100ms to retrieval | p95 latency ≤ 100ms for depth=2, nodeCap=100 |
| Performance | Edge refresh on update adds < 50ms to entry update | p95 latency ≤ 50ms |
| Scalability | Support growing corpus | Tested up to 100K entries, 500K edges |
| Availability | Backfill CLI available on demand | No scheduled downtime required |
| Data Retention | Audit logs retained per §7.3 | Automated cleanup after retention period |
| Parity | SQLite + PostgreSQL identical behavior | AC-E.8: all integration tests pass on both |
| Cost Control | Edge cap per entry enforced | Default 50 edges/entry, configurable |
| Observability | All operations logged with structured JSON | Logs queryable via standard logging infra |

---

## 9. Error Handling (User-Facing)

> **Note:** Technical logging specs (levels, formats, destinations) in TDD §9.

### 9.1 Error Scenarios

| Scenario | Severity | User Message | Expected Behavior |
|----------|----------|--------------|-------------------|
| Unique index missing | Critical | "Unique index on (source_id, target_id, relation) required. Run migration first." | Backfill PLAN fails fast; no APPLY allowed |
| Backfill job already running | Warning | "A backfill job is already running. Wait for completion or cancel." | Reject new APPLY; show running job status |
| Database connection failed | Critical | "Database connection failed. Check DB status and retry." | Fail fast; no partial writes |
| Batch insert timeout | Warning | "Batch insert timed out. Retrying... (attempt N/3)" | Retry with backoff; fail batch after 3 retries |
| Edge refresh failed on update | Critical | "Entry updated but edge refresh failed. Edges may be stale. Run manual refresh." | Rollback entry update; alert admin |
| Node cap reached in multi-hop | Warning | "Graph expansion hit node cap. Results may be incomplete." | Return partial results; log warning |
| SA4E-460 not complete (chunk edges) | Info | "Chunk-level edges require SA4E-460. Entry-level edges only." | Proceed with entry-level edges; chunk_id = NULL |

### 9.2 Notification Requirements

| Event | Who is Notified | Channel | Timing |
|-------|-----------------|---------|--------|
| Backfill APPLY started | DevOps, SM | In-app, Slack | Immediate |
| Backfill APPLY completed | DevOps, SM | In-app, Slack | Immediate |
| Backfill APPLY failed | DevOps, SM, Admin | In-app, Slack, Email | Immediate |
| Orphan edges detected | Admin | In-app, Email | Daily batch |
| Multi-hop node cap warnings (high frequency) | DevOps | In-app | Hourly digest |

---

## 10. Testing Considerations

### 10.1 Test Scenarios

| ID | Scenario | Input | Expected Output | Priority | AC Ref |
|----|----------|-------|-----------------|----------|--------|
| TC-001 | Backfill PLAN mode | project_filter="SA4E", mode=PLAN | Estimated counts, no DB writes | High | AC-E.1, AC-E.9 |
| TC-002 | Backfill APPLY mode (first run) | mode=APPLY | edges > 0, per-strategy logs, summary JSON | High | AC-E.1, AC-E.9 |
| TC-003 | Backfill idempotency (second run) | mode=APPLY (repeat) | 0 new edges inserted, duplicate count = 0 | High | AC-E.2, AC-E.9 |
| TC-004 | Backfill with project filter | project_filter="SA4E-471" | Only SA4E-471 entries processed | Medium | AC-E.1 |
| TC-005 | Backfill resume from offset | offset=5000 | Resumes from entry 5001 | Medium | AC-E.1 |
| TC-006 | Ingest creates edges | New entry with ticket ref, file path, class name | 4 edges created (1 per strategy) | High | AC-E.3, BR-LC-01 |
| TC-007 | Update refreshes edges | Change entry content | Old edges deleted, new edges match new content | High | AC-E.3, BR-LC-02 |
| TC-008 | Delete removes edges | Delete entry with edges | Edges where entry is source OR target removed | High | AC-E.3, BR-LC-03 |
| TC-009 | Orphan edge scan | After mixed operations | 0 orphan edges (source/target not in entries) | High | AC-E.3, BR-LC-04 |
| TC-010 | Multi-hop depth=1 | seed=[1], maxDepth=1 | Direct neighbors only | High | AC-E.4 |
| TC-011 | Multi-hop depth=2 | seed=[1], maxDepth=2 | Neighbors + neighbors-of-neighbors | High | AC-E.4 |
| TC-012 | Multi-hop depth=3 (ceiling) | seed=[1], maxDepth=3 | Up to 3 hops, clamped at 3 | Medium | AC-E.4 |
| TC-013 | Multi-hop node cap | seed=[hub], nodeCap=10 | Expansion stops at 10 nodes, warning logged | High | AC-E.7 |
| TC-014 | Ground-truth related docs | Query: "docs related to decision Y" | Returns labeled ground-truth docs | High | AC-E.5 |
| TC-015 | Chunk-level edges (post-SA4E-460) | Entry with chunks | Edges carry entry_id + chunk_id | Medium | AC-E.6 |
| TC-016 | SQLite parity | All TCs on SQLite | Identical results to PostgreSQL | High | AC-E.8 |
| TC-017 | PostgreSQL parity | All TCs on PostgreSQL | Identical results to SQLite | High | AC-E.8 |
| TC-018 | Concurrent backfill rejected | Two APPLY simultaneously | Second rejected with clear message | Medium | BR-BF-06 |
| TC-019 | Backfill batch lock retry | DB locked | Retries 3x with backoff, then fails batch | Medium | BR-BF-02 |
| TC-020 | Supersession edges lifecycle | Create supersession | SUPERSEDES edge created, lifecycle applies | Medium | BR-LC-06 |

---

## 11. Appendix

### Diagrams

| Diagram | File | PNG |
|---------|------|-----|
| System Context | diagrams/system-context.drawio | diagrams/system-context.png |
| ER Diagram | diagrams/er-diagram.drawio | diagrams/er-diagram.png |
| Backfill Process Flow | diagrams/backfill-process.drawio | diagrams/backfill-process.png |
| Architecture | diagrams/architecture.drawio | diagrams/architecture.png |
| Component | diagrams/component.drawio | diagrams/component.png |
| Deployment | diagrams/deployment.drawio | diagrams/deployment.png |
| DB Schema | diagrams/db-schema.drawio | diagrams/db-schema.png |
| Business Flow | diagrams/business-flow.drawio | diagrams/business-flow.png |
| Use Case | diagrams/use-case.drawio | diagrams/use-case.png |
| API Sequence - Backfill | diagrams/api-sequence-backfill.drawio | diagrams/api-sequence-backfill.png |

### Change Log from BRD

| BRD Section | FSD Clarification / Addition |
|-------------|------------------------------|
| §1.3 F1–F10 | Verified code facts mapped to business rules (BR-BF-01, BR-LC-01, etc.) |
| §3.5 Note 1 | Unique index requirement explicitly called out as BR-BF-05; SA must design migration |
| §3.5 Note 2 | Update-path gap (F5) addressed via UC-003, BR-LC-02, BR-LC-07 |
| §3.5 Note 3 | Stale ARCHITECTURE.md noted; TDD must use live schema |
| §3.5 Note 4 | Canonical relation vocabulary proposed in §3.5; SA confirmation required |
| §3.5 Note 5 | Chunk_id nullable pre-SA4E-460; BR-CH-02 |
| §4.1 AC-E.1–E.9 | Each AC mapped to FR sections and test cases in §10 |
| §6.1 R1–R8 | Risks mapped to business rules (batch size, caps, parity tests) |

---

*End of FSD — SA4E-471 v1.0, generated by BA Agent on 2026-12-22. Based on BRD SA4E-471 v1.0.*

## Addendum 2026-12-24 — hành vi chức năng as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Cấu hình người dùng thấy: kbRag.docGraphEnabled (mặc định TẮT), docGraphMaxDepth 2 (trần 3), docGraphNodeCap 200; trạng thái kbRagStatus.docGraphEdgeCount.
- Màn hình: trang admin backend → Configuration → nút **kbRag** / **kbRagStatus** (chỉ với các ticket có khóa kbRag).
- Hướng dẫn người dùng (ảnh thật từ bản build): `UG.md`.

![screenshot-config-kbrag-docgraph.png](diagrams/screenshot-config-kbrag-docgraph.png)

![screenshot-config-kbrag-status.png](diagrams/screenshot-config-kbrag-status.png)

