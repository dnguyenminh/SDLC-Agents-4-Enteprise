# Functional Specification Document (FSD)

## SDLC-Agents-4-Enterprise — SA4E-474: [P2] Self-Learning Loop: Bật citations + quality_scores + kb_promotion_queue (cơ chế tự học)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-474 |
| Title | [P2] Self-Learning Loop: Bật citations + quality_scores + kb_promotion_queue (cơ chế tự học) |
| Author | BA Agent (draft) / TA Agent (technical enrichment) |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related BRD | documents/SA4E-474/BRD.md |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent | Initiate document — auto-generated from BRD and Jira tickets |
| 1.1 | 2026-12-22 | TA Agent | Technical enrichment: API contracts, pseudocode, integration specs, data model verification, NFR quantification, security details, error codes, test scenarios |

---

## 1. Introduction

### 1.1 Purpose

This Functional Specification Document (FSD) specifies the functional requirements for **SA4E-474: Self-Learning Loop** — connecting the existing but dormant self-learning mechanism of the Knowledge Base (KB) in SDLC-Agents-4-Enterprise. The three core tables of the loop (`citations`, `quality_scores`, `kb_promotion_queue`) exist in the schema, the promotion service exists, and the MCP tools for outcome feedback exist, yet all three tables hold 0 rows in production. This FSD defines how to wire the existing components so that every answer records real citations, every answered entry receives a quality score from real signals, qualifying entries enter a human-reviewed promotion queue, and outcome feedback closes the loop by adjusting quality scores and composite ranking.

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

### 1.3 Definitions & Acronyms

| Term | Definition |
|------|------------|
| Self-learning loop | The cycle answer → citation → quality score → ranking → promotion, through which the KB improves from real usage |
| Citation | A stored record linking an answer to the KB entry/chunk/file/page actually used to support it |
| Quality score | Composite quality of a KB entry computed from faithfulness, token-coverage, outcome and confidence signals |
| Promotion | Raising a KB entry's scope (e.g. USER → PROJECT) so it becomes visible to a wider audience; always admin-reviewed |
| Cooldown | Period after a REJECTED promotion during which the entry cannot be re-proposed |
| Composite score | `CompositeScorer` output: temporal × confidence × outcome × superseded — the ranking signal consumed by retrieval |
| Evidence IDs | Array of chunk/file/page identifiers returned by retrieval, stored in `retrieval_evidence` table, used as citation source |
| PII Detector | Wave-1' primitive (`PiiDetector`) for detecting personally identifiable information |
| Credential Detector | Wave-1' primitive (`CredentialDetector`) for detecting secrets/credentials |
| DialectHelper | Existing utility for SQLite/PostgreSQL SQL dialect differences |

### 1.4 References

| Document | Location |
|----------|----------|
| BRD | documents/SA4E-474/BRD.md |
| Epic BRD (wave map, traceability, metric M18) | documents/SA4E-459/BRD.md |
| Implementation Plan §3.5.10 + §3.5.11 | documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md |
| Workstream Status + DB Baseline | documents/KB-RAG-PIPELINE/STATUS.json |
| Promotion Rules (threshold 70) | backend/src/modules/memory/promotion/rules.ts |
| Admin Review Flow | backend/src/admin/services/kb-admin.service.ts |
| Composite Scorer | backend/src/modules/memory/evolution/CompositeScorer.ts |
| Architecture Reference | documents/architecture/TECH-REF.md |
| Jira Ticket | https://jiraassist.atlassian.net/browse/SA4E-474 |

---

## 2. System Overview

### 2.1 System Context Diagram

