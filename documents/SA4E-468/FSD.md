# Functional Specification Document (FSD)
## SDLC-Agents-4-Enterprise — SA4E-468: [P0] KB Enrichment Backlog Drain + Corpus Visibility Audit (WORKER_FINDING 83%)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-468 |
| Title | [P0] KB Enrichment Backlog Drain + Corpus Visibility Audit (WORKER_FINDING 83%) |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related BRD | documents/SA4E-468/BRD.md |
| Epic | SA4E-459 — KB RAG Pipeline |
| Wave | 0' (Vector Store v2 + Enrichment Backlog) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent | Initiate document — retro-fit baseline from Jira SA4E-468, TDD v1.4, Wave BRD |

---

## 1. Introduction

### 1.1 Purpose

This Functional Specification Document (FSD) defines the functional requirements for SA4E-468: **KB Enrichment Backlog Drain + Corpus Visibility Audit**. The ticket addresses four measured problems in the knowledge base (KB) of SDLC-Agents-4-Enterprise:

1. **15,372 FAILED enrichment tasks** (100% `CODE_ENRICHMENT`, 96.9% `context_overflow` root cause)
2. **9,377 PENDING tasks** the worker could not clear (9,133 in scope: `TAG_ENRICHMENT` + `CODE_ENRICHMENT`)
3. **No backoff and no dead-letter usage** — transient failures retried immediately, `dead_lettered_at` column never used
4. **82.5% of corpus invisible** — 28,590 of 34,631 `knowledge_entries` are `WORKER_FINDING`, excluded from default search with no deliberate access path

This FSD specifies eight business capabilities that resolve these problems while maintaining zero data destruction, backward compatibility, and session isolation.

### 1.2 Scope

**In Scope (per Jira scope items 1–7, mapped to TDD S-1…S-10):**

| # | Capability | Jira Scope | TDD Items | Key AC |
|---|------------|------------|-----------|--------|
| 1 | Error Classification Report | 1 | S-1, S-2 | AC-B.1 |
| 2 | Context Overflow Root-Cause Fix | 1 | S-1, S-2 | AC-B.2 |
| 3 | Dead-Letter Semantics (No Row Deletion) | 1, 2 | S-4, S-5, S-6 | AC-B.2, AC-B.3, AC-B.13 |
| 4 | Real Dedupe on `(entry_id, task_type, content_hash)` | 3 | S-3 | AC-B.4, AC-B.13 |
| 5 | Exponential Backoff + Dead-Letter + Per-Class Metrics | 4 | S-4, S-5 | AC-B.5 |
| 6 | Bounded Drain (TAG + CODE only) | 2 | S-6 | AC-B.3, AC-B.7, AC-B.9 |
| 7 | Corpus Visibility — `include_worker_findings` Flag | 5 | S-8 | AC-B.6, AC-B.10, AC-B.11 |
| 8 | Metrics CLI (`kb:backlog:metrics`) | 6 | S-9 | AC-B.7 |

**Out of Scope:**

- The 244 `VECTOR_EMBEDDING` tasks → owned by SA4E-467 (C-7)
- Enabling `WORKER_FINDING` by default globally → requires separate SM approval (R9 constraint 3)
- Search ranking / RRF → SA4E-461 (Wave 2)
- Reranker, CRAG, chunking → SA4E-469 / SA4E-470 / SA4E-460
- Changes to `extension/src/pi-workflow/**` (writer side) → 468 only changes read side (C-6)
- HTTP endpoint `GET /api/v1/enrichment/backlog-metrics` → DEFERRED by design (AC-B.12)
- "Claim + process" drain runner → NOT IMPLEMENTED (TDD §19, backlog item F-M2)

### 1.3 Definitions & Acronyms

| Term | Definition |
|------|------------|
| `WORKER_FINDING` | KB entry type written by extension's pi-workflow workers (`temp-kb`, `worker-findings`, `worker-verdicts` roots); hidden from default search by design (session-scoped) |
| `context_overflow` | OpenAI 400 error: prompt (+ reserved output tokens) exceeds model's context window (32,768 tokens observed) |
| Dead-letter | A FAILED task marked with `dead_lettered_at` (terminal); row retained for inspection, never deleted |
| `content_hash` | sha256 of canonically re-serialized task payload (recipe A); dedupe key component; empty string = outside partial index |
| Map-reduce | Chunking strategy used when a symbol's prompt exceeds the input budget |
| R7 batch | Batch that resolves duplicate-live rows, backfills `content_hash`, makes partial unique index effective |
| PLAN / APPLY | Safe-by-default CLI modes: PLAN = read-only report; APPLY = writes, requires 3 simultaneous conditions |
| UAT (`sa4e_db_uat`) | Dedicated database inside prod Postgres instance, seeded with full `pg_restore` of prod — true engine parity |
| D44 | User decision (2026-12-18): one SDLC dossier per wave with AC → doc → test → evidence traceability matrix |
| O-1 | SM-found governance incident: migration 009 applied to prod schema by startup-ensure boot path |
| R9 | SM/User decision (2026-12-16): approving WORKER_FINDING display-policy change with 4 binding constraints |
| Knob (`context_overflow`) | `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` env switch (default OFF ⇒ 0 LLM calls during drain) |

### 1.4 References

| Document | Location |
|----------|----------|
| BRD (this ticket) | `documents/SA4E-468/BRD.md` |
| TDD v1.4 | `documents/SA4E-468/TDD.md` (commit `5e5024a4`) |
| Wave BRD | `documents/SA4E-467/BRD.md` (commit `04e20d51`) |
| Epic BRD | `documents/SA4E-459/BRD.md` (commit `01ba0538`) |
| Implementation Plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` |
| QA TEST-REPORT | `documents/SA4E-467/TEST-REPORT.md` (commit `747c3222`) |
| Security Review | `documents/SA4E-467/SECURITY-REVIEW.md` + `SECURITY-ASSESSMENT.md` (commit `c15ef45f`) |

---

## 2. System Overview

### 2.1 System Context Diagram

```xml
<mxfile>
  <diagram name="System Context - SA4E-468">
    <mxGraphModel dx="1060" dy="640" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0"/>
        <mxCell id="1" parent="0"/>
        <!-- External Actors -->
        <mxCell id="2" value="Platform Operator" style="ellipse;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;" vertex="1" parent="1">
          <mxGeometry x="50" y="100" width="140" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="3" value="KB Consumer\n(Agent Platform)" style="ellipse;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;" vertex="1" parent="1">
          <mxGeometry x="50" y="250" width="140" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="4" value="SM / Release Owner" style="ellipse;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;" vertex="1" parent="1">
          <mxGeometry x="50" y="400" width="140" height="60" as="geometry"/>
        </mxCell>
        <!-- System Boundary -->
        <mxCell id="5" value="SDLC-Agents-4-Enterprise Backend" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#F5F5F5;strokeColor=#757575;strokeWidth=2;" vertex="1" parent="1">
          <mxGeometry x="250" y="50" width="700" height="500" as="geometry"/>
        </mxCell>
        <!-- Internal Components -->
        <mxCell id="6" value="Enrichment Engine\n(backend/src/engine/enrichment/)" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#BBDEFB;strokeColor=#1976D2;" vertex="1" parent="5">
          <mxGeometry x="300" y="100" width="200" height="100" as="geometry"/>
        </mxCell>
        <mxCell id="7" value="Task Queue Manager\n(pending_tasks table)" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#C8E6C9;strokeColor=#388E3C;" vertex="1" parent="5">
          <mxGeometry x="550" y="100" width="180" height="100" as="geometry"/>
        </mxCell>
        <mxCell id="8" value="Memory Module\n(mem_search / mem_ingest)" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#FFE0B2;strokeColor=#F57C00;" vertex="1" parent="5">
          <mxGeometry x="300" y="250" width="200" height="100" as="geometry"/>
        </mxCell>
        <mxCell id="9" value="CLI Runner\n(kb:backlog:*)" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#F8BBD0;strokeColor=#C2185B;" vertex="1" parent="5">
          <mxGeometry x="550" y="250" width="180" height="100" as="geometry"/>
        </mxCell>
        <mxCell id="10" value="Database Adapter\n(PostgreSQL + SQLite)" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#E1BEE7;strokeColor=#7B1FA2;" vertex="1" parent="5">
          <mxGeometry x="420" y="400" width="180" height="80" as="geometry"/>
        </mxCell>
        <!-- External Systems -->
        <mxCell id="11" value="OpenAI API\n(LLM Provider)" style="ellipse;whiteSpace=wrap;html=1;fillColor=#FFCDD2;strokeColor=#C62828;" vertex="1" parent="1">
          <mxGeometry x="980" y="100" width="140" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="12" value="PostgreSQL\n(sa4e_db / sa4e_db_uat)" style="cylinder3;whiteSpace=wrap;html=1;fillColor=#D1C4E9;strokeColor=#512DA8;" vertex="1" parent="1">
          <mxGeometry x="980" y="250" width="140" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="13" value="VS Code Extension\n(pi-workflow writer)" style="ellipse;whiteSpace=wrap;html=1;fillColor=#B2DFDB;strokeColor=#00695C;" vertex="1" parent="1">
          <mxGeometry x="980" y="400" width="140" height="60" as="geometry"/>
        </mxCell>
        <!-- Connections -->
        <mxCell id="14" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#2E7D32;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="2" target="9">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="15" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="3" target="8">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="16" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#E65100;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="4" target="9">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="17" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1976D2;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="6" target="11">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="18" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#388E3C;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="7" target="12">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="19" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#F57C00;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="8" target="12">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="20" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#C2185B;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="9" target="12">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="21" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#7B1FA2;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="10" target="12">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="22" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#00695C;strokeWidth=2;endArrow=block;startArrow=block;" edge="1" parent="1" source="13" target="8">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### 2.2 System Architecture

The SA4E-468 functionality spans the following architectural components:

**Core Components:**

| Component | Location | Responsibility |
|-----------|----------|----------------|
| Enrichment Engine | `backend/src/engine/enrichment/` | Token estimation, budget guard, map-reduce routing, overflow fix |
| Task Queue | `backend/src/services/task-queue.ts` + `pending_tasks` table | Task lifecycle: PENDING → RUNNING → FAILED/COMPLETED → dead-letter |
| Memory Module | `backend/src/services/memory/` | `mem_search` / `mem_ingest` MCP tools; search filters, visibility flag |
| CLI Runner | `backend/src/scripts/backlog-drain.ts`, `drain-backlog.mjs` | Bounded drain, re-queue, metrics, hash backfill (PLAN/APPLY modes) |
| Database Adapter | `backend/src/adapters/database-adapter.ts` | Dual-engine (PostgreSQL + SQLite) DDL, migrations, query execution |

**Data Stores:**

