# Software Test Cases (STC)

## SDLC-Agents-4-Enterprise — SA4E-471: [P1] KB Doc-Graph: Backfill knowledge_graph_edges + Edge Lifecycle Sync + Multi-hop Expansion

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-471 |
| Title | [P1] KB Doc-Graph: Backfill knowledge_graph_edges + Edge Lifecycle Sync + Multi-hop Expansion |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related STP | STP-v1.0-SA4E-471.docx |
| Related FSD | FSD-v1.0-SA4E-471.docx |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initiate document — auto-generated from FSD use cases and business rules |

---

## Test Case Summary

| Category | ID Range | Count | Priority |
|----------|----------|-------|----------|
| Functional — Happy Path | TC-001 to TC-099 | 22 | High |
| Functional — Alternative Flows | TC-100 to TC-199 | 8 | High |
| Functional — Exception/Error Flows | TC-200 to TC-299 | 12 | High |
| Business Rule Validation | TC-300 to TC-399 | 18 | High |
| Boundary & Negative Testing | TC-400 to TC-499 | 10 | Medium |
| UI/UX Testing | TC-500 to TC-599 | 0 | N/A |
| Non-Functional (Performance, Security) | TC-600 to TC-699 | 8 | Medium |
| Integration Testing | TC-700 to TC-799 | 10 | High |
| Regression Testing | TC-800 to TC-899 | 5 | Medium |
| **Total** | | **93** | |

> **Note:** This story is backend-only — no UI/UX test cases (TC-500 to TC-599 = 0).

---

## 1. Functional Test Cases — Happy Path

### TC-001: Backfill PLAN Mode — Basic Execution

| Field | Value |
|-------|-------|
| **ID** | TC-001 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-001, BR-BF-01, BR-BF-02, BR-BF-03, AC-E.1, AC-E.9 |
| **Preconditions** | - SQLite DB with 34,564 knowledge_entries<br>- knowledge_graph_edges table exists (0 rows)<br>- Migration v11 applied (unique index exists)<br>- CLI built |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `kb-graph:backfill --mode=PLAN` | CLI shows estimated entries to process (~34,564) |
| 2 | Verify output includes estimated edges per strategy | Output shows: {TicketRef: N, FilePathRef: N, ClassNameRef: N, BelongsTo: N} |
| 3 | Verify no DB writes occurred | `SELECT COUNT(*) FROM knowledge_graph_edges` returns 0 |
| 4 | Verify structured log output | JSON log contains batch estimates, no errors |

**Test Data:** Pre-seeded entries from `pre-seeded-entries.csv`
**Postconditions:** DB unchanged, edges still 0

---

### TC-002: Backfill APPLY Mode — First Run Creates Edges

| Field | Value |
|-------|-------|
| **ID** | TC-002 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-001, BR-BF-01 to BR-BF-07, AC-E.1, AC-E.9 |
| **Preconditions** | - SQLite DB with 34,564 knowledge_entries<br>- knowledge_graph_edges table exists (0 rows)<br>- Migration v11 applied (unique index exists)<br>- SM approval granted (PLAN→APPLY gate) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `kb-graph:backfill --mode=APPLY` | CLI processes entries in batches of 1000 |
| 2 | Verify progress logs per batch | Each batch logs: entries processed, edges created, per-strategy counts |
| 3 | Verify final summary output | JSON report: total_entries_processed=34564, total_edges_created>0, edges_by_strategy populated |
| 4 | Verify edges exist in DB | `SELECT COUNT(*) FROM knowledge_graph_edges` returns > 0 (expected 150K–300K) |
| 5 | Verify audit log entry | `memory_audit` has `EDGE_BACKFILL_APPLY` event with actual counts |

**Test Data:** Pre-seeded entries from `pre-seeded-entries.csv`
**Postconditions:** knowledge_graph_edges populated with >0 rows

---

### TC-003: Backfill Idempotency — Second Run Produces Zero New Edges

| Field | Value |
|-------|-------|
| **ID** | TC-003 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | AC-E.2, BR-BF-04, BR-BF-05, AC-E.9 |
| **Preconditions** | - Backfill APPLY already run once (TC-002 passed)<br>- knowledge_graph_edges has >0 rows |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Record current edge count | `SELECT COUNT(*) FROM knowledge_graph_edges` → N |
| 2 | Run `kb-graph:backfill --mode=APPLY` again | CLI completes without errors |
| 3 | Verify edge count unchanged | `SELECT COUNT(*) FROM knowledge_graph_edges` still returns N |
| 4 | Verify duplicate check query returns 0 | `SELECT source_id, target_id, relation, COUNT(*) FROM knowledge_graph_edges GROUP BY source_id, target_id, relation HAVING COUNT(*) > 1` returns 0 rows |
| 5 | Verify final report shows 0 new edges | JSON report: total_edges_created = 0 |

**Test Data:** Same as TC-002
**Postconditions:** Edge count unchanged, no duplicates

---

### TC-004: Ingest Creates Edges — All Four Strategies