```xml
<mxfile>
  <diagram name="System Context - Self-Learning Loop">
    <mxGraphModel dx="1160" dy="720" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <!-- User / KB Consumer -->
        <mxCell id="user" value="KB Consumer / User" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=12;" vertex="1" parent="1">
          <mxGeometry x="50" y="200" width="140" height="60" as="geometry" />
        </mxCell>
        <!-- KB Curator / Admin -->
        <mxCell id="curator" value="KB Curator / Admin" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;fontSize=12;" vertex="1" parent="1">
          <mxGeometry x="50" y="400" width="140" height="60" as="geometry" />
        </mxCell>
        <!-- Answer Generation (SA4E-462) -->
        <mxCell id="gen" value="Generation Service\n(SA4E-462)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="250" y="100" width="160" height="80" as="geometry" />
        </mxCell>
        <!-- Hybrid Retrieval (SA4E-461) -->
        <mxCell id="retrieval" value="Hybrid Retrieval\n(SA4E-461)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="250" y="250" width="160" height="80" as="geometry" />
        </mxCell>
        <!-- Citation Recorder (NEW) -->
        <mxCell id="citation" value="Citation Recorder\n(NEW: quality/citation-recorder.ts)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="480" y="100" width="180" height="80" as="geometry" />
        </mxCell>
        <!-- Quality Scorer (NEW) -->
        <mxCell id="quality" value="Quality Scorer\n(NEW: quality/quality-scorer.ts)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="480" y="250" width="180" height="80" as="geometry" />
        </mxCell>
        <!-- Composite Scorer (EXISTING) -->
        <mxCell id="composite" value="Composite Scorer\n(EXISTING: evolution/CompositeScorer.ts)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#303F9F;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="720" y="100" width="180" height="80" as="geometry" />
        </mxCell>
        <!-- Promotion Scanner (EXISTING) -->
        <mxCell id="scanner" value="Promotion Scanner\n(EXISTING: promotion/scan-queue.ts)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#303F9F;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="720" y="250" width="180" height="80" as="geometry" />
        </mxCell>
        <!-- Admin Review Service (EXISTING) -->
        <mxCell id="admin" value="Admin Review Service\n(EXISTING: kb-admin.service.ts)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#303F9F;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="960" y="250" width="180" height="80" as="geometry" />
        </mxCell>
        <!-- Database -->
        <mxCell id="db" value="PostgreSQL / SQLite\n(sa4e_db / sa4e_db_uat)" style="shape=cylinder;whiteSpace=wrap;html=1;fillColor=#F5F5F5;strokeColor=#616161;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="480" y="420" width="180" height="100" as="geometry" />
        </mxCell>
        <!-- MCP Tools -->
        <mxCell id="mcp" value="MCP Tools\nmem_outcome / mem_promote" style="shape=hexagon;whiteSpace=wrap;html=1;fillColor=#E0F2F1;strokeColor=#00695C;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="720" y="420" width="160" height="80" as="geometry" />
        </mxCell>
        <!-- Metrics / CLI -->
        <mxCell id="metrics" value="Metrics / Admin CLI\n(NEW exposure)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="960" y="100" width="160" height="80" as="geometry" />
        </mxCell>
        <!-- Edges -->
        <mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#2E7D32;strokeWidth=2;endArrow=block;" value="" edge="1" parent="1" source="user" target="gen">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e2" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#E65100;strokeWidth=2;endArrow=block;" value="retrieves context" edge="1" parent="1" source="gen" target="retrieval">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e3" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#C2185B;strokeWidth=2;endArrow=block;" value="answer + evidenceIds" edge="1" parent="1" source="gen" target="citation">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e4" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#C2185B;strokeWidth=2;endArrow=block;" value="answer + signals" edge="1" parent="1" source="gen" target="quality">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e5" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#C2185B;strokeWidth=2;endArrow=block;" value="writes citations" edge="1" parent="1" source="citation" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e6" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#C2185B;strokeWidth=2;endArrow=block;" value="writes quality_scores" edge="1" parent="1" source="quality" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e7" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#303F9F;strokeWidth=2;endArrow=block;" value="reads quality_scores" edge="1" parent="1" source="composite" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e8" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#303F9F;strokeWidth=2;endArrow=block;" value="updates ranking" edge="1" parent="1" source="composite" target="retrieval">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e9" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#303F9F;strokeWidth=2;endArrow=block;" value="scans candidates" edge="1" parent="1" source="scanner" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e10" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#303F9F;strokeWidth=2;endArrow=block;" value="writes kb_promotion_queue" edge="1" parent="1" source="scanner" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e11" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#303F9F;strokeWidth=2;endArrow=block;" value="reads queue" edge="1" parent="1" source="admin" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e12" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#303F9F;strokeWidth=2;endArrow=block;" value="approve/reject" edge="1" parent="1" source="admin" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e13" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;" value="reviews queue" edge="1" parent="1" source="curator" target="admin">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e14" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#00695C;strokeWidth=2;endArrow=block;" value="outcome feedback" edge="1" parent="1" source="mcp" target="quality">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e15" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#00695C;strokeWidth=2;endArrow=block;" value="promote trigger" edge="1" parent="1" source="mcp" target="scanner">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e16" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#C2185B;strokeWidth=2;endArrow=block;" value="exposes metrics" edge="1" parent="1" source="metrics" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e17" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;" value="queries metrics" edge="1" parent="1" source="curator" target="metrics">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### 2.2 System Architecture

The Self-Learning Loop integrates into the existing KB RAG Pipeline architecture as follows:

**Core Components (Existing — Reused):**
1. **Hybrid Retrieval (SA4E-461)** — Returns source-labelled context with `evidenceIds` (chunk/file/page) stored in `retrieval_evidence` table
2. **Generation Service (SA4E-462)** — Produces answers with real citations referencing `evidenceIds`
3. **Composite Scorer** (`backend/src/modules/memory/evolution/CompositeScorer.ts`) — Computes composite ranking: `temporal × confidence × outcome × superseded`
4. **Promotion Rules** (`backend/src/modules/memory/promotion/rules.ts`) — Criteria: citations ≥ 2 (+30), access_count ≥ 5 (+25), quality_score ≥ 70 (+25), cross-agent cites ≥ 2 (+20); `minCriteriaMet = 2`
5. **Promotion Scanner** (`backend/src/modules/memory/promotion/scan-queue.ts`) — Scans `knowledge_entries` scope='USER', not archived, age ≥ 24h, excludes PENDING/APPROVED; writes to `kb_promotion_queue`
6. **Admin Review Service** (`backend/src/admin/services/kb-admin.service.ts:31-44`) — Approve/reject with cooldown on `kb_promotion_queue`
6. **MCP Tools** — `mem_outcome` (success/fail/partial) and `mem_promote` for outcome feedback and manual promotion trigger
7. **Masking Primitives** — `PiiDetector` and `CredentialDetector` from Wave-1' for PII/secret protection

**New Components (SA4E-474 — To Be Implemented):**
1. **Citation Recorder** (`backend/src/modules/memory/quality/citation-recorder.ts`) — De-stubs `handleCitations` in `dispatchers/search-tags.ts:72-80`; writes `citations` rows from `evidenceIds` / `retrieval_evidence`
2. **Quality Scorer** (`backend/src/modules/memory/quality/quality-scorer.ts`) — Computes `quality_scores.total_score` + `dimensions` JSON from faithfulness, token-coverage, outcome, confidence signals
3. **Metrics Exposure** — Admin/CLI queryable counters: citations recorded, entries scored, promotion candidates, promote rate
4. **Dispatcher Integration** — Wire citation recorder and quality scorer into the answer generation flow (async, non-blocking)

**Data Stores:**
- `knowledge_entries` (34,564 rows) — KB corpus
- `citations` (0 rows → target >0) — Answer-to-source links
- `quality_scores` (0 rows → target >0, varying scores) — Per-entry quality
- `kb_promotion_queue` (0 rows → target >0 valid candidates) — Promotion review queue
- `retrieval_evidence` — Maps `evidenceIds` to chunk/file/page (source for citations)

**Async Processing Pattern:**
All write paths (citations, quality_scores, promotion queue) follow the existing async/throttled pattern from `dispatchers/search-tags.ts:30-50` (retag queue) — never block the answer response.

---

## 3. Functional Requirements

### 3.1 Feature: Citation Recording

**Source:** BRD US-1, AC-H.1, S-1

#### 3.1.1 Description

Every generated answer must record citations that map back to the actual chunk/file/page used. The citation source is the context actually used during generation (from `evidenceIds` → `retrieval_evidence`), never fabricated from generation text alone. Citations whose source cannot be mapped to a real chunk/file/page are not written (fabrication prevention).

#### 3.1.2 Use Case

**Use Case ID:** UC-001
**Actor:** System (automatic, triggered by answer generation)
**Preconditions:** 
- Answer generated by Generation Service (SA4E-462)
- `evidenceIds` available from retrieval context
- `retrieval_evidence` table populated with chunk/file/page mappings
**Postconditions:**
- `citations` table has ≥1 new row per answer sentence supported by context
- Each citation's `context` field resolves to real chunk/file/page
- No citation points to non-existent chunk/file/page

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | | Generation Service | Completes answer generation; returns answer text + `evidenceIds` array |
| 2 | | Dispatcher (search-tags) | Receives answer + `evidenceIds`; invokes Citation Recorder |
| 3 | | Citation Recorder | For each `evidenceId`: looks up `retrieval_evidence` → chunk_id, file_path, page_num |
| 4 | | Citation Recorder | Validates chunk/file/page exists in storage (fabrication check) |
| 4a | | Citation Recorder | If validation fails: skip this evidenceId (do not write citation) |
| 5 | | Citation Recorder | Applies PII/Credential masking to context snippet (Wave-1' primitives) |
| 6 | | Citation Recorder | Inserts row into `citations`: entry_id, cited_by (session/agent), context (masked snippet + chunk/file/page ref), created_at |
| 7 | | Citation Recorder | Returns count of citations recorded |
| 8 | | Dispatcher | Continues async processing (non-blocking) |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | `evidenceIds` empty or missing | Skip citation recording; log warning; continue |
| AF-2 | `retrieval_evidence` lookup returns no mapping for an `evidenceId` | Skip that `evidenceId`; continue with others |
| AF-3 | Chunk/file/page validation fails (deleted/corrupted) | Skip that citation; log warning; continue |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Database insert fails (constraint violation, connection error) | Log error with context; do not retry (async fire-and-forget); continue |
| EF-2 | PII/Credential detection throws | Log error; write citation with context = "[MASKED]" fallback; continue |

#### 3.1.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-CIT-01 | Citations only written for `evidenceIds` that resolve to real chunk/file/page via `retrieval_evidence` | AC-H.1, BRD §1.3 row "Citation source data" |
| BR-CIT-02 | No citation written if source cannot be mapped (fabrication prevention) | AC-H.1, BRD §3.4 citations constraint |
| BR-CIT-03 | Citation context must be PII/secret-free (masked via Wave-1' primitives) | AC-H.7, BRD §3.6 K7 |
| BR-CIT-04 | Citation recording is async and non-blocking (fire-and-forget) | BRD §3.6 K8, R-8 |
| BR-CIT-05 | UNIQUE constraint on (entry_id, cited_by, context) prevents duplicates | BRD §3.4 citations schema |

#### 3.1.4 Data Specifications

**Input Data:**

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| answer_text | string | Y | Non-empty | Generated answer text |
| evidenceIds | string[] | Y | Array length ≥ 0 | Evidence identifiers from retrieval |
| session_id | string | Y | Non-empty | Session/agent identifier for `cited_by` |
| entry_id | integer | Y | FK → knowledge_entries.id | KB entry being cited |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| citations_recorded | integer | Count of citations successfully written |
| citations_skipped | integer | Count of evidenceIds skipped (unmapped/validation failed) |

#### 3.1.5 UI Specifications

N/A — This is a backend-only automated process. No user-facing UI.

#### 3.1.6 API Contract (Functional View)

> **Note:** Technical API details (headers, rate limits, JSON schema, retry policies) are in TDD §3. This section defines the functional contract.

**Endpoint:** `POST /internal/memory/citations/record` (internal dispatcher call)
**Purpose:** Record citations for a generated answer

**Input Parameters:**

| Parameter | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| entry_id | integer | Y | BR-CIT-01 | KB entry ID being cited |
| cited_by | string | Y | BR-CIT-01 | Session/agent identifier |
| evidence_ids | string[] | Y | BR-CIT-01, BR-CIT-02 | Evidence IDs from retrieval |
| answer_text | string | N | Context for faithfulness scoring | Full answer text |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| recorded | integer | Citations written |
| skipped | integer | Evidence IDs skipped |

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| No valid evidence IDs | (silent — async) | All evidence_ids unmapped or validation failed |
| DB constraint violation | (silent — async) | Duplicate (entry_id, cited_by, context) — caught by UNIQUE |

---

### 3.2 Feature: Quality Scoring

**Source:** BRD US-2, AC-H.2, S-2

#### 3.2.1 Description

Every answered KB entry receives a quality score computed from real usage signals — not constants. The score combines four dimensions: faithfulness (answer grounded in cited sources), token-coverage (how much of answer is supported by citations), outcome (success/fail/partial from `mem_outcome`), and confidence (retrieval/generation confidence). The result is stored in `quality_scores` with `total_score` (0-100) and per-dimension breakdown in `dimensions` JSON.

#### 3.2.2 Use Case

**Use Case ID:** UC-002
**Actor:** System (automatic, triggered by answer generation + outcome feedback)
**Preconditions:**
- Answer generated with citations recorded (UC-001 complete)
- OR outcome feedback received via `mem_outcome` MCP tool
**Postconditions:**
- `quality_scores` row exists/updated for the entry
- `total_score` varies with input signals (not constant)
- `dimensions` JSON contains breakdown: faithfulness, token_coverage, outcome, confidence

**Main Flow (Initial Scoring at Answer Time):**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | | Generation Service | Completes answer; citations recorded (UC-001) |
| 2 | | Dispatcher | Invokes Quality Scorer with answer + citations + retrieval context |
| 3 | | Quality Scorer | Computes **faithfulness**: semantic similarity between answer sentences and cited context chunks |
| 4 | | Quality Scorer | Computes **token_coverage**: % of answer tokens covered by citation contexts |
| 5 | | Quality Scorer | Reads **confidence**: from retrieval scores (RRF fusion score) + generation confidence |
| 6 | | Quality Scorer | Initial **outcome** = neutral (50) — will be updated by `mem_outcome` |
| 7 | | Quality Scorer | Combines dimensions → `total_score` (weighted: faithfulness 30%, token_coverage 25%, outcome 25%, confidence 20%) |
| 8 | | Quality Scorer | Upserts `quality_scores`: entry_id, total_score, dimensions JSON, scored_at |
| 9 | | Quality Scorer | Updates denormalized `knowledge_entries.quality_score` = total_score |
| 10 | | Dispatcher | Continues async |

**Main Flow (Outcome Feedback Update via `mem_outcome`):**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | User / System | MCP Tool `mem_outcome` | Calls with entry_id, outcome (success/fail/partial), optional note |
| 2 | | Dispatcher (analytics) | Receives outcome; invokes Quality Scorer update path |
| 3 | | Quality Scorer | Loads existing `quality_scores` for entry |
| 4 | | Quality Scorer | Updates **outcome** dimension: success=100, partial=50, fail=0 |
| 5 | | Quality Scorer | Recomputes `total_score` with new outcome weight |
| 6 | | Quality Scorer | Upserts `quality_scores` + updates `knowledge_entries.quality_score` |
| 7 | | Composite Scorer | On next ranking computation, reads updated quality_score → affects composite |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | No existing quality_scores row (first answer) | Insert new row with computed dimensions |
| AF-2 | Outcome received before initial scoring | Create row with outcome dimension; other dimensions = neutral; update when answer scored |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Faithfulness computation fails (embedding service down) | Set faithfulness=50 (neutral); log warning; continue |
| EF-2 | DB upsert fails | Log error; retry once with backoff; if still fails, queue for background retry |

#### 3.2.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-QS-01 | Quality score computed from 4 real signals: faithfulness, token_coverage, outcome, confidence | AC-H.2, BRD §1.4 step 3 |
| BR-QS-02 | Weights: faithfulness 30%, token_coverage 25%, outcome 25%, confidence 20% | Derived from promotion rules weights (rules.ts) |
| BR-QS-03 | Outcome dimension updated exclusively via `mem_outcome` (success=100, partial=50, fail=0) | AC-H.5, BRD §1.4 step 6 |
| BR-QS-04 | `total_score` range 0-100; `dimensions` JSON stores raw values per dimension | BRD §3.4 quality_scores schema |
| BR-QS-05 | Denormalized `knowledge_entries.quality_score` kept in sync for promotion rules consumption | BRD §3.4 supporting column, rules.ts:65 |
| BR-QS-06 | Scores must vary with signals — constant score is a defect | AC-H.2 interpretation |

#### 3.2.4 Data Specifications

**Input Data (Initial Scoring):**

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| entry_id | integer | Y | FK → knowledge_entries.id | Scored entry |
| answer_text | string | Y | Non-empty | Generated answer |
| citations | Citation[] | Y | Array from UC-001 | Recorded citations with context |
| retrieval_scores | number[] | Y | 0-1 range | RRF fusion scores from retrieval |
| generation_confidence | number | Y | 0-1 range | Generation model confidence |

**Input Data (Outcome Update):**

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| entry_id | integer | Y | FK → knowledge_entries.id | Target entry |
| outcome | enum | Y | success \| fail \| partial | User/system feedback |
| note | string | N | Max 500 chars | Optional context |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| total_score | integer | 0-100 composite quality |
| dimensions | JSON | {faithfulness, token_coverage, outcome, confidence} |
| scored_at | timestamp | When score computed |

#### 3.2.5 UI Specifications

N/A — Backend automated process. Admin KB quality page (existing) displays `knowledge_entries.quality_score`.

#### 3.2.6 API Contract (Functional View)

**Endpoint:** `POST /internal/memory/quality/score` (internal — initial scoring)
**Purpose:** Compute and store initial quality score for an answered entry

**Input Parameters:**

| Parameter | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| entry_id | integer | Y | BR-QS-01 | KB entry ID |
| answer_text | string | Y | BR-QS-01 | Generated answer |
| citations | object[] | Y | BR-QS-01 | Citations from UC-001 |
| retrieval_scores | number[] | Y | BR-QS-01 | RRF scores |
| generation_confidence | number | Y | BR-QS-01 | Model confidence |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| total_score | integer | 0-100 |
| dimensions | object | Faithfulness, token_coverage, outcome, confidence |

**Endpoint:** `POST /internal/memory/quality/outcome` (internal — from `mem_outcome` MCP)
**Purpose:** Update quality score with outcome feedback

**Input Parameters:**

| Parameter | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| entry_id | integer | Y | BR-QS-03 | KB entry ID |
| outcome | enum | Y | BR-QS-03 | success \| fail \| partial |
| note | string | N | - | Optional context |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| total_score | integer | Updated 0-100 |
| dimensions | object | Updated breakdown |

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| Entry not found | "Entry not found" | entry_id not in knowledge_entries |
| Invalid outcome value | "Invalid outcome: must be success/fail/partial" | outcome not in enum |

---

### 3.3 Feature: Promotion Queue & Admin Review

**Source:** BRD US-3, US-4, AC-H.3, AC-H.4, S-3

#### 3.3.1 Description

Qualifying entries (meeting promotion criteria) enter `kb_promotion_queue` as PENDING. Admin reviews via existing `kb-admin.service` — approve raises entry scope (USER → PROJECT), reject sets cooldown. Rejected candidates excluded from scan until `cooldown_until` passes. Junk/low-signal candidates never enter queue (minCriteriaMet = 2 enforced).

#### 3.3.2 Use Case

**Use Case ID:** UC-003
**Actor:** System (Promotion Scanner — scheduled) + KB Curator/Admin (review)
**Preconditions:**
- `quality_scores` populated for entries
- `citations` populated
- Promotion scanner runs on schedule (or triggered via `mem_promote`)
**Postconditions:**
- Valid candidates in `kb_promotion_queue` with status PENDING
- Admin approve/reject updates queue status and entry scope (on approve)
- Rejected entries have `cooldown_until` set; excluded from future scans

**Main Flow (Scanner — Scheduled/Triggered):**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Scheduler / MCP `mem_promote` | Promotion Scanner | Triggered (cron or manual) |
| 2 | | Promotion Scanner | Queries `knowledge_entries`: scope='USER', not archived, age ≥ 24h |
| 3 | | Promotion Scanner | Excludes entries with PENDING/APPROVED in `kb_promotion_queue` |
| 4 | | Promotion Scanner | **NEW:** Excludes entries with `cooldown_until` > now (AC-H.4) |
| 5 | | Promotion Scanner | For each candidate: evaluates 4 criteria (rules.ts:38-84) |
| 6 | | Promotion Scanner | Criteria: citations≥2 (+30), access_count≥5 (+25), quality_score≥70 (+25), cross-agent_cites≥2 (+20) |
| 7 | | Promotion Scanner | If criteria_met ≥ 2 (minCriteriaMet) AND total_score ≥ threshold → create queue entry |
| 8 | | Promotion Scanner | Insert into `kb_promotion_queue`: PENDING, reason=criteria met, score=total_score |
| 9 | | Promotion Scanner | Returns count of candidates queued |

**Main Flow (Admin Review):**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | KB Curator | Admin UI / CLI | Views `kb_promotion_queue` where status=PENDING |
| 2 | KB Curator | Admin Service | Calls approve(review_comment) or reject(review_comment, cooldown_days) |
| 3 | | Admin Service (approve) | Updates queue: status=APPROVED, reviewed_by, reviewed_at, review_comment |
| 4 | | Admin Service (approve) | Updates `knowledge_entries`: scope = target_tier (e.g. USER → PROJECT) |
| 5 | | Admin Service (reject) | Updates queue: status=REJECTED, reviewed_by, reviewed_at, review_comment |
| 6 | | Admin Service (reject) | Sets `cooldown_until` = now() + cooldown_days (default 30) |
| 7 | | Admin Service | Returns updated queue entry |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | No candidates meet criteria | Scanner returns 0; no queue entries created |
| AF-2 | Candidate already has PENDING entry | Scanner excludes (existing logic) |
| AF-3 | Admin approves but entry already archived | Reject with comment "Entry archived"; no scope change |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Scanner DB query fails | Log error; alert admin; retry next cycle |
| EF-2 | Admin approve fails (FK constraint, scope invalid) | Return error to admin; queue stays PENDING |
| EF-3 | Cooldown calculation error | Default to 30 days; log warning |

#### 3.3.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-PQ-01 | Promotion criteria: citations≥2 (+30), access_count≥5 (+25), quality_score≥70 (+25), cross-agent_cites≥2 (+20) | BRD §3.5, rules.ts |
| BR-PQ-02 | minCriteriaMet = 2 (at least 2 criteria must be met) | BRD §3.5, scan-queue.ts:67 |
| BR-PQ-03 | minQualityScore = 70 (threshold for quality criterion) | BRD §3.5, rules.ts:28 |
| BR-PQ-04 | minAgeHours = 24 (entry age before eligible) | BRD §3.5, scan-queue.ts:49 |
| BR-PQ-05 | autoApproveToProject = false (governance — human review mandatory) | BRD §3.5, scan-queue.ts:97, §3.6 K6 |
| BR-PQ-06 | REJECTED entries excluded from scan while `cooldown_until` > now | AC-H.4, BRD §3.6 K6 |
| BR-PQ-07 | PENDING/APPROVED entries excluded from scan | Existing scan-queue.ts:57-62 |
| BR-PQ-08 | Approve raises entry scope to target_tier (USER → PROJECT) | BRD §3.4 kb_promotion_queue schema |
| BR-PQ-09 | Reject sets cooldown_until; default cooldown 30 days | BRD §3.4, kb-admin.service.ts |
| BR-PQ-10 | Promotion reason & review_comment must be PII-free (masked) | AC-H.7, BRD §3.6 K7 |

#### 3.3.4 Data Specifications

**Input Data (Scanner):**

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| (none — scheduled) | - | - | - | Scanner reads from DB |

**Input Data (Admin Approve):**

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| promotion_id | string | Y | PK in kb_promotion_queue | Queue entry |
| review_comment | string | N | Max 1000 chars, PII-free | Admin comment |

**Input Data (Admin Reject):**

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| promotion_id | string | Y | PK in kb_promotion_queue | Queue entry |
| review_comment | string | N | Max 1000 chars, PII-free | Admin comment |
| cooldown_days | integer | N | 1-365, default 30 | Cooldown period |

**Output Data (Queue Entry):**

| Field | Type | Description |
|-------|------|-------------|
| promotion_id | string | PK (promo-{ts}-{rand}) |
| entry_id | integer | FK → knowledge_entries |
| source_tier / target_tier | string | e.g. USER / PROJECT |
| reason | string | Criteria met (PII-free) |
| score | real | Criteria score |
| status | enum | PENDING / APPROVED / REJECTED |
| cooldown_until | timestamp | Set on REJECT |

#### 3.3.5 UI Specifications

**Screen: KB Promotion Queue (Admin)**

| No. | Element | Type | Required | Behavior | Validation |
|-----|---------|------|----------|----------|------------|
| 1 | Queue Table | Data Grid | Y | Shows PENDING entries: entry title, source→target, reason, score, created_at | Sortable, filterable |
| 2 | Approve Button | Button | Y | Calls approve API; updates row to APPROVED; shows success toast | Disabled if not PENDING |
| 3 | Reject Button | Button | Y | Opens modal for comment + cooldown_days; calls reject API | Disabled if not PENDING |
| 4 | Cooldown Days Input | Number | N | Default 30; range 1-365 | Integer validation |
| 5 | Review Comment | Textarea | N | Max 1000 chars; PII masked on submit | Length check |

#### 3.3.6 API Contract (Functional View)

**Endpoint:** `GET /admin/kb/promotion-queue`
**Purpose:** List promotion queue entries for admin review

**Query Parameters:**

| Parameter | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| status | enum | N | BR-PQ-01 | PENDING / APPROVED / REJECTED / ALL |
| limit | integer | N | - | Page size (default 50) |
| offset | integer | N | - | Pagination offset |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| items | PromotionQueueEntry[] | Array of queue entries |
| total | integer | Total count |

**Endpoint:** `POST /admin/kb/promotion-queue/{promotion_id}/approve`
**Purpose:** Approve a promotion candidate

**Input Parameters:**

| Parameter | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| promotion_id | string | Y | BR-PQ-08 | Path parameter |
| review_comment | string | N | BR-PQ-10 | Admin comment |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| promotion_id | string | Updated entry ID |
| status | enum | APPROVED |
| entry_scope | string | New scope (e.g. PROJECT) |

**Endpoint:** `POST /admin/kb/promotion-queue/{promotion_id}/reject`
**Purpose:** Reject a promotion candidate

**Input Parameters:**

| Parameter | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| promotion_id | string | Y | BR-PQ-09 | Path parameter |
| review_comment | string | N | BR-PQ-10 | Admin comment |
| cooldown_days | integer | N | BR-PQ-09 | 1-365, default 30 |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| promotion_id | string | Updated entry ID |
| status | enum | REJECTED |
| cooldown_until | timestamp | When re-proposal allowed |

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| Queue entry not found | "Promotion candidate not found" | promotion_id not in kb_promotion_queue |
| Not in PENDING status | "Only PENDING candidates can be reviewed" | status != PENDING |
| Entry already archived | "Entry is archived; cannot promote" | knowledge_entries.archived = true |

---

### 3.4 Feature: Feedback Loop & Ranking Integration

**Source:** BRD US-5, AC-H.5, S-4

#### 3.4.1 Description

The feedback loop connects outcome feedback (`mem_outcome`) → quality score update → composite ranking update → improved retrieval. The existing `CompositeScorer` (temporal × confidence × outcome × superseded) consumes the updated `quality_score` from `knowledge_entries` (denormalized) to adjust ranking. This must be demonstrably proven by before/after test.

#### 3.4.2 Use Case

**Use Case ID:** UC-004
**Actor:** System (automatic)
**Preconditions:**
- Entry has quality_score
- Composite Scorer uses quality_score in ranking formula
**Postconditions:**
- `mem_outcome` changes quality_score
- Changed quality_score changes composite score
- Composite score change affects retrieval ranking position

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | User / System | MCP `mem_outcome` | Calls with entry_id, outcome (success/fail/partial) |
| 2 | | Dispatcher (analytics) | Routes to Quality Scorer outcome update path (UC-002) |
| 3 | | Quality Scorer | Updates outcome dimension; recomputes total_score |
| 4 | | Quality Scorer | Updates `knowledge_entries.quality_score` = total_score |
| 5 | | Composite Scorer | On next retrieval, reads updated quality_score for entry |
| 6 | | Composite Scorer | Computes composite = temporal × confidence × outcome × superseded × quality_factor |
| 7 | | Retrieval | Ranks entries by composite score; entry position changes |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Composite Scorer doesn't yet use quality_score | SA must extend CompositeScorer to include quality_factor (design decision) |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Composite Scorer fails | Log error; fallback to previous composite; alert admin |

#### 3.4.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-FL-01 | `mem_outcome` must change quality_score which must change composite ranking | AC-H.5, BRD §1.4 step 6-7 |
| BR-FL-02 | Composite Scorer must consume `knowledge_entries.quality_score` as ranking factor | BRD §3.6 K3 (reuse), A3 assumption |
| BR-FL-03 | Before/after test must prove ranking change | AC-H.5 interpretation |
| BR-FL-04 | Ranking change must be measurable (position delta) | AC-H.5 |

#### 3.4.4 Data Specifications

**Input Data:** See UC-002 Outcome Update

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| composite_score_before | number | Composite score before outcome |
| composite_score_after | number | Composite score after outcome |
| rank_delta | integer | Position change in retrieval results |

#### 3.4.5 UI Specifications

N/A — Verified via automated test (before/after).

#### 3.4.6 API Contract (Functional View)

**Endpoint:** `POST /internal/memory/ranking/recompute` (internal — triggered after quality update)
**Purpose:** Trigger composite score recomputation for affected entries

**Input Parameters:**

| Parameter | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| entry_ids | integer[] | Y | BR-FL-02 | Entries with updated quality_score |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| recomputed | integer | Count of entries recomputed |

---

### 3.5 Feature: Loop Metrics & Observability

**Source:** BRD US-6, AC-H.6, S-5

#### 3.5.1 Description

Four key metrics exposed via admin API and CLI for loop health monitoring: citations recorded, entries scored, promotion candidates queued, promote rate (approved/proposed). Metrics are computed from DB aggregates, real-time queryable.

#### 3.5.2 Use Case

**Use Case ID:** UC-005
**Actor:** KB Curator / Operator / Admin
**Preconditions:** Loop components operational
**Postconditions:** Metrics returned and displayed

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Operator | Admin CLI / UI | Requests loop metrics |
| 2 | | Metrics Service | Queries DB aggregates: citations count, quality_scores count, kb_promotion_queue counts by status |
| 3 | | Metrics Service | Computes promote_rate = APPROVED / (APPROVED + REJECTED) |
| 4 | | Metrics Service | Returns metrics JSON |
| 5 | Operator | Admin CLI / UI | Displays metrics |

#### 3.5.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-MET-01 | Four metrics exposed: citations_recorded, entries_scored, promotion_candidates, promote_rate | AC-H.6 |
| BR-MET-02 | Metrics queryable from admin UI and CLI | AC-H.6 |
| BR-MET-03 | promote_rate = approved_count / (approved_count + rejected_count) | AC-H.6 interpretation |
| BR-MET-04 | Metrics reflect current DB state (real-time, not cached > 5 min) | Operational requirement |

#### 3.5.4 Data Specifications

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| citations_recorded | integer | Total rows in citations table |
| entries_scored | integer | Total rows in quality_scores table |
| promotion_candidates_pending | integer | kb_promotion_queue where status=PENDING |
| promotion_candidates_approved | integer | kb_promotion_queue where status=APPROVED |
| promotion_candidates_rejected | integer | kb_promotion_queue where status=REJECTED |
| promote_rate | number | approved / (approved + rejected) as percentage |

#### 3.5.5 UI Specifications

**Screen: KB Loop Metrics Dashboard (Admin)**

| No. | Element | Type | Required | Behavior | Validation |
|-----|---------|------|----------|----------|------------|
| 1 | Citations Recorded | Metric Card | Y | Shows citations_recorded with trend | - |
| 2 | Entries Scored | Metric Card | Y | Shows entries_scored with trend | - |
| 3 | Pending Candidates | Metric Card | Y | Shows promotion_candidates_pending | - |
| 4 | Promote Rate | Metric Card | Y | Shows promote_rate % with color coding | - |
| 5 | Refresh Button | Button | Y | Re-fetches metrics | - |

#### 3.5.6 API Contract (Functional View)

**Endpoint:** `GET /admin/kb/loop-metrics`
**Purpose:** Get self-learning loop health metrics

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| citations_recorded | integer | Total citations |
| entries_scored | integer | Total quality scores |
| promotion_candidates | object | {pending, approved, rejected} |
| promote_rate | number | Percentage (0-100) |
| computed_at | timestamp | When metrics computed |

---

### 3.6 Feature: PII/Secret Protection in Loop

**Source:** BRD US-7, AC-H.7, BRD §3.6 K7

#### 3.6.1 Description

All data written to `citations.context`, `quality_scores.dimensions`, `kb_promotion_queue.reason`, and loop logs must be scanned by Wave-1' masking primitives (`PiiDetector`, `CredentialDetector`) before persistence. Any detected PII/secret is masked (replaced with `[REDACTED]` pattern).

#### 3.6.2 Use Case

**Use Case ID:** UC-006
**Actor:** System (automatic, pre-write hook)
**Preconditions:** Masking primitives available
**Postconditions:** No PII/secret in any loop table or log

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | | Citation Recorder | Before insert: scan context snippet with PiiDetector + CredentialDetector |
| 2 | | Citation Recorder | If detected: replace with `[REDACTED:<TYPE>]` |
| 3 | | Quality Scorer | Before upsert: scan dimensions JSON values |
| 4 | | Promotion Scanner | Before insert: scan reason string |
| 5 | | Admin Service | Before approve/reject: scan review_comment |
| 6 | | All components | Log output: scan log messages before writing |

#### 3.6.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-PII-01 | All loop writes pass through masking primitives | AC-H.7, BRD §3.6 K7 |
| BR-PII-02 | PII types: email, phone, SSN, credit card, address, name | Wave-1' PiiDetector spec |
| BR-PII-03 | Secret types: API keys, passwords, tokens, private keys | Wave-1' CredentialDetector spec |
| BR-PII-04 | Masked format: `[REDACTED:<TYPE>]` (e.g. `[REDACTED:EMAIL]`) | Consistency |
| BR-PII-05 | Masking is best-effort; failure to mask logs warning but doesn't block write | Operational resilience |

---

## 4. Data Model

> **Note:** This section verifies the existing logical data model against the codebase (BRD §3.4). No new tables are created by SA4E-474.

### 4.1 Entity Relationship Diagram

```xml
<mxfile>
  <diagram name="ER Diagram - Self-Learning Loop">
    <mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <!-- knowledge_entries -->
        <mxCell id="ke" value="knowledge_entries" style="shape=table;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="50" y="100" width="280" height="280" as="geometry" />
        </mxCell>
        <mxCell id="ke_id" value="id PK" style="shape=tableRow;html=1;" vertex="1" parent="ke">
          <mxGeometry y="24" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="ke_scope" value="scope: USER|PROJECT|GLOBAL" style="shape=tableRow;html=1;" vertex="1" parent="ke">
          <mxGeometry y="48" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="ke_quality" value="quality_score: INTEGER NULL" style="shape=tableRow;html=1;" vertex="1" parent="ke">
          <mxGeometry y="72" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="ke_access" value="access_count: INTEGER" style="shape=tableRow;html=1;" vertex="1" parent="ke">
          <mxGeometry y="96" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="ke_archived" value="archived: BOOLEAN" style="shape=tableRow;html=1;" vertex="1" parent="ke">
          <mxGeometry y="120" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="ke_created" value="created_at: TIMESTAMP" style="shape=tableRow;html=1;" vertex="1" parent="ke">
          <mxGeometry y="144" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="ke_updated" value="updated_at: TIMESTAMP" style="shape=tableRow;html=1;" vertex="1" parent="ke">
          <mxGeometry y="168" width="280" height="24" as="geometry" />
        </mxCell>
        <!-- citations -->
        <mxCell id="cit" value="citations" style="shape=table;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="400" y="100" width="280" height="200" as="geometry" />
        </mxCell>
        <mxCell id="cit_id" value="id PK AUTOINCREMENT" style="shape=tableRow;html=1;" vertex="1" parent="cit">
          <mxGeometry y="24" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="cit_entry" value="entry_id FK → knowledge_entries.id" style="shape=tableRow;html=1;" vertex="1" parent="cit">
          <mxGeometry y="48" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="cit_by" value="cited_by: TEXT" style="shape=tableRow;html=1;" vertex="1" parent="cit">
          <mxGeometry y="72" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="cit_ctx" value="context: TEXT NULL (masked snippet + chunk/file/page)" style="shape=tableRow;html=1;" vertex="1" parent="cit">
          <mxGeometry y="96" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="cit_created" value="created_at: TIMESTAMP" style="shape=tableRow;html=1;" vertex="1" parent="cit">
          <mxGeometry y="120" width="280" height="24" as="geometry" />
        </mxCell>
        <!-- quality_scores -->
        <mxCell id="qs" value="quality_scores" style="shape=table;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="400" y="350" width="280" height="200" as="geometry" />
        </mxCell>
        <mxCell id="qs_entry" value="entry_id PK FK → knowledge_entries.id" style="shape=tableRow;html=1;" vertex="1" parent="qs">
          <mxGeometry y="24" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="qs_total" value="total_score: INTEGER (0-100)" style="shape=tableRow;html=1;" vertex="1" parent="qs">
          <mxGeometry y="48" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="qs_dims" value="dimensions: JSON {faithfulness, token_coverage, outcome, confidence}" style="shape=tableRow;html=1;" vertex="1" parent="qs">
          <mxGeometry y="72" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="qs_scored" value="scored_at: TIMESTAMP" style="shape=tableRow;html=1;" vertex="1" parent="qs">
          <mxGeometry y="96" width="280" height="24" as="geometry" />
        </mxCell>
        <!-- kb_promotion_queue -->
        <mxCell id="pq" value="kb_promotion_queue" style="shape=table;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="750" y="100" width="320" height="360" as="geometry" />
        </mxCell>
        <mxCell id="pq_id" value="promotion_id PK (promo-{ts}-{rand})" style="shape=tableRow;html=1;" vertex="1" parent="pq">
          <mxGeometry y="24" width="320" height="24" as="geometry" />
        </mxCell>
        <mxCell id="pq_entry" value="entry_id FK → knowledge_entries.id (CASCADE)" style="shape=tableRow;html=1;" vertex="1" parent="pq">
          <mxGeometry y="48" width="320" height="24" as="geometry" />
        </mxCell>
        <mxCell id="pq_source" value="source_tier: TEXT (e.g. USER)" style="shape=tableRow;html=1;" vertex="1" parent="pq">
          <mxGeometry y="72" width="320" height="24" as="geometry" />
        </mxCell>
        <mxCell id="pq_target" value="target_tier: TEXT (e.g. PROJECT)" style="shape=tableRow;html=1;" vertex="1" parent="pq">
          <mxGeometry y="96" width="320" height="24" as="geometry" />
        </mxCell>
        <mxCell id="pq_reason" value="reason: TEXT (criteria met, PII-free)" style="shape=tableRow;html=1;" vertex="1" parent="pq">
          <mxGeometry y="120" width="320" height="24" as="geometry" />
        </mxCell>
        <mxCell id="pq_score" value="score: REAL (criteria score)" style="shape=tableRow;html=1;" vertex="1" parent="pq">
          <mxGeometry y="144" width="320" height="24" as="geometry" />
        </mxCell>
        <mxCell id="pq_status" value="status: PENDING|APPROVED|REJECTED" style="shape=tableRow;html=1;" vertex="1" parent="pq">
          <mxGeometry y="168" width="320" height="24" as="geometry" />
        </mxCell>
        <mxCell id="pq_review" value="review_comment, reviewed_by, reviewed_at: TEXT NULL" style="shape=tableRow;html=1;" vertex="1" parent="pq">
          <mxGeometry y="192" width="320" height="24" as="geometry" />
        </mxCell>
        <mxCell id="pq_cooldown" value="cooldown_until: TIMESTAMP NULL (set on REJECT)" style="shape=tableRow;html=1;" vertex="1" parent="pq">
          <mxGeometry y="216" width="320" height="24" as="geometry" />
        </mxCell>
        <mxCell id="pq_created" value="created_at: TIMESTAMP" style="shape=tableRow;html=1;" vertex="1" parent="pq">
          <mxGeometry y="240" width="320" height="24" as="geometry" />
        </mxCell>
        <!-- retrieval_evidence -->
        <mxCell id="re" value="retrieval_evidence" style="shape=table;html=1;fillColor=#E8EAF6;strokeColor=#303F9F;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="50" y="450" width="280" height="180" as="geometry" />
        </mxCell>
        <mxCell id="re_id" value="evidence_id PK" style="shape=tableRow;html=1;" vertex="1" parent="re">
          <mxGeometry y="24" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="re_chunk" value="chunk_id: TEXT" style="shape=tableRow;html=1;" vertex="1" parent="re">
          <mxGeometry y="48" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="re_file" value="file_path: TEXT" style="shape=tableRow;html=1;" vertex="1" parent="re">
          <mxGeometry y="72" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="re_page" value="page_num: INTEGER" style="shape=tableRow;html=1;" vertex="1" parent="re">
          <mxGeometry y="96" width="280" height="24" as="geometry" />
        </mxCell>
        <mxCell id="re_content" value="content_snippet: TEXT" style="shape=tableRow;html=1;" vertex="1" parent="re">
          <mxGeometry y="120" width="280" height="24" as="geometry" />
        </mxCell>
        <!-- Relationships -->
        <mxCell id="r1" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;startArrow=none;" value="1:N" edge="1" parent="1" source="ke" target="cit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="r2" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;endArrow=block;startArrow=none;" value="1:1" edge="1" parent="1" source="ke" target="qs">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="r3" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#E65100;strokeWidth=2;endArrow=block;startArrow=none;" value="1:N" edge="1" parent="1" source="ke" target="pq">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="r4" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#303F9F;strokeWidth=2;endArrow=block;startArrow=none;" value="1:N (evidenceIds)" edge="1" parent="1" source="re" target="cit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### 4.2 Logical Entities

