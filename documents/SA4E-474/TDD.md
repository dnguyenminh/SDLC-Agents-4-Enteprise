# Technical Design Document (TDD)

## SDLC-Agents-4-Enterprise — SA4E-474: [P2] Self-Learning Loop: Bật citations + quality_scores + kb_promotion_queue (cơ chế tự học)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-474 |
| Title | [P2] Self-Learning Loop: Bật citations + quality_scores + kb_promotion_queue (cơ chế tự học) |
| Author | SA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related BRD | BRD-v1-SA4E-474.docx |
| Related FSD | FSD-v1-SA4E-474.docx |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | SA Agent – Solution Architect | Create document |
| Peer Reviewer | TBA – Senior Architect | Review document |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | SA Agent | Initiate document — designed from BRD v1.0 and FSD v1.1 |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the technical design in this TDD |
| | ☐ I agree and confirm the technical design in this TDD |

---

## 1. Introduction

> **Scope Boundary:** This TDD specifies HOW to implement the requirements defined in the FSD. It does NOT repeat functional requirements, business rules, use cases, or UI specifications — refer to the FSD for those. This document focuses on: technology choices, architecture decisions, implementation patterns, and deployment concerns.

### 1.1 Purpose

This Technical Design Document specifies the technical implementation for **SA4E-474: Self-Learning Loop** — connecting the existing but dormant self-learning mechanism of the Knowledge Base (KB) in SDLC-Agents-4-Enterprise. The three core tables (`citations`, `quality_scores`, `kb_promotion_queue`) exist in the schema, the promotion service exists, and the MCP tools for outcome feedback exist, yet all three tables hold 0 rows in production. This TDD defines how to wire the existing components so that every answer records real citations, every answered entry receives a quality score from real signals, qualifying entries enter a human-reviewed promotion queue, and outcome feedback closes the loop by adjusting quality scores and composite ranking.

### 1.2 Scope

**In Scope (from BRD §3.1):**
- Connect `citations`: every answer records citations mappable to chunk/file/page; citation source is the context actually used (never fabricated) — **AC-H.1**
- Connect `quality_scores`: compute quality score from existing signals (faithfulness, token-coverage, outcome success/fail/partial, confidence), stored per entry — **AC-H.2**
- Connect `kb_promotion_queue`: qualifying candidates (quality_score ≥ 70 per `promotion/rules.ts:28`) enter review queue with lifecycle PENDING → APPROVED/REJECTED + cooldown — **AC-H.3, AC-H.4**
- Feedback loop: outcome of using an entry adjusts its quality score → adjusts composite ranking (`CompositeScorer`) → improves later results — **AC-H.5**
- Measurability: metrics for citations recorded, entries scored, promotion candidates, promote rate — **AC-H.6**
- Admin review model preserved — system never raises entry scope on its own — **Governance guardrail**

**Out of Scope (from BRD §3.2):**
- Automatic approval without a human reviewer
- Retraining the embedding model
- Changing prompts / generation logic (belongs to SA4E-462)

**Dependencies (BRD §3.6 K1):**
- SA4E-462 (Generation Service — real citations, Wave 4) must deliver real citations first
- SA4E-461 (Hybrid Retrieval — source-labelled context, Wave 2) must deliver source-labelled context for citation mapping

### 1.3 Technology Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| Language | TypeScript | 5.x |
| Framework | Hono (HTTP server) | 4.x |
| Database | SQLite (dev/test) / PostgreSQL (prod) | SQLite 3.45+ / PostgreSQL 16+ |
| ORM/DB Access | Custom DatabaseAdapter (Strategy pattern) | — |
| Logging | Pino | 9.x |
| Testing | Vitest + fast-check (PBT) | 2.x / 3.x |
| Build Tool | npm / tsx | 10.x |
| Container | Docker / Docker Compose | 27.x |

### 1.4 Design Principles

- **Reuse over Rewrite** — Extend existing `CompositeScorer`, `ScopePromotionService`, `kb-admin.service`, masking primitives (`PiiDetector`/`CredentialDetector`); no re-implementation (BRD K2)
- **Size Gate** — Every new/modified `.ts` file ≤ 200 lines and ≤ 20 SLOC per function (BRD K3)
- **SQLite + PostgreSQL Parity** — All write and review paths behave identically on both engines (BRD K4, AC-H.8)
- **Async Non-Blocking Writes** — Citation recording, quality scoring, promotion queue writes follow the existing async/throttled pattern from `dispatchers/search-tags.ts:30-50` (retag queue) — never block the answer response (BRD R-8)
- **Zero-Write Prod** — All testing on `sa4e_db_uat` or test stack; prod `sa4e_db` ZERO-WRITE until final user deploy approval (BRD K5)
- **Admin Review Mandatory** — `autoApproveToProject` stays false; system never raises scope on its own (BRD K6)
- **PII/Secret Protection** — All loop writes pass through Wave-1' masking primitives before persistence (BRD K7, AC-H.7)

### 1.5 Constraints

- **Dependency Order**: SA4E-462 (Wave 4) must deliver real citations first; SA4E-461 (Wave 2) must deliver source-labelled context for citation mapping (BRD K1)
- **CompositeScorer Extension**: The existing `CompositeScorer` does not yet consume `quality_score` as a ranking factor — must be extended with a `quality_factor` strategy (FSD OI-1)
- **retrieval_evidence Schema**: The `retrieval_evidence` table from the agent-persistence module uses a different schema (project-scoped, UUID PK) than the KB memory module — citation mapping requires a bridge or unified view (FSD OI-2)
- **Faithfulness Computation**: Requires an embedding model for semantic similarity; must reuse existing embedding infrastructure (FSD OI-3)
- **DialectHelper Coverage**: All new queries must be verified for SQLite/PostgreSQL parity via `DialectHelper` (FSD OI-4)

### 1.6 References

| Document | Location |
|----------|----------|
| BRD | documents/SA4E-474/BRD.md |
| FSD | documents/SA4E-474/FSD.md |
| Epic BRD (wave map, traceability, metric M18) | documents/SA4E-459/BRD.md |
| Implementation Plan §3.5.10 + §3.5.11 | documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md |
| Workstream Status + DB Baseline | documents/KB-RAG-PIPELINE/STATUS.json |
| Promotion Rules (threshold 70) | backend/src/modules/memory/promotion/rules.ts |
| Admin Review Flow | backend/src/admin/services/kb-admin.service.ts |
| Composite Scorer | backend/src/modules/memory/evolution/CompositeScorer.ts |
| Architecture Reference | documents/architecture/TECH-REF.md |

---

## 2. System Architecture

### 2.1 Architecture Overview

The Self-Learning Loop integrates into the existing KB RAG Pipeline architecture as a set of new components that wire into the existing answer generation flow. The architecture follows the existing module pattern in `backend/src/modules/memory/` with async, non-blocking writes and cross-engine compatibility via `DatabaseAdapter`.

![Architecture Diagram](diagrams/architecture.png)
*[Edit in draw.io](diagrams/architecture.drawio)*

![Self-Learning Loop — Architecture Data Flow](diagrams/mermaid-architecture.png)
*[Edit in draw.io](diagrams/mermaid-architecture.drawio)*

### 2.2 Component Diagram

![Component Diagram](diagrams/component.png)
*[Edit in draw.io](diagrams/component.drawio)*

| Component | Responsibility | Technology | Location |
|-----------|---------------|------------|----------|
| **CitationRecorder** | Records citations from evidenceIds → retrieval_evidence; validates chunk/file/page exists; applies PII masking; inserts into `citations` table | TypeScript, DatabaseAdapter | `backend/src/modules/memory/quality/citation-recorder.ts` |
| **QualityScorer** | Computes quality score (faithfulness, token_coverage, outcome, confidence); upserts `quality_scores` + denormalized `knowledge_entries.quality_score`; handles `mem_outcome` updates | TypeScript, DatabaseAdapter, Embedding Service | `backend/src/modules/memory/quality/quality-scorer.ts` |
| **CompositeScorer (Extended)** | Consumes `quality_score` as new `quality_factor` ranking strategy; integrates with existing temporal/confidence/outcome/superseded strategies | TypeScript, DatabaseAdapter | `backend/src/modules/memory/evolution/CompositeScorer.ts` (modified) |
| **PromotionScanner (Extended)** | Scans for candidates; excludes cooldown entries; evaluates criteria via `rules.ts`; queues to `kb_promotion_queue` | TypeScript, DatabaseAdapter, DialectHelper | `backend/src/modules/memory/promotion/scan-queue.ts` (modified) |
| **Admin Review Service (Existing)** | Approve/reject queue entries; updates scope on approve; sets cooldown on reject; applies PII masking to comments | TypeScript, DatabaseAdapter | `backend/src/admin/services/kb-admin.service.ts` (modified) |
| **Metrics Service** | Exposes 4 loop metrics via admin API/CLI: citations_recorded, entries_scored, promotion_candidates, promote_rate | TypeScript, DatabaseAdapter | `backend/src/modules/memory/quality/metrics-service.ts` |
| **Masking Pipeline** | Pre-write hook using `PiiDetector` + `CredentialDetector` + `ContentMasker` for all loop writes | TypeScript | `backend/src/modules/memory/masking/` (reused) |