| Field | Value |
|-------|-------|
| **ID** | TC-004 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-002, BR-LC-01, AC-E.3, AC-E.9 |
| **Preconditions** | - Clean DB (or isolated test DB)<br>- Migration v11 applied<br>- No existing entry with test content |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest` with content containing: ticket ref "SA4E-471", file path "src/module.ts", class name "MemoryEngineCrud", and source "BRD" | Entry created successfully |
| 2 | Query edges for new entry | 4 edges created:<br>- 1 DISCUSSES (ticket ref)<br>- 1 REFERENCES (file path)<br>- 1 REFERENCES (class name)<br>- 1 BELONGS_TO (source) |
| 3 | Verify edge weights match strategy defaults | DISCUSSES=0.5, REFERENCES=0.6, BELONGS_TO=0.6 |
| 4 | Verify audit log | `memory_audit` has `EDGE_INGEST` with per-strategy counts |

**Test Data:** From `lifecycle-testdata.csv` — entry with all 4 strategy triggers
**Postconditions:** Entry + 4 edges exist

---

### TC-005: Update Refreshes Edges — Content Change

| Field | Value |
|-------|-------|
| **ID** | TC-005 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-003, BR-LC-02, BR-LC-07, AC-E.3, AC-E.9 |
| **Preconditions** | - Entry exists with edges (from TC-004)<br>- Entry has 4 edges from 4 strategies |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Record current edge count for entry | `SELECT COUNT(*) FROM knowledge_graph_edges WHERE source_id=X OR target_id=X` → 4 |
| 2 | Call `updateTags` (or admin edit) with new content: ticket ref "SA4E-472", file path "src/new.ts", class "NewClass", source "FSD" | Entry updated, `updated_at` changed |
| 3 | Verify old edges deleted | `SELECT COUNT(*) FROM knowledge_graph_edges WHERE source_id=X OR target_id=X` → 0 (old) then 4 (new) |
| 4 | Verify new edges match new content | Edges: DISCUSSES(SA4E-472), REFERENCES(src/new.ts), REFERENCES(NewClass), BELONGS_TO(FSD) |
| 5 | Verify audit log | `memory_audit` has `EDGE_UPDATE` with edges_deleted=4, edges_created=4 |

**Test Data:** From `lifecycle-testdata.csv` — update scenario
**Postconditions:** Entry updated, edges refreshed to match new content

---

### TC-006: Delete Removes Edges — Source and Target

| Field | Value |
|-------|-------|
| **ID** | TC-006 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-004, BR-LC-03, AC-E.3, AC-E.9 |
| **Preconditions** | - Entry A has edges as source (to B, C)<br>- Entry D has edges as target (from A)<br>- Total 3 edges involving entry A |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Record edges where A is source or target | Count = 3 |
| 2 | Call `deleteEntry(A)` | Entry A deleted |
| 3 | Verify all 3 edges removed | `SELECT COUNT(*) FROM knowledge_graph_edges WHERE source_id=A OR target_id=A` → 0 |
| 4 | Verify other entries (B, C, D) still exist | `SELECT * FROM knowledge_entries WHERE id IN (B,C,D)` → 3 rows |
| 5 | Verify audit log | `memory_audit` has `EDGE_DELETE` with edges_removed=3 |

**Test Data:** From `lifecycle-testdata.csv` — delete scenario
**Postconditions:** Entry A gone, all related edges removed

---

### TC-007: Orphan Edge Scan — Zero Orphans After Mixed Operations

| Field | Value |
|-------|-------|
| **ID** | TC-007 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | BR-LC-04, AC-E.3, AC-E.9 |
| **Preconditions** | - Multiple entries with edges created/updated/deleted<br>- Mixed operations performed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run orphan scan query | `SELECT COUNT(*) FROM knowledge_graph_edges WHERE source_id NOT IN (SELECT id FROM knowledge_entries) OR target_id NOT IN (SELECT id FROM knowledge_entries)` |
| 2 | Verify result | Returns 0 (zero orphan edges) |

**Test Data:** From `lifecycle-testdata.csv` — mixed operations
**Postconditions:** Zero orphans confirmed

---

### TC-008: Multi-hop Depth=1 — Direct Neighbors Only

| Field | Value |
|-------|-------|
| **ID** | TC-008 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-005, BR-MH-01, BR-MH-04, AC-E.4, AC-E.9 |
| **Preconditions** | - knowledge_graph_edges populated (post-backfill)<br>- Entry graph: A→B, B→C, C→D (chain) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `expandKBGraph([A], {maxDepth: 1, nodeCap: 100})` | Returns expanded_entry_ids = [B] |
| 2 | Verify depth_reached = 1 | Result.depth_reached === 1 |
| 3 | Verify nodes_visited = 2 | Result.nodes_visited === 2 (A + B) |
| 4 | Verify branches_cut = 0 | Result.branches_cut === 0 |

**Test Data:** From `multi-hop-testdata.csv` — chain graph
**Postconditions:** Only direct neighbors returned

---

### TC-009: Multi-hop Depth=2 — Neighbors + Neighbors of Neighbors

| Field | Value |
|-------|-------|
| **ID** | TC-009 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-005, BR-MH-01, BR-MH-04, AC-E.4, AC-E.9 |
| **Preconditions** | - Entry graph: A→B, B→C, C→D (chain)<br>- A also connects to E |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `expandKBGraph([A], {maxDepth: 2, nodeCap: 100})` | Returns expanded_entry_ids = [B, C, E] (order may vary) |
| 2 | Verify depth_reached = 2 | Result.depth_reached === 2 |
| 3 | Verify nodes_visited = 4 | Result.nodes_visited === 4 (A, B, C, E) |
| 4 | Verify D NOT included (depth 3) | D not in expanded_entry_ids |
| 5 | Verify branches_cut = 0 | Result.branches_cut === 0 |

**Test Data:** From `multi-hop-testdata.csv` — chain + branch graph
**Postconditions:** Depth-2 expansion works correctly

---

### TC-010: Multi-hop Default Config (Depth=2, NodeCap=100)

| Field | Value |
|-------|-------|
| **ID** | TC-010 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-005, BR-MH-01, BR-MH-02, AC-E.4, AC-E.9 |
| **Preconditions** | - knowledge_graph_edges populated |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `expandKBGraph([seedId])` with no config | Uses defaults: maxDepth=2, nodeCap=100 |
| 2 | Verify config applied | Result respects depth 2, node cap 100 |
| 3 | Verify relation weights default | Default weights used (SUPERSEDES=1.0, DISCUSSES=0.8, etc.) |

**Test Data:** From `multi-hop-testdata.csv`
**Postconditions:** Default config behavior verified

---

### TC-011: Ground-truth Query — "Documents Related to Decision Y"

| Field | Value |
|-------|-------|
| **ID** | TC-011 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | AC-E.5, BR-REL-02, AC-E.9 |
| **Preconditions** | - Ground-truth fixture loaded: 5 entries labeled as "related to decision Y"<br>- Edges populated connecting them |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `expandKBGraph` with seed from "decision Y" entry | Returns expanded entry IDs |
| 2 | Verify all 5 ground-truth entries in result | All 5 labeled entry IDs present in expanded_entry_ids |
| 3 | Verify no false positives (or minimal) | Precision ≥ 80% (configurable threshold) |
| 4 | Verify query completes in <100ms | p95 latency ≤ 100ms |

**Test Data:** From `multi-hop-testdata.csv` — ground-truth fixture
**Postconditions:** Ground-truth query validated

---

### TC-012: Backfill with Project Filter — Only SA4E Entries

| Field | Value |
|-------|-------|
| **ID** | TC-012 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-001 AF-1, BR-BF-01, AC-E.1 |
| **Preconditions** | - DB has entries with project="SA4E" (100) and project="OTHER" (200)<br>- knowledge_graph_edges empty |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `kb-graph:backfill --mode=APPLY --project-filter=SA4E` | Only SA4E entries processed |
| 2 | Verify edges created only for SA4E entries | `SELECT COUNT(*) FROM knowledge_graph_edges WHERE source_id IN (SELECT id FROM knowledge_entries WHERE project='SA4E')` > 0 |
| 3 | Verify no edges for OTHER project | `SELECT COUNT(*) FROM knowledge_graph_edges WHERE source_id IN (SELECT id FROM knowledge_entries WHERE project='OTHER')` = 0 |

**Test Data:** From `backfill-testdata.csv` — project filter scenario
**Postconditions:** Project-filtered backfill verified

---

### TC-013: Backfill Resume from Offset

| Field | Value |
|-------|-------|
| **ID** | TC-013 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-001 AF-2, BR-BF-02 |
| **Preconditions** | - DB has 5000 entries<br>- knowledge_graph_edges empty |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `kb-graph:backfill --mode=APPLY --offset=2000 --page-size=1000` | Processes entries 2001-5000 (3 batches) |
| 2 | Verify entries 1-2000 have no edges | `SELECT COUNT(*) FROM knowledge_graph_edges WHERE source_id IN (SELECT id FROM knowledge_entries WHERE id <= 2000)` = 0 |
| 3 | Verify entries 2001-5000 have edges | Count > 0 |

**Test Data:** From `backfill-testdata.csv` — offset scenario
**Postconditions:** Resume from offset works

---

### TC-014: Edge Cap Per Entry — Max 50 Edges

| Field | Value |
|-------|-------|
| **ID** | TC-014 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | BR-CC-01, BR-CC-02, AC-E.7 |
| **Preconditions** | - Entry with content matching >50 potential edges (many ticket refs, file paths, classes) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest entry with 100 ticket refs, 50 file paths, 30 class names | Entry created |
| 2 | Count edges for this entry | Total edges ≤ 50 (cap enforced) |
| 3 | Verify per-strategy distribution | Edges distributed across strategies, top-weighted prioritized |
| 4 | Verify log shows cap applied | Structured log contains edge cap info |

**Test Data:** From `edge-cap-testdata.csv` — high-density entry
**Postconditions:** Edge cap enforced

---

### TC-015: Canonical Relations — DISCUSSES for Ticket Refs

| Field | Value |
|-------|-------|
| **ID** | TC-015 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | BR-REL-01, BR-REL-04, AC-E.1 |
| **Preconditions** | - Clean DB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest entry with content "See SA4E-471 for details" | Edge created with relation="DISCUSSES" |
| 2 | Verify relation not "reference" | `SELECT relation FROM knowledge_graph_edges WHERE source_id=X` → "DISCUSSES" |

**Test Data:** From `lifecycle-testdata.csv` — ticket ref only
**Postconditions:** Canonical relation verified

---

### TC-016: Canonical Relations — REFERENCES for File Paths

| Field | Value |
|-------|-------|
| **ID** | TC-016 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | BR-REL-01, BR-REL-04, AC-E.1 |
| **Preconditions** | - Clean DB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest entry with content "File: src/memory/engine/crud.ts" | Edge created with relation="REFERENCES" |
| 2 | Verify relation | `SELECT relation FROM knowledge_graph_edges WHERE source_id=X` → "REFERENCES" |

**Test Data:** From `lifecycle-testdata.csv` — file path only
**Postconditions:** Canonical relation verified

---

### TC-017: Canonical Relations — REFERENCES for Class Names

| Field | Value |
|-------|-------|
| **ID** | TC-017 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | BR-REL-01, BR-REL-04, AC-E.1 |
| **Preconditions** | - Clean DB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest entry with content "Class MemoryEngineCrud handles..." | Edge created with relation="REFERENCES" |
| 2 | Verify relation | `SELECT relation FROM knowledge_graph_edges WHERE source_id=X` → "REFERENCES" |

**Test Data:** From `lifecycle-testdata.csv` — class name only
**Postconditions:** Canonical relation verified

---

### TC-018: Canonical Relations — BELONGS_TO for Source

| Field | Value |
|-------|-------|
| **ID** | TC-018 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | BR-REL-01, BR-REL-04, AC-E.1 |
| **Preconditions** | - Clean DB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest entry with source="BRD-SA4E-471" | Edge created with relation="BELONGS_TO" |
| 2 | Verify relation | `SELECT relation FROM knowledge_graph_edges WHERE source_id=X` → "BELONGS_TO" |

**Test Data:** From `lifecycle-testdata.csv` — source only
**Postconditions:** Canonical relation verified

---

### TC-019: Canonical Relations — SUPERSEDES from Supersession Dispatcher

| Field | Value |
|-------|-------|
| **ID** | TC-019 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | BR-LC-06, BR-REL-01 |
| **Preconditions** | - Entry A exists<br>- Entry B created as supersession of A |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create supersession chain A → B | SUPERSEDES edge from B to A |
| 2 | Verify relation | `SELECT relation FROM knowledge_graph_edges WHERE source_id=B AND target_id=A` → "SUPERSEDES" |
| 3 | Verify weight = 0.8 | Edge weight = 0.8 |

**Test Data:** From `supersession-testdata.csv`
**Postconditions:** SUPERSEDES edge verified

---

### TC-020: Admin Populate-edges Endpoint — Uses Canonical Relations

| Field | Value |
|-------|-------|
| **ID** | TC-020 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | FSD §3.2.5 BR-LC-06, BR-REL-04 |
| **Preconditions** | - DB with entries, no edges<br>- Auth with GRAPH_MAINTAIN |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | POST `/admin/kb-graph/populate-edges` | Job starts, returns job_id |
| 2 | Wait for completion | Job status = COMPLETED |
| 3 | Verify edges use canonical relations | No edges with relation="reference"; only DISCUSSES, REFERENCES, BELONGS_TO, SUPERSEDES |
| 4 | Verify per-strategy counts in result | Result includes edges_by_strategy breakdown |

**Test Data:** From `backfill-testdata.csv`
**Postconditions:** Admin endpoint uses canonical vocabulary

---

### TC-021: Backfill Structured Logging — Per-Strategy Counts

| Field | Value |
|-------|-------|
| **ID** | TC-021 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | BR-BF-03, BR-CC-02, AC-E.1 |
| **Preconditions** | - Backfill APPLY running |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Check logs during backfill | Each batch log contains: batch_num, entriesProcessed, edgesCreated, edgesByStrategy {TicketRef, FilePathRef, ClassNameRef, BelongsTo} |
| 2 | Verify final summary log | Contains total_edges_created, edges_by_strategy, duration_ms |

**Test Data:** From `backfill-testdata.csv`
**Postconditions:** Logging verified

---

### TC-022: Multi-hop Branch Cut Warning Logged

| Field | Value |
|-------|-------|
| **ID** | TC-022 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | BR-MH-03, AC-E.7 |
| **Preconditions** | - Graph with high-degree hub node<br>- nodeCap=10 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `expandKBGraph([hub], {maxDepth: 2, nodeCap: 10})` | Returns partial results |
| 2 | Verify warning in result | `warnings` array contains "Node cap reached at depth X, Y branches cut" |
| 3 | Verify structured log | pino warn log with seedIds, maxDepth, nodeCap, branchesCut |

**Test Data:** From `multi-hop-testdata.csv` — hub graph
**Postconditions:** Warning logged correctly

---

## 2. Functional Test Cases — Alternative Flows

### TC-100: Backfill PLAN Mode with Project Filter

| Field | Value |
|-------|-------|
| **ID** | TC-100 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-001 AF-1 |
| **Preconditions** | - DB with mixed projects |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `kb-graph:backfill --mode=PLAN --project-filter=SA4E` | Plan shows estimates only for SA4E entries |

**Test Data:** From `backfill-testdata.csv`
**Postconditions:** Plan filtered correctly

---

### TC-101: Backfill APPLY with Custom Page Size

| Field | Value |
|-------|-------|
| **ID** | TC-101 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-001, BR-BF-02 |
| **Preconditions** | - DB with 5000 entries |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `kb-graph:backfill --mode=APPLY --page-size=500` | Processes in batches of 500 (10 batches) |

**Test Data:** From `backfill-testdata.csv`
**Postconditions:** Custom page size works

---

### TC-102: Multi-hop Depth=3 (Ceiling) — Max Expansion

| Field | Value |
|-------|-------|
| **ID** | TC-102 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-005 AF-2, BR-MH-01 |
| **Preconditions** | - Graph: A→B→C→D→E (chain of 5) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `expandKBGraph([A], {maxDepth: 3, nodeCap: 100})` | Returns [B, C, D] (depth 3 reached) |
| 2 | Verify depth_reached = 3 | Result.depth_reached === 3 |
| 3 | Verify E not included (depth 4) | E not in expanded_entry_ids |

**Test Data:** From `multi-hop-testdata.csv` — depth-3 chain
**Postconditions:** Ceiling depth works

---

### TC-103: Multi-hop with Custom Relation Weights

| Field | Value |
|-------|-------|
| **ID** | TC-103 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-005, BR-MH-01, BR-REL-03 |
| **Preconditions** | - Graph with mixed relation types |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `expandKBGraph([seed], {relationWeights: {SUPERSEDES: 1.0, DISCUSSES: 0.1}})` | Traversal prioritizes SUPERSEDES edges over DISCUSSES |

**Test Data:** From `multi-hop-testdata.csv` — mixed relations
**Postconditions:** Custom weights affect traversal priority

---

### TC-104: Update Refreshes Edges — Tags Only Change

| Field | Value |
|-------|-------|
| **ID** | TC-104 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-003, BR-LC-02 |
| **Preconditions** | - Entry with edges exists |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `updateTags` with only tags changed (content unchanged) | Edges refreshed (re-extracted from same content → same edges) |
| 2 | Verify edge count same | Before and after edge count identical |

**Test Data:** From `lifecycle-testdata.csv` — tags-only update
**Postconditions:** Tags-only update refreshes edges correctly

---

### TC-105: Admin Edit API Triggers Edge Refresh

| Field | Value |
|-------|-------|
| **ID** | TC-105 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-003, FSD §3.2.5 Integration Points |
| **Preconditions** | - Entry with edges exists<br>- Auth with KB_WRITE |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | PUT `/admin/kb/entries/{id}` with new content | Entry updated, edges refreshed |
| 3 | Verify audit log | EDGE_UPDATE event logged |

**Test Data:** From `lifecycle-testdata.csv`
**Postconditions:** Admin edit triggers lifecycle

---

### TC-106: mem_ingest Upsert Triggers Edge Refresh

| Field | Value |
|-------|-------|
| **ID** | TC-106 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-003, FSD §3.2.5 Integration Points |
| **Preconditions** | - Entry with edges exists |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest` with same source+id but new content | Entry upserted, edges refreshed |
| 2 | Verify edges match new content | Old edges gone, new edges from new content |