#### Entity: knowledge_entries (Existing)

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| id | INTEGER PK | Y | - | Surrogate key |
| scope | TEXT | Y | BR-PQ-08 | USER / PROJECT / GLOBAL |
| quality_score | INTEGER NULL | N | BR-QS-05 | Denormalized current quality score |
| access_count | INTEGER | Y | BR-PQ-01 | Times accessed (for promotion criteria) |
| archived | BOOLEAN | Y | BR-PQ-03 | Excluded from promotion if true |
| created_at | TIMESTAMP | Y | BR-PQ-04 | Entry age for minAgeHours |
| updated_at | TIMESTAMP | Y | - | Last modification |

**Relationships:**

| From Entity | To Entity | Cardinality | Description |
|-------------|-----------|-------------|-------------|
| knowledge_entries | citations | 1:N | One entry can be cited many times |
| knowledge_entries | quality_scores | 1:1 | One quality score per entry |
| knowledge_entries | kb_promotion_queue | 1:N | One entry can have multiple promotion attempts (with cooldown) |

#### Entity: citations (Existing — Verified tables.ts:132-140)

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| id | INTEGER PK AUTOINCREMENT | Y | - | Surrogate key |
| entry_id | INTEGER FK | Y | BR-CIT-01 | Cited KB entry |
| cited_by | TEXT | Y | BR-CIT-01 | Session/agent identifier |
| context | TEXT NULL | N | BR-CIT-01, BR-CIT-03 | Masked snippet + chunk/file/page ref |
| created_at | TIMESTAMP | Y | - | Citation timestamp |