### 2.3 Deployment Architecture

![Deployment Diagram](diagrams/deployment.png)
*[Edit in draw.io](diagrams/deployment.drawio)*

The deployment follows the existing SDLC-Agents-4-Enterprise topology:
- **Backend**: Hono HTTP server (TypeScript) running in Docker container
- **Database**: SQLite for local dev/test (`.code-intel/knowledge.db`); PostgreSQL for UAT/prod (`sa4e_db_uat`, `sa4e_db`)
- **MCP Server**: FastAPI Python server exposing `mem_outcome`, `mem_promote` tools
- **Extension**: VS Code extension (TypeScript/Svelte) consuming backend REST API

### 2.4 Communication Patterns

| From | To | Protocol | Pattern | Description |
|------|----|----------|---------|-------------|
| Generation Service (SA4E-462) | CitationRecorder | Internal TS call | Async (fire-and-forget) | Passes answer + evidenceIds + entry_id + session_id |
| Generation Service (SA4E-462) | QualityScorer | Internal TS call | Async (fire-and-forget) | Passes answer + citations + retrieval_scores + generation_confidence |
| QualityScorer | CompositeScorer | Event bus | Async | Emits `quality.updated` event with entryId + totalScore |
| PromotionScanner | kb_promotion_queue | DB write | Scheduled (cron) / Triggered (MCP) | Runs every 6h default; also via `mem_promote` MCP tool |
| MCP Tools (mem_outcome) | QualityScorer | MCP JSON-RPC | Sync | Calls `updateOutcome` path |
| Admin UI/CLI | Admin Review Service | REST API | Sync | Approve/reject queue entries |
| Metrics Service | Admin UI/CLI | REST API | Sync | GET `/admin/kb/loop-metrics` |

![Self-Learning Loop — Answer to Quality Sequence](diagrams/mermaid-sequence.png)
*[Edit in draw.io](diagrams/mermaid-sequence.drawio)*

---

## 3. API Design

> **Prerequisite:** Functional API contracts (parameters, business errors, data flows) are defined in FSD §3.x.6. This section specifies the technical implementation: headers, authentication mechanism, rate limiting, request/response JSON schemas, HTTP status codes, and error code mapping.

### 3.1 API Overview

| # | Endpoint | Method | Description | Source |
|---|----------|--------|-------------|--------|
| 1 | /internal/memory/citations/record | POST | Record citations for a generated answer | UC-001 |
| 2 | /internal/memory/quality/score | POST | Compute and store initial quality score | UC-002 |
| 3 | /internal/memory/quality/outcome | POST | Update quality score with outcome feedback | UC-002 |
| 4 | /internal/memory/ranking/recompute | POST | Trigger composite score recomputation | UC-004 |
| 5 | /admin/kb/promotion-queue | GET | List promotion queue entries | UC-003 |
| 6 | /admin/kb/promotion-queue/{promotion_id}/approve | POST | Approve a promotion candidate | UC-003 |
| 7 | /admin/kb/promotion-queue/{promotion_id}/reject | POST | Reject a promotion candidate | UC-003 |
| 8 | /admin/kb/loop-metrics | GET | Get self-learning loop health metrics | UC-005 |

> **Note:** Endpoints 1-4 are **internal** dispatcher calls (not exposed externally). Endpoints 5-8 are **admin** endpoints requiring KB Curator/Admin role.

### 3.2 API: POST /internal/memory/citations/record

**Implements:** UC-001, BR-CIT-01 to BR-CIT-05

| Attribute | Value |
|-----------|-------|
| Method | POST |
| Path | /internal/memory/citations/record |
| Auth | Internal service-to-service (no JWT) |
| Rate Limit | N/A (internal async) |

**Request Headers:**

| Header | Required | Description |
|--------|----------|-------------|
| Content-Type | Yes | application/json |
| X-Request-ID | No | Correlation ID for tracing |

**Request Body:**

```json
{
  "entry_id": 123,
  "cited_by": "session-abc-123",
  "evidence_ids": ["ev-001", "ev-002", "ev-003"],
  "answer_text": "The system uses hybrid retrieval with RRF fusion..."
}
```

**Request Body Schema:**

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| entry_id | integer | Yes | > 0, FK → knowledge_entries.id |
| cited_by | string | Yes | Non-empty, max 255 chars |
| evidence_ids | string[] | Yes | Array (can be empty) |
| answer_text | string | No | Max 50000 chars |

**Response — 200 OK:**

```json
{
  "recorded": 3,
  "skipped": 0
}
```

**Response Schema:**

| Field | Type | Description |
|-------|------|-------------|
| recorded | integer | Citations successfully written |
| skipped | integer | Evidence IDs skipped (unmapped/validation failed) |

**Error Responses:**

| Status | Code | Message | Description |
|--------|------|---------|-------------|
| 400 | VALIDATION_ERROR | Invalid request body | entry_id missing or invalid |
| 404 | ENTRY_NOT_FOUND | Knowledge entry not found | entry_id not in knowledge_entries |
| 500 | INTERNAL_ERROR | Citation recording failed | DB error (logged, not retried — async) |

---

### 3.3 API: POST /internal/memory/quality/score

**Implements:** UC-002, BR-QS-01 to BR-QS-06

| Attribute | Value |
|-----------|-------|
| Method | POST |
| Path | /internal/memory/quality/score |
| Auth | Internal service-to-service |
| Rate Limit | N/A (internal async) |

**Request Body:**

```json
{
  "entry_id": 123,
  "answer_text": "The system uses hybrid retrieval...",
  "citations": [
    {"entry_id": 123, "cited_by": "session-abc", "context": "chunk:ch-001|file:src/x.ts|page:1 [snippet]"}
  ],
  "retrieval_scores": [0.85, 0.72, 0.68],
  "generation_confidence": 0.91
}
```

**Request Body Schema:**

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| entry_id | integer | Yes | > 0, FK → knowledge_entries.id |
| answer_text | string | Yes | Non-empty |
| citations | object[] | Yes | Array of citation objects from UC-001 |
| retrieval_scores | number[] | Yes | 0-1 range, length ≥ 1 |
| generation_confidence | number | Yes | 0-1 range |

**Response — 200 OK:**

```json
{
  "total_score": 78,
  "dimensions": {
    "faithfulness": 82,
    "token_coverage": 75,
    "outcome": 50,
    "confidence": 80
  }
}
```

**Response Schema:**

| Field | Type | Description |
|-------|------|-------------|
| total_score | integer | 0-100 composite quality score |
| dimensions | object | {faithfulness, token_coverage, outcome, confidence} |

**Error Responses:**

| Status | Code | Message | Description |
|--------|------|---------|-------------|
| 400 | VALIDATION_ERROR | Invalid request body | Missing/invalid fields |
| 404 | ENTRY_NOT_FOUND | Knowledge entry not found | entry_id not in knowledge_entries |
| 500 | INTERNAL_ERROR | Quality scoring failed | DB/embedding error (retried once with backoff) |

---

### 3.4 API: POST /internal/memory/quality/outcome

**Implements:** UC-002 (Outcome Update), BR-QS-03

| Attribute | Value |
|-----------|-------|
| Method | POST |
| Path | /internal/memory/quality/outcome |
| Auth | Internal (called from MCP `mem_outcome` dispatcher) |
| Rate Limit | N/A |

**Request Body:**

```json
{
  "entry_id": 123,
  "outcome": "success",
  "note": "Answer was accurate and complete"
}
```

**Request Body Schema:**

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| entry_id | integer | Yes | > 0, FK → knowledge_entries.id |
| outcome | string | Yes | Enum: "success" \| "fail" \| "partial" |
| note | string | No | Max 500 chars |

**Response — 200 OK:**

```json
{
  "total_score": 85,
  "dimensions": {
    "faithfulness": 82,
    "token_coverage": 75,
    "outcome": 100,
    "confidence": 80
  }
}
```

**Error Responses:**