| Store | Engine | Purpose |
|-------|--------|---------|
| `pending_tasks` | PostgreSQL / SQLite | Task queue with `content_hash`, `error_class`, `next_attempt_at`, `dead_lettered_at` |
| `knowledge_entries` | PostgreSQL (pgvector) | KB entries with `entry_type` (WORKER_FINDING, WORKER_VERDICT, TEMP_KB, etc.) |
| `knowledge_vectors` | PostgreSQL (pgvector) | Vector embeddings for semantic search (owned by SA4E-467) |

**Key Architectural Decisions:**

1. **Dual-engine DDL** — All migrations idempotent on both PostgreSQL and SQLite (C-8)
2. **Queue ownership discipline** — 468 drains only `TAG_ENRICHMENT` + `CODE_ENRICHMENT`; `VECTOR_EMBEDDING` belongs to 467 (C-7, C-10)
3. **Safe-by-default CLI** — PLAN default, APPLY requires 3 simultaneous conditions (C-10)
4. **Fail-closed visibility** — `include_worker_findings` flag default `false`; prefixless request rejected before SQL (BR-468-04, BR-468-05)
5. **No row deletion** — Failed rows become dead-letters, never tombstones (BR-468-01)

---

## 3. Functional Requirements

### 3.1 Feature: Error Classification Report (FR-468-01)

**Source:** Jira Scope 1 / AC-B.1 / US-468-1 / BR-468-02

#### 3.1.1 Description

Produce a complete, ordered classification of all 15,372 FAILED `CODE_ENRICHMENT` tasks by their raw `error` text. Each error class carries a verdict (`retryable` / `terminal` / `recoverable_after_fix`) and an action. The classification report **must exist before any bulk operation** (classify-before-act principle).

#### 3.1.2 Use Case

**Use Case ID:** UC-468-01  
**Actor:** Platform Operator  
**Preconditions:** Access to `pending_tasks` table; 15,372 FAILED `CODE_ENRICHMENT` rows exist  
**Postconditions:** Classification report generated with 6 error groups covering 100% of rows

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Operator runs `kb:backlog:metrics` | | CLI reads `pending_tasks` where `status = 'FAILED' AND task_type = 'CODE_ENRICHMENT'` |
| 2 | | System | Groups rows by raw `error` text using ordered classification rules |
| 3 | | System | Assigns verdict + action to each group |
| 4 | | System | Outputs histogram: error_class, count, representative example |
| 5 | Operator reviews report | | Decides on bulk operation strategy |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Classification runs as part of drain PLAN | Drain runner invokes classifier internally before any re-queue |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | `error` column NULL on some rows | Classifier treats NULL as `unknown` group; logs warning |
| EF-2 | New error signature not in rules | Falls to catch-all `unclassified` group with `terminal` verdict |

#### 3.1.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-468-02 | Classify before you act — every failure mapped to class with verdict before bulk operation | TDD P-3, Jira AC-B.1 |
| BR-468-03 | Fix root cause, not symptom — overflow fixed in estimator + routing, not truncation | TDD P-2, E-1 |

#### 3.1.4 Data Specifications

**Input Data:**

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| `pending_tasks.error` | TEXT | Y | Non-empty (NULL → `unknown` group) | Raw error text from LLM provider |
| `pending_tasks.task_type` | TEXT | Y | = `CODE_ENRICHMENT` | Filter scope |
| `pending_tasks.status` | TEXT | Y | = `FAILED` | Filter scope |

**Output Data (Classification Report):**

| Field | Type | Description |
|-------|------|-------------|
| `error_class` | TEXT | Canonical error group name (e.g., `context_overflow`) |
| `verdict` | ENUM | `retryable` / `terminal` / `recoverable_after_fix` |
| `action` | TEXT | Recommended action (e.g., `requeue_with_map_reduce`, `dead_letter`) |
| `count` | INTEGER | Number of rows in this group |
| `representative_example` | TEXT | First 200 chars of raw error |
| `percentage` | DECIMAL | Percentage of total FAILED rows |

#### 3.1.5 UI Specifications

N/A — CLI-only feature, no UI.

#### 3.1.6 API Contract (Functional View)

> **Note:** This feature is exposed via CLI (`npm run kb:backlog:metrics`), not HTTP. Technical CLI specification in TDD §11.

**CLI Command:** `npm run kb:backlog:metrics`  
**Purpose:** Report pending/failed by task_type, corpus composition, searchable ratio, vector counts

**Input Parameters (Env/Flags):**

| Parameter | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| `--mode` | ENUM | N | Default `plan` (read-only) | `plan` \| `apply` — but metrics is read-only fixed mode |
| `KB_BACKLOG_ALLOW_PROD` | BOOL | N | Must be `1` for prod target | Prod target allow-list guard |

**Output Data (stdout):**

```
=== KB Backlog Metrics ===
Mode: PLAN (read-only)
Target: sa4e_db_uat
Timestamp: 2026-12-16T10:40:49Z

--- Pending by Task Type ---
TAG_ENRICHMENT:      5,222
CODE_ENRICHMENT:     3,911
VECTOR_EMBEDDING:      244  (owned by SA4E-467)

--- Failed by Task Type ---
CODE_ENRICHMENT:    15,372
  context_overflow:     14,886 (96.9%)
  symbol_not_found:        292
  network:                  91
  provider_5xx:             53
  timeout:                  49
  invalid_utf8:              1

--- Corpus Composition ---
Total entries:         34,631
WORKER_FINDING:       28,590 (82.5%)
WORKER_VERDICT:           143
TEMP_KB:             27,958
Searchable entries:    5,439 (15.7%)
Entries with vector:   2,591 (7.5%)
```

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| Prod target without allow-list | "Refusing prod target: set KB_BACKLOG_ALLOW_PROD=1 + KB_BACKLOG_BACKUP_VERIFIED=1 + KB_BACKLOG_ALLOW_WRITE=1" | `--target prod` without 3 conditions |
| DB connection failed | "Failed to connect to database: {error}" | Adapter connection error |

---

### 3.2 Feature: Context Overflow Root-Cause Fix (FR-468-02)

**Source:** Jira Scope 1 / AC-B.2 / US-468-1 / BR-468-03

#### 3.2.1 Description

Fix the root cause of the `context_overflow` error (96.9% of 15,372 failures) in the **token estimator + routing** within `backend/src/engine/enrichment/`. The fix comprises:

1. **Conservative estimator** — 3.0 chars/token + 15% safety margin + measured prompt overhead
2. **Corrected map-reduce routing** — oversized symbols routed to map-reduce, not sent whole
3. **Exactly one runtime re-budget** — on residual 400, halve body budget and retry once; second overflow = terminal

**Explicitly NOT modified:** `code-summary.ts` (legacy path, already caps at 4,000 chars — E-1/E-2).

#### 3.2.2 Use Case

**Use Case ID:** UC-468-02  
**Actor:** Enrichment Engine (internal)  
**Preconditions:** Symbol enrichment requested; model context window = 32,768 tokens  
**Postconditions:** Prompt never exceeds context window; oversized symbols use map-reduce

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | | Engine | Resolve active model + context window (32,768) |
| 2 | | Engine | Estimate prompt tokens: `ceil(chars / 3.0) * 1.15 + overhead` |
| 3 | | Engine | `BudgetGuard.check(estimatedTokens)` — if > input budget → route to map-reduce |
| 4 | | Engine | If map-reduce: chunk symbol, process chunks, aggregate |
| 5 | | Engine | If single-shot: send prompt, reserve output tokens |
| 6 | | Engine | On OpenAI 400 `context_overflow`: re-budget once (body budget ÷ 2), retry |
| 7 | | Engine | Second overflow → classify as `terminal` → dead-letter |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Symbol fits in single-shot budget | Skip map-reduce; direct LLM call |
| AF-2 | Exact tokenizer available | Inject tokenizer for precise estimation (future) |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Re-budget still overflows | Mark `terminal`, `error_class = context_overflow`, dead-letter |
| EF-2 | Map-reduce chunk still overflows | Mark `terminal`, dead-letter (should not happen with correct budgeting) |

#### 3.2.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-468-03 | Fix root cause in estimator + routing, not truncation | TDD P-2, E-1, §5.2 |
| BR-468-06 | Bounded everything — re-budget happens exactly once per task | TDD P-6, §5.4 |

#### 3.2.4 Data Specifications

**Input Data:**

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| Symbol source code | TEXT | Y | Non-empty | Raw symbol content to enrich |
| Active model | STRING | Y | Known model ID | e.g., `gpt-4o`, `gpt-4o-mini` |
| Context window | INTEGER | Y | = 32,768 | Model's max context tokens |
| Output reserve | INTEGER | Y | Default 4,096 | Tokens reserved for completion |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| Enrichment result | OBJECT | Structured enrichment (summary, tags, etc.) |
| `error_class` | TEXT | `context_overflow` if terminal |
| `routing_decision` | ENUM | `single_shot` \| `map_reduce` \| `re_budget` |

#### 3.2.5 UI Specifications

N/A — Internal engine logic.

#### 3.2.6 API Contract (Functional View)

> **Note:** Internal engine API. Technical spec in TDD §5.

**Internal Function:** `enrichSymbol(symbol: SymbolContext): Promise<EnrichmentResult>`

**Input Parameters:**

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `symbol.id` | STRING | Y | Symbol identifier |
| `symbol.content` | TEXT | Y | Source code content |
| `symbol.language` | STRING | Y | Programming language |
| `options.model` | STRING | N | Override active model |
| `options.forceSingleShot` | BOOL | N | Force single-shot (testing) |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| `summary` | STRING | Generated summary |
| `tags` | STRING[] | Extracted tags |
| `metadata.routing` | ENUM | `single_shot` \| `map_reduce` \| `re_budget` |
| `metadata.tokensUsed` | INTEGER | Actual tokens consumed |
| `error` | OBJECT | If failed: `{ class, message, retryable }` |

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| Context overflow after re-budget | "Symbol exceeds context window even after re-budget; marked terminal" | Second 400 `context_overflow` |
| Map-reduce aggregation failed | "Map-reduce aggregation failed: {error}" | Chunk processing or aggregation error |

---

### 3.3 Feature: Dead-Letter Semantics — No Row Deletion (FR-468-03)

**Source:** Jira Scope 1, 2 / AC-B.2, AC-B.3, AC-B.13 / US-468-1, US-468-5 / BR-468-01

#### 3.3.1 Description

Implement dead-letter semantics using the existing `dead_lettered_at` column (migration 003, never used). Failed tasks are **never deleted** — they remain in `pending_tasks` with:

- `status = 'FAILED'` (unchanged)
- `dead_lettered_at` = timestamp
- `error_class` = classified error group
- `error` = raw error text (preserved)
- `next_attempt_at` = NULL (cleared)
- `retry_count` = final count

Row count invariance: 110,590 → 110,590 (AC-B.13.5).

#### 3.3.2 Use Case