**Constraints:**
- UNIQUE(entry_id, cited_by, context) — prevents duplicate citations
- FK entry_id → knowledge_entries.id

#### Entity: quality_scores (Existing — Verified tables.ts:124-130)

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| entry_id | INTEGER PK FK | Y | BR-QS-04 | Scored entry (1 row per entry) |
| total_score | INTEGER | Y | BR-QS-04 | 0-100 composite quality |
| dimensions | TEXT (JSON) | Y | BR-QS-01 | {faithfulness, token_coverage, outcome, confidence} |
| scored_at | TIMESTAMP | Y | - | When score computed |

**Dimensions JSON Structure:**

```json
{
  "faithfulness": 85,
  "token_coverage": 72,
  "outcome": 50,
  "confidence": 78
}
```

#### Entity: kb_promotion_queue (Existing — Verified scan-queue.ts:18-33)

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| promotion_id | TEXT PK | Y | - | Format: promo-{ts}-{rand} |
| entry_id | INTEGER FK | Y | BR-PQ-01 | Candidate entry (ON DELETE CASCADE) |
| source_tier | TEXT | Y | BR-PQ-08 | Current scope (e.g. USER) |
| target_tier | TEXT | Y | BR-PQ-08 | Target scope (e.g. PROJECT) |
| reason | TEXT | Y | BR-PQ-10 | Criteria met (PII-free) |
| score | REAL | Y | BR-PQ-01 | Criteria score |
| status | TEXT | Y | BR-PQ-05 | PENDING / APPROVED / REJECTED |
| review_comment | TEXT NULL | N | BR-PQ-10 | Admin comment (PII-free) |
| reviewed_by | TEXT NULL | N | - | Admin identifier |
| reviewed_at | TIMESTAMP NULL | N | - | Review timestamp |
| cooldown_until | TIMESTAMP NULL | N | BR-PQ-06, BR-PQ-09 | Blocks re-proposal if future |
| created_at | TIMESTAMP | Y | - | Queue entry timestamp |