**Test Data:** From `lifecycle-testdata.csv`
**Postconditions:** Upsert triggers lifecycle

---

### TC-107: Multi-hop Depth Clamped to 3 with Warning

| Field | Value |
|-------|-------|
| **ID** | TC-107 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-005 EF-2, BR-MH-01 |
| **Preconditions** | - Any graph |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `expandKBGraph([seed], {maxDepth: 5})` | Depth clamped to 3, warning in result.warnings |

**Test Data:** From `multi-hop-testdata.csv`
**Postconditions:** Ceiling enforced with warning

---

## 3. Functional Test Cases — Exception/Error Flows

### TC-200: Backfill PLAN — Unique Index Missing

| Field | Value |
|-------|-------|
| **ID** | TC-200 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-001 EF-1, FSD §9.1, AC-E.2 |
| **Preconditions** | - Migration v11 NOT applied (no unique index) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `kb-graph:backfill --mode=PLAN` | CLI fails fast with error: "Unique index on (source_id, target_id, relation) required. Run migration first." |
| 2 | Verify no partial plan generated | Exit code ≠ 0 |

**Test Data:** From `error-handling-testdata.csv` — no unique index
**Postconditions:** Clear error, no DB writes

---

### TC-201: Backfill APPLY — Unique Index Missing