| Status | Code | Message | Description |
|--------|------|---------|-------------|
| 400 | VALIDATION_ERROR | Invalid outcome value | outcome not in enum |
| 404 | ENTRY_NOT_FOUND | Entry not found | entry_id not in knowledge_entries |
| 500 | INTERNAL_ERROR | Outcome update failed | DB error (retried once with backoff) |

---

### 3.5 API: POST /internal/memory/ranking/recompute

**Implements:** UC-004, BR-FL-02

| Attribute | Value |
|-----------|-------|
| Method | POST |
| Path | /internal/memory/ranking/recompute |
| Auth | Internal (called after quality update) |
| Rate Limit | N/A |

**Request Body:**

```json
{
  "entry_ids": [123, 124, 125]
}
```

**Response — 200 OK:**

```json
{
  "recomputed": 3
}
```

---

### 3.6 API: GET /admin/kb/promotion-queue

**Implements:** UC-003, BR-PQ-01 to BR-PQ-10

| Attribute | Value |
|-----------|-------|
| Method | GET |
| Path | /admin/kb/promotion-queue |
| Auth | Bearer Token (KB Curator/Admin role) |
| Rate Limit | 60 req/min |

**Query Parameters:**

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| status | string | No | PENDING | PENDING \| APPROVED \| REJECTED \| ALL |
| limit | integer | No | 50 | Page size (1-200) |
| offset | integer | No | 0 | Pagination offset |

**Response — 200 OK:**

```json
{
  "items": [
    {
      "promotion_id": "promo-1703234567-abc123",
      "entry_id": 123,
      "source_tier": "USER",
      "target_tier": "PROJECT",
      "reason": "citations=3; access_count=12; quality=78",
      "score": 80,
      "status": "PENDING",
      "review_comment": null,
      "reviewed_by": null,
      "reviewed_at": null,
      "cooldown_until": null,
      "created_at": "2026-12-22T10:00:00Z"
    }
  ],
  "total": 1
}
```

**Error Responses:**

| Status | Code | Message | Description |
|--------|------|---------|-------------|
| 401 | UNAUTHORIZED | Authentication required | Missing/invalid token |
| 403 | FORBIDDEN | Insufficient permissions | Role not KB Curator/Admin |
| 500 | INTERNAL_ERROR | Failed to list queue | DB error |

---

### 3.7 API: POST /admin/kb/promotion-queue/{promotion_id}/approve

**Implements:** UC-003, BR-PQ-08, BR-PQ-10

| Attribute | Value |
|-----------|-------|
| Method | POST |
| Path | /admin/kb/promotion-queue/{promotion_id}/approve |
| Auth | Bearer Token (KB Curator/Admin role) |
| Rate Limit | 30 req/min |

**Path Parameters:**

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| promotion_id | string | Yes | PK in kb_promotion_queue (format: promo-{ts}-{rand}) |

**Request Body:**

```json
{
  "review_comment": "Approved — high quality entry with strong citations"
}
```

**Request Body Schema:**

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| review_comment | string | No | Max 1000 chars, PII-free (auto-masked) |

**Response — 200 OK:**

```json
{
  "promotion_id": "promo-1703234567-abc123",
  "status": "APPROVED",
  "entry_scope": "PROJECT"
}
```

**Error Responses:**

| Status | Code | Message | Description |
|--------|------|---------|-------------|
| 400 | VALIDATION_ERROR | Comment too long (max 1000 characters) | review_comment > 1000 chars |
| 404 | PROMOTION_NOT_FOUND | Promotion candidate not found | promotion_id not in kb_promotion_queue |
| 409 | NOT_PENDING | Only PENDING candidates can be approved | status != PENDING |
| 409 | ENTRY_ARCHIVED | Entry is archived; cannot promote | knowledge_entries.archived = true |
| 500 | INTERNAL_ERROR | Approve failed | DB error (rollback) |

---

### 3.8 API: POST /admin/kb/promotion-queue/{promotion_id}/reject

**Implements:** UC-003, BR-PQ-09, BR-PQ-10

| Attribute | Value |
|-----------|-------|
| Method | POST |
| Path | /admin/kb/promotion-queue/{promotion_id}/reject |
| Auth | Bearer Token (KB Curator/Admin role) |
| Rate Limit | 30 req/min |

**Request Body:**

```json
{
  "review_comment": "Insufficient cross-agent citations",
  "cooldown_days": 14
}
```

**Request Body Schema:**

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| review_comment | string | No | Max 1000 chars, PII-free (auto-masked) |
| cooldown_days | integer | No | 1-365, default 30 |

**Response — 200 OK:**

```json
{
  "promotion_id": "promo-1703234567-abc123",
  "status": "REJECTED",
  "cooldown_until": "2027-01-05T10:00:00Z"
}
```

**Error Responses:**

| Status | Code | Message | Description |
|--------|------|---------|-------------|
| 400 | VALIDATION_ERROR | Cooldown must be 1-365 days | cooldown_days out of range |
| 400 | VALIDATION_ERROR | Comment too long (max 1000 characters) | review_comment > 1000 chars |
| 404 | PROMOTION_NOT_FOUND | Promotion candidate not found | promotion_id not in kb_promotion_queue |
| 409 | NOT_PENDING | Only PENDING candidates can be rejected | status != PENDING |
| 500 | INTERNAL_ERROR | Reject failed | DB error (rollback) |

---

### 3.9 API: GET /admin/kb/loop-metrics

**Implements:** UC-005, BR-MET-01 to BR-MET-04

| Attribute | Value |
|-----------|-------|
| Method | GET |
| Path | /admin/kb/loop-metrics |
| Auth | Bearer Token (KB Curator/Admin/Operator role) |
| Rate Limit | 60 req/min |

**Response — 200 OK:**

```json
{
  "citations_recorded": 1247,
  "entries_scored": 892,
  "promotion_candidates": {
    "pending": 12,
    "approved": 45,
    "rejected": 8
  },
  "promote_rate": 84.9,
  "computed_at": "2026-12-22T10:30:00Z"
}
```

**Response Schema:**

| Field | Type | Description |
|-------|------|-------------|
| citations_recorded | integer | Total rows in citations table |
| entries_scored | integer | Total rows in quality_scores table |
| promotion_candidates | object | {pending, approved, rejected} counts |
| promote_rate | number | Percentage (0-100) = approved / (approved + rejected) * 100 |
| computed_at | timestamp | When metrics computed |

**Error Responses:**

| Status | Code | Message | Description |
|--------|------|---------|-------------|
| 401 | UNAUTHORIZED | Authentication required | Missing/invalid token |
| 403 | FORBIDDEN | Insufficient permissions | Role not authorized |
| 500 | INTERNAL_ERROR | Unable to load metrics | DB error |

---

## 4. Database Design

> **Prerequisite:** Logical data model (entities, relationships, business attributes) is defined in FSD §4. This section specifies the physical implementation: DDL scripts, indexes, migration plans, and query performance patterns.

### 4.1 Schema Overview

![Database Schema](diagrams/db-schema.png)
*[Edit in draw.io](diagrams/db-schema.drawio)*

The Self-Learning Loop uses **existing tables only** — no new tables are created by SA4E-474. The three core tables (`citations`, `quality_scores`, `kb_promotion_queue`) already exist in the schema (`backend/src/modules/memory/schema/tables.ts:124-140` and `promotion/scan-queue.ts:18-33`). The `retrieval_evidence` table (from agent-persistence module) serves as the citation source.

### 4.2 DDL Scripts

All DDL below uses **engine-agnostic syntax** via `DialectHelper` for `NOW()` / `datetime('now')` parity.

#### Table: citations (Existing — Verified tables.ts:132-140)

```sql
CREATE TABLE IF NOT EXISTS citations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL,
  cited_by TEXT NOT NULL,
  context TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE,
  UNIQUE(entry_id, cited_by, context)
);
```

**PostgreSQL Adjustments:**
- `AUTOINCREMENT` → `GENERATED BY DEFAULT AS IDENTITY`
- `datetime('now')` → `NOW()`

#### Table: quality_scores (Existing — Verified tables.ts:124-130)

```sql
CREATE TABLE IF NOT EXISTS quality_scores (
  entry_id INTEGER PRIMARY KEY,
  total_score INTEGER NOT NULL DEFAULT 0,
  dimensions TEXT NOT NULL DEFAULT '{}',
  scored_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE
);
```

#### Table: kb_promotion_queue (Existing — Verified scan-queue.ts:18-33)