#### Entity: retrieval_evidence (Existing — Source for citations)

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| evidence_id | TEXT PK | Y | BR-CIT-01 | Maps to evidenceIds from retrieval |
| chunk_id | TEXT | Y | BR-CIT-01 | Chunk identifier |
| file_path | TEXT | Y | BR-CIT-01 | Source file path |
| page_num | INTEGER | Y | BR-CIT-01 | Page number (for PDFs) |
| content_snippet | TEXT | Y | BR-CIT-01 | Text snippet for citation context |

---

## 5. Integration Specifications

> **Note:** Technical details (timeout, retry, circuit breaker, connection strings) are in TDD §6. This section defines business-level integration contracts.

### 5.1 Internal Integration: Generation Service (SA4E-462) → Self-Learning Loop

| Attribute | Value |
|-----------|-------|
| Purpose | Generation Service provides answer + evidenceIds to trigger citation recording and quality scoring |
| Direction | Outbound (Generation Service → Loop) |
| Data Format | Internal TypeScript function call / message queue |
| Frequency | Real-time (per answer) |

**Data Exchange:**

| Our Data (Loop) | Generation Service Data | Direction | Business Rule |
|-----------------|------------------------|-----------|---------------|
| entry_id | answer.entry_id | Receive | BR-CIT-01 |
| evidence_ids | answer.evidenceIds | Receive | BR-CIT-01, BR-CIT-02 |
| answer_text | answer.text | Receive | BR-QS-01 |
| retrieval_scores | answer.retrievalScores | Receive | BR-QS-01 |
| generation_confidence | answer.confidence | Receive | BR-QS-01 |
| citations_recorded | - | Return | UC-001 output |
| quality_score | - | Return | UC-002 output |

### 5.2 Internal Integration: Hybrid Retrieval (SA4E-461) → retrieval_evidence

| Attribute | Value |
|-----------|-------|
| Purpose | Retrieval populates `retrieval_evidence` with chunk/file/page mappings for citation source |
| Direction | Outbound (Retrieval → DB) |
| Data Format | DB write |
| Frequency | Real-time (per retrieval) |

**Data Exchange:**

| Our Data (Loop) | Retrieval Data | Direction | Business Rule |
|-----------------|----------------|-----------|---------------|
| evidence_id | retrieval.chunkId | Receive | BR-CIT-01 |
| chunk_id | retrieval.chunkId | Receive | BR-CIT-01 |
| file_path | retrieval.filePath | Receive | BR-CIT-01 |
| page_num | retrieval.pageNum | Receive | BR-CIT-01 |
| content_snippet | retrieval.snippet | Receive | BR-CIT-01 |