| Field | Value |
|-------|-------|
| **ID** | TC-201 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-001 EF-1, FSD §9.1 |
| **Preconditions** | - Migration v11 NOT applied |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `kb-graph:backfill --mode=APPLY` | CLI refuses: "Unique index required. Run migration v11 first." |

**Test Data:** From `error-handling-testdata.csv`
**Postconditions:** APPLY blocked without unique index

---

### TC-202: Backfill — Concurrent APPLY Rejected

| Field | Value |
|-------|-------|
| **ID** | TC-202 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | TC-018, BR-BF-06, FSD §9.1 |
| **Preconditions** | - Backfill APPLY already running |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Start second `kb-graph:backfill --mode=APPLY` | Second CLI rejected: "A backfill job is already running. Wait for completion or cancel." |

**Test Data:** From `error-handling-testdata.csv` — concurrent run
**Postconditions:** Mutex prevents concurrent writes

---

### TC-203: Backfill — Database Lock Retry

| Field | Value |
|-------|-------|
| **ID** | TC-203 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-001 EF-2, BR-BF-02, TC-019 |
| **Preconditions** | - DB locked by another transaction |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run backfill batch when DB locked | Retries 3x with exponential backoff |
| 2 | If lock persists after 3 retries | Batch fails with error, logs failure |
| 3 | Other batches continue | Backfill doesn't stop entirely |

**Test Data:** From `error-handling-testdata.csv` — lock simulation
**Postconditions:** Retry logic works

---

### TC-204: Backfill — Out of Memory Auto-Reduce Page Size

| Field | Value |
|-------|-------|
| **ID** | TC-204 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-001 EF-3, BR-CC-03 |
| **Preconditions** | - Large entries causing OOM at page_size=1000 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run backfill, trigger OOM | Page size auto-reduced (e.g., 1000 → 500 → 250) |
| 2 | Verify warning logged | "Reduced page size to X due to memory pressure" |
| 3 | Verify backfill completes | Eventually finishes with smaller batches |

**Test Data:** From `error-handling-testdata.csv` — OOM simulation
**Postconditions:** Memory guard works

---

### TC-205: Update — Edge Refresh Fails, Entry Rollback

| Field | Value |
|-------|-------|
| **ID** | TC-205 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003 EF-1, BR-LC-07, FSD §9.1 |
| **Preconditions** | - Entry with edges<br>- DB constraint violation on edge insert (simulated) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Update entry content (triggers edge refresh) | Transaction rolls back: entry NOT updated, edges NOT deleted |
| 2 | Verify error returned | "Entry updated but edge refresh failed. Edges may be stale. Run manual refresh." |
| 3 | Verify audit log | EDGE_UPDATE with error field populated |

**Test Data:** From `error-handling-testdata.csv` — edge insert failure
**Postconditions:** Transactional rollback verified

---

### TC-206: Update — Edge Re-extract Fails, Alert

| Field | Value |
|-------|-------|
| **ID** | TC-206 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003 EF-2, FSD §9.1 |
| **Preconditions** | - Entry with edges<br>- Edge extraction throws (simulated) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Update entry content | Entry updated, old edges deleted, but re-extract fails |
| 2 | Verify alert logged | Error logged, admin notified |
| 3 | Verify edges stale | Entry has new content but no edges (or old edges if rollback) |

**Test Data:** From `error-handling-testdata.csv` — extraction failure
**Postconditions:** Failure handling verified

---

### TC-207: Multi-hop — Invalid Node Cap (0 or Negative)

| Field | Value |
|-------|-------|
| **ID** | TC-207 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-005 EF-1, BR-MH-02 |
| **Preconditions** | - Any graph |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `expandKBGraph([seed], {nodeCap: 0})` | Uses default 100, logs warning "nodeCap clamped to default 100" |

**Test Data:** From `error-handling-testdata.csv`
**Postconditions:** Default applied with warning

---

### TC-208: Multi-hop — Graph Cycle Handling

| Field | Value |
|-------|-------|
| **ID** | TC-208 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-005 EF-3, BR-MH-04 |
| **Preconditions** | - Graph with cycle: A→B→C→A |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `expandKBGraph([A], {maxDepth: 3, nodeCap: 100})` | No infinite loop; visited set prevents re-visiting |
| 2 | Verify result finite | Returns neighbors without hanging |

**Test Data:** From `error-handling-testdata.csv` — cyclic graph
**Postconditions:** Cycle handled correctly

---

### TC-209: Admin API — Invalid Mode Parameter

| Field | Value |
|-------|-------|
| **ID** | TC-209 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §3.1.5, FSD §9.1 |
| **Preconditions** | - Auth with GRAPH_MAINTAIN |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | POST `/admin/kb-graph/backfill` with mode="INVALID" | Returns 400: "Mode must be PLAN or APPLY" |

**Test Data:** From `error-handling-testdata.csv`
**Postconditions:** Validation works

---

### TC-210: Admin API — Page Size Out of Range

| Field | Value |
|-------|-------|
| **ID** | TC-210 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §3.1.5, FSD §9.1 |
| **Preconditions** | - Auth with GRAPH_MAINTAIN |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | POST with page_size=50 | Returns 400: "Page size must be 100–5000" |
| 2 | POST with page_size=6000 | Returns 400: "Page size must be 100–5000" |

**Test Data:** From `error-handling-testdata.csv`
**Postconditions:** Range validation works

---

### TC-211: Multi-hop — SA4E-460 Not Complete (Chunk Edges)

| Field | Value |
|-------|-------|
| **ID** | TC-211 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §9.1, BR-CH-02 |
| **Preconditions** | - SA4E-460 migration not run (no knowledge_chunks table) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run backfill or ingest | Proceeds with entry-level edges only; source_chunk_id/target_chunk_id = NULL |
| 2 | Verify info log | "Chunk-level edges require SA4E-460. Entry-level edges only." |

**Test Data:** From `error-handling-testdata.csv`
**Postconditions:** Graceful degradation without chunks

---

## 4. Business Rule Validation

### TC-300: BR-BF-01 — Backfill Reuses Existing Function

| Field | Value |
|-------|-------|
| **ID** | TC-300 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-BF-01 |
| **Preconditions** | - Code inspection |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Review backfill CLI code | Calls `extractAndInsertIngestEdges` — no duplicate extraction logic |

**Test Data:** Code review
**Postconditions:** Reuse verified

---

### TC-301: BR-BF-02 — Batch Size ≤ 1000

| Field | Value |
|-------|-------|
| **ID** | TC-301 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-BF-02 |
| **Preconditions** | - Backfill running |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify CLI default page_size = 1000 | Default is 1000 |
| 2 | Verify max page_size = 5000 | Validation rejects >5000 |

**Test Data:** From `backfill-testdata.csv`
**Postconditions:** Batch size constraint enforced

---

### TC-302: BR-BF-03 — Per-Strategy Logging

| Field | Value |
|-------|-------|
| **ID** | TC-302 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-BF-03 |
| **Preconditions** | - Backfill running |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Check batch logs | Each log contains edgesByStrategy breakdown |

**Test Data:** From `backfill-testdata.csv`
**Postconditions:** Logging verified

---

### TC-303: BR-BF-04 — Idempotency

| Field | Value |
|-------|-------|
| **ID** | TC-303 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-BF-04 |
| **Preconditions** | - Backfill run once |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run backfill second time | 0 new edges inserted |

**Test Data:** Same as TC-003
**Postconditions:** Idempotency verified

---

### TC-304: BR-BF-05 — Unique Index Enforces Idempotency

| Field | Value |
|-------|-------|
| **ID** | TC-304 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-BF-05 |
| **Preconditions** | - Migration v11 applied |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify unique index exists | `SELECT * FROM sqlite_master WHERE type='index' AND name='uq_kge_source_target_relation'` returns row |
| 2 | Attempt duplicate insert manually | `INSERT OR IGNORE` / `ON CONFLICT DO NOTHING` ignores duplicate |

**Test Data:** DB schema check
**Postconditions:** Unique index verified

---

### TC-305: BR-BF-06 — PLAN→APPLY Gate

| Field | Value |
|-------|-------|
| **ID** | TC-305 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-BF-06 |
| **Preconditions** | - CLI built |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run without --mode or KB_GRAPH_MODE | Defaults to PLAN (read-only) |
| 2 | APPLY requires --mode=APPLY or KB_GRAPH_MODE=apply | Flag/env required for writes |
| 3 | Conflict between flag and env → refuse | Clear error message |