**Use Case ID:** UC-468-03  
**Actor:** Platform Operator / Drain Runner  
**Preconditions:** Task in `pending_tasks` with `status = 'FAILED'`, `retry_count >= max_retries` or classified `terminal`  
**Postconditions:** Task marked dead-lettered; row retained; metrics incremented

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Runner evaluates task | | Task meets dead-letter criteria (terminal class OR max retries exceeded) |
| 2 | | System | Calls `markDeadLettered(taskId, errorClass, reason, retryCount)` |
| 3 | | System | Updates row: `dead_lettered_at = now()`, `error_class = errorClass`, `next_attempt_at = NULL` |
| 4 | | System | Increments per-class dead-letter metric counter |
| 4 | | System | Returns success; row remains queryable |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | `dead_lettered_at` column missing | Fail-closed: throw error, no partial update (TDD §7.3) |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | DB constraint violation | Rollback; log error; task stays FAILED without dead-letter marker |

#### 3.3.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-468-01 | Never destroy evidence — no DELETE against pending_tasks; failures become dead-letters | TDD P-1, Jira AC-B.2 |
| BR-468-06 | Bounded everything — dead-letter only after max_retries or terminal class | TDD P-6 |

#### 3.3.4 Data Specifications

**Input Data (to `markDeadLettered`):**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `task_id` | UUID | Y | Task primary key |
| `error_class` | TEXT | Y | Classified error group |
| `reason` | TEXT | Y | Human-readable reason |
| `retry_count` | INTEGER | Y | Final retry count |

**Output Data (Row Update):**

| Column | Value | Description |
|--------|-------|-------------|
| `dead_lettered_at` | TIMESTAMPTZ | Marker timestamp |
| `error_class` | TEXT | Canonical error class |
| `next_attempt_at` | NULL | Cleared — no more retries |
| `status` | `FAILED` | Unchanged (no new status enum) |

#### 3.3.5 UI Specifications

N/A — Internal data operation.

#### 3.3.6 API Contract (Functional View)

> **Note:** Internal function. Technical spec in TDD §7.3.

**Internal Function:** `markDeadLettered(taskId, errorClass, reason, retryCount): Promise<void>`

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| Column missing | "Dead-letter column missing; migration 003 required" | `dead_lettered_at` not in schema (fail-closed) |
| Task not found | "Task {id} not found" | Invalid task_id |

---

### 3.4 Feature: Real Dedupe on `(entry_id, task_type, content_hash)` (FR-468-04)

**Source:** Jira Scope 3 / AC-B.4, AC-B.13 / US-468-3 / TDD §7.1, §7.4

#### 3.4.1 Description

Implement real (not just indexed) deduplication on the composite key `(entry_id, task_type, content_hash)`:

1. **`content_hash` column** — sha256 of canonically re-serialized task payload (recipe A); empty string = outside partial index
2. **Partial unique index** — `CREATE UNIQUE INDEX idx_pending_tasks_dedupe ON pending_tasks (entry_id, task_type, content_hash) WHERE content_hash <> ''`
3. **Create-path dedupe** — second `createTask` with same key returns first task's ID
4. **R7 batch** — resolves duplicate-live rows, backfills `content_hash`, makes index effective

**Verification:** Deliberate duplicate INSERT fails with real `23505` error code (proven on UAT via rolled-back probe).

#### 3.4.2 Use Case

**Use Case ID:** UC-468-04  
**Actor:** Task Creator (ingestion pipeline, drain runner)  
**Preconditions:** Migration 009 applied; `content_hash` column exists; partial index created  
**Postconditions:** No duplicate live tasks for same `(entry_id, task_type, content_hash)`

**Main Flow (Create Path):**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Creator calls `createTask(entryId, taskType, payload)` | | |
| 2 | | System | Computes `content_hash = sha256(canonicalJson(payload))` |
| 3 | | System | Queries `SELECT id FROM pending_tasks WHERE entry_id = ? AND task_type = ? AND content_hash = ?` |
| 4 | | System | If found → return existing task ID (idempotent) |
| 5 | | System | If not found → INSERT with `content_hash`; partial index enforces uniqueness |

**Main Flow (R7 Batch — Resolve Duplicate-Live):**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Operator runs `kb:backlog:hash:apply` | | |
| 2 | | System | Scans live rows (PENDING/RUNNING) without `content_hash` |
| 3 | | System | Computes hash for each; groups by `(entry_id, task_type, content_hash)` |
| 4 | | System | For each duplicate group: keep first (oldest `created_at`), dead-letter rest |
| 5 | | System | Backfills `content_hash` on kept rows |
| 6 | | System | Partial index now effective — future duplicates blocked |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Duplicate INSERT on live row | PostgreSQL returns `23505` (unique_violation); catch, return existing ID |
| EF-2 | R7 batch finds 0 duplicate-live groups | Log "scope residual 0"; proceed to backfill |

#### 3.4.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-468-01 | Never destroy evidence — duplicates dead-lettered, not deleted | TDD P-1 |
| BR-468-04 | Dedupe is real, not just indexed — R7 batch applied to real data | TDD §7.4, AC-B.13 |

#### 3.4.4 Data Specifications

**Input Data:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `entry_id` | UUID | Y | Knowledge entry reference |
| `task_type` | ENUM | Y | `TAG_ENRICHMENT` \| `CODE_ENRICHMENT` \| `VECTOR_EMBEDDING` |
| `payload` | JSONB | Y | Task-specific payload |

**Derived Data:**

| Field | Type | Description |
|-------|------|-------------|
| `content_hash` | CHAR(64) | sha256 hex of canonical JSON payload |
| `created_at` | TIMESTAMPTZ | Tie-breaker for duplicate resolution |

**Output Data (R7 Batch Report):**

| Metric | Value (UAT) |
|--------|-------------|
| Live rows hashed | 8,666 |
| Duplicate-live groups | 0 |
| Scope residual | 0 |
| Global residual (explained) | 712 |
| Row count invariance | 110,590 → 110,590 |

#### 3.4.5 UI Specifications

N/A — CLI and internal API.

#### 3.4.6 API Contract (Functional View)

**Internal Function:** `createTask(input: CreateTaskInput): Promise<Task>`

**Input Parameters:**

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `entry_id` | UUID | Y | Knowledge entry ID |
| `task_type` | ENUM | Y | Task type |
| `payload` | OBJECT | Y | Task payload |
| `options.idempotent` | BOOL | N | Default true — return existing on duplicate |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| `id` | UUID | Task ID (new or existing) |
| `content_hash` | STRING | Computed hash |
| `isDuplicate` | BOOL | True if returned existing task |

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| Hash computation failed | "Failed to compute content hash: {error}" | JSON serialization error |
| Index violation (race) | "Duplicate task detected; returning existing" | Concurrent INSERT same key |

---

### 3.5 Feature: Exponential Backoff + Dead-Letter + Per-Class Metrics (FR-468-05)

**Source:** Jira Scope 4 / AC-B.5 / US-468-1 / TDD §7.2, §7.3

#### 3.5.1 Description

Replace immediate retry (2s poll cycle) with **exponential backoff with jitter**:

- **Curve:** 5s → 10s → 20s → 40s → 80s → 160s → 320s → 640s → 900s (15 min cap)
- **Jitter:** ±25% (double-clamped to curve bounds)
- **Gate:** `next_attempt_at` timestamp — task not claimed before this time
- **Max retries:** Configurable per task type (default 5)
- **Dead-letter:** On `terminal` class OR `retry_count >= max_retries`
- **Metrics:** Per-error-class counters (incremented on each failure)

#### 3.5.2 Use Case

**Use Case ID:** UC-468-05  
**Actor:** Task Worker (background poller)  
**Preconditions:** Task in `pending_tasks` with `status = 'FAILED'`, `retry_count < max_retries`, `error_class = 'retryable'`  
**Postconditions:** Task re-queued with `next_attempt_at` set; metrics updated

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Worker polls for claimable tasks | | `WHERE status IN ('PENDING','FAILED') AND (next_attempt_at IS NULL OR next_attempt_at <= now())` |
| 2 | | System | Claims task (atomic UPDATE `status = 'RUNNING'`) |
| 3 | | System | Executes task (calls enrichment engine) |
| 4 | | System | On failure: classifies error → `error_class` |
| 5 | | System | If `verdict = retryable` AND `retry_count < max_retries`: computes backoff, sets `next_attempt_at`, increments `retry_count`, `status = 'FAILED'` |
| 6 | | System | If `verdict = terminal` OR `retry_count >= max_retries`: calls `markDeadLettered` |
| 7 | | System | Increments metric counter for `error_class` |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | `error_class = recoverable_after_fix` | Treated as `terminal` — dead-letter (requires code fix before retry) |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | `next_attempt_at` in future | Task skipped by claim query (gate respected) |
| EF-2 | Backoff calculation overflow | Clamped to 15 min max |

#### 3.5.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-468-05 | Fail closed on isolation — but here: fail closed on backoff gate | TDD P-5 (adapted) |
| BR-468-06 | Bounded everything — max retries, max delay 15 min | TDD P-6 |

#### 3.5.4 Data Specifications

**Input Data:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `retry_count` | INTEGER | Y | Current attempt number |
| `max_retries` | INTEGER | Y | Configured limit (default 5) |
| `error_class` | TEXT | Y | Classified error group |
| `verdict` | ENUM | Y | `retryable` \| `terminal` \| `recoverable_after_fix` |

**Output Data (Row Update):**

| Column | Value | Description |
|--------|-------|-------------|
| `next_attempt_at` | TIMESTAMPTZ | `now() + backoff_delay` (if retryable) |
| `retry_count` | INTEGER | Incremented |
| `error_class` | TEXT | Updated with classified value |
| `status` | `FAILED` | Or dead-lettered |

**Metrics Counters (Per-Class):**

| Metric Name | Type | Description |
|-------------|------|-------------|
| `kb_backlog_failed_total{class="context_overflow"}` | COUNTER | Total failures by class |
| `kb_backlog_dead_lettered_total{class="..."}` | COUNTER | Dead-lettered by class |
| `kb_backlog_requeued_total{class="..."}` | COUNTER | Re-queued by class |
| `kb_backlog_backoff_seconds{class="..."}` | HISTOGRAM | Backoff delay distribution |

#### 3.5.5 UI Specifications

N/A — Internal worker logic.

#### 3.5.6 API Contract (Functional View)

> **Note:** Internal worker loop. Technical spec in TDD §7.2.

**Internal Function:** `scheduleRetry(taskId, errorClass, verdict): Promise<void>`

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| Max retries exceeded | "Task {id} exceeded max retries; dead-lettered" | `retry_count >= max_retries` |
| Terminal error class | "Task {id} classified terminal; dead-lettered" | `verdict = terminal` |

---

### 3.6 Feature: Bounded Drain Runner (FR-468-06)

**Source:** Jira Scope 2, 7 / AC-B.3, AC-B.7, AC-B.9 / US-468-4, US-468-5 / TDD §8, §11, §16

#### 3.6.1 Description

A CLI-driven, bounded, replayable drain procedure that **manages the queue** (re-queues + dead-letters) while task execution stays with the existing `TaskWorker`. Key properties:

- **Scope:** Only `TAG_ENRICHMENT` (5,222) + `CODE_ENRICHMENT` (3,911) = 9,133 tasks
- **Excluded:** 244 `VECTOR_EMBEDDING` → SA4E-467 (C-7)
- **Modes:** `PLAN` (read-only report) → SM gate → `APPLY` (writes, 3 conditions)
- **Batching:** `--limit` / `--batch-size` bounds every operation
- **Target guard:** Default UAT (`sa4e_db_uat`); prod refused unless `KB_BACKLOG_ALLOW_PROD=1` + `KB_BACKLOG_BACKUP_VERIFIED=1` + `KB_BACKLOG_ALLOW_WRITE=1`
- **Knob:** `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` (default OFF ⇒ 0 LLM calls)
- **Restart requirement:** New build must be restarted before prod re-queue (D18)

#### 3.6.2 Use Case

**Use Case ID:** UC-468-06  
**Actor:** Platform Operator  
**Preconditions:** UAT database `sa4e_db_uat` provisioned with prod dump; migration 009 applied  
**Postconditions:** Drain report + before/after metric snapshots stored; pending reduced per threshold

**Main Flow (PLAN):**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Operator runs `npm run kb:backlog:drain:plan` | | |
| 2 | | System | Prints mode header: `MODE=PLAN TARGET=sa4e_db_uat` |
| 3 | | System | Reads pending tasks (TAG + CODE only) |
| 4 | | System | Classifies each by `error_class` (if FAILED) |
| 5 | | System | Computes proposed actions: re-queue (retryable), dead-letter (terminal) |
| 6 | | System | Outputs plan: counts by action, estimated batches, metric impact |
| 7 | Operator reviews plan → SM gate | | SM approves or requests changes |

**Main Flow (APPLY):**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Operator runs `npm run kb:backlog:drain:apply` (with 3 conditions) | | |
| 2 | | System | Validates 3 conditions + target allow-list; prints mode header |
| 3 | | System | Processes in bounded batches (`--batch-size 100`, `--limit 1000`) |
| 4 | | System | For each FAILED task: re-queue (clears `next_attempt_at`) or dead-letter |
| 5 | | System | For each PENDING task: no-op (already claimable by worker) |
| 6 | | System | Increments per-class metrics |
| 7 | | System | Outputs drain report + after snapshot |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Re-queue only (no dead-letter) | `kb:backlog:requeue:plan/apply` aliases |
| AF-2 | Hash backfill only | `kb:backlog:hash:plan/apply` aliases |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Prod target without 3 conditions | Exit code 2; "Refusing prod target: set KB_BACKLOG_ALLOW_PROD=1 + KB_BACKLOG_BACKUP_VERIFIED=1 + KB_BACKLOG_ALLOW_WRITE=1" |
| EF-2 | Knob OFF (default) | `context_overflow` tasks dead-lettered, NOT re-queued (0 LLM calls) |
| EF-3 | Batch limit reached | Stop; report partial progress; resume on next run |

#### 3.6.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-468-06 | Bounded everything — `--limit` / `--batch-size` on every bulk op | TDD P-6, §8 |
| BR-468-08 | Safe-by-default CLI — PLAN default, APPLY requires 3 conditions | C-10, INCIDENT #2 |
| BR-468-09 | UAT-first — every mutating op proven on UAT before prod | C-3 |
| BR-468-10 | Queue ownership — 468 drains only TAG + CODE | C-7, E-3 |

#### 3.6.4 Data Specifications

**Input Parameters (CLI):**

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `--mode` | ENUM | N | `plan` | `plan` \| `apply` |
| `--target` | ENUM | N | `uat` | `uat` \| `prod` (prod requires 3 conditions) |
| `--batch-size` | INTEGER | N | `100` | Tasks per batch |
| `--limit` | INTEGER | N | `1000` | Max tasks per run |
| `--task-types` | CSV | N | `TAG_ENRICHMENT,CODE_ENRICHMENT` | Filter task types |

**Env Vars (APPLY Mode Guards):**

| Env Var | Required for APPLY | Description |
|---------|-------------------|-------------|
| `KB_BACKLOG_ALLOW_PROD` | Y (if target=prod) | Explicit prod allowance |
| `KB_BACKLOG_BACKUP_VERIFIED` | Y (if target=prod) | Backup taken + verified |
| `KB_BACKLOG_ALLOW_WRITE` | Y (always for APPLY) | Write mode confirmation |
| `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` | N | Default `0` — if `1`, re-queue overflow tasks |

**Output Data (Drain Report):**

| Field | Type | Description |
|-------|------|-------------|
| `mode` | ENUM | `PLAN` \| `APPLY` |
| `target` | STRING | Database target |
| `timestamp` | TIMESTAMPTZ | Run timestamp |
| `processed` | INTEGER | Tasks processed |
| `requeued` | INTEGER | Tasks re-queued |
| `dead_lettered` | INTEGER | Tasks dead-lettered |
| `by_class` | OBJECT | Counts per error_class |
| `before_snapshot` | OBJECT | Metrics before |
| `after_snapshot` | OBJECT | Metrics after |

#### 3.6.5 UI Specifications

N/A — CLI only.

#### 3.6.6 API Contract (Functional View)

**CLI Commands:**

| Alias | Purpose |
|-------|---------|
| `kb:backlog:drain:plan` | Read-only drain plan |
| `kb:backlog:drain:apply` | Execute drain (3 conditions) |
| `kb:backlog:requeue:plan` | Re-queue only plan |
| `kb:backlog:requeue:apply` | Re-queue only execute |
| `kb:backlog:hash:plan` | Hash backfill plan (R7) |
| `kb:backlog:hash:apply` | Hash backfill execute (R7) |
| `kb:backlog:metrics` | Metrics snapshot (read-only fixed) |

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| Missing APPLY conditions | "APPLY mode requires: KB_BACKLOG_ALLOW_PROD=1 KB_BACKLOG_BACKUP_VERIFIED=1 KB_BACKLOG_ALLOW_WRITE=1" | APPLY without 3 conditions |
| Invalid target | "Target 'prod' requires KB_BACKLOG_ALLOW_PROD=1" | `--target prod` without flag |
| Knob OFF + overflow task | "context_overflow task dead-lettered (knob OFF); set KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1 to re-queue" | Overflow task with knob=0 |

---

### 3.7 Feature: Corpus Visibility — `include_worker_findings` Flag (FR-468-07)

**Source:** Jira Scope 5 / AC-B.6, AC-B.10, AC-B.11 / US-468-2 / TDD §9 / R9 Decision

#### 3.7.1 Description

Add an explicit, default-off, **fail-closed** opt-in flag `include_worker_findings` to `mem_search` tool. When enabled with a mandatory session-shaped `source_prefix`, the 82.5% `WORKER_FINDING` corpus becomes deliberately reachable **without relaxing session isolation** and **without changing behavior for existing clients**.

**Constraints (R9):**
1. Default behaviour unchanged until impact measured — explicit flag only
2. Session isolation NOT relaxed — opened WORKER_FINDING stays session-scoped
3. Impact (recall/noise/latency) must be measured before proposing default-on
4. Backward compatible — old clients without flag get unchanged behaviour

#### 3.7.2 Use Case

**Use Case ID:** UC-468-07  
**Actor:** KB Consumer (Agent Platform)  
**Preconditions:** `mem_search` tool called with `include_worker_findings: true` + valid `source_prefix`  
**Postconditions:** Search results include `WORKER_FINDING` entries from caller's session only

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Caller invokes `mem_search({ query, include_worker_findings: true, source_prefix: "session-abc-" })` | | |
| 2 | | System | `parseSearchFilters` validates: flag=true → `source_prefix` mandatory |
| 3 | | System | Fail-closed: if `source_prefix` missing → reject **before any SQL** |
| 4 | | System | `buildFilterSql` lifts `WORKER_FINDING` exclusion ONLY for this call |
| 5 | | System | Adds `source LIKE 'session-abc-%'` ANDed with type clause (prefix escaped) |
| 6 | | System | `WORKER_TASK` type always excluded |
| 7 | | System | Executes query; returns mixed results (searchable + WORKER_FINDING from session) |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | `include_worker_findings: false` (default) | Original behaviour — WORKER_FINDING excluded |
| AF-2 | `include_worker_findings: true` but no `source_prefix` | Rejected with error: "source_prefix required when include_worker_findings=true" |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | `source_prefix` malformed (no session shape) | Rejected: "source_prefix must be session-shaped (e.g., 'session-{id}-')" |
| EF-2 | SQL injection attempt in prefix | Prefix escaped in `search-filter-sql.ts:113-129`; safe |

#### 3.7.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-468-04 | Backward compatible by default — flag defaults to false | TDD P-4, R9 constraint 1+4 |
| BR-468-05 | Fail closed on isolation — prefixless request rejected before SQL | TDD P-5, R9 constraint 2 |
| BR-468-07 | Measure, then set threshold — impact measurement before default-on | TDD P-7, R9 constraint 3 |

#### 3.7.4 Data Specifications

**Input Parameters (mem_search):**

| Parameter | Type | Required | Default | Validation |
|-----------|------|----------|---------|------------|
| `query` | STRING | Y | — | Non-empty |
| `include_worker_findings` | BOOL | N | `false` | If true, `source_prefix` required |
| `source_prefix` | STRING | Conditional | — | Must match `^session-[a-zA-Z0-9]+-$` |
| `type` | ENUM[] | N | All except WORKER_TASK | Filter by entry_type |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| `results` | OBJECT[] | Search results (mixed types if flag on) |
| `results[].entry_type` | ENUM | `WORKER_FINDING` \| `WORKER_VERDICT` \| `TEMP_KB` \| ... |
| `results[].source` | STRING | Session-prefixed source |
| `total` | INTEGER | Total match count |
| `searchable_ratio` | DECIMAL | Only in audit mode |

#### 3.7.5 UI Specifications

N/A — MCP tool parameter.

#### 3.7.6 API Contract (Functional View)

**MCP Tool:** `mem_search`

**Input Schema (Tool Definition):**

```json
{
  "name": "mem_search",
  "description": "Search knowledge base with optional WORKER_FINDING inclusion",
  "inputSchema": {
    "type": "object",
    "properties": {
      "query": { "type": "string", "description": "Search query" },
      "include_worker_findings": { "type": "boolean", "default": false, "description": "Include WORKER_FINDING entries (requires source_prefix)" },
      "source_prefix": { "type": "string", "pattern": "^session-[a-zA-Z0-9]+-$", "description": "Session-shaped prefix (mandatory when include_worker_findings=true)" },
      "type": { "type": "array", "items": { "type": "string", "enum": ["TEMP_KB", "WORKER_FINDING", "WORKER_VERDICT", "WORKER_TASK"] }, "description": "Filter by entry type" },
      "limit": { "type": "integer", "default": 10 }
    },
    "required": ["query"]
  }
}
```

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| Flag on, prefix missing | "source_prefix is required when include_worker_findings=true" | `include_worker_findings=true` without `source_prefix` |
| Invalid prefix format | "source_prefix must be session-shaped (e.g., 'session-abc-')" | Prefix doesn't match regex |
| Session leak attempt | "Access denied: cross-session query rejected" | Prefix doesn't match caller's session (validated at dispatch) |