### 5.3 Internal Integration: Composite Scorer ↔ quality_scores

| Attribute | Value |
|-----------|-------|
| Purpose | Composite Scorer reads denormalized `knowledge_entries.quality_score` for ranking factor |
| Direction | Bidirectional |
| Data Format | DB read/write |
| Frequency | On retrieval (read) / On quality update (write) |

**Data Exchange:**

| Our Data (Loop) | Composite Scorer Data | Direction | Business Rule |
|-----------------|----------------------|-----------|---------------|
| knowledge_entries.quality_score | - | Provide (read) | BR-FL-02 |
| - | composite_score | Receive (for verification) | BR-FL-01 |

### 5.4 External Integration: MCP Tools (mem_outcome, mem_promote)

| Attribute | Value |
|-----------|-------|
| Purpose | External clients (users, agents) provide outcome feedback and trigger promotion scans |
| Direction | Inbound (MCP → Loop) |
| Data Format | MCP tool call (JSON-RPC) |
| Frequency | On-demand |

**Data Exchange:**

| Our Data (Loop) | MCP Tool Data | Direction | Business Rule |
|-----------------|---------------|-----------|---------------|
| entry_id | mem_outcome.entry_id | Receive | BR-QS-03 |
| outcome | mem_outcome.outcome | Receive | BR-QS-03 |
| note | mem_outcome.note | Receive | - |
| promotion_id | mem_promote.promotion_id | Receive | - |
| (trigger) | mem_promote (no args) | Receive | Scanner trigger |

### 5.5 Internal Integration: Masking Primitives (Wave-1')

| Attribute | Value |
|-----------|-------|
| Purpose | PII/Secret detection and masking before any loop write |
| Direction | In-process (library call) |
| Data Format | TypeScript function call |
| Frequency | Every write to citations, quality_scores, kb_promotion_queue, logs |

**Data Exchange:**

| Our Data (Loop) | Masking Primitive | Direction | Business Rule |
|-----------------|-------------------|-----------|---------------|
| text_to_scan | PiiDetector.detect(text) | Send | BR-PII-01 |
| text_to_scan | CredentialDetector.detect(text) | Send | BR-PII-01 |
| masked_text | - | Receive | BR-PII-04 |

---

## 6. Processing Logic

### 6.1 Process: Answer Generation → Citation Recording → Quality Scoring

**Trigger:** Generation Service completes answer
**Schedule:** Real-time (per answer)
**Input:** answer_text, evidenceIds, entry_id, session_id, retrieval_scores, generation_confidence
**Output:** citations_recorded, quality_score

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Generation Service returns answer + evidenceIds | N/A (upstream) |
| 2 | Dispatcher (search-tags) receives answer; calls CitationRecorder.record(entry_id, cited_by, evidenceIds, answer_text) | If CitationRecorder throws: log error; continue to quality scoring |
| 3 | CitationRecorder: for each evidenceId → lookup retrieval_evidence → validate chunk/file/page exists | Skip invalid evidenceIds; log warning |
| 4 | CitationRecorder: build context snippet (masked) + chunk/file/page ref | If masking fails: use "[MASKED]" fallback |
| 5 | CitationRecorder: batch insert citations (UNIQUE constraint handles duplicates) | On DB error: log; don't retry (async) |
| 6 | Dispatcher calls QualityScorer.scoreInitial(entry_id, answer_text, citations, retrieval_scores, generation_confidence) | If QualityScorer throws: log error; continue |
| 7 | QualityScorer: compute faithfulness (semantic similarity answer↔citations) | On embedding error: faithfulness=50; log |
| 8 | QualityScorer: compute token_coverage (answer tokens covered by citation contexts) | Always computable |
| 9 | QualityScorer: read confidence from retrieval_scores (avg RRF) + generation_confidence | Default 0.5 if missing |
| 10 | QualityScorer: outcome = 50 (neutral initial) | - |
| 11 | QualityScorer: total_score = weighted sum (faithfulness*0.3 + token_coverage*0.25 + outcome*0.25 + confidence*0.2) | - |
| 12 | QualityScorer: upsert quality_scores + update knowledge_entries.quality_score | On DB error: retry once with backoff |
| 13 | Return results to dispatcher | - |

**Pseudocode (TypeScript — matches project stack):**

```typescript
// CitationRecorder.record — backend/src/modules/memory/quality/citation-recorder.ts
async function recordCitations(params: {
  entryId: number;
  citedBy: string;
  evidenceIds: string[];
  answerText: string;
}): Promise<{ recorded: number; skipped: number }> {
  let recorded = 0;
  let skipped = 0;

  for (const evidenceId of params.evidenceIds) {
    // Step 1: Lookup retrieval_evidence
    const evidence = await db.retrievalEvidence.findById(evidenceId);
    if (!evidence) {
      logger.warn({ evidenceId }, 'Evidence not found, skipping citation');
      skipped++;
      continue;
    }

    // Step 2: Validate chunk/file/page exists (fabrication check)
    const chunkExists = await storage.chunkExists(evidence.chunkId);
    if (!chunkExists) {
      logger.warn({ evidenceId, chunkId: evidence.chunkId }, 'Chunk not found, skipping citation');
      skipped++;
      continue;
    }

    // Step 3: Build context with chunk/file/page reference
    const contextRef = `chunk:${evidence.chunkId}|file:${evidence.filePath}|page:${evidence.pageNum}`;
    const snippet = evidence.contentSnippet.substring(0, 500);
    const rawContext = `${snippet} [${contextRef}]`;

    // Step 4: Apply PII/Secret masking (Wave-1' primitives)
    let maskedContext: string;
    try {
      maskedContext = await maskText(rawContext); // Uses PiiDetector + CredentialDetector
    } catch (e) {
      logger.error({ err: e }, 'Masking failed, using fallback');
      maskedContext = '[MASKED]';
    }

    // Step 5: Insert citation (async, fire-and-forget pattern)
    try {
      await db.citations.insert({
        entryId: params.entryId,
        citedBy: params.citedBy,
        context: maskedContext,
        createdAt: new Date().toISOString(),
      });
      recorded++;
    } catch (e) {
      if (isUniqueConstraintError(e)) {
        // Duplicate — already recorded, count as recorded
        recorded++;
      } else {
        logger.error({ err: e, entryId: params.entryId }, 'Citation insert failed');
        // Don't retry — async non-blocking
      }
    }
  }

  return { recorded, skipped };
}

// QualityScorer.scoreInitial — backend/src/modules/memory/quality/quality-scorer.ts
async function scoreInitial(params: {
  entryId: number;
  answerText: string;
  citations: Citation[];
  retrievalScores: number[];
  generationConfidence: number;
}): Promise<QualityScoreResult> {
  // Faithfulness: semantic similarity between answer sentences and cited contexts
  const faithfulness = await computeFaithfulness(params.answerText, params.citations);
  
  // Token coverage: % of answer tokens covered by citation contexts
  const tokenCoverage = computeTokenCoverage(params.answerText, params.citations);
  
  // Confidence: weighted avg of retrieval RRF scores + generation confidence
  const avgRetrieval = params.retrievalScores.length > 0
    ? params.retrievalScores.reduce((a, b) => a + b, 0) / params.retrievalScores.length
    : 0.5;
  const confidence = Math.round((avgRetrieval * 0.6 + params.generationConfidence * 0.4) * 100);
  
  // Outcome: neutral initial (50) — updated by mem_outcome
  const outcome = 50;
  
  // Weighted total (weights align with promotion criteria weights)
  const totalScore = Math.round(
    faithfulness * 0.30 +
    tokenCoverage * 0.25 +
    outcome * 0.25 +
    confidence * 0.20
  );
  
  const dimensions = { faithfulness, token_coverage: tokenCoverage, outcome, confidence };
  
  // Upsert quality_scores
  await db.qualityScores.upsert({
    entryId: params.entryId,
    totalScore,
    dimensions: JSON.stringify(dimensions),
    scoredAt: new Date().toISOString(),
  });
  
  // Update denormalized column for promotion rules
  await db.knowledgeEntries.updateQualityScore(params.entryId, totalScore);
  
  return { totalScore, dimensions };
}

// QualityScorer.updateOutcome — called from mem_outcome MCP tool
async function updateOutcome(entryId: number, outcome: 'success' | 'fail' | 'partial'): Promise<QualityScoreResult> {
  const outcomeScore = outcome === 'success' ? 100 : outcome === 'partial' ? 50 : 0;
  
  const existing = await db.qualityScores.findByEntryId(entryId);
  if (!existing) {
    // Create with neutral other dimensions
    return scoreInitial({ entryId, answerText: '', citations: [], retrievalScores: [], generationConfidence: 0.5 });
  }
  
  const dimensions = JSON.parse(existing.dimensions);
  dimensions.outcome = outcomeScore;
  
  const totalScore = Math.round(
    dimensions.faithfulness * 0.30 +
    dimensions.token_coverage * 0.25 +
    dimensions.outcome * 0.25 +
    dimensions.confidence * 0.20
  );
  
  await db.qualityScores.upsert({
    entryId,
    totalScore,
    dimensions: JSON.stringify(dimensions),
    scoredAt: new Date().toISOString(),
  });
  
  await db.knowledgeEntries.updateQualityScore(entryId, totalScore);
  
  // Trigger composite score recomputation (async)
  eventBus.emit('quality.updated', { entryId, totalScore });
  
  return { totalScore, dimensions };
}
```

**Activity Diagram:**