**Test Data:** CLI behavior
**Postconditions:** Gate pattern enforced

---

### TC-306: BR-BF-07 — UAT First, Prod After Approval

| Field | Value |
|-------|-------|
| **ID** | TC-306 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-BF-07 |
| **Preconditions** | - Env config |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify KB_GRAPH_ALLOW_WRITE=0 in prod .env | Write blocked |
| 2 | Verify KB_GRAPH_ALLOW_PROD=0 in prod .env | Prod writes blocked |
| 3 | UAT allows KB_GRAPH_ALLOW_WRITE=1 | UAT writes enabled |

**Test Data:** Env config check
**Postconditions:** ZERO-WRITE policy enforced

---

### TC-307: BR-LC-01 — Ingest Creates Edges via All Four Strategies

| Field | Value |
|-------|-------|
| **ID** | TC-307 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-LC-01 |
| **Preconditions** | - Entry with all 4 triggers |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest entry | 4 edges created (one per strategy) |

**Test Data:** Same as TC-004
**Postconditions:** All strategies execute

---

### TC-308: BR-LC-02 — Update Refreshes Edges

| Field | Value |
|-------|-------|
| **ID** | TC-308 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-LC-02 |
| **Preconditions** | - Entry with edges |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Update entry content | Old edges deleted, new edges inserted |

**Test Data:** Same as TC-005
**Postconditions:** Refresh verified

---

### TC-309: BR-LC-03 — Delete Removes Edges (Source OR Target)

| Field | Value |
|-------|-------|
| **ID** | TC-309 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-LC-03 |
| **Preconditions** | - Entry with edges as source and target |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Delete entry | All edges where entry is source OR target removed |

**Test Data:** Same as TC-006
**Postconditions:** Delete cleanup verified

---

### TC-310: BR-LC-04 — Zero Orphan Edges

| Field | Value |
|-------|-------|
| **ID** | TC-310 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-LC-04 |
| **Preconditions** | - Mixed operations |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run orphan scan | 0 orphans |

**Test Data:** Same as TC-007
**Postconditions:** Zero orphans

---

### TC-311: BR-LC-05 — All Three Lifecycle Paths Tested

| Field | Value |
|-------|-------|
| **ID** | TC-311 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-LC-05 |
| **Preconditions** | - Test suite |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify test coverage | TC-004 (ingest), TC-005 (update), TC-006 (delete) all exist and pass |

**Test Data:** Test inventory
**Postconditions:** Coverage confirmed

---

### TC-312: BR-LC-06 — Supersession and Admin Populate Covered

| Field | Value |
|-------|-------|
| **ID** | TC-312 |
| **Priority** | Medium |
| **Type** | Business Rule |
| **Requirement** | BR-LC-06 |
| **Preconditions** | - Supersession created, admin populate run |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify supersession creates SUPERSEDES edge | TC-019 passes |
| 2 | Verify admin populate uses lifecycle | TC-020 passes |

**Test Data:** From `supersession-testdata.csv`, `backfill-testdata.csv`
**Postconditions:** All edge sources covered

---

### TC-313: BR-LC-07 — Transactional Edge Refresh

| Field | Value |
|-------|-------|
| **ID** | TC-313 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-LC-07 |
| **Preconditions** | - Update with edge refresh |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify update + edge refresh in single transaction | TC-205 shows rollback on edge failure |

**Test Data:** Same as TC-205
**Postconditions:** Transactional behavior verified

---

### TC-314: BR-MH-01 — Configurable Depth (Default 2, Ceiling 3)

| Field | Value |
|-------|-------|
| **ID** | TC-314 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-MH-01 |
| **Preconditions** | - Multi-hop function |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Default call uses depth=2 | TC-010 passes |
| 2 | Max depth=3 enforced | TC-102, TC-107 pass |

**Test Data:** From `multi-hop-testdata.csv`
**Postconditions:** Depth config verified

---

### TC-315: BR-MH-02 — Node Cap Enforced

| Field | Value |
|-------|-------|
| **ID** | TC-315 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-MH-02 |
| **Preconditions** | - Hub graph |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with nodeCap=10 | Expansion stops at 10 nodes |

**Test Data:** Same as TC-022
**Postconditions:** Node cap verified

---

### TC-316: BR-MH-03 — Branch Cuts Logged as Warnings

| Field | Value |
|-------|-------|
| **ID** | TC-316 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-MH-03 |
| **Preconditions** | - Hub graph, node cap reached |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify warning in result and log | TC-022 passes |

**Test Data:** Same as TC-022
**Postconditions:** Warning logged

---

### TC-317: BR-MH-04 — Reuses bfsGraph

| Field | Value |
|-------|-------|
| **ID** | TC-317 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-MH-04 |
| **Preconditions** | - Code inspection |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Review `expandKBGraph` implementation | Calls `bfsGraph` from graph-traversal.ts — no new traversal code |

**Test Data:** Code review
**Postconditions:** Reuse verified

---

### TC-318: BR-MH-05 — Code Path Keeps Current maxDepth

| Field | Value |
|-------|-------|
| **ID** | TC-318 |
| **Priority** | Medium |
| **Type** | Business Rule |
| **Requirement** | BR-MH-05 |
| **Preconditions** | - Code inspection |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify snapshot-retrieval.ts code path unchanged | maxDepth not modified for code graph |

**Test Data:** Code review
**Postconditions:** Code path isolated

---

## 5. Boundary & Negative Testing

### TC-400: Backfill — Empty Database (0 Entries)

| Field | Value |
|-------|-------|
| **ID** | TC-400 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | UC-001 |
| **Preconditions** | - knowledge_entries empty |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run backfill PLAN | Estimates 0 entries, 0 edges |
| 2 | Run backfill APPLY | Completes successfully, 0 edges created |

**Test Data:** Empty DB
**Postconditions:** Handles empty corpus

---

### TC-401: Backfill — Page Size at Boundaries (100, 5000)

| Field | Value |
|-------|-------|
| **ID** | TC-401 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | BR-BF-02 |
| **Preconditions** | - DB with entries |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run with --page-size=100 | Works, more batches |
| 2 | Run with --page-size=5000 | Works, fewer batches |
| 3 | Run with --page-size=99 | Rejected |
| 4 | Run with --page-size=5001 | Rejected |

**Test Data:** From `backfill-testdata.csv`
**Postconditions:** Boundary validation works

---

### TC-402: Multi-hop — Node Cap at Boundaries (10, 1000)

| Field | Value |
|-------|-------|
| **ID** | TC-402 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | BR-MH-02 |
| **Preconditions** | - Graph |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with nodeCap=10 | Works, caps at 10 |
| 2 | Call with nodeCap=1000 | Works, caps at 1000 |
| 3 | Call with nodeCap=9 | Clamped to 10 with warning |
| 4 | Call with nodeCap=1001 | Clamped to 1000 with warning |

**Test Data:** From `multi-hop-testdata.csv`
**Postconditions:** Node cap boundaries enforced

---

### TC-403: Multi-hop — MaxDepth at Boundaries (1, 3)

| Field | Value |
|-------|-------|
| **ID** | TC-403 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | BR-MH-01 |
| **Preconditions** | - Chain graph |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with maxDepth=1 | Depth 1 only |
| 2 | Call with maxDepth=3 | Depth 3 (ceiling) |
| 3 | Call with maxDepth=0 | Clamped to 1 with warning |
| 4 | Call with maxDepth=4 | Clamped to 3 with warning |

**Test Data:** From `multi-hop-testdata.csv`
**Postconditions:** Depth boundaries enforced

---

### TC-404: Ingest — Empty Content (No Edges)

| Field | Value |
|-------|-------|
| **ID** | TC-404 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | BR-LC-01 |
| **Preconditions** | - Clean DB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest entry with empty content, no source | Entry created, 0 edges (BELONGS_TO needs source) |

**Test Data:** From `lifecycle-testdata.csv`
**Postconditions:** Empty content handled

---

### TC-405: Ingest — Content with No Strategy Matches

| Field | Value |
|-------|-------|
| **ID** | TC-405 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | BR-LC-01 |
| **Preconditions** | - Clean DB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest entry with plain text "Hello world" (no ticket ref, no file path, no class, no source) | Entry created, 0 edges |

**Test Data:** From `lifecycle-testdata.csv`
**Postconditions:** No false edges created

---