```sql
CREATE TABLE IF NOT EXISTS kb_promotion_queue (
  promotion_id TEXT PRIMARY KEY,
  entry_id INTEGER NOT NULL,
  source_tier TEXT NOT NULL,
  target_tier TEXT NOT NULL,
  reason TEXT NOT NULL,
  score REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING',
  review_comment TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  cooldown_until TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE
);
```

#### Table: retrieval_evidence (Existing — From agent-persistence module, migration-v6.ts:302-311)

```sql
CREATE TABLE IF NOT EXISTS retrieval_evidence (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  agent_run_id TEXT NOT NULL REFERENCES agent_run(id),
  snapshot_id TEXT NOT NULL REFERENCES code_index_snapshot(id),
  query TEXT NOT NULL,
  result_refs TEXT,
  score REAL CHECK (score IS NULL OR score >= 0),
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

> **Note:** The `retrieval_evidence` table uses UUID PK and is project-scoped. Citation mapping requires joining on `result_refs` (JSON array of evidence IDs) to map to KB `knowledge_entries`. A bridge view or mapping table may be needed (FSD OI-2).

### 4.3 Indexes

#### Existing Indexes (Verified indexes.ts + scan-queue.ts)

```sql
-- citations indexes
CREATE INDEX IF NOT EXISTS idx_citations_entry ON citations(entry_id);

-- kb_promotion_queue indexes
CREATE INDEX IF NOT EXISTS idx_kpq_status ON kb_promotion_queue(status);
CREATE INDEX IF NOT EXISTS idx_kpq_entry ON kb_promotion_queue(entry_id);
CREATE INDEX IF NOT EXISTS idx_kpq_cooldown ON kb_promotion_queue(cooldown_until); -- NEW for AC-H.4
```

#### New Indexes Required by SA4E-474

```sql
-- Quality scores lookup by entry (PK already covers, but composite for scored_at queries)
CREATE INDEX IF NOT EXISTS idx_quality_scores_scored_at ON quality_scores(scored_at);

-- Promotion queue: cooldown exclusion query (scan-queue.ts Step 4)
CREATE INDEX IF NOT EXISTS idx_kpq_cooldown_status ON kb_promotion_queue(cooldown_until, status);

-- Knowledge entries: promotion scan optimization
CREATE INDEX IF NOT EXISTS idx_ke_promotion_scan ON knowledge_entries(scope, archived, created_at, access_count)
  WHERE scope = 'USER' AND archived = 0;
```

### 4.4 Migration Plan

| Order | Script | Description | Estimated Time | Rollback |
|-------|--------|-------------|----------------|----------|
| 1 | V1__add_promotion_cooldown_index.sql | Add `idx_kpq_cooldown` and `idx_kpq_cooldown_status` | < 1s | DROP INDEX |
| 2 | V2__add_quality_scores_scored_at_index.sql | Add `idx_quality_scores_scored_at` | < 1s | DROP INDEX |
| 3 | V3__add_ke_promotion_scan_index.sql | Add partial index `idx_ke_promotion_scan` | < 1s | DROP INDEX |
| 4 | V4__ensure_retrieval_evidence_mapping.sql | Create view/mapping for citation source (if needed) | < 5s | DROP VIEW |

> **Note:** All migrations use `DialectHelper` for engine-specific syntax. Tested on both SQLite and PostgreSQL via parity test suite (AC-H.8).

### 4.5 Query Patterns

| Operation | Query Pattern | Expected Performance |
|-----------|--------------|---------------------|
| Citation insert (batch) | `INSERT INTO citations (entry_id, cited_by, context, created_at) VALUES ...` | < 50ms per batch |
| Citation lookup by entry | `SELECT * FROM citations WHERE entry_id = ?` | < 10ms (idx_citations_entry) |
| Quality score upsert | `INSERT INTO quality_scores ... ON CONFLICT(entry_id) DO UPDATE SET total_score=?, dimensions=?, scored_at=?` | < 50ms |
| Quality score read | `SELECT * FROM quality_scores WHERE entry_id = ?` | < 5ms (PK) |
| Promotion scan (base) | `SELECT ... FROM knowledge_entries WHERE scope='USER' AND archived=0 AND created_at <= ? ORDER BY access_count DESC LIMIT 50` | < 500ms (idx_ke_promotion_scan) |
| Promotion scan (cooldown exclusion) | `SELECT entry_id FROM kb_promotion_queue WHERE cooldown_until > ?` | < 20ms (idx_kpq_cooldown) |
| Pending queue list | `SELECT ... FROM kb_promotion_queue WHERE status='PENDING' ORDER BY score DESC, created_at ASC LIMIT ?` | < 20ms (idx_kpq_status) |
| Loop metrics aggregation | 4 separate COUNT queries + 1 division | < 100ms total |

---

## 5. Class / Module Design

### 5.1 Package Structure

```
backend/src/modules/memory/
├── quality/                          # NEW MODULE (SA4E-474)
│   ├── citation-recorder.ts          # CitationRecorder class
│   ├── quality-scorer.ts             # QualityScorer class
│   ├── metrics-service.ts            # LoopMetricsService class
│   ├── index.ts                      # Exports
│   └── __tests__/
│       ├── citation-recorder.test.ts
│       ├── quality-scorer.test.ts
│       ├── metrics-service.test.ts
│       └── quality-loop.integration.test.ts
├── promotion/
│   ├── rules.ts                      # EXISTING (reuse)
│   ├── scan-queue.ts                 # EXISTING (modify: cooldown exclusion)
│   ├── review.ts                     # EXISTING (modify: PII masking on comments)
│   ├── service.ts                    # EXISTING (reuse)
│   └── __tests__/
│       └── scan-queue.cooldown.test.ts  # NEW
├── evolution/
│   ├── CompositeScorer.ts            # EXISTING (modify: add QualityFactorStrategy)
│   ├── models.ts                     # EXISTING (reuse)
│   ├── strategies/
│   │   ├── QualityFactorStrategy.ts  # NEW
│   │   ├── OutcomeStrategy.ts        # EXISTING (reuse)
│   │   ├── TemporalStrategy.ts       # EXISTING
│   │   ├── ConfidenceStrategy.ts     # EXISTING
│   │   ├── SupersededStrategy.ts     # EXISTING
│   │   └── PredictiveStrategy.ts     # EXISTING
│   └── __tests__/
│       └── quality-factor-strategy.test.ts  # NEW
├── masking/                          # EXISTING (reuse)
│   ├── detectors/
│   │   ├── PiiDetector.ts
│   │   ├── CredentialDetector.ts
│   │   └── DetectorStrategy.ts
│   ├── maskers/
│   │   └── ContentMasker.ts
│   └── models/
│       └── MaskingTypes.ts
├── dispatchers/
│   ├── search-tags.ts                # EXISTING (modify: de-stub handleCitations)
│   ├── analytics.ts                  # EXISTING (modify: wire QualityScorer outcome path)
│   └── dispatcher.ts                 # EXISTING (reuse)
├── admin/
│   └── services/
│       └── kb-admin.service.ts       # EXISTING (modify: PII masking on review_comment)
├── engine/
│   └── core.ts                       # EXISTING (reuse: MemoryEngine facade)
└── schema/
    ├── tables.ts                     # EXISTING (reuse)
    └── indexes.ts                    # EXISTING (modify: add new indexes)
```

![Class Diagram](diagrams/class-diagram.png)
*[Edit in draw.io](diagrams/class-diagram.drawio)*

![Self-Learning Loop — Class Design](diagrams/mermaid-class.png)
*[Edit in draw.io](diagrams/mermaid-class.drawio)*

### 5.2 Key Interfaces

#### CitationRecorder

```typescript
// backend/src/modules/memory/quality/citation-recorder.ts
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { Logger } from 'pino';

export interface CitationRecordParams {
  entryId: number;
  citedBy: string;
  evidenceIds: string[];
  answerText: string;
}

export interface CitationRecordResult {
  recorded: number;
  skipped: number;
}

export interface RetrievalEvidenceRow {
  id: string;
  chunk_id: string;
  file_path: string;
  page_num: number;
  content_snippet: string;
}

export class CitationRecorder {
  constructor(
    private readonly adapter: DatabaseAdapter,
    private readonly logger: Logger,
    private readonly piiDetector: PiiDetector,
    private readonly credentialDetector: CredentialDetector,
    private readonly contentMasker: ContentMasker
  ) {}

  async record(params: CitationRecordParams): Promise<CitationRecordResult> {
    // Implementation per FSD §6.1 pseudocode
  }

  private async lookupEvidence(evidenceId: string): Promise<RetrievalEvidenceRow | null> {
    // Query retrieval_evidence table (bridge to agent-persistence schema)
  }