---

### 3.8 Feature: Metrics CLI — `kb:backlog:metrics` (FR-468-08)

**Source:** Jira Scope 6 / AC-B.7 / US-468-4 / TDD §11

#### 3.8.1 Description

CLI command reporting real-time backlog state on the actual database:

- Pending/failed by task_type
- Corpus composition by entry_type
- Searchable ratio (non-WORKER_FINDING / total)
- Vector counts (entries with embeddings)

**Fixed read-only mode** — no APPLY variant. HTTP endpoint `GET /api/v1/enrichment/backlog-metrics` **DEFERRED by design** (no caller; security condition C5 for future wave).

#### 3.8.2 Use Case

**Use Case ID:** UC-468-08  
**Actor:** Platform Operator  
**Preconditions:** Database accessible (UAT or prod with allow-list)  
**Postconditions:** Metrics snapshot printed to stdout

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Operator runs `npm run kb:backlog:metrics` | | |
| 2 | | System | Prints mode header: `MODE=PLAN (read-only fixed) TARGET=sa4e_db_uat` |
| 3 | | System | Queries `pending_tasks` grouped by `task_type`, `status` |
| 4 | | System | Queries `knowledge_entries` grouped by `entry_type` |
| 5 | | System | Computes searchable ratio + vector count |
| 6 | | System | Outputs formatted report |

#### 3.8.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-468-08 | Safe-by-default — metrics is read-only fixed mode | C-10 |

#### 3.8.4 Data Specifications

**Output Data:** (See FR-468-01 §3.1.6 for full example)

#### 3.8.5 UI Specifications

N/A — CLI only.

#### 3.8.6 API Contract (Functional View)

**CLI Command:** `npm run kb:backlog:metrics` (read-only fixed)

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| Prod without allow-list | "Refusing prod target: set KB_BACKLOG_ALLOW_PROD=1 + KB_BACKLOG_BACKUP_VERIFIED=1 + KB_BACKLOG_ALLOW_WRITE=1" | Implicit prod target without flags |

---

## 4. Data Model

> **Note:** Logical data model only. Physical DDL, indexes, migration plans in TDD §4.

### 4.1 Entity Relationship Diagram