### TC-406: Update — Same Content (Idempotent Refresh)

| Field | Value |
|-------|-------|
| **ID** | TC-406 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | BR-LC-02 |
| **Preconditions** | - Entry with edges |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Update entry with identical content | Edges deleted and re-inserted (same result), audit logs show deleted=created |

**Test Data:** From `lifecycle-testdata.csv`
**Postconditions:** Idempotent refresh works

---

### TC-407: Delete — Non-Existent Entry

| Field | Value |
|-------|-------|
| **ID** | TC-407 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | BR-LC-03 |
| **Preconditions** | - Entry ID not in DB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call deleteEntry(99999) | Returns error/not found, no crash |

**Test Data:** N/A
**Postconditions:** Graceful error handling

---

### TC-408: Multi-hop — Empty Seed Array

| Field | Value |
|-------|-------|
| **ID** | TC-408 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | UC-005 |
| **Preconditions** | - Any graph |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `expandKBGraph([], {maxDepth: 2})` | Returns empty expanded_entry_ids, depth_reached=0 |

**Test Data:** N/A
**Postconditions:** Empty seed handled

---

### TC-409: Multi-hop — Seed Entry Not in Graph

| Field | Value |
|-------|-------|
| **ID** | TC-409 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | UC-005 |
| **Preconditions** | - Seed ID not in knowledge_entries |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `expandKBGraph([99999], {maxDepth: 2})` | Returns empty expanded_entry_ids (no neighbors) |

**Test Data:** N/A
**Postconditions:** Missing seed handled gracefully

---

## 6. Non-Functional Testing

### TC-600: Backfill Performance — 34,564 Entries < 30 Minutes

| Field | Value |
|-------|-------|
| **ID** | TC-600 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | FSD §8 (Performance), AC-E.9 |
| **Preconditions** | - UAT DB with 34,564 entries<br>- PostgreSQL sa4e_db_uat |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run backfill APPLY on UAT | Completes in < 30 minutes (1800 seconds) |
| 2 | Record duration_ms in report | duration_ms < 1,800,000 |

**Test Data:** UAT production-like data
**Postconditions:** Performance target met

---

### TC-601: Multi-hop Latency — p95 ≤ 100ms (Depth=2, NodeCap=100)

| Field | Value |
|-------|-------|
| **ID** | TC-601 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | FSD §8, AC-E.9 |
| **Preconditions** | - Populated graph<br>- Load test tool |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run 1000 concurrent expandKBGraph calls | p95 latency ≤ 100ms |

**Test Data:** From `multi-hop-testdata.csv`
**Postconditions:** Latency target met

---

### TC-602: Edge Refresh Latency — p95 ≤ 50ms

| Field | Value |
|-------|-------|
| **ID** | TC-602 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | FSD §8, AC-E.9 |
| **Preconditions** | - Entry with edges |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run 1000 concurrent entry updates | p95 latency ≤ 50ms |

**Test Data:** From `lifecycle-testdata.csv`
**Postconditions:** Latency target met

---

### TC-603: Scalability — 100K Entries, 500K Edges

| Field | Value |
|-------|-------|
| **ID** | TC-603 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | FSD §8 (Scalability) |
| **Preconditions** | - Scaled test DB (generated) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run backfill on 100K entries | Completes without OOM, reasonable time |
| 2 | Run multi-hop on 500K edges | Node cap prevents blow-up |

**Test Data:** Generated scale test data
**Postconditions:** Scales to projected growth

---

### TC-604: Security — Admin Endpoint Requires GRAPH_MAINTAIN

| Field | Value |
|-------|-------|
| **ID** | TC-604 |
| **Priority** | Medium |
| **Type** | Non-Functional — Security |
| **Requirement** | FSD §7.1, FSD §9.1 |
| **Preconditions** | - Server running |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call POST /admin/kb-graph/backfill without auth | 401 Unauthorized |
| 2 | Call with auth but no GRAPH_MAINTAIN | 403 Forbidden |
| 3 | Call with GRAPH_MAINTAIN | 200 OK |

**Test Data:** Auth test users
**Postconditions:** Authorization enforced

---

### TC-605: Security — Input Validation on Backfill API

| Field | Value |
|-------|-------|
| **ID** | TC-605 |
| **Priority** | Medium |
| **Type** | Non-Functional — Security |
| **Requirement** | FSD §6.3, FSD §9.1 |
| **Preconditions** | - Auth with GRAPH_MAINTAIN |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Send project_filter with SQL injection attempt | Sanitized/rejected, no injection |
| 2 | Send page_size as string | 400 validation error |
| 3 | Send negative offset | 400 validation error |

**Test Data:** Malicious inputs
**Postconditions:** Input validation works

---

### TC-606: Audit Trail — All Events Logged to memory_audit

| Field | Value |
|-------|-------|
| **ID** | TC-606 |
| **Priority** | Medium |
| **Type** | Non-Functional — Observability |
| **Requirement** | FSD §7.3, FSD §9 |
| **Preconditions** | - Operations performed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run backfill PLAN | EDGE_BACKFILL_PLAN logged |
| 2 | Run backfill APPLY | EDGE_BACKFILL_APPLY logged |
| 3 | Ingest entry | EDGE_INGEST logged |
| 4 | Update entry | EDGE_UPDATE logged |
| 5 | Delete entry | EDGE_DELETE logged |
| 6 | Multi-hop query | EDGE_MULTIHOP_QUERY logged |

**Test Data:** From all test data files
**Postconditions:** Complete audit trail

---

### TC-607: Data Retention — Audit Logs Cleanup After Retention Period

| Field | Value |
|-------|-------|
| **ID** | TC-607 |
| **Priority** | Low |
| **Type** | Non-Functional — Data Retention |
| **Requirement** | FSD §7.3, FSD §8 |
| **Preconditions** | - Old audit logs exist |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run cleanup job (manual or scheduled) | Logs older than retention period removed |

**Test Data:** Aged audit logs
**Postconditions:** Retention policy enforced

---

## 7. Integration Testing

### TC-700: SQLite + PostgreSQL Parity — Backfill Insert

| Field | Value |
|-------|-------|
| **ID** | TC-700 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | BR-PAR-01, BR-PAR-04, AC-E.8, AC-E.9 |
| **Preconditions** | - Both SQLite and PG test DBs available |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run backfill APPLY on SQLite | Edges created, counts recorded |
| 2 | Run backfill APPLY on PostgreSQL (same seed data) | Identical edge counts per strategy |
| 3 | Compare results | Total edges and per-strategy counts match |

**Test Data:** From `parity-testdata.csv` (identical seed on both)
**Postconditions:** Parity verified

---

### TC-701: SQLite + PostgreSQL Parity — Idempotency

| Field | Value |
|-------|-------|
| **ID** | TC-701 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | BR-PAR-01, BR-PAR-04, AC-E.8 |
| **Preconditions** | - Backfill run once on both |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run backfill second time on SQLite | 0 new edges |
| 2 | Run backfill second time on PostgreSQL | 0 new edges |
| 3 | Verify duplicate check on both | 0 duplicates on both |

**Test Data:** Same as TC-700
**Postconditions:** Idempotency parity verified

---

### TC-702: SQLite + PostgreSQL Parity — Edge Lifecycle (Ingest/Update/Delete)

| Field | Value |
|-------|-------|
| **ID** | TC-702 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | BR-PAR-01, BR-PAR-03, AC-E.8 |
| **Preconditions** | - Both DBs |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest entry on both | Same edge count, same relations |
| 2 | Update entry on both | Same edges deleted/created |
| 3 | Delete entry on both | Same edges removed |

**Test Data:** From `parity-testdata.csv`
**Postconditions:** Lifecycle parity verified

---

### TC-703: SQLite + PostgreSQL Parity — Multi-hop Expansion

| Field | Value |
|-------|-------|
| **ID** | TC-703 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | BR-PAR-01, BR-PAR-03, AC-E.8 |
| **Preconditions** | - Both DBs with identical graph |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call expandKBGraph on SQLite | Returns entry IDs |
| 2 | Call expandKBGraph on PostgreSQL | Returns identical entry IDs (set equality) |
| 3 | Verify metadata | depth_reached, nodes_visited, branches_cut match |

**Test Data:** From `parity-testdata.csv`
**Postconditions:** Multi-hop parity verified

---

### TC-704: SQLite + PostgreSQL Parity — Unique Index Behavior