  private async validateChunkExists(chunkId: string): Promise<boolean> {
    // Check chunk storage (file system or chunk table)
  }

  private buildContextRef(evidence: RetrievalEvidenceRow): string {
    return `chunk:${evidence.chunk_id}|file:${evidence.file_path}|page:${evidence.page_num}`;
  }

  private async maskContext(rawContext: string): Promise<string> {
    // Apply PiiDetector + CredentialDetector + ContentMasker
  }
}
```

#### QualityScorer

```typescript
// backend/src/modules/memory/quality/quality-scorer.ts
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { Logger } from 'pino';

export interface QualityScoreDimensions {
  faithfulness: number;
  token_coverage: number;
  outcome: number;
  confidence: number;
}

export interface QualityScoreResult {
  totalScore: number;
  dimensions: QualityScoreDimensions;
}

export interface InitialScoreParams {
  entryId: number;
  answerText: string;
  citations: Citation[];
  retrievalScores: number[];
  generationConfidence: number;
}

export interface Citation {
  entry_id: number;
  cited_by: string;
  context: string;
}

export class QualityScorer {
  // Weights aligned with promotion criteria (rules.ts)
  private static readonly WEIGHTS = {
    faithfulness: 0.30,
    token_coverage: 0.25,
    outcome: 0.25,
    confidence: 0.20,
  } as const;

  constructor(
    private readonly adapter: DatabaseAdapter,
    private readonly logger: Logger,
    private readonly embeddingService: EmbeddingService // For faithfulness
  ) {}

  async scoreInitial(params: InitialScoreParams): Promise<QualityScoreResult> {
    // Implementation per FSD §6.1 pseudocode
  }

  async updateOutcome(entryId: number, outcome: 'success' | 'fail' | 'partial'): Promise<QualityScoreResult> {
    // Implementation per FSD §6.1 pseudocode
    // Emits 'quality.updated' event for CompositeScorer
  }

  private async computeFaithfulness(answerText: string, citations: Citation[]): Promise<number> {
    // Semantic similarity via embedding service
    // Returns 0-100 score
  }

  private computeTokenCoverage(answerText: string, citations: Citation[]): number {
    // % of answer tokens covered by citation contexts
    // Returns 0-100 score
  }

  private computeConfidence(retrievalScores: number[], generationConfidence: number): number {
    // Weighted avg: retrieval * 0.6 + generation * 0.4
    // Returns 0-100 score
  }

  private async upsertQualityScore(entryId: number, totalScore: number, dimensions: QualityScoreDimensions): Promise<void> {
    // Upsert quality_scores + update knowledge_entries.quality_score
  }
}
```

#### LoopMetricsService

```typescript
// backend/src/modules/memory/quality/metrics-service.ts
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

export interface LoopMetrics {
  citations_recorded: number;
  entries_scored: number;
  promotion_candidates: {
    pending: number;
    approved: number;
    rejected: number;
  };
  promote_rate: number; // percentage 0-100
  computed_at: string;
}

export class LoopMetricsService {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async getMetrics(): Promise<LoopMetrics> {
    const [citations, scored, pending, approved, rejected] = await Promise.all([
      this.adapter.getAsync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM citations'),
      this.adapter.getAsync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM quality_scores'),
      this.adapter.getAsync<{ cnt: number }>("SELECT COUNT(*) as cnt FROM kb_promotion_queue WHERE status = 'PENDING'"),
      this.adapter.getAsync<{ cnt: number }>("SELECT COUNT(*) as cnt FROM kb_promotion_queue WHERE status = 'APPROVED'"),
      this.adapter.getAsync<{ cnt: number }>("SELECT COUNT(*) as cnt FROM kb_promotion_queue WHERE status = 'REJECTED'"),
    ]);

    const approvedCount = approved?.cnt ?? 0;
    const rejectedCount = rejected?.cnt ?? 0;
    const promoteRate = (approvedCount + rejectedCount) > 0
      ? Math.round((approvedCount / (approvedCount + rejectedCount)) * 1000) / 10
      : 0;

    return {
      citations_recorded: citations?.cnt ?? 0,
      entries_scored: scored?.cnt ?? 0,
      promotion_candidates: {
        pending: pending?.cnt ?? 0,
        approved: approvedCount,
        rejected: rejectedCount,
      },
      promote_rate: promoteRate,
      computed_at: new Date().toISOString(),
    };
  }
}
```

#### QualityFactorStrategy (NEW — Extends CompositeScorer)

```typescript
// backend/src/modules/memory/evolution/strategies/QualityFactorStrategy.ts
import type { DatabaseAdapter } from '../../../../../database/adapters/DatabaseAdapter.js';
import type { KnowledgeEntry } from '../../../../models.js';
import type { ScoringStrategy, ScoreBreakdown, ScoringContext } from '../models.js';

export class QualityFactorStrategy implements ScoringStrategy {
  readonly name = 'quality_factor';
  private readonly adapter: DatabaseAdapter;

  constructor(adapter: DatabaseAdapter) {
    this.adapter = adapter;
  }