```xml
<mxfile>
  <diagram name="ER Diagram - SA4E-468">
    <mxGraphModel dx="1200" dy="700" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0"/>
        <mxCell id="1" parent="0"/>
        <!-- pending_tasks -->
        <mxCell id="2" value="pending_tasks" style="swimlane;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;" vertex="1" parent="1">
          <mxGeometry x="50" y="50" width="350" height="400" as="geometry"/>
        </mxCell>
        <mxCell id="3" value="id (PK, UUID)" style="text;html=1;strokeColor=#1565C0;" vertex="1" parent="2">
          <mxGeometry x="10" y="30" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="4" value="entry_id (FK → knowledge_entries.id)" style="text;html=1;strokeColor=#1565C0;" vertex="1" parent="2">
          <mxGeometry x="10" y="55" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="5" value="task_type (ENUM: TAG_ENRICHMENT, CODE_ENRICHMENT, VECTOR_EMBEDDING)" style="text;html=1;strokeColor=#1565C0;" vertex="1" parent="2">
          <mxGeometry x="10" y="80" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="6" value="payload (JSONB)" style="text;html=1;strokeColor=#1565C0;" vertex="1" parent="2">
          <mxGeometry x="10" y="105" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="7" value="content_hash (CHAR(64), partial index key)" style="text;html=1;strokeColor=#1565C0;fillColor=#FFF9C4;" vertex="1" parent="2">
          <mxGeometry x="10" y="130" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="8" value="status (ENUM: PENDING, RUNNING, FAILED, COMPLETED)" style="text;html=1;strokeColor=#1565C0;" vertex="1" parent="2">
          <mxGeometry x="10" y="155" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="9" value="retry_count (INTEGER, default 0)" style="text;html=1;strokeColor=#1565C0;" vertex="1" parent="2">
          <mxGeometry x="10" y="180" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="10" value="max_retries (INTEGER, default 5)" style="text;html=1;strokeColor=#1565C0;" vertex="1" parent="2">
          <mxGeometry x="10" y="205" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="11" value="error (TEXT, raw provider error)" style="text;html=1;strokeColor=#1565C0;" vertex="1" parent="2">
          <mxGeometry x="10" y="230" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="12" value="error_class (TEXT, classified group)" style="text;html=1;strokeColor=#1565C0;fillColor=#FFF9C4;" vertex="1" parent="2">
          <mxGeometry x="10" y="255" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="13" value="next_attempt_at (TIMESTAMPTZ, backoff gate)" style="text;html=1;strokeColor=#1565C0;fillColor=#FFF9C4;" vertex="1" parent="2">
          <mxGeometry x="10" y="280" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="14" value="dead_lettered_at (TIMESTAMPTZ, marker)" style="text;html=1;strokeColor=#1565C0;fillColor=#FFF9C4;" vertex="1" parent="2">
          <mxGeometry x="10" y="305" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="15" value="created_at / updated_at" style="text;html=1;strokeColor=#1565C0;" vertex="1" parent="2">
          <mxGeometry x="10" y="330" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="16" value="INDEX idx_pending_tasks_dedupe (entry_id, task_type, content_hash) WHERE content_hash <> ''" style="text;html=1;strokeColor=#1565C0;fillColor=#C8E6C9;" vertex="1" parent="2">
          <mxGeometry x="10" y="355" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="17" value="INDEX idx_pending_tasks_next_attempt (next_attempt_at) WHERE status IN ('PENDING','FAILED')" style="text;html=1;strokeColor=#1565C0;fillColor=#C8E6C9;" vertex="1" parent="2">
          <mxGeometry x="10" y="380" width="330" height="25" as="geometry"/>
        </mxCell>
        <!-- knowledge_entries -->
        <mxCell id="18" value="knowledge_entries" style="swimlane;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;" vertex="1" parent="1">
          <mxGeometry x="450" y="50" width="350" height="350" as="geometry"/>
        </mxCell>
        <mxCell id="19" value="id (PK, UUID)" style="text;html=1;strokeColor=#2E7D32;" vertex="1" parent="18">
          <mxGeometry x="10" y="30" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="20" value="project_id (TEXT)" style="text;html=1;strokeColor=#2E7D32;" vertex="1" parent="18">
          <mxGeometry x="10" y="55" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="21" value="source (TEXT, session-prefixed)" style="text;html=1;strokeColor=#2E7D32;" vertex="1" parent="18">
          <mxGeometry x="10" y="80" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="22" value="entry_type (ENUM: TEMP_KB, WORKER_FINDING, WORKER_VERDICT, WORKER_TASK)" style="text;html=1;strokeColor=#2E7D32;" vertex="1" parent="18">
          <mxGeometry x="10" y="105" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="23" value="content (TEXT)" style="text;html=1;strokeColor=#2E7D32;" vertex="1" parent="18">
          <mxGeometry x="10" y="130" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="24" value="metadata (JSONB)" style="text;html=1;strokeColor=#2E7D32;" vertex="1" parent="18">
          <mxGeometry x="10" y="155" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="25" value="vector (VECTOR, legacy column)" style="text;html=1;strokeColor=#2E7D32;" vertex="1" parent="18">
          <mxGeometry x="10" y="180" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="26" value="created_at / updated_at" style="text;html=1;strokeColor=#2E7D32;" vertex="1" parent="18">
          <mxGeometry x="10" y="205" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="27" value="INDEX idx_knowledge_entries_source_type (source, entry_type)" style="text;html=1;strokeColor=#2E7D32;fillColor=#C8E6C9;" vertex="1" parent="18">
          <mxGeometry x="10" y="230" width="330" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="28" value="INDEX idx_knowledge_entries_project_type (project_id, entry_type)" style="text;html=1;strokeColor=#2E7D32;fillColor=#C8E6C9;" vertex="1" parent="18">
          <mxGeometry x="10" y="255" width="330" height="25" as="geometry"/>
        </mxCell>
        <!-- knowledge_vectors -->
        <mxCell id="29" value="knowledge_vectors (SA4E-467)" style="swimlane;html=1;fillColor=#FFF3E0;strokeColor=#E65100;" vertex="1" parent="1">
          <mxGeometry x="850" y="50" width="300" height="200" as="geometry"/>
        </mxCell>
        <mxCell id="30" value="entry_id (FK → knowledge_entries.id)" style="text;html=1;strokeColor=#E65100;" vertex="1" parent="29">
          <mxGeometry x="10" y="30" width="280" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="31" value="embedding (VECTOR, pgvector)" style="text;html=1;strokeColor=#E65100;" vertex="1" parent="29">
          <mxGeometry x="10" y="55" width="280" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="32" value="model (TEXT)" style="text;html=1;strokeColor=#E65100;" vertex="1" parent="29">
          <mxGeometry x="10" y="80" width="280" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="33" value="dimensions (INTEGER)" style="text;html=1;strokeColor=#E65100;" vertex="1" parent="29">
          <mxGeometry x="10" y="105" width="280" height="25" as="geometry"/>
        </mxCell>
        <mxCell id="34" value="HNSW INDEX (SA4E-467 scope)" style="text;html=1;strokeColor=#E65100;fillColor=#FFE0B2;" vertex="1" parent="29">
          <mxGeometry x="10" y="130" width="280" height="25" as="geometry"/>
        </mxCell>
        <!-- Relationships -->
        <mxCell id="35" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;startArrow=none;" edge="1" parent="1" source="2" target="18">
          <mxGeometry relative="1" as="geometry">
            <mxPoint x="400" y="250" as="sourcePoint"/>
            <mxPoint x="450" y="250" as="targetPoint"/>
          </mxGeometry>
        </mxCell>
        <mxCell id="36" value="entry_id (FK)" style="text;html=1;strokeColor=#1565C0;fontSize=11;" vertex="1" parent="35">
          <mxGeometry x="0" y="-10" width="80" height="20" as="geometry" relative="1"/>
        </mxCell>
        <mxCell id="37" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#E65100;strokeWidth=2;endArrow=block;startArrow=none;" edge="1" parent="1" source="29" target="18">
          <mxGeometry relative="1" as="geometry">
            <mxPoint x="850" y="150" as="sourcePoint"/>
            <mxPoint x="800" y="150" as="targetPoint"/>
          </mxGeometry>
        </mxCell>
        <mxCell id="38" value="entry_id (FK)" style="text;html=1;strokeColor=#E65100;fontSize=11;" vertex="1" parent="37">
          <mxGeometry x="0" y="-10" width="80" height="20" as="geometry" relative="1"/>
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### 4.2 Logical Entities

#### Entity: `pending_tasks`

| Attribute | Logical Type | Required | Business Rule | Description |
|-----------|--------------|----------|---------------|-------------|
| `id` | UUID | Y | PK | Primary key |
| `entry_id` | UUID | Y | FK → `knowledge_entries.id` | Knowledge entry reference |
| `task_type` | ENUM | Y | `TAG_ENRICHMENT` \| `CODE_ENRICHMENT` \| `VECTOR_EMBEDDING` | Type of enrichment task |
| `payload` | JSONB | Y | — | Task-specific input payload |
| `content_hash` | CHAR(64) | N | Empty = outside partial index (BR-468-04) | sha256 of canonical payload |
| `status` | ENUM | Y | `PENDING` \| `RUNNING` \| `FAILED` \| `COMPLETED` | Task lifecycle state |
| `retry_count` | INTEGER | Y | Default 0; bounded by `max_retries` (BR-468-06) | Current attempt number |
| `max_retries` | INTEGER | Y | Default 5 | Configured retry limit |
| `error` | TEXT | N | Raw provider error (never NULL on FAILED per A-5) | Diagnostic error text |
| `error_class` | TEXT | N | Populated by classifier (BR-468-02) | Canonical error group |
| `next_attempt_at` | TIMESTAMPTZ | N | Backoff gate (BR-468-05) | Earliest next claim time |
| `dead_lettered_at` | TIMESTAMPTZ | N | Marker for terminal failures (BR-468-01) | Dead-letter timestamp |
| `created_at` | TIMESTAMPTZ | Y | — | Creation timestamp |
| `updated_at` | TIMESTAMPTZ | Y | — | Last update timestamp |

**Relationships:**

| From Entity | To Entity | Cardinality | Description |
|-------------|-----------|-------------|-------------|
| `pending_tasks` | `knowledge_entries` | N:1 | Many tasks per knowledge entry |

**Indexes:**

| Index | Columns | Type | Purpose |
|-------|---------|------|---------|
| `idx_pending_tasks_dedupe` | `(entry_id, task_type, content_hash)` | Partial Unique (WHERE `content_hash <> ''`) | Real dedupe enforcement (AC-B.13) |
| `idx_pending_tasks_next_attempt` | `(next_attempt_at)` | Partial (WHERE `status IN ('PENDING','FAILED')`) | Backoff gate query optimization |
| `idx_pending_tasks_entry_type_status` | `(entry_id, task_type, status)` | Regular | Task lookup by entry |

#### Entity: `knowledge_entries`

| Attribute | Logical Type | Required | Business Rule | Description |
|-----------|--------------|----------|---------------|-------------|
| `id` | UUID | Y | PK | Primary key |
| `project_id` | TEXT | N | — | Project identifier |
| `source` | TEXT | Y | Session-prefixed (e.g., `session-abc-...`) | Origin session + path |
| `entry_type` | ENUM | Y | `TEMP_KB` \| `WORKER_FINDING` \| `WORKER_VERDICT` \| `WORKER_TASK` | Entry classification |
| `content` | TEXT | Y | — | Entry content |
| `metadata` | JSONB | N | — | Extracted metadata |
| `vector` | VECTOR | N | Legacy column (SA4E-467 owns new `knowledge_vectors`) | Legacy embedding |
| `created_at` | TIMESTAMPTZ | Y | — | Creation timestamp |
| `updated_at` | TIMESTAMPTZ | Y | — | Last update timestamp |

**Relationships:**

| From Entity | To Entity | Cardinality | Description |
|-------------|-----------|-------------|-------------|
| `knowledge_entries` | `pending_tasks` | 1:N | One entry, many enrichment tasks |
| `knowledge_entries` | `knowledge_vectors` | 1:1 | One vector per entry (SA4E-467) |

**Indexes:**

| Index | Columns | Type | Purpose |
|-------|---------|------|---------|
| `idx_knowledge_entries_source_type` | `(source, entry_type)` | Regular | Session-scoped search + type filter |
| `idx_knowledge_entries_project_type` | `(project_id, entry_type)` | Regular | Project-scoped search + type filter |

#### Entity: `knowledge_vectors` (SA4E-467 Owned)

| Attribute | Logical Type | Required | Description |
|-----------|--------------|----------|-------------|
| `entry_id` | UUID | Y | FK → `knowledge_entries.id` (PK) |
| `embedding` | VECTOR | Y | pgvector embedding |
| `model` | TEXT | Y | Embedding model name |
| `dimensions` | INTEGER | Y | Vector dimensions |
| `created_at` | TIMESTAMPTZ | Y | Creation timestamp |

---

## 5. Integration Specifications

> **Note:** Business view only. Technical details (timeout, retry, circuit breaker) in TDD §6.

### 5.1 External System: OpenAI API (LLM Provider)

| Attribute | Value |
|-----------|-------|
| Purpose | Generate code enrichments (summaries, tags) for `CODE_ENRICHMENT` tasks |
| Direction | Outbound |
| Data Format | JSON (request/response) |
| Frequency | On-demand (per task execution) |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|---------------|-----------|---------------|
| Symbol content + prompt | Enrichment result (summary, tags) | Send/Receive | Map-reduce for oversized symbols (BR-468-03) |
| Token estimate | `context_overflow` 400 error | Receive | Classify as `context_overflow`; re-budget once (BR-468-06) |

**Error Handling:**

| Scenario | Handling |
|----------|----------|
| `400 context_overflow` | Re-budget once (halve body budget); second overflow → terminal → dead-letter |
| `429 rate_limit` | Classify `network` (retryable); exponential backoff |
| `5xx provider` | Classify `provider_5xx` (retryable); exponential backoff |
| Timeout | Classify `timeout` (retryable); exponential backoff |

### 5.2 External System: PostgreSQL Database (`sa4e_db` / `sa4e_db_uat`)

| Attribute | Value |
|-----------|-------|
| Purpose | Primary data store for `pending_tasks`, `knowledge_entries`, `knowledge_vectors` |
| Direction | Bidirectional |
| Data Format | SQL (async via DatabaseAdapter) |
| Frequency | Continuous (worker poll, CLI, MCP tools) |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|---------------|-----------|---------------|
| Task CRUD operations | Row data | Send/Receive | Dual-engine DDL (PostgreSQL + SQLite) — C-8 |
| Migration scripts | Schema changes | Send | Idempotent, additive only (migration 009) |
| Metrics queries | Aggregated counts | Receive | Read-only for `kb:backlog:metrics` |

**Error Handling:**

| Scenario | Handling |
|----------|----------|
| Unique violation (23505) | Dedupe path: return existing task ID (AC-B.13.3) |
| Connection failure | Retry with backoff; circuit breaker in adapter |
| Migration conflict | Startup-ensure applies idempotently; O-1 governance tracked |

### 5.3 External System: VS Code Extension (pi-workflow Writer)

| Attribute | Value |
|-----------|-------|
| Purpose | Writes `WORKER_FINDING` entries to `knowledge_entries` (source: `temp-kb`, `worker-findings`, `worker-verdicts`) |
| Direction | Inbound (writer) / Outbound (reader via `mem_search`) |
| Data Format | MCP `mem_ingest` / `mem_search` |
| Frequency | Continuous (background workers) |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|---------------|-----------|---------------|
| `mem_ingest` calls | Entry data | Receive | Writer side unchanged by 468 (C-6) |
| `mem_search` with flag | Mixed results | Send | `include_worker_findings` opt-in (FR-468-07) |

**Error Handling:**

| Scenario | Handling |
|----------|----------|
| Session leak attempt | Rejected at dispatch (IM-3 test) |
| Invalid prefix | Fail-closed before SQL |

---

## 6. Processing Logic

### 6.1 Process: Enrichment Task Execution (Worker Loop)

**Trigger:** Background poller every 2 seconds (legacy) → now gated by `next_attempt_at`  
**Schedule:** Continuous  
**Input:** Claimable tasks from `pending_tasks`  
**Output:** Enrichment results written to `knowledge_entries` / `knowledge_vectors`; task status updated

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Claim task: `UPDATE pending_tasks SET status='RUNNING' WHERE id=? AND status IN ('PENDING','FAILED') AND (next_attempt_at IS NULL OR next_attempt_at <= now())` | If 0 rows → no claimable task; sleep |
| 2 | Deserialize `payload`; route to enrichment engine | Payload parse error → mark terminal, dead-letter |
| 3 | Call `enrichSymbol()` or `enrichTags()` | See FR-468-02 / FR-468-05 error flows |
| 4 | On success: write result; `UPDATE status='COMPLETED'` | Write failure → retryable, schedule backoff |
| 5 | On failure: classify `error` → `error_class` + `verdict` | Classification failure → `unclassified` terminal |
| 6 | If `verdict=retryable` AND `retry_count < max_retries`: compute backoff, set `next_attempt_at`, `retry_count++`, `status='FAILED'` | Backoff calc error → clamp to 15 min |
| 7 | Else: `markDeadLettered(taskId, errorClass, reason, retryCount)` | Dead-letter failure → log, keep FAILED |

**Activity Diagram:**

```xml
<mxfile>
  <diagram name="Worker Loop Activity - SA4E-468">
    <mxGraphModel dx="900" dy="700" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0"/>
        <mxCell id="1" parent="0"/>
        <mxCell id="2" value="Start Poll Cycle" style="ellipse;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;" vertex="1" parent="1">
          <mxGeometry x="350" y="30" width="150" height="50" as="geometry"/>
        </mxCell>
        <mxCell id="3" value="Claim Task\n(atomic UPDATE)" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#BBDEFB;strokeColor=#1976D2;" vertex="1" parent="1">
          <mxGeometry x="350" y="110" width="150" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="4" value="Task Claimed?" style="rhombus;whiteSpace=wrap;html=1;fillColor=#FFF9C4;strokeColor=#F57C00;" vertex="1" parent="1">
          <mxGeometry x="350" y="200" width="150" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="5" value="Sleep 2s\n→ Next Cycle" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;" vertex="1" parent="1">
          <mxGeometry x="150" y="200" width="150" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="6" value="Deserialize Payload\nRoute to Engine" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#BBDEFB;strokeColor=#1976D2;" vertex="1" parent="1">
          <mxGeometry x="350" y="290" width="150" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="7" value="Execute Enrichment\n(enrichSymbol/enrichTags)" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#BBDEFB;strokeColor=#1976D2;" vertex="1" parent="1">
          <mxGeometry x="350" y="380" width="180" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="8" value="Success?" style="rhombus;whiteSpace=wrap;html=1;fillColor=#FFF9C4;strokeColor=#F57C00;" vertex="1" parent="1">
          <mxGeometry x="350" y="470" width="120" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="9" value="Write Result\nstatus=COMPLETED" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#C8E6C9;strokeColor=#388E3C;" vertex="1" parent="1">
          <mxGeometry x="550" y="470" width="180" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="10" value="Classify Error\n→ error_class + verdict" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#FFE0B2;strokeColor=#F57C00;" vertex="1" parent="1">
          <mxGeometry x="150" y="470" width="180" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="11" value="verdict=retryable\nAND retry<max?" style="rhombus;whiteSpace=wrap;html=1;fillColor=#FFF9C4;strokeColor=#F57C00;" vertex="1" parent="1">
          <mxGeometry x="150" y="560" width="180" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="12" value="Compute Backoff\nSet next_attempt_at\nretry_count++\nstatus=FAILED" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#FFE0B2;strokeColor=#F57C00;" vertex="1" parent="1">
          <mxGeometry x="150" y="650" width="180" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="13" value="markDeadLettered\n(status=FAILED, dead_lettered_at=now)" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#FFCDD2;strokeColor=#C62828;" vertex="1" parent="1">
          <mxGeometry x="350" y="650" width="180" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="14" value="End Cycle" style="ellipse;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;" vertex="1" parent="1">
          <mxGeometry x="350" y="740" width="150" height="50" as="geometry"/>
        </mxCell>
        <!-- Edges -->
        <mxCell id="15" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#1565C0;endArrow=block;" edge="1" parent="1" source="2" target="3">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="16" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#1565C0;endArrow=block;" edge="1" parent="1" source="3" target="4">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="17" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#2E7D32;endArrow=block;" edge="1" parent="1" source="4" target="5">
          <mxGeometry relative="1" as="geometry">
            <mxPoint as="sourcePoint" x="350" y="230"/>
            <mxPoint as="targetPoint" x="225" y="230"/>
          </mxGeometry>
        </mxCell>
        <mxCell id="18" value="No" style="text;html=1;strokeColor=#2E7D32;fontSize=11;" vertex="1" parent="17">
          <mxGeometry x="0" y="-10" width="30" height="20" as="geometry" relative="1"/>
        </mxCell>
        <mxCell id="19" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#1565C0;endArrow=block;" edge="1" parent="1" source="4" target="6">
          <mxGeometry relative="1" as="geometry">
            <mxPoint as="sourcePoint" x="425" y="230"/>
            <mxPoint as="targetPoint" x="425" y="290"/>
          </mxGeometry>
        </mxCell>
        <mxCell id="20" value="Yes" style="text;html=1;strokeColor=#1565C0;fontSize=11;" vertex="1" parent="19">
          <mxGeometry x="0" y="-10" width="30" height="20" as="geometry" relative="1"/>
        </mxCell>
        <mxCell id="21" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#1565C0;endArrow=block;" edge="1" parent="1" source="5" target="2">
          <mxGeometry relative="1" as="geometry">
            <mxPoint as="sourcePoint" x="225" y="260"/>
            <mxPoint as="targetPoint" x="350" y="30"/>
          </mxGeometry>
        </mxCell>
        <mxCell id="22" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#1565C0;endArrow=block;" edge="1" parent="1" source="6" target="7">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="23" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#1565C0;endArrow=block;" edge="1" parent="1" source="7" target="8">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="24" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#388E3C;endArrow=block;" edge="1" parent="1" source="8" target="9">
          <mxGeometry relative="1" as="geometry">
            <mxPoint as="sourcePoint" x="470" y="500"/>
            <mxPoint as="targetPoint" x="550" y="500"/>
          </mxGeometry>
        </mxCell>
        <mxCell id="25" value="Yes" style="text;html=1;strokeColor=#388E3C;fontSize=11;" vertex="1" parent="24">
          <mxGeometry x="0" y="-10" width="30" height="20" as="geometry" relative="1"/>
        </mxCell>
        <mxCell id="26" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#F57C00;endArrow=block;" edge="1" parent="1" source="8" target="10">
          <mxGeometry relative="1" as="geometry">
            <mxPoint as="sourcePoint" x="350" y="500"/>
            <mxPoint as="targetPoint" x="240" y="500"/>
          </mxGeometry>
        </mxCell>
        <mxCell id="27" value="No" style="text;html=1;strokeColor=#F57C00;fontSize=11;" vertex="1" parent="26">
          <mxGeometry x="0" y="-10" width="30" height="20" as="geometry" relative="1"/>
        </mxCell>
        <mxCell id="28" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#F57C00;endArrow=block;" edge="1" parent="1" source="10" target="11">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="29" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#F57C00;endArrow=block;" edge="1" parent="1" source="11" target="12">
          <mxGeometry relative="1" as="geometry">
            <mxPoint as="sourcePoint" x="240" y="590"/>
            <mxPoint as="targetPoint" x="240" y="650"/>
          </mxGeometry>
        </mxCell>
        <mxCell id="30" value="Yes" style="text;html=1;strokeColor=#F57C00;fontSize=11;" vertex="1" parent="29">
          <mxGeometry x="0" y="-10" width="30" height="20" as="geometry" relative="1"/>
        </mxCell>
        <mxCell id="31" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#C62828;endArrow=block;" edge="1" parent="1" source="11" target="13">
          <mxGeometry relative="1" as="geometry">
            <mxPoint as="sourcePoint" x="330" y="590"/>
            <mxPoint as="targetPoint" x="350" y="650"/>
          </mxGeometry>
        </mxCell>
        <mxCell id="32" value="No" style="text;html=1;strokeColor=#C62828;fontSize=11;" vertex="1" parent="31">
          <mxGeometry x="0" y="-10" width="30" height="20" as="geometry" relative="1"/>
        </mxCell>
        <mxCell id="33" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#388E3C;endArrow=block;" edge="1" parent="1" source="9" target="14">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="34" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#F57C00;endArrow=block;" edge="1" parent="1" source="12" target="14">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="35" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#C62828;endArrow=block;" edge="1" parent="1" source="13" target="14">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### 6.2 Process: Drain Runner (CLI)