| Field | Value |
|-------|-------|
| **ID** | TC-704 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | BR-PAR-02, BR-PAR-04, AC-E.8 |
| **Preconditions** | - Migration v11 applied on both |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify unique index exists on both | SQLite: uq_kge_source_target_relation index; PG: uq_kge_source_target_relation constraint |
| 2 | Attempt duplicate insert on both | SQLite: INSERT OR IGNORE ignores; PG: ON CONFLICT DO NOTHING ignores |

**Test Data:** Schema verification
**Postconditions:** Unique index parity verified

---

### TC-705: SA4E-461 Integration — expandKBGraph Called by Retrieval

| Field | Value |
|-------|-------|
| **ID** | TC-705 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §5.2, BR-MH-04 |
| **Preconditions** | - Retrieval engine mock |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Mock retrieval calls expandKBGraph(seedIds, config) | Function returns expanded_entry_ids[] |
| 2 | Verify retrieval uses expanded IDs | Retrieval context includes expanded entries |

**Test Data:** From `multi-hop-testdata.csv`
**Postconditions:** Integration contract verified

---

### TC-706: SA4E-460 Integration — Chunk Edges (Gated)

| Field | Value |
|-------|-------|
| **ID** | TC-706 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | BR-CH-01, BR-CH-04, AC-E.6 |
| **Preconditions** | - SA4E-460 complete (knowledge_chunks table exists)<br>- Migration v12 (FK) applied |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest entry with chunks | Edges carry source_chunk_id, target_chunk_id |
| 2 | Run chunk backfill | Existing edges updated with chunk_ids |
| 3 | Verify FK constraints | source_chunk_id → knowledge_chunks.chunk_id valid |

**Test Data:** From `lifecycle-testdata.csv` (post-SA4E-460)
**Postconditions:** Chunk integration verified (gated)

---

### TC-707: Supersession Dispatcher — Creates SUPERSEDES Edge

| Field | Value |
|-------|-------|
| **ID** | TC-707 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | BR-LC-06, FSD §3.2.5 |
| **Preconditions** | - Two entries |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create supersession chain via dispatcher | SUPERSEDES edge from new to old |
| 2 | Verify lifecycle applies | Update/delete on either refreshes/removes edge |

**Test Data:** From `supersession-testdata.csv`
**Postconditions:** Supersession integrated

---

### TC-708: Admin Populate-edges — Idempotent with Backfill

| Field | Value |
|-------|-------|
| **ID** | TC-708 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | FSD §3.2.5, BR-LC-06 |
| **Preconditions** | - Backfill already run |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run admin populate-edges | 0 new edges (idempotent) |
| 2 | Verify canonical relations used | No 'reference' relations |

**Test Data:** From `backfill-testdata.csv`
**Postconditions:** Admin endpoint idempotent

---

### TC-709: Concurrent Operations — Backfill + Ingest

| Field | Value |
|-------|-------|
| **ID** | TC-709 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | FSD §6, BR-BF-06 |
| **Preconditions** | - Backfill running, ingest triggered |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Start backfill APPLY | Running |
| 2 | Trigger mem_ingest concurrently | Ingest completes, edges created |
| 3 | Verify no deadlock/corruption | Both complete successfully |

**Test Data:** Concurrent test
**Postconditions:** Concurrency handled

---

## 8. Regression Testing

### TC-800: Existing Ingest Still Works (No Edge Regression)

| Field | Value |
|-------|-------|
| **ID** | TC-800 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | FSD §3.2.5 (existing behavior) |
| **Preconditions** | - Pre-existing ingest tests |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run existing ingest test suite | All pass, edges created as before |

**Test Data:** Existing test suite
**Postconditions:** No regression

---

### TC-801: Existing Delete Still Removes Edges (F4)

| Field | Value |
|-------|-------|
| **ID** | TC-801 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | F4, FSD §3.2.4 |
| **Preconditions** | - Pre-existing delete tests |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run existing delete test suite | All pass, edges removed |

**Test Data:** Existing test suite
**Postconditions:** No regression

---

### TC-802: Existing updateTags Still Works (Tags Only)

| Field | Value |
|-------|-------|
| **ID** | TC-802 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | FSD §3.2.5 (updateTags path) |
| **Preconditions** | - Pre-existing updateTags tests |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run existing updateTags test suite | All pass, now also refreshes edges |

**Test Data:** Existing test suite
**Postconditions:** Enhanced, not broken

---

### TC-803: Existing Admin Populate-edges Still Works

| Field | Value |
|-------|-------|
| **ID** | TC-803 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | FSD §3.2.5 |
| **Preconditions** | - Pre-existing admin tests |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run existing admin populate-edges tests | All pass, now uses canonical relations |

**Test Data:** Existing test suite
**Postconditions:** Enhanced, not broken

---

### TC-804: Existing Graph Fallback Replaced (Not Broken)

| Field | Value |
|-------|-------|
| **ID** | TC-804 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | F6, F7, FSD §3.4 |
| **Preconditions** | - Graph fallback tests |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify graph-fallback.ts now uses expandKBGraph | Depth=1 behavior preserved, now configurable |

**Test Data:** Code verification
**Postconditions:** Migration complete

---

## 9. Requirements Traceability Matrix (RTM)