  apply(
    entry: KnowledgeEntry,
    breakdown: ScoreBreakdown,
    _ctx: ScoringContext,
  ): void {
    // quality_score is denormalized on knowledge_entries (0-100 or null)
    // Normalize to 0.5-1.5 factor: (quality_score / 100) * 0.5 + 0.5
    // Neutral (50) → 1.0, Max (100) → 1.5, Min (0) → 0.5
    const qualityScore = entry.quality_score ?? 50; // Default neutral if not scored
    const factor = (qualityScore / 100) * 0.5 + 0.5;

    // Apply as multiplicative factor to the composite
    // Add dedicated field to breakdown for transparency
    (breakdown as any).quality_factor = factor;
    breakdown.confidence *= factor; // Reuse confidence field as the quality factor multiplier
  }
}
```

> **Note:** The `QualityFactorStrategy` modifies `breakdown.confidence` as a multiplier. Alternative: add a dedicated field to `ScoreBreakdown` and update `calculateFinal` in `CompositeScorer`. Decision: extend `ScoreBreakdown` with `quality_factor` and update `calculateFinal` for clarity.

### 5.3 Design Patterns

| Pattern | Where Used | Rationale |
|---------|------------|-----------|
| **Strategy** | `CompositeScorer` strategies (`QualityFactorStrategy`, `OutcomeStrategy`, etc.) | Open/closed principle — add new scoring factors without modifying core |
| **Repository** | `CitationRecorder`, `QualityScorer`, `LoopMetricsService` encapsulate DB access | Separation of concerns; testable with mock adapters |
| **Facade** | `MemoryEngine` facade over submodules | Single entry point for memory operations |
| **Adapter (Strategy)** | `DatabaseAdapter` interface with SQLite/PostgreSQL implementations | Cross-engine parity (AC-H.8) |
| **Event-Driven** | `quality.updated` event from `QualityScorer` → `CompositeScorer` | Decouples quality update from ranking recomputation |
| **Decorator** | `ContentMasker` wraps detectors for PII masking | Composable masking pipeline |
| **Template Method** | `scanForPromotionCandidates` base query + criteria evaluation | Reusable scan logic with configurable criteria |

### 5.4 Error Handling

| Exception | HTTP Status | Error Code | When Thrown |
|-----------|-------------|------------|-------------|
| ValidationError | 400 | VALIDATION_ERROR | Invalid request body, missing required fields |
| NotFoundError | 404 | ENTRY_NOT_FOUND / PROMOTION_NOT_FOUND | Referenced entry/promotion doesn't exist |
| ConflictError | 409 | NOT_PENDING / ENTRY_ARCHIVED | Queue entry not PENDING / entry archived |
| DatabaseError | 500 | INTERNAL_ERROR | DB constraint violation, connection failure |
| MaskingError | 500 | INTERNAL_ERROR | PII/Credential detection failure (logged, fallback used) |

**Error Handling Principles:**
- All async write paths (citations, quality_scores, promotion_queue) are **fire-and-forget** — DB errors logged but don't block answer response (BRD R-8)
- Quality scoring DB errors: **retry once with exponential backoff** (100ms → 200ms)
- PII masking failures: **fallback to `[MASKED]`** — never block write (BR-PII-05)
- Unique constraint violations on citations: **count as recorded** (idempotent)

---

## 6. Integration Design

> **Prerequisite:** Business integration requirements are defined in FSD §5. This section specifies the technical implementation: protocols, timeouts, retry policies, circuit breakers, and sequence diagrams.

### 6.1 Internal Integration: Generation Service (SA4E-462) → Self-Learning Loop

| Attribute | Value |
|-----------|-------|
| Protocol | Internal TypeScript function call / message queue |
| Timeout | N/A (async fire-and-forget) |
| Retry Policy | N/A (non-blocking) |
| Circuit Breaker | N/A |

**Sequence Diagram:**

![API Sequence - Answer to Loop](diagrams/api-sequence-answer-to-loop.png)
*[Edit in draw.io](diagrams/api-sequence-answer-to-loop.drawio)*

**Data Mapping:**

| Loop Field | Generation Service Field | Transformation |
|------------|--------------------------|----------------|
| entry_id | answer.entry_id | Pass-through |
| cited_by | session_id | Pass-through |
| evidence_ids | answer.evidenceIds | Pass-through |
| answer_text | answer.text | Pass-through |
| retrieval_scores | answer.retrievalScores | Pass-through |
| generation_confidence | answer.confidence | Pass-through |

### 6.2 Internal Integration: Hybrid Retrieval (SA4E-461) → retrieval_evidence

| Attribute | Value |
|-----------|-------|
| Protocol | DB write (via AgentPersistenceService) |
| Timeout | 5s |
| Retry Policy | 3 retries, exponential backoff |
| Circuit Breaker | N/A |

> **Note:** `retrieval_evidence` is populated by `AgentPersistenceService.recordEvidence()` during agent runs. The citation recorder must bridge from this table (project-scoped, UUID PK) to KB `knowledge_entries` (integer PK). A mapping view or cross-reference table is needed (FSD OI-2).

### 6.3 Internal Integration: Composite Scorer ↔ quality_scores

| Attribute | Value |
|-----------|-------|
| Protocol | DB read (CompositeScorer) / Event bus (quality.updated) |
| Timeout | 100ms (DB read) |
| Retry Policy | N/A |
| Circuit Breaker | N/A |

**Sequence Diagram:**

![API Sequence - Quality to Ranking](diagrams/api-sequence-quality-to-ranking.png)
*[Edit in draw.io](diagrams/api-sequence-quality-to-ranking.drawio)*

![Promotion Queue — Lifecycle State Machine](diagrams/mermaid-state.png)
*[Edit in draw.io](diagrams/mermaid-state.drawio)*

### 6.4 External Integration: MCP Tools (mem_outcome, mem_promote)

| Attribute | Value |
|-----------|-------|
| Protocol | MCP JSON-RPC over stdio / HTTP |
| Timeout | 30s |
| Retry Policy | Client-side (MCP client) |
| Circuit Breaker | N/A |

**Data Mapping:**

| Loop Field | MCP Tool Field | Direction |
|------------|----------------|-----------|
| entry_id | mem_outcome.entry_id | Receive |
| outcome | mem_outcome.outcome | Receive (success/fail/partial) |
| note | mem_outcome.note | Receive |
| (trigger) | mem_promote (no args) | Receive |

### 6.5 Internal Integration: Masking Primitives (Wave-1')

| Attribute | Value |
|-----------|-------|
| Protocol | In-process TypeScript library call |
| Timeout | 100ms |
| Retry Policy | N/A |
| Circuit Breaker | N/A |

**Masking Pipeline:**

```typescript
async function maskText(text: string): Promise<string> {
  const piiDetections = piiDetector.detect(text);
  const credDetections = credentialDetector.detect(text);
  const allDetections = [...piiDetections, ...credDetections];
  return contentMasker.applyMasking(text, allDetections, 'SYSTEM', 'FULL', false);
}
```

**Applied At:**
- `CitationRecorder.record()` → before `citations.context` insert
- `QualityScorer.upsertQualityScore()` → before `quality_scores.dimensions` upsert (defense-in-depth)
- `PromotionScanner.queueCandidates()` → before `kb_promotion_queue.reason` insert
- `Admin Review Service` → before `review_comment` insert
- All loop log output → before logging

---

## 7. Security Design

> **Prerequisite:** Business security requirements (roles, permissions, data classification, audit needs) are defined in FSD §7. This section specifies the technical implementation.

### 7.1 Authentication

- **Internal endpoints** (1-4 in §3.1): Service-to-service, no JWT. Trusted internal network.
- **Admin endpoints** (5-8 in §3.1): JWT Bearer token with `wid` claim → `workspaceId` (existing `jwt-auth.ts` middleware)
- **MCP Tools**: Authenticated via MCP server transport (existing)

### 7.2 Authorization

| Role | Endpoints | Permissions |
|------|-----------|-------------|
| KB Consumer (User) | `mem_outcome` MCP tool | Submit outcome feedback for own entries |
| KB Curator / Admin | GET/POST /admin/kb/promotion-queue*, GET /admin/kb/loop-metrics | Full promotion queue access, metrics view |
| System (Internal) | Internal endpoints 1-4 | Write citations, quality_scores, promotion_queue |
| Anonymous | None | No access |

### 7.3 Data Protection

| Data Type | At Rest | In Transit | In Logs |
|-----------|---------|------------|---------|
| citations.context | Plain (masked) | TLS 1.2+ | Masked (PII-free) |
| quality_scores.dimensions | Plain (JSON) | TLS 1.2+ | Masked (defense-in-depth) |
| kb_promotion_queue.reason | Plain (masked) | TLS 1.2+ | Masked (PII-free) |
| kb_promotion_queue.review_comment | Plain (masked) | TLS 1.2+ | Masked (PII-free) |
| knowledge_entries.quality_score | Plain | TLS 1.2+ | Visible to curators |
| retrieval_evidence.content_snippet | Plain (masked at write) | TLS 1.2+ | Masked |

> **Note:** All loop writes pass through masking pipeline (§6.5) before persistence. No encryption at rest required beyond DB-level (PostgreSQL TDE / SQLite file perms).

### 7.4 Input Validation

| Field | Validation | Sanitization |
|-------|------------|--------------|
| entry_id | Integer > 0, FK exists | N/A |
| cited_by | Non-empty string, max 255 | Trim |
| evidence_ids | Array of strings, max 100 items | N/A |
| answer_text | Non-empty string, max 50000 | Trim |
| review_comment | Max 1000 chars | PII masking + trim |
| cooldown_days | Integer 1-365 | Clamp to range |
| outcome | Enum: success/fail/partial | N/A |

---

## 8. Performance & Scalability

> **Prerequisite:** Business NFR targets (response time, availability, scalability expectations) are defined in FSD §8. This section specifies how to achieve those targets.

### 8.1 Caching Strategy

| Cache | What | TTL | Eviction | Technology |
|-------|------|-----|----------|------------|
| QualityScore Cache | Recent quality_scores reads (entry_id → score) | 5 min | LRU (max 1000) | In-memory (Map) |
| Promotion Candidate Cache | Scan results (entry_ids) | 1 hour | TTL | In-memory (Map) |
| Composite Score Cache | Computed composite scores per entry | 10 min | LRU (max 5000) | In-memory (Map) |
| Masking Config Cache | PiiDetector/CredentialDetector configs | 1 hour | TTL | In-memory (existing ConfigCacheService) |

> **Note:** Caches are invalidated on relevant writes (quality update, promotion queue change).

### 8.2 Connection Pooling

| Resource | Min | Max | Timeout | Idle Timeout |
|----------|-----|-----|---------|--------------|
| SQLite (dev/test) | 1 | 5 | 30s | 60s |
| PostgreSQL (prod) | 5 | 20 | 30s | 300s |

> **Implementation:** Uses existing `DatabaseAdapter` connection management. SQLite uses better-sqlite3 with WAL mode. PostgreSQL uses pg.Pool.

### 8.3 Performance Targets

| Operation | Target | Measurement |
|-----------|--------|-------------|
| Citation recording (async) | < 500ms p95 | Internal timer from dispatcher call to DB commit |
| Quality scoring (initial) | < 1000ms p95 | Includes faithfulness embedding call |
| Outcome feedback update | < 200ms p95 | QualityScorer.updateOutcome() |
| Promotion scanner (full scan ~34K) | < 30 seconds | Cron job duration |
| Admin queue list API (50 items) | < 200ms p95 | HTTP response time |
| Loop metrics API | < 100ms p95 | HTTP response time |
| Answer API latency impact | < 50ms | Diff with/without loop async writes |

### 8.4 Horizontal Scaling Approach

- **Stateless backend**: Multiple Hono server instances behind load balancer
- **Database**: PostgreSQL read replicas for read-heavy operations (search, metrics)
- **Async writes**: Fire-and-forget pattern naturally handles burst load
- **Promotion scanner**: Single instance (cron) — not scaled horizontally to avoid duplicate queue entries

---

## 9. Monitoring & Observability

### 9.1 Logging Standards

| Log Event | Level | Fields | Destination |
|-----------|-------|--------|-------------|
| Citation recorded | INFO | entry_id, cited_by, evidence_ids_count, recorded, skipped, duration_ms | Pino (stdout/file) |
| Citation skipped | WARN | entry_id, evidence_id, reason (unmapped/validation_failed) | Pino |
| Quality score computed | INFO | entry_id, total_score, dimensions, trigger (initial/outcome), duration_ms | Pino |
| Quality score update | INFO | entry_id, old_score, new_score, outcome, duration_ms | Pino |
| Promotion candidate queued | INFO | promotion_id, entry_id, criteria_met, score | Pino |
| Promotion approved | INFO | promotion_id, entry_id, old_scope, new_scope, reviewer | Pino |
| Promotion rejected | INFO | promotion_id, entry_id, cooldown_until, reviewer | Pino |
| PII/Secret masked | INFO | table, field, detected_type, masked_value | Pino (audit) |
| Masking failure | WARN | table, field, error, fallback_used | Pino |
| Loop metrics computed | DEBUG | citations_recorded, entries_scored, promote_rate | Pino |

**Log Format:** Structured JSON (Pino default) with `timestamp`, `level`, `service: 'self-learning-loop'`, and event-specific fields.

### 9.2 Metrics

| Metric | Type | Description | Alert Threshold |
|--------|------|-------------|-----------------|
| citations_recorded_total | Counter | Total citations written | N/A |
| quality_scores_computed_total | Counter | Total quality scores computed | N/A |
| promotion_candidates_queued_total | Counter | Total candidates queued | N/A |
| promotion_approved_total | Counter | Total promotions approved | N/A |
| promotion_rejected_total | Counter | Total promotions rejected | N/A |
| citation_recording_latency_ms | Histogram | Citation recording duration | p95 > 500ms |
| quality_scoring_latency_ms | Histogram | Quality scoring duration | p95 > 1000ms |
| promotion_scan_duration_ms | Histogram | Full promotion scan duration | > 30s |
| loop_metrics_query_latency_ms | Histogram | Metrics API latency | p95 > 100ms |
| pii_masking_triggered_total | Counter | PII/Secret detections in loop | > 10/min (security alert) |
| promotion_candidates_pending | Gauge | Current PENDING queue size | > 100 (queue backlog) |

### 9.3 Health Checks

| Endpoint | Checks | Expected Response |
|----------|--------|-------------------|
| /health | DB connectivity, MCP server reachable | 200 OK { "status": "healthy" } |
| /health/ready | All loop components initialized | 200 OK { "ready": true } |

---

## 10. Deployment

### 10.1 Environment Configuration

| Property | DEV | SIT | UAT | PROD |
|----------|-----|-----|-----|------|
| DB Engine | SQLite | PostgreSQL | PostgreSQL | PostgreSQL |
| DB Name | .code-intel/knowledge.db | sa4e_db_sit | sa4e_db_uat | sa4e_db |
| Promotion Scan Schedule | Disabled (manual) | 6 hours | 6 hours | 6 hours |
| Auto-Approve | false | false | false | false |
| Masking Enabled | true | true | true | true |
| Metrics Enabled | true | true | true | true |
| Log Level | DEBUG | INFO | INFO | WARN |

### 10.2 Feature Flags

| Flag | Default | Description |
|------|---------|-------------|
| self_learning_loop.enabled | true | Master switch for entire loop |
| self_learning_loop.citations | true | Enable citation recording |
| self_learning_loop.quality_scoring | true | Enable quality scoring |
| self_learning_loop.promotion_queue | true | Enable promotion scanner + queue |
| self_learning_loop.faithfulness_embedding | true | Use embedding for faithfulness (fallback to heuristic if false) |
| self_learning_loop.pii_masking | true | Enable PII/Secret masking on all loop writes |

### 10.3 Rollback Strategy

1. **Feature Flags**: Disable `self_learning_loop.enabled` → immediately stops all loop writes
2. **Database**: No schema changes are destructive (only additive indexes). Rollback = drop indexes.
3. **Data**: Loop tables (`citations`, `quality_scores`, `kb_promotion_queue`) can be truncated if needed (no FK dependencies from other tables except `knowledge_entries` which is parent).
4. **Deployment**: Blue-green deploy with health check verification before traffic switch.

### 10.4 Runtime Profile (for UG Evidence)

| Attribute | Value |
|-----------|-------|
| Start Command | `npm run start:backend` (runs `tsx backend/src/index.ts`) |
| Ports | Backend: 3000 (HTTP), MCP: 9181 (stdio/HTTP) |
| Health Endpoint | `GET /health` → { "status": "healthy" } |
| Config File | `.env` (DB_URL, LOG_LEVEL, FEATURE_FLAGS) |
| Detect Running Instance | `curl -s http://localhost:3000/health` or `lsof -ti:3000` |