```xml
<mxfile>
  <diagram name="Process Flow - Answer to Quality Score">
    <mxGraphModel dx="1400" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <!-- Start -->
        <mxCell id="start" value="Start: Answer Generated" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="50" y="50" width="160" height="40" as="geometry" />
        </mxCell>
        <!-- Dispatcher receives -->
        <mxCell id="disp" value="Dispatcher (search-tags)\nReceives answer + evidenceIds" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="50" y="130" width="180" height="60" as="geometry" />
        </mxCell>
        <!-- Citation Recorder -->
        <mxCell id="cit_rec" value="Citation Recorder\nFor each evidenceId:\n1. Lookup retrieval_evidence\n2. Validate chunk exists\n3. Build context + chunk/file/page ref\n4. Mask PII/Secrets\n5. Insert citation" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="300" y="130" width="220" height="120" as="geometry" />
        </mxCell>
        <!-- Quality Scorer Initial -->
        <mxCell id="qs_init" value="Quality Scorer (Initial)\n1. Compute faithfulness\n2. Compute token_coverage\n3. Compute confidence\n4. outcome = 50 (neutral)\n5. total_score = weighted sum\n6. Upsert quality_scores\n7. Update knowledge_entries.quality_score" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="580" y="130" width="240" height="140" as="geometry" />
        </mxCell>
        <!-- Async continuation -->
        <mxCell id="async" value="Async Continue\n(Non-blocking)\nReturn to answer flow" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#303F9F;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="880" y="130" width="160" height="60" as="geometry" />
        </mxCell>
        <!-- Outcome Feedback Path -->
        <mxCell id="outcome_start" value="mem_outcome MCP Call\n(entry_id, outcome)" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#E0F2F1;strokeColor=#00695C;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="50" y="350" width="160" height="50" as="geometry" />
        </mxCell>
        <mxCell id="analytics" value="Dispatcher (analytics)\nRoutes to QualityScorer.updateOutcome" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="50" y="440" width="200" height="50" as="geometry" />
        </mxCell>
        <mxCell id="qs_update" value="Quality Scorer (Update)\n1. Load existing quality_scores\n2. Update outcome dimension\n3. Recompute total_score\n4. Upsert quality_scores\n5. Update knowledge_entries.quality_score\n6. Emit quality.updated event" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="300" y="430" width="240" height="120" as="geometry" />
        </mxCell>
        <mxCell id="composite" value="Composite Scorer\n(On next retrieval)\nReads updated quality_score\nComputes composite = temporal × confidence × outcome × superseded × quality_factor\nRanking changes" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#303F9F;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="580" y="430" width="240" height="100" as="geometry" />
        </mxCell>
        <mxCell id="retrieval" value="Hybrid Retrieval\nRanks by composite score\nEntry position improves/declines" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#303F9F;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="880" y="430" width="200" height="80" as="geometry" />
        </mxCell>
        <!-- End -->
        <mxCell id="end" value="End: Loop Closed" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#FFEBEE;strokeColor=#C62828;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="880" y="550" width="140" height="40" as="geometry" />
        </mxCell>
        <!-- Edges -->
        <mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#2E7D32;strokeWidth=2;endArrow=block;" value="" edge="1" parent="1" source="start" target="disp">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e2" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#E65100;strokeWidth=2;endArrow=block;" value="" edge="1" parent="1" source="disp" target="cit_rec">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e3" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#C2185B;strokeWidth=2;endArrow=block;" value="" edge="1" parent="1" source="cit_rec" target="qs_init">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e4" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#C2185B;strokeWidth=2;endArrow=block;" value="" edge="1" parent="1" source="qs_init" target="async">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e5" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#00695C;strokeWidth=2;endArrow=block;" value="" edge="1" parent="1" source="outcome_start" target="analytics">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e6" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#E65100;strokeWidth=2;endArrow=block;" value="" edge="1" parent="1" source="analytics" target="qs_update">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e7" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#C2185B;strokeWidth=2;endArrow=block;" value="" edge="1" parent="1" source="qs_update" target="composite">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e8" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#303F9F;strokeWidth=2;endArrow=block;" value="" edge="1" parent="1" source="composite" target="retrieval">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e9" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#303F9F;strokeWidth=2;endArrow=block;" value="" edge="1" parent="1" source="retrieval" target="end">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### 6.2 Process: Promotion Scanner (Scheduled + Triggered)

**Trigger:** Cron (e.g. every 6 hours) OR MCP `mem_promote` tool call
**Schedule:** Configurable (default 6 hours)
**Input:** None (reads from DB)
**Output:** promotion_candidates_queued count

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Scanner triggered (cron or MCP) | N/A |
| 2 | Query knowledge_entries: scope='USER', archived=false, age ≥ 24h | On DB error: log; retry next cycle |
| 3 | Exclude entries with PENDING/APPROVED in kb_promotion_queue | - |
| 4 | **NEW:** Exclude entries with cooldown_until > now() | - |
| 5 | For each candidate: evaluate 4 criteria (rules.ts:38-84) | - |
| 6 | If criteria_met ≥ 2 AND score ≥ threshold → insert kb_promotion_queue PENDING | On insert error: log; continue next candidate |
| 7 | Return count queued | - |

**Pseudocode:**

```typescript
// PromotionScanner.scan — backend/src/modules/memory/promotion/scan-queue.ts (extended)
async function scanCandidates(): Promise<number> {
  const now = new Date();
  const minAge = new Date(now.getTime() - 24 * 60 * 60 * 1000); // 24 hours
  
  // Step 2: Base query
  const candidates = await db.knowledgeEntries.findPromotionCandidates({
    scope: 'USER',
    archived: false,
    createdBefore: minAge.toISOString(),
  });
  
  // Step 3-4: Exclude PENDING/APPROVED + cooldown
  const pendingApproved = await db.promotionQueue.findEntryIdsByStatus(['PENDING', 'APPROVED']);
  const inCooldown = await db.promotionQueue.findEntryIdsInCooldown(now);
  const excluded = new Set([...pendingApproved, ...inCooldown]);
  
  let queued = 0;
  
  for (const entry of candidates) {
    if (excluded.has(entry.id)) continue;
    
    // Step 5: Evaluate criteria (reuse rules.ts logic)
    const evaluation = evaluateCriteria(entry); // Returns { criteriaMet, score, reason }
    
    if (evaluation.criteriaMet >= 2 && evaluation.score >= 70) {
      // Step 6: Insert queue entry
      try {
        await db.promotionQueue.insert({
          promotionId: `promo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          entryId: entry.id,
          sourceTier: 'USER',
          targetTier: 'PROJECT',
          reason: maskText(evaluation.reason), // PII-free
          score: evaluation.score,
          status: 'PENDING',
          createdAt: now.toISOString(),
        });
        queued++;
      } catch (e) {
        logger.error({ err: e, entryId: entry.id }, 'Failed to queue promotion candidate');
      }
    }
  }
  
  return queued;
}
```

### 6.3 Process: Admin Review (Approve/Reject)

**Trigger:** Admin action via UI/CLI
**Schedule:** On-demand
**Input:** promotion_id, action (approve/reject), review_comment, cooldown_days (reject only)
**Output:** Updated queue entry, updated entry scope (approve)

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Admin calls approve/reject endpoint | N/A |
| 2 | Validate queue entry exists and status=PENDING | Return 400 if not |
| 3 | Mask review_comment (PII/Secret) | If masking fails: use "[MASKED]" |
| 4a | **Approve:** Update queue status=APPROVED, reviewed fields | On DB error: rollback; return 500 |
| 4b | **Approve:** Update knowledge_entries.scope = target_tier | On FK error: rollback; return 500 |
| 5a | **Reject:** Update queue status=REJECTED, reviewed fields | On DB error: rollback; return 500 |
| 5b | **Reject:** Set cooldown_until = now() + cooldown_days | Default 30 days if not provided |
| 6 | Return updated queue entry | - |

---

## 7. Security Requirements

> **Note:** Technical implementation (JWT config, encryption algorithms, input validation rules) is in TDD §7. This section defines business-level security requirements.

### 7.1 Authentication & Authorization

| Role | Permissions | Screens/Features |
|------|-------------|------------------|
| KB Consumer (User) | Read own answers, submit `mem_outcome` | Answer view, outcome feedback |
| KB Curator / Admin | Full promotion queue access (view, approve, reject), view loop metrics | Admin KB Promotion Queue, Admin Loop Metrics Dashboard |
| System (Internal) | Write citations, quality_scores, promotion_queue (via dispatchers) | All loop write paths |
| Anonymous | None | N/A |

### 7.2 Data Sensitivity Classification

| Data Type | Classification | Business Requirement |
|-----------|---------------|---------------------|
| citations.context | Confidential | Contains chunk/file/page refs + answer snippets; must be PII-free (AC-H.7) |
| quality_scores.dimensions | Internal | Quality breakdown; no PII expected but masked as defense-in-depth |
| kb_promotion_queue.reason | Internal | Criteria met description; must be PII-free (BR-PQ-10) |
| kb_promotion_queue.review_comment | Confidential | Admin comments; must be PII-free (BR-PQ-10) |
| knowledge_entries.quality_score | Internal | Denormalized score; visible to curators |
| retrieval_evidence.content_snippet | Confidential | Source text snippets; masked at write time |

### 7.3 Audit Trail

| Event | Logged Fields | Retention | Business Reason |
|-------|--------------|-----------|-----------------|
| Citation recorded | entry_id, cited_by, evidence_ids_count, timestamp | 2 years | Traceability of answer provenance (AC-H.1) |
| Quality score computed/updated | entry_id, total_score, dimensions, trigger (initial/outcome), timestamp | 2 years | Quality trend analysis (AC-H.2, AC-H.5) |
| Promotion candidate queued | promotion_id, entry_id, criteria_met, score, timestamp | 3 years | Promotion audit trail (AC-H.3) |
| Promotion approved | promotion_id, entry_id, old_scope, new_scope, reviewed_by, review_comment, timestamp | 3 years | Governance — scope change audit (BR-PQ-08) |
| Promotion rejected | promotion_id, entry_id, cooldown_until, reviewed_by, review_comment, timestamp | 3 years | Governance — rejection audit (BR-PQ-09) |
| Outcome feedback received | entry_id, outcome, note, timestamp | 2 years | Feedback loop traceability (AC-H.5) |
| PII/Secret masking applied | table, field, detected_type, masked_value, timestamp | 1 year | Security compliance (AC-H.7) |

---

## 8. Non-Functional Requirements

> **Note:** Technical implementation (caching strategy, connection pooling, monitoring setup) is in TDD §8-9. This section defines quantified business-level NFR targets.

| Category | Business Requirement | Acceptance Criteria (Quantified) |
|----------|---------------------|----------------------------------|
| **Performance** | Citation recording must not add perceptible latency to answer response | Async write completes < 500ms p95; answer API latency impact < 50ms |
| **Performance** | Quality scoring initial computation | < 1000ms p95 (includes faithfulness embedding call) |
| **Performance** | Outcome feedback update | < 200ms p95 |
| **Performance** | Promotion scanner (full scan of ~34K entries) | < 30 seconds; runs off-peak |
| **Performance** | Admin queue list API (50 items) | < 200ms p95 |
| **Performance** | Loop metrics API | < 100ms p95 |
| **Availability** | Loop write paths (citations, scores, queue) | 99.9% during business hours (08:00-22:00 local) |
| **Availability** | Admin review UI/API | 99.5% during business hours |
| **Scalability** | Support 100 concurrent answer sessions | All async writes handle 100 parallel without queue buildup |
| **Scalability** | KB growth to 100K entries | Promotion scanner < 60s; quality scores table < 100K rows |
| **Data Retention** | Citations, quality_scores, promotion_queue | 3 years (aligns with audit trail) |
| **Data Retention** | Masking audit logs | 1 year |
| **Consistency** | SQLite + PostgreSQL parity on all write/review paths | AC-H.8: identical behavior verified by parity test suite |
| **Security** | No PII/Secret in any loop table or log | AC-H.7: 0 findings in seeded PII/secret test |
| **Security** | Admin review actions require authentication | RBAC enforced on all admin endpoints |
| **Observability** | Loop health metrics queryable | AC-H.6: 4 metrics via admin API/CLI |

---

## 9. Error Handling (User-Facing)

> **Note:** Technical logging specifications (log levels, destinations, formats) are in TDD §9. This section defines user-facing error scenarios.

### 9.1 Error Scenarios

| Scenario | Severity | User Message | Expected Behavior |
|----------|----------|--------------|-------------------|
| Admin tries to approve non-PENDING candidate | Warning | "Only PENDING candidates can be approved" | Button disabled; toast shown |
| Admin tries to reject non-PENDING candidate | Warning | "Only PENDING candidates can be rejected" | Button disabled; toast shown |
| Promotion candidate entry not found | Error | "Promotion candidate not found" | 404 response; queue list refreshed |
| Entry already archived on approve | Warning | "Entry is archived; cannot promote" | Approve fails; queue stays PENDING |
| Cooldown_days invalid (<1 or >365) | Warning | "Cooldown must be 1-365 days" | Input validation; default 30 |
| Review comment exceeds 1000 chars | Warning | "Comment too long (max 1000 characters)" | Input validation; counter shown |
| PII detected in review comment (auto-masked) | Info | "Comment contains sensitive data; automatically masked" | Toast info; masked version saved |
| Metrics API unavailable | Warning | "Unable to load metrics; please retry" | Retry button; cached last values shown |
| Citation recording failed silently (async) | N/A | (No user-facing message — async) | Logged internally; metrics reflect actual count |
| Quality scoring failed silently (async) | N/A | (No user-facing message — async) | Logged internally; entry quality_score stays previous |

### 9.2 Notification Requirements

| Event | Who is Notified | Channel | Timing |
|-------|----------------|---------|--------|
| Promotion candidate queued (PENDING) | KB Curators (admin role) | In-app notification + email (configurable) | Immediate |
| Promotion approved (scope changed) | KB Curators, entry author (if tracked) | In-app notification | Immediate |
| Promotion rejected (cooldown set) | KB Curators | In-app notification | Immediate |
| Cooldown expired (candidate re-eligible) | KB Curators | In-app notification (daily digest) | Next scan cycle |
| Loop metrics anomaly (e.g. 0 citations for 1h) | Operators / On-call | Alert (PagerDuty/Slack/webhook) | Within 5 minutes |
| PII/Secret masking triggered frequently (>10/min) | Security team | Alert + audit log | Immediate |

---

## 10. Testing Considerations

### 10.1 Test Scenarios

| ID | Scenario | Input | Expected Output | Priority |
|----|----------|-------|-----------------|----------|
| TC-01 | Citation recording with valid evidenceIds | answer + 3 evidenceIds mapping to real chunks | 3 citations recorded; context includes chunk/file/page refs; masked | High |
| TC-02 | Citation recording with invalid evidenceId | answer + 1 valid + 1 invalid evidenceId | 1 recorded, 1 skipped; no fabrication | High |
| TC-03 | Citation recording with PII in snippet | answer + evidenceId where snippet contains email | Citation recorded with `[REDACTED:EMAIL]` | High |
| TC-04 | Quality scoring initial — varying signals | 2 answers with different faithfulness/coverage | 2 different total_scores; dimensions vary | High |
| TC-05 | Quality scoring — outcome update changes score | mem_outcome success → then fail on same entry | total_score increases then decreases; composite ranking changes | High |
| TC-06 | Promotion scanner — candidate meets 2 criteria | entry with citations=3, access_count=10, quality=75 | Candidate queued PENDING; reason lists criteria met | High |
| TC-07 | Promotion scanner — candidate meets 1 criterion only | entry with citations=3, access_count=2, quality=60 | NOT queued (minCriteriaMet=2) | High |
| TC-08 | Promotion scanner — cooldown exclusion | REJECTED entry with cooldown_until=future | Excluded from scan | High |
| TC-09 | Admin approve — scope updated | PENDING candidate, approve action | Queue status=APPROVED; entry scope=PROJECT | High |
| TC-10 | Admin reject — cooldown set | PENDING candidate, reject with cooldown_days=14 | Queue status=REJECTED; cooldown_until=now+14d | High |
| TC-11 | Admin reject — default cooldown | PENDING candidate, reject no cooldown_days | cooldown_until=now+30d | Medium |
| TC-12 | Loop metrics API — all four metrics | DB with sample data | JSON with citations_recorded, entries_scored, promotion_candidates, promote_rate | High |
| TC-13 | SQLite/PostgreSQL parity — citation write | Same test on both engines | Identical row count, constraints, behavior | High |
| TC-14 | SQLite/PostgreSQL parity — approve/reject | Same test on both engines | Identical scope change, cooldown behavior | High |
| TC-15 | Before/after ranking proof | entry with quality_score=60 → mem_outcome success → quality_score=85 | Composite score increases; retrieval rank improves | High |
| TC-16 | PII masking — email in citation context | citation context with "user@example.com" | Stored as "[REDACTED:EMAIL]" | High |
| TC-17 | PII masking — API key in review_comment | review_comment with "sk_live_abc123" | Stored as "[REDACTED:CREDENTIAL]" | High |
| TC-18 | Concurrent citation recording | 50 parallel answer sessions | All citations recorded; no deadlocks; UNIQUE constraint respected | Medium |
| TC-19 | Promotion scanner performance | 34K entries, 100 candidates | Scan completes < 30s | Medium |
| TC-20 | Quality scoring performance | answer with 10 citations | Scoring completes < 1s p95 | Medium |

---

## 11. Appendix

### Diagrams

| Diagram | File |
|---------|------|
| System Context Diagram | [system-context.drawio](diagrams/system-context.drawio) |
| ER Diagram | [er-diagram.drawio](diagrams/er-diagram.drawio) |
| Process Flow - Answer to Quality Score | [process-answer-to-quality.drawio](diagrams/process-answer-to-quality.drawio) |
| Promotion Scanner Flow | (embedded in §6.2 pseudocode) |
| Admin Review Flow | (embedded in §3.3.2 use case) |

### Change Log from BRD

| # | Change | Reason |
|---|--------|--------|
| 1 | Added explicit weight breakdown for quality scoring (faithfulness 30%, token_coverage 25%, outcome 25%, confidence 20%) | Derived from promotion rules weights; not in BRD but needed for implementation |
| 2 | Added `retrieval_evidence` as explicit entity | BRD references it as citation source but not in data model section |
| 3 | Added cooldown exclusion in promotion scanner (Step 4 in §6.2) | BRD AC-H.4 requires it; existing scan-queue.ts doesn't implement |
| 4 | Added masking integration points for all write paths | BRD AC-H.7 / K7 requires it |
| 5 | Added Composite Scorer quality_factor extension note | BRD A3 assumes CompositeScorer consumes quality_score; may need design update |
| 6 | Quantified all NFR targets | BRD §8 had categories only; FSD requires measurable targets |
| 7 | Added detailed error code table for admin review | BRD §9 had user-facing errors only; FSD needs complete matrix |
| 8 | Added 20 test scenarios with priority | BRD AC-H.9 requires unit+integration per AC; FSD expands to concrete TCs |

### Open Issues

| # | Issue | Owner | Target Date | Status |
|---|-------|-------|-------------|--------|
| OI-1 | CompositeScorer must be extended to include quality_score as ranking factor (quality_factor) | SA Agent | Before DEV start | Open |
| OI-2 | Confirm `retrieval_evidence` table schema matches citation needs (chunk_id, file_path, page_num) | SA Agent | Before DEV start | Open |
| OI-3 | Define faithfulness computation method (embedding model, similarity threshold) | SA Agent | Before DEV start | Open |
| OI-4 | Verify SQLite/PostgreSQL DialectHelper covers all new queries | DEV Agent | During implementation | Open |
| OI-5 | Determine promotion scanner cron schedule (default 6h?) | SM / Ops | Before Phase 5 | Open |
| OI-6 | Define admin notification channels (email, Slack, in-app) | SM / DevOps | Before Phase 5 | Open |

### Traceability Matrix (BRD AC → FSD FR)

| BRD AC | Description | FSD Section | FSD Use Case | Test Case |
|--------|-------------|-------------|--------------|-----------|
| AC-H.1 | Citations recorded, mappable to chunk/file/page, no fabrication | §3.1, §6.1 | UC-001 | TC-01, TC-02, TC-03 |
| AC-H.2 | Quality scores from real signals, not constants | §3.2, §6.1 | UC-002 | TC-04 |
| AC-H.3 | Promotion queue with approve/reject updating scope | §3.3, §6.2, §6.3 | UC-003 | TC-06, TC-09, TC-10 |
| AC-H.4 | Cooldown respected; junk filtered | §3.3, §6.2 | UC-003 | TC-07, TC-08, TC-11 |
| AC-H.5 | Outcome feedback changes quality score → ranking | §3.4, §6.1 | UC-004 | TC-05, TC-15 |
| AC-H.6 | Four metrics queryable from admin/CLI | §3.5 | UC-005 | TC-12 |
| AC-H.7 | No PII/secret in loop tables/logs | §3.6, §7.2, §7.3 | UC-006 | TC-16, TC-17 |
| AC-H.8 | SQLite/PostgreSQL parity on write/review paths | §8, §6.3 | UC-003 (review) | TC-13, TC-14 |
| AC-H.9 | Unit + integration tests with real evidence per AC | §10 | All UCs | TC-01 through TC-20 |

---

*End of FSD — SA4E-474 v1.1 (TA Agent Technical Enrichment, 2026-12-22). Next phase: SA Design (TDD) after SM dispatch.*

## Addendum 2026-12-24 — hành vi chức năng as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Cấu hình người dùng thấy: kbRag.selfLearningEnabled (mặc định TẮT), selfLearningCooldownDays 30, selfLearningJunkQualityFloor 20, selfLearningMinSummaryChars 3.
- Màn hình: trang admin backend → Configuration → nút **kbRag** / **kbRagStatus** (chỉ với các ticket có khóa kbRag).
- Hướng dẫn người dùng (ảnh thật từ bản build): `UG.md`.

![screenshot-config-kbrag-selflearning.png](diagrams/screenshot-config-kbrag-selflearning.png)

![screenshot-kb-quality-selflearning.png](diagrams/screenshot-kb-quality-selflearning.png)