| Requirement | Source | Test Cases | Coverage |
|-------------|--------|------------|----------|
| UC-001 (Backfill) | FSD §3.1 | TC-001, TC-002, TC-003, TC-100, TC-101, TC-200, TC-201, TC-202, TC-203, TC-204, TC-300, TC-301, TC-302, TC-303, TC-304, TC-305, TC-306, TC-400, TC-401, TC-700, TC-701 | ✅ |
| UC-002 (Ingest Creates Edges) | FSD §3.2.2 | TC-004, TC-015, TC-016, TC-017, TC-018, TC-307, TC-404, TC-405 | ✅ |
| UC-003 (Update Refreshes) | FSD §3.2.3 | TC-005, TC-104, TC-105, TC-106, TC-205, TC-206, TC-308, TC-313, TC-406 | ✅ |
| UC-004 (Delete Removes) | FSD §3.2.4 | TC-006, TC-309, TC-407 | ✅ |
| UC-005 (Multi-hop) | FSD §3.4 | TC-008, TC-009, TC-010, TC-022, TC-102, TC-103, TC-107, TC-207, TC-208, TC-314, TC-315, TC-316, TC-317, TC-318, TC-402, TC-403, TC-408, TC-409, TC-601, TC-703 | ✅ |
| BR-BF-01 (Reuse Function) | FSD §3.1.3 | TC-300 | ✅ |
| BR-BF-02 (Batch Size) | FSD §3.1.3 | TC-301, TC-401 | ✅ |
| BR-BF-03 (Per-Strategy Log) | FSD §3.1.3 | TC-302, TC-021 | ✅ |
| BR-BF-04 (Idempotency) | FSD §3.1.3 | TC-303, TC-003, TC-701 | ✅ |
| BR-BF-05 (Unique Index) | FSD §3.1.3 | TC-304, TC-200, TC-201, TC-704 | ✅ |
| BR-BF-06 (PLAN→APPLY) | FSD §3.1.3 | TC-305, TC-202 | ✅ |
| BR-BF-07 (UAT First) | FSD §3.1.3 | TC-306 | ✅ |
| BR-LC-01 (Ingest 4 Strategies) | FSD §3.2.5 | TC-307, TC-004, TC-015-018 | ✅ |
| BR-LC-02 (Update Refresh) | FSD §3.2.5 | TC-308, TC-005, TC-104-106 | ✅ |
| BR-LC-03 (Delete Removes) | FSD §3.2.5 | TC-309, TC-006 | ✅ |
| BR-LC-04 (Zero Orphans) | FSD §3.2.5 | TC-310, TC-007 | ✅ |
| BR-LC-05 (All Paths Tested) | FSD §3.2.5 | TC-311 | ✅ |
| BR-LC-06 (Supersession/Admin) | FSD §3.2.5 | TC-312, TC-019, TC-020, TC-707, TC-708 | ✅ |
| BR-LC-07 (Transactional) | FSD §3.2.5 | TC-313, TC-205 | ✅ |
| BR-CH-01 (Chunk Edges) | FSD §3.3.2 | TC-706 (gated) | ⏳ Gated |
| BR-CH-02 (Nullable Chunk) | FSD §3.3.2 | TC-211 | ✅ |
| BR-MH-01 (Config Depth) | FSD §3.4.3 | TC-314, TC-008-010, TC-102, TC-107, TC-403 | ✅ |
| BR-MH-02 (Node Cap) | FSD §3.4.3 | TC-315, TC-022, TC-402 | ✅ |
| BR-MH-03 (Cut Warning) | FSD §3.4.3 | TC-316, TC-022 | ✅ |
| BR-MH-04 (Reuse bfsGraph) | FSD §3.4.3 | TC-317 | ✅ |
| BR-MH-05 (Code Path Isolated) | FSD §3.4.3 | TC-318, TC-804 | ✅ |
| BR-REL-01 (Canonical Vocab) | FSD §3.5.3 | TC-015-019, TC-020 | ✅ |
| BR-REL-02 (Same Ticket/Doc/Topic) | FSD §3.5.3 | TC-011 | ✅ |
| BR-REL-03 (Config Weights) | FSD §3.5.3 | TC-103 | ✅ |
| BR-REL-04 (Strategies Map Canonical) | FSD §3.5.3 | TC-015-018, TC-020 | ✅ |
| BR-CC-01 (Edge Cap) | FSD §3.6.1 | TC-014, TC-314 | ✅ |
| BR-CC-02 (Per-Strategy Log) | FSD §3.6.1 | TC-021, TC-302 | ✅ |
| BR-CC-03 (Batch Size ≤1000) | FSD §3.6.1 | TC-301 | ✅ |
| BR-CC-04 (Node Cap Warning) | FSD §3.6.1 | TC-022 | ✅ |
| BR-PAR-01 (Parity) | FSD §3.7.1 | TC-700, TC-701, TC-702, TC-703 | ✅ |
| BR-PAR-02 (Unique Index Both) | FSD §3.7.1 | TC-704 | ✅ |
| BR-PAR-03 (Tests Both Engines) | FSD §3.7.1 | TC-700-704 | ✅ |
| BR-PAR-04 (Conflict Handling) | FSD §3.7.1 | TC-704, TC-701 | ✅ |
| AC-E.1 (Backfill >0, Logged) | BRD §4.1 | TC-001, TC-002, TC-021, TC-302 | ✅ |
| AC-E.2 (Idempotent) | BRD §4.1 | TC-003, TC-303, TC-304, TC-701 | ✅ |
| AC-E.3 (Lifecycle Complete) | BRD §4.1 | TC-004, TC-005, TC-006, TC-007, TC-307-313 | ✅ |
| AC-E.4 (Multi-hop Config) | BRD §4.1 | TC-008, TC-009, TC-010, TC-314 | ✅ |
| AC-E.5 (Ground Truth Query) | BRD §4.1 | TC-011 | ✅ |
| AC-E.6 (Chunk Edges) | BRD §4.1 | TC-706 (gated) | ⏳ Gated |
| AC-E.7 (Node Cap, Warning) | BRD §4.1 | TC-022, TC-315, TC-316 | ✅ |
| AC-E.8 (SQLite+PG Parity) | BRD §4.1 | TC-700, TC-701, TC-702, TC-703, TC-704 | ✅ |
| AC-E.9 (Tests + Evidence) | BRD §4.1 | All test cases | ✅ |

**Coverage Summary:**

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| Use Cases | 5 | 5 | 100% |
| Business Rules | 29 | 29 | 100% |
| Acceptance Criteria | 9 | 9 | 100% |
| Error Codes | 12 | 12 | 100% |
| **Overall** | **55** | **55** | **100%** |

> **Note:** AC-E.6 and BR-CH-01 are gated on SA4E-460 completion (marked ⏳ Gated). All other requirements have 100% test coverage.

---

## 10. Appendix

### 10.1 Test Data Setup Scripts

**SQLite Seed (for UT/IT):**
```sql
-- Run via: npm run db:seed:test
INSERT INTO knowledge_entries (project, title, content, tags, source, created_at, updated_at)
VALUES 
  ('SA4E', 'Test Entry 1', 'See SA4E-471 for details. File: src/module.ts. Class MemoryEngineCrud.', '["test"]', 'BRD', datetime('now'), datetime('now')),
  ('SA4E', 'Test Entry 2', 'Related to SA4E-472. References src/other.ts.', '["test"]', 'FSD', datetime('now'), datetime('now')),
  ('OTHER', 'Test Entry 3', 'No references here.', '["test"]', 'NOTE', datetime('now'), datetime('now'));
```

**PostgreSQL Seed (for UAT/Parity):**
```bash
# Restore from UAT dump
pg_restore -d sa4e_db_uat backend/test-data/uat-kb-seed.dump
```

**Ground-truth Fixture (`__tests__/fixtures/doc-graph-ground-truth.json`):**
```json
{
  "query": "tài liệu nào liên quan tới quyết định Y",
  "seed_entry_id": 12345,
  "expected_related_entries": [12346, 12347, 12348, 12349, 12350],
  "relation_type": "SAME_TICKET"
}
```

### 10.2 Test Level Mapping for SDLC Spec

| Prefix | Level | Automation | Tools | Example File |
|--------|-------|------------|-------|--------------|
| PBT-XX | Property-Based Test | ✅ Automated | fast-check | `__tests__/pbt/edge-strategies.pbt.test.ts` |
| UT-XX | Unit Test | ✅ Automated | vitest | `__tests__/unit/edge-on-ingest.test.ts` |
| IT-XX | Integration Test (Hono in-process) | ✅ Automated | vitest + Hono `app.request()` | `__tests__/integration/kb-graph-backfill.it.test.ts` |
| E2E-API-XX | REST E2E (real server) | ✅ Automated | vitest + fetch | `__tests__/e2e/kb-graph-api.e2e.test.ts` |
| SIT-XX | Manual Exploratory | ❌ Manual | CLI, Browser | `documents/SA4E-471/testdata/sit-scenarios.md` |

### 10.3 E2E Test File Structure (per `.code-intel/steering/manual-web-test.md`)

```
backend/tests/
├── e2e/
│   ├── setup/
│   │   ├── auth.ts           # login, getToken(role)
│   │   ├── db.ts             # seed, cleanup
│   │   └── helpers.ts        # common assertions
│   ├── kb-graph-backfill.e2e.test.ts
│   ├── kb-graph-lifecycle.e2e.test.ts
│   ├── kb-graph-multi-hop.e2e.test.ts
│   └── kb-graph-parity.e2e.test.ts
├── integration/
│   ├── kb-graph-backfill.it.test.ts
│   ├── kb-graph-lifecycle.it.test.ts
│   └── kb-graph-multi-hop.it.test.ts
└── unit/
    ├── edge-strategies.test.ts
    ├── edge-on-ingest.test.ts
    ├── graph-traversal.test.ts
    └── kb-multi-hop.test.ts
```

### 10.4 Environment Configuration

**Test `.env` (SQLite):**
```bash
KB_GRAPH_MODE=plan
KB_GRAPH_TARGET_DB=sqlite
KB_GRAPH_ALLOW_WRITE=1
KB_GRAPH_EDGE_CAP=50
KB_GRAPH_MAX_DEPTH=2
KB_GRAPH_NODE_CAP=100
DATABASE_URL=file:./test.db
```

**Test `.env` (PostgreSQL UAT):**
```bash
KB_GRAPH_MODE=plan
KB_GRAPH_TARGET_DB=postgresql
KB_GRAPH_ALLOW_WRITE=1
KB_GRAPH_ALLOW_PROD=0
KB_GRAPH_BACKUP_VERIFIED=0
KB_GRAPH_EDGE_CAP=50
KB_GRAPH_MAX_DEPTH=2
KB_GRAPH_NODE_CAP=100
DATABASE_URL=postgresql://user:pass@localhost:5432/sa4e_db_uat
```

## Addendum 2026-12-24 — test case đã thực thi (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Test file | Mức | Kết quả 2026-12-24 |
|---|---|---|
| `doc-graph/__tests__/doc-graph-lifecycle.test.ts` | UT/IT | Passed |
| `doc-graph-backfill.test.ts` | UT/IT | Passed |
| `doc-graph-multi-hop.test.ts` | UT/IT | Passed |
| `doc-graph-pg.test.ts (PG)` | UT/IT/PG parity | Passed |
| `migrations/__tests__/011-kb-graph-unique-index.test.ts` | UT/IT | Passed |