### 10.5 Screen Inventory (for UG Evidence)

| Screen Name | Route/Path | Description |
|-------------|------------|-------------|
| KB Promotion Queue (Admin) | /admin/kb/promotion-queue | Data grid of PENDING/APPROVED/REJECTED candidates |
| KB Loop Metrics Dashboard (Admin) | /admin/kb/loop-metrics | 4 metric cards + refresh button |
| KB Entry Detail (Quality) | /admin/kb/entries/{id} | Shows quality_score, citations count, promotion history |

### 10.6 Feature Verification Points

| Feature | Verification Method |
|---------|---------------------|
| Citation Recording | `SELECT COUNT(*) FROM citations` > 0 after real Q&A session |
| Quality Scoring | `SELECT total_score, dimensions FROM quality_scores` shows varying scores |
| Promotion Queue | `SELECT * FROM kb_promotion_queue WHERE status='PENDING'` returns candidates |
| Admin Approve | POST /admin/kb/promotion-queue/{id}/approve → entry scope = PROJECT |
| Admin Reject | POST /admin/kb/promotion-queue/{id}/reject → cooldown_until set |
| Outcome Feedback | `mem_outcome` MCP tool → quality_score changes → composite ranking changes |
| Loop Metrics | GET /admin/kb/loop-metrics returns 4 metrics |
| PII Masking | Insert citation with email → stored as `[REDACTED:EMAIL]` |

---

## 11. Testing Strategy

### 11.1 Test Structure

| Test Type | Location | Framework | Focus |
|-----------|----------|-----------|-------|
| Unit Tests | `backend/src/modules/memory/quality/__tests__/` | Vitest | CitationRecorder, QualityScorer, MetricsService, QualityFactorStrategy |
| Integration Tests | `backend/src/modules/memory/quality/__tests__/` | Vitest | Full loop: citation → quality → promotion → outcome |
| Parity Tests | `backend/tests/integration/` | Vitest | SQLite vs PostgreSQL behavior |
| Property-Based Tests | `backend/src/modules/memory/quality/__tests__/` | fast-check | Scoring weight invariants, masking idempotence |
| E2E API Tests | `backend/tests/e2e/` | Vitest + fetch | Admin endpoints, MCP tools |

### 11.2 Key Test Scenarios (from FSD §10)

| Test ID | Scenario | Priority |
|---------|----------|----------|
| TC-01 | Citation recording with valid evidenceIds | High |
| TC-02 | Citation recording with invalid evidenceId (fabrication prevention) | High |
| TC-03 | Citation recording with PII in snippet | High |
| TC-04 | Quality scoring initial — varying signals produce different scores | High |
| TC-05 | Quality scoring — outcome update changes score + ranking | High |
| TC-06 | Promotion scanner — candidate meets 2 criteria → queued | High |
| TC-07 | Promotion scanner — candidate meets 1 criterion → NOT queued | High |
| TC-08 | Promotion scanner — cooldown exclusion | High |
| TC-09 | Admin approve — scope updated | High |
| TC-10 | Admin reject — cooldown set | High |
| TC-11 | Admin reject — default cooldown (30 days) | Medium |
| TC-12 | Loop metrics API — all four metrics | High |
| TC-13 | SQLite/PostgreSQL parity — citation write | High |
| TC-14 | SQLite/PostgreSQL parity — approve/reject | High |
| TC-15 | Before/after ranking proof | High |
| TC-16 | PII masking — email in citation context | High |
| TC-17 | PII masking — API key in review_comment | High |
| TC-18 | Concurrent citation recording (50 parallel) | Medium |
| TC-19 | Promotion scanner performance (34K entries) | Medium |
| TC-20 | Quality scoring performance (10 citations) | Medium |