**Trigger:** Operator invokes `kb:backlog:drain:plan` → SM gate → `kb:backlog:drain:apply`  
**Schedule:** On-demand  
**Input:** Pending/FAILED tasks (TAG + CODE only)  
**Output:** Drain report + before/after metric snapshots

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Validate mode (PLAN/APPLY), target, 3 conditions (if APPLY) | Missing conditions → exit 2 with message |
| 2 | Print mode header: `MODE=PLAN TARGET=sa4e_db_uat TIMESTAMP=...` | — |
| 3 | Query pending tasks: `SELECT * FROM pending_tasks WHERE task_type IN ('TAG_ENRICHMENT','CODE_ENRICHMENT') AND status IN ('PENDING','FAILED') ORDER BY created_at LIMIT ?` | Query error → exit 1 |
| 4 | For each FAILED task: classify error (if not already classified) | Classification error → `unclassified` terminal |
| 5 | Build plan: re-queue (retryable) vs dead-letter (terminal) counts by class | — |
| 6 | PLAN: Output plan; APPLY: Execute in batches | — |
| 7 | Batch loop: for each task → re-queue (clear `next_attempt_at`) or dead-letter | Batch error → stop, report partial |
| 8 | Increment per-class metrics counters | — |
| 9 | Output drain report + after snapshot | — |

### 6.3 Process: R7 Hash Backfill Batch

**Trigger:** Operator invokes `kb:backlog:hash:apply` (after PLAN review)  
**Schedule:** One-time (post-migration)  
**Input:** Live tasks (PENDING/RUNNING) without `content_hash`  
**Output:** Backfill report + index effectiveness proof

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Scan live rows without `content_hash` | — |
| 2 | Compute `content_hash` for each | Hash error → skip, log |
| 3 | Group by `(entry_id, task_type, content_hash)` | — |
| 4 | For each duplicate group: keep oldest, dead-letter rest | Dead-letter error → rollback group |
| 5 | Backfill `content_hash` on kept rows | Update error → rollback |
| 6 | Verify partial index blocks duplicate (probe) | Probe error → log, continue |

---

## 7. Security Requirements

> **Note:** Business-level only. Technical implementation in TDD §7.

### 7.1 Authentication & Authorization

| Role | Permissions | Features |
|------|-------------|----------|
| Platform Operator | Execute CLI (PLAN/APPLY), read metrics | `kb:backlog:*`, `kb:backlog:metrics` |
| KB Consumer (Agent) | Call `mem_search` with/without flag | `mem_search` tool |
| SM / Release Owner | Approve PLAN → APPLY gate | Jira transition, CLI oversight |
| DevOps | Provision UAT, run backups | `db:uat:*`, `db:backup` |

**Note:** No HTTP endpoints shipped in this wave. CLI uses env-var guards (3 conditions for APPLY).

### 7.2 Data Sensitivity Classification

| Data Type | Classification | Business Requirement |
|-----------|---------------|---------------------|
| `pending_tasks.error` | Internal | Diagnostic; contains provider error details |
| `pending_tasks.payload` | Internal | May contain source code snippets |
| `knowledge_entries.content` | Internal | User code / workspace content |
| `knowledge_entries.source` | Internal | Session identifiers |
| Metrics aggregates | Public (within org) | Operational visibility |

### 7.3 Audit Trail

| Event | Logged Fields | Retention | Business Reason |
|-------|---------------|-----------|-----------------|
| Drain PLAN generated | `mode`, `target`, `timestamp`, `operator`, `plan_summary` | 1 year | Change control evidence |
| Drain APPLY executed | `mode`, `target`, `timestamp`, `operator`, `processed`, `requeued`, `dead_lettered`, `by_class` | 1 year | Production change audit |
| Dead-letter created | `task_id`, `error_class`, `reason`, `retry_count`, `timestamp` | 1 year | Failure diagnostics (BR-468-01) |
| Hash backfill (R7) | `hashed_count`, `duplicate_groups`, `dead_lettered`, `invariance_check` | 1 year | Dedupe effectiveness proof (AC-B.13) |
| `include_worker_findings` search | `session_id`, `source_prefix`, `result_count`, `timestamp` | 90 days | Session isolation audit (R9 constraint 2) |

---

## 8. Non-Functional Requirements

> **Note:** Business-level targets. Technical implementation in TDD §8–§9.

| Category | Business Requirement | Acceptance Criteria |
|----------|---------------------|---------------------|
| **Performance** | Drain runner processes batches within reasonable time | Batch of 100 tasks < 30 seconds (PLAN), < 60 seconds (APPLY) |
| **Performance** | `mem_search` with flag adds minimal latency | p95 latency increase < 50ms vs baseline |
| **Performance** | Metrics CLI returns snapshot quickly | < 5 seconds on UAT database |
| **Availability** | Worker continues processing during drain | Drain runs read-only (PLAN) or bounded writes (APPLY); no worker stop |
| **Scalability** | Handle growing backlog (baseline drift) | Bounded batches + backoff gate prevent queue explosion |
| **Data Retention** | Failed tasks retained as dead-letters indefinitely | No auto-purge; manual cleanup only with SM approval |
| **Data Integrity** | Row count invariance during dedupe | 110,590 → 110,590 (AC-B.13.5) |
| **Backward Compatibility** | Existing `mem_search` calls unchanged | Flag default `false`; old clients get identical results (R9 constraint 4) |
| **Session Isolation** | Cross-session WORKER_FINDING leak impossible | Leak test IM-3 passes; prefixless request rejected before SQL (BR-468-05) |
| **Operability** | CLI self-proves its mode | Every script prints argv/env/mode header (C-10) |

---

## 9. Error Handling (User-Facing)

> **Note:** User-facing scenarios. Technical logging in TDD §9.

### 9.1 Error Scenarios

| Scenario | Severity | User Message | Expected Behavior |
|----------|----------|--------------|-------------------|
| CLI APPLY without 3 conditions | Critical | "APPLY mode requires: KB_BACKLOG_ALLOW_PROD=1 KB_BACKLOG_BACKUP_VERIFIED=1 KB_BACKLOG_ALLOW_WRITE=1" | Exit code 2; no DB writes |
| CLI targeting prod without allow-list | Critical | "Refusing prod target: set KB_BACKLOG_ALLOW_PROD=1 + KB_BACKLOG_BACKUP_VERIFIED=1 + KB_BACKLOG_ALLOW_WRITE=1" | Exit code 2; defaults to UAT |
| `mem_search` with flag but no prefix | Warning | "source_prefix is required when include_worker_findings=true" | Request rejected; no SQL executed |
| `mem_search` with malformed prefix | Warning | "source_prefix must be session-shaped (e.g., 'session-abc-')" | Request rejected; no SQL executed |
| Drain batch limit reached | Info | "Batch limit reached (N/M); run again to continue" | Partial progress reported; resume on next run |
| Classification report empty | Warning | "No FAILED CODE_ENRICHMENT tasks found" | Empty report; not an error |
| R7 batch: 0 duplicate groups | Info | "Scope residual 0; no duplicate-live groups found" | Success; backfill proceeds |

### 9.2 Notification Requirements

| Event | Who is Notified | Channel | Timing |
|-------|-----------------|---------|--------|
| Drain APPLY completed | Platform Operator, SM | CLI output + Jira comment | Immediate |
| Dead-letter created (batch) | Platform Operator | Metrics + drain report | Immediate |
| R7 batch completed | Platform Operator, SM | CLI output + evidence file | Immediate |
| Threshold proposal ready (Q-1) | SM | Jira comment | When designed |

---

## 10. Testing Considerations

### 10.1 Test Scenarios

| ID | Scenario | Input | Expected Output | Priority | AC Reference |
|----|----------|-------|-----------------|----------|--------------|
| TC-468-01 | Classification report covers 100% FAILED rows | 15,372 FAILED CODE_ENRICHMENT | 6 groups, 15,372 total count | High | AC-B.1 |
| TC-468-02 | Context overflow routed to map-reduce | Symbol > input budget | `routing_decision = map_reduce` | High | AC-B.2 |
| TC-468-03 | Second overflow → terminal → dead-letter | Forced double overflow | `dead_lettered_at` set, `error_class=context_overflow` | High | AC-B.2 |
| TC-468-04 | Dead-letter retains row (no DELETE) | Terminal task | Row count unchanged; `dead_lettered_at` populated | High | AC-B.2, AC-B.13.5 |
| TC-468-05 | Create-path dedupe returns existing ID | Duplicate `createTask` call | Same ID returned; no new row | High | AC-B.4 |
| TC-468-06 | Partial index blocks duplicate INSERT | Direct SQL INSERT duplicate | PostgreSQL error 23505 | High | AC-B.13.3 |
| TC-468-07 | R7 batch: duplicate-live groups resolved | UAT with duplicates | Scope residual 0; invariance 110,590 | High | AC-B.13 |
| TC-468-08 | Backoff curve: 5s → 15min with jitter | Retryable failure × 9 | `next_attempt_at` follows curve ±25% | High | AC-B.5 |
| TC-468-09 | Max retries exceeded → dead-letter | Task fails 5+ times | `markDeadLettered` called | High | AC-B.5 |
| TC-468-10 | Per-class metrics incremented | Failures by class | Counters match failure counts | High | AC-B.5 |
| TC-468-11 | Drain PLAN shows correct counts | Known backlog state | Plan matches expected re-queue/dead-letter split | High | AC-B.3, AC-B.7 |
| TC-468-12 | Drain APPLY requires 3 conditions | Missing one condition | Exit 2; no writes | High | AC-B.9, C-10 |
| TC-468-13 | Drain APPLY on UAT reduces pending | UAT with known tasks | Pending reduced per plan | High | AC-B.3, AC-B.9 |
| TC-468-14 | `include_worker_findings=false` (default) | Search without flag | WORKER_FINDING excluded | High | AC-B.10 |
| TC-468-15 | `include_worker_findings=true` + valid prefix | Search with flag + prefix | WORKER_FINDING from session included | High | AC-B.10, AC-B.11 |
| TC-468-16 | `include_worker_findings=true` + no prefix | Search with flag, no prefix | Rejected before SQL | High | AC-B.11 |
| TC-468-17 | Session leak test (IM-3) | Multi-session data | Session A never returns Session B rows | High | AC-B.11 |
| TC-468-18 | Metrics CLI outputs all sections | UAT database | Pending/failed by type, corpus, searchable, vectors | High | AC-B.7 |
| TC-468-19 | Metrics CLI read-only fixed (no APPLY) | `--mode apply` | Exit 2; "metrics is read-only fixed mode" | Medium | AC-B.7 |
| TC-468-20 | Hash backfill PLAN shows correct counts | UAT pre-R7 | Plan matches actual unhashed rows | Medium | AC-B.13 |
| TC-468-21 | Worker UAT not run → AC-B.2 mechanism only | Knob OFF | 0 LLM calls; overflow tasks dead-lettered | Medium | AC-B.2 |

---

## 11. Appendix

### 11.1 Diagrams

| Diagram | File |
|---------|------|
| System Context | `diagrams/system-context.drawio` → `system-context.png` |
| ER Diagram | `diagrams/er-diagram.drawio` → `er-diagram.png` |
| Worker Loop Activity | `diagrams/worker-loop.drawio` → `worker-loop.png` |
| Business Flow (Wave) | `../SA4E-459/diagrams/business-flow.drawio` |
| Use Case Diagram (Wave) | `../SA4E-459/diagrams/use-case.drawio` |

### 11.2 Traceability Matrix: BRD AC → FSD FR

| Jira AC | Description | FSD Functional Requirement | FSD Section | Status |
|---------|-------------|----------------------------|-------------|--------|
| **AC-B.1** | Classification report of 15,372 failed before processing | FR-468-01: Error Classification Report | §3.1 | ✅ Signed |
| **AC-B.2** | Failed → 0 after root-cause fix; no row deletion | FR-468-02: Context Overflow Fix + FR-468-03: Dead-Letter Semantics | §3.2, §3.3 | ⚠️ Mechanism only |
| **AC-B.3** | Pending → threshold + drain logs | FR-468-06: Bounded Drain Runner | §3.6 | ⚠️ Threshold Designed |
| **AC-B.4** | Drain idempotent: no duplicate tasks/enrichment | FR-468-04: Real Dedupe | §3.4 | ✅ Signed |
| **AC-B.5** | Dead-letter with reason + retry + per-class metrics | FR-468-05: Backoff + Dead-Letter + Metrics | §3.5 | ✅ Signed |
| **AC-B.6** | Corpus visibility audit + type filter tests | FR-468-07: Corpus Visibility Flag | §3.7 | ✅ Signed |
| **AC-B.7** | Metrics CLI/endpoint on real DB | FR-468-08: Metrics CLI | §3.8 | ✅ CLI; HTTP Deferred |
| **AC-B.8** | Tests for dedupe/backoff/dead-letter/visibility | Covered across FR-468-04, 05, 07 | §10 | ✅ Signed |
| **AC-B.9** | Evidence: drain logs + metric snapshots at path | FR-468-06: Drain Runner (evidence output) | §3.6 | ⚠️ Path deviation (D-2) |
| **AC-B.10** | Explicit flag `include_worker_findings`; default unchanged | FR-468-07: Corpus Visibility Flag | §3.7 | ✅ Signed |
| **AC-B.11** | Flag on: correct WORKER_FINDING, no session leak | FR-468-07: Corpus Visibility Flag | §3.7 | ✅ Signed |
| **AC-B.12** | Impact measurement (recall/noise/p95) + recommendation | — | — | ⚠️ Deferred |
| **AC-B.13** (TDD) | Dedupe real: live dupes resolved, 23505 proof, invariance | FR-468-04: Real Dedupe | §3.4 | ✅ Shipped + UAT |

### 11.3 Open Issues

| ID | Issue | Owner | Target Date |
|----|-------|-------|-------------|
| O-1 | Migration 009 applied via startup-ensure boot path (prod schema without deploy gate) | DevOps + DEV | Wave 1 entry (C2) |
| O-2 | HTTP endpoint `GET /api/v1/enrichment/backlog-metrics` deferred (no caller) | DEV | Wave implementing B-21 |
| O-3 | Impact measurement for `include_worker_findings` default-on (recall/noise/p95) | QA + SA | After worker UAT run |
| O-4 | Threshold proposal Q-1 (`PENDING <= 100 AND 0 non-terminal FAILED...`) awaiting SM approval | SM | Next sprint planning |
| O-5 | Worker UAT not run — 14,886 overflow rows not re-queued | User / SM | Decision pending |
| O-6 | AC-B.13.2/13.3 write-gated (TC-109/TC-307) not re-executed at close | QA | Next regression cycle |

### 11.4 Change Log from BRD

| Change | Description |
|--------|-------------|
| FR numbering | Mapped 8 business capabilities to FR-468-01 through FR-468-08 |
| AC-B.2 split | BRD splits into mechanism (shipped) + outcome (deferred); FSD reflects mechanism-only scope |
| AC-B.9 threshold | Documented as "Designed, awaiting SM approval" per SM comment 12418 |
| AC-B.12 HTTP | Explicitly marked DEFERRED by design (TDD §19, F-m12) |
| Evidence path | Noted deviation D-2: actual evidence at `documents/KB-RAG-PIPELINE/evidence/` not Jira-specified path |
| VECTOR_EMBEDDING | Clarified ownership: SA4E-467 (C-7, E-3) |

---

*End of FSD — SA4E-468 v1.0 (2026-12-22). Next: TA enrichment → SA design (TDD) → QA test planning.*

## Addendum 2026-12-24 — hành vi chức năng as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Cấu hình người dùng thấy: Cờ theo lời gọi include_worker_findings (mặc định không đổi).
- Màn hình: trang admin backend → Configuration → nút **kbRag** / **kbRagStatus** (chỉ với các ticket có khóa kbRag).
- Hướng dẫn người dùng (ảnh thật từ bản build): `UG.md`.