### 11.3 E2E Test Architecture

**Framework & Language:**
- **Framework**: vitest (E2E-API) + Playwright (E2E-UI)
- **Language**: TypeScript (match project's main language)
- **API test client**: fetch / Hono `app.request()` against running server

**Test Structure:**
- Unit tests: `backend/src/**/*.test.ts`
- Integration tests: `backend/tests/integration/*.it.test.ts`
- E2E-API tests: `backend/tests/e2e/*.e2e.test.ts`
- E2E-UI tests: `backend/tests/e2e/*.ui.e2e.test.ts` (Playwright)

**Reusable Components:**
- **E2E Setup**: Shared server start, DB seed, auth token generation (`backend/tests/e2e/setup/`)
- **Helpers**: Login, navigate, click, wait, assert (from shared setup)
- **Fixtures**: Test data fixtures for knowledge_entries, citations, quality_scores

**E2E-API Test Design for Self-Learning Loop:**
- File: `self-learning-loop.e2e.test.ts`
- Test cases: TC-01 through TC-20 (API-level)
- Auth setup: Admin JWT from test helper
- Data cleanup: Truncate loop tables after each test suite

**E2E-UI Test Design:**
- File: `self-learning-loop.ui.e2e.test.ts`
- New helpers needed: Promotion queue navigation, metric card assertion
- Reused helpers: Admin login, table sorting/filtering
- CSS Selectors: `[data-testid="promotion-queue-table"]`, `[data-testid="metric-citations"]`, etc.

---

## 12. Migration & Rollback

### 12.1 Migration Execution Plan

1. **Pre-deploy**: Verify feature flags off in target environment
2. **Deploy**: Deploy code with feature flags off
3. **Migrate**: Run migration scripts (V1-V4) via `npm run db:migrate`
4. **Validate**: Run parity test suite (SQLite + PostgreSQL)
5. **Enable**: Turn on feature flags gradually (citations → quality → promotion → metrics)
6. **Monitor**: Watch loop metrics, error rates, latency
7. **Full Enable**: All flags on after 24h stable

### 12.2 Rollback Procedure

| Trigger | Action | Time |
|---------|--------|------|
| Critical bug in citation recording | Disable `self_learning_loop.citations` | < 1 min |
| Quality scoring producing constant scores | Disable `self_learning_loop.quality_scoring` | < 1 min |
| Promotion queue spam | Disable `self_learning_loop.promotion_queue` | < 1 min |
| PII leakage detected | Disable `self_learning_loop.pii_masking` + investigate | < 5 min |
| Data corruption | Truncate loop tables + disable all flags | < 10 min |

---

## 13. Traceability Matrix (FSD FR → TDD Components)

| FSD Section | Functional Requirement | TDD Component | Implementation File |
|-------------|------------------------|---------------|---------------------|
| §3.1 (UC-001) | Citation Recording | CitationRecorder | `quality/citation-recorder.ts` |
| §3.2 (UC-002) | Quality Scoring | QualityScorer | `quality/quality-scorer.ts` |
| §3.3 (UC-003) | Promotion Queue & Admin Review | PromotionScanner (extended), Admin Review Service (extended) | `promotion/scan-queue.ts`, `admin/kb-admin.service.ts` |
| §3.4 (UC-004) | Feedback Loop & Ranking | QualityFactorStrategy, QualityScorer event emission | `evolution/strategies/QualityFactorStrategy.ts`, `quality/quality-scorer.ts` |
| §3.5 (UC-005) | Loop Metrics | LoopMetricsService | `quality/metrics-service.ts` |
| §3.6 (UC-006) | PII/Secret Protection | Masking Pipeline (reused) | `masking/` (detectors + masker) |
| §6.1 | Answer → Citation → Quality Process | Dispatcher wiring | `dispatchers/search-tags.ts`, `dispatchers/analytics.ts` |
| §6.2 | Promotion Scanner | PromotionScanner (extended) | `promotion/scan-queue.ts` |
| §6.3 | Admin Review | Admin Review Service (extended) | `admin/kb-admin.service.ts` |

---

## 14. Appendix

### 14.1 Diagrams

| Diagram | File | Section |
|---------|------|---------|
| Architecture Overview | `diagrams/architecture.drawio` + `.png` | §2.1 |
| Component Diagram | `diagrams/component.drawio` + `.png` | §2.2 |
| Deployment Diagram | `diagrams/deployment.drawio` + `.png` | §2.3 |
| API Sequence - Answer to Loop | `diagrams/api-sequence-answer-to-loop.drawio` + `.png` | §6.1 |
| API Sequence - Quality to Ranking | `diagrams/api-sequence-quality-to-ranking.drawio` + `.png` | §6.3 |
| Database Schema | `diagrams/db-schema.drawio` + `.png` | §4.1 |
| Class Diagram | `diagrams/class-diagram.drawio` + `.png` | §5.1 |
| Architecture Data Flow (detail) | `diagrams/mermaid-architecture.drawio` + `.png` | §2.1 |
| Answer-to-Quality Sequence (detail) | `diagrams/mermaid-sequence.drawio` + `.png` | §2.4 |
| Class Design (detail) | `diagrams/mermaid-class.drawio` + `.png` | §5.1 |
| Promotion Lifecycle State Machine | `diagrams/mermaid-state.drawio` + `.png` | §6.3 |

### 14.2 Open Issues (from FSD §11)

| # | Issue | Owner | Target Date | Status |
|---|-------|-------|-------------|--------|
| OI-1 | CompositeScorer must include quality_score as ranking factor (QualityFactorStrategy) | SA Agent | Before DEV start | **Resolved in this TDD** |
| OI-2 | Confirm `retrieval_evidence` table schema matches citation needs | SA Agent | Before DEV start | **Documented — bridge needed** |
| OI-3 | Define faithfulness computation method (embedding model, similarity threshold) | SA Agent | Before DEV start | **Designed — cosine similarity via embedding service** |
| OI-4 | Verify SQLite/PostgreSQL DialectHelper covers all new queries | DEV Agent | During implementation | Open |
| OI-5 | Determine promotion scanner cron schedule (default 6h?) | SM / Ops | Before Phase 5 | **Default 6h in this TDD** |
| OI-6 | Define admin notification channels (email, Slack, in-app) | SM / DevOps | Before Phase 5 | Open |

### 14.3 Glossary

| Term | Definition |
|------|------------|
| Self-learning loop | The cycle answer → citation → quality score → ranking → promotion, through which the KB improves from real usage |
| Citation | A stored record linking an answer to the KB entry/chunk/file/page actually used to support it |
| Quality score | Composite quality of a KB entry computed from faithfulness, token-coverage, outcome and confidence signals |
| Promotion | Raising a KB entry's scope (e.g. USER → PROJECT) so it becomes visible to a wider audience; always admin-reviewed |
| Cooldown | Period after a REJECTED promotion during which the entry cannot be re-proposed |
| Composite score | `CompositeScorer` output: temporal × confidence × outcome × superseded × quality_factor — the ranking signal consumed by retrieval |
| Evidence IDs | Array of chunk/file/page identifiers returned by retrieval, stored in `retrieval_evidence` table, used as citation source |
| PII Detector | Wave-1' primitive (`PiiDetector`) for detecting personally identifiable information |
| Credential Detector | Wave-1' primitive (`CredentialDetector`) for detecting secrets/credentials |
| DialectHelper | Existing utility for SQLite/PostgreSQL SQL dialect differences |

---

*End of TDD — SA4E-474 v1.0 (SA Agent, 2026-12-22). Next phase: QA Test Planning (STP/STC) after SM review.*

## Addendum 2026-12-24 — thiết kế as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Module: `M/self-learning/* (SelfLearningService, QualityScoreWriter, SelfLearningStats), M/promotion/scan-queue.ts, M/generation/GenerationAnswerStage.ts, admin KB Quality page` (`M/` = `backend/src/modules/memory/`).
- Wave B2 (684355d4).
- Mọi tính năng kbRag đọc cấu hình qua `getKbRag()` (không đọc `process.env` trực tiếp); thứ tự ưu tiên env > admin > default.

![Luồng cấu hình kbRag](diagrams/kbrag-config-flow.png)

### Diagram Index (Addendum)

| # | Diagram | Image | Source (editable) |
|---|---|---|---|
| 1 | Luồng cấu hình kbRag (màn hình → PATCH → history/audit → EventBus → store → tính năng) | [kbrag-config-flow.png](diagrams/kbrag-config-flow.png) | [kbrag-config-flow.drawio](diagrams/kbrag-config-flow.drawio) |

