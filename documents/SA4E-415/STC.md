# Software Test Cases (STC) — Detailed — SA4E-415

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-415 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 1 — Snapshot-Scoped Retrieval |
| **Số test case** | 11 |
| **Nguồn section STC epic** | §4.4 Phase 1: Snapshot-Scoped Retrieval (SA4E-415) · §4.17 Property-Based Tests (PBT) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-012 | Exact Symbol Lookup — AC-07 | High |
| 2 | UT-013 | Lexical BM25 Search — AC-07 | High |
| 3 | UT-014 | Vector Exact Cosine Search — AC-08 | High |
| 4 | UT-015 | Graph Query (CALLERS/CALLEES/IMPLEMENTATIONS) — AC-07 | High |
| 5 | UT-016 | Vector Search Without embedding_model_key — Error | Medium |
| 6 | UT-017 | Filtered Exact Cosine Recall on Multi-Snapshot Dataset — AC-09 | High |
| 7 | UT-018 | Delete File Queryable at Old Commit, Not at New — AC-05 | High |
| 8 | UT-019 | Rename File — Old & New Paths Correct at Respective Commits — AC-04 | High |
| 9 | UT-020 | Non-Existent Symbol Lookup Returns 404 | Medium |
| 10 | UT-021 | Vector Query with Large Limit — AC-09 | Medium |
| 11 | PBT-08 | Vector Search Isolation Property | High |

<a id="ut-012"></a>

#### UT-012: Exact Symbol Lookup — AC-07

| Field | Value |
|-------|-------|
| **ID** | UT-012 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-RET-01, AC-07 |
| **Preconditions** | Snapshot snap-001 with symbol `PaymentService#processTransaction` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `symbolByName(snap-001, "PaymentService#processTransaction")` | Returns SymbolHit with correct symbol_id, fp, signature |
| 2 | Verify result belongs to snap-001 only | snapshot_id = snap-001 |

**Test Data:** `retrieval-testdata.csv` row 2 (UT-011)
**Postconditions:** N/A
**Pass/Fail Criteria:** Exact symbol found, snapshot-scoped → PASS; missing or cross-snapshot → FAIL

---

---

<a id="ut-013"></a>

#### UT-013: Lexical BM25 Search — AC-07

| Field | Value |
|-------|-------|
| **ID** | UT-013 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-RET-01, AC-07 |
| **Preconditions** | Snapshot snap-001 with code_chunk_fts populated |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `lexicalSearch(snap-001, "processTransaction", 10)` | Returns up to 10 LexicalHits ranked by BM25 |
| 2 | Verify all results belong to snap-001 | All hit.snapshot_id = snap-001 |
| 3 | Verify ranking: exact definition > proven reference > text similarity | Order matches FR-RET-02 |

**Test Data:** `retrieval-testdata.csv` row 3 (UT-012)
**Postconditions:** N/A
**Pass/Fail Criteria:** Results returned, scoped, ranked correctly → PASS; otherwise FAIL

---

---

<a id="ut-014"></a>

#### UT-014: Vector Exact Cosine Search — AC-08

| Field | Value |
|-------|-------|
| **ID** | UT-014 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-RET-04, AC-08 |
| **Preconditions** | Snapshot snap-001 with embedding-set-001 (text-embedding-3-small) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `vectorSearch(embedding-set-001, queryEmbedding, 10)` | Returns up to 10 VectorHits with cosine scores |
| 2 | Verify all chunks belong to snap-001 | No cross-snapshot leakage |
| 3 | Query snap-002 (different repo) with same embedding | Returns only snap-002 chunks |

**Test Data:** `retrieval-testdata.csv` rows 4, 9 (UT-013, UT-018)
**Postconditions:** N/A
**Pass/Fail Criteria:** Vector results scoped to snapshot/repo → PASS; any leakage → FAIL

---

---

<a id="ut-015"></a>

#### UT-015: Graph Query (CALLERS/CALLEES/IMPLEMENTATIONS) — AC-07

| Field | Value |
|-------|-------|
| **ID** | UT-015 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-RET-03, AC-07 |
| **Preconditions** | Snapshot snap-001 with symbol_relationship populated |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `graphQuery(snap-001, "PaymentService#processTransaction", "CALLEES", 10)` | Returns callees with cycle guard, node cap |
| 2 | Call `graphQuery(snap-001, "PaymentService#processTransaction", "CALLERS", 10)` | Returns callers |
| 3 | Call `graphQuery(snap-001, "PaymentService#processTransaction", "IMPLEMENTATIONS", 10)` | Returns implementations (0 for concrete method) |
| 4 | Verify all results belong to snap-001 | snapshot_id = snap-001 for all |

**Test Data:** `retrieval-testdata.csv` rows 5-7 (UT-014..016)
**Postconditions:** N/A
**Pass/Fail Criteria:** All 3 directions work, scoped, cycle guard active → PASS; otherwise FAIL

---

---

<a id="ut-016"></a>

#### UT-016: Vector Search Without embedding_model_key — Error

| Field | Value |
|-------|-------|
| **ID** | UT-016 |
| **Priority** | Medium |
| **Type** | Negative / Unit |
| **Requirement** | FR-RET-04 |
| **Preconditions** | Snapshot snap-001 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call vectorSearch without embedding_model_key | Returns 400 error |

**Test Data:** `retrieval-testdata.csv` row 8 (UT-017)
**Postconditions:** N/A
**Pass/Fail Criteria:** 400 error returned → PASS; 200 or other → FAIL

---

---

<a id="ut-017"></a>

#### UT-017: Filtered Exact Cosine Recall on Multi-Snapshot Dataset — AC-09

| Field | Value |
|-------|-------|
| **ID** | UT-017 |
| **Priority** | High |
| **Type** | Functional / Integration |
| **Requirement** | FR-RET-04, AC-09 |
| **Preconditions** | Multi-snapshot dataset: snap-001, snap-002, snap-004, snap-005, snap-008 (6 READY, 2 PENDING) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute vector search across multi-snapshot dataset with filter-first contract | Recall@2 = 1.0 (exact cosine on SQLite) |
| 2 | Verify per-snapshot result counts: {S1:2, S2:1, S3:1, S5:1} | Counts match ACCEPTANCE-MATRIX.md |
| 3 | Verify no results from PENDING snapshots (snap-003, snap-007) | PENDING excluded |

**Test Data:** `retrieval-testdata.csv` row 10 (UT-019); `pre-seeded-data.csv` multi-snapshot setup
**Postconditions:** N/A
**Pass/Fail Criteria:** Recall 1.0, correct per-snapshot counts, PENDING excluded → PASS; otherwise FAIL

---

---

<a id="ut-018"></a>

#### UT-018: Delete File Queryable at Old Commit, Not at New — AC-05

| Field | Value |
|-------|-------|
| **ID** | UT-018 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-SNAP-06, AC-05 |
| **Preconditions** | File `AuthService` exists in commit-001 (snap-001), deleted in commit-004 (snap-005) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Lexical search for "AuthService" in snap-001 | Returns 1 hit (file exists at old commit) |
| 2 | Lexical search for "AuthService" in snap-005 | Returns 0 hits (file deleted at new commit) |
| 3 | Verify deleted path missing from delete-commit source_file_revision | No revision for deleted file at commit-004 |

**Test Data:** `retrieval-testdata.csv` rows 11-12 (UT-020, UT-021)
**Postconditions:** N/A
**Pass/Fail Criteria:** Old commit has file, new commit doesn't → PASS; otherwise FAIL

---

---

<a id="ut-019"></a>

#### UT-019: Rename File — Old & New Paths Correct at Respective Commits — AC-04

| Field | Value |
|-------|-------|
| **ID** | UT-019 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-SNAP-06, AC-04 |
| **Preconditions** | File renamed from `src/old/auth.ts` (commit-001, snap-001) to `src/new/auth.ts` (commit-005, snap-006) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Search `oldPath` in snap-001 | Returns 1 hit at old path |
| 2 | Search `newPath` in snap-006 | Returns 1 hit at new path |
| 3 | Search `oldPath` in snap-006 | Returns 0 hits (old path gone at new commit) |
| 4 | Search `newPath` in snap-001 | Returns 0 hits (new path not exist at old commit) |

**Test Data:** `retrieval-testdata.csv` rows 13-14 (UT-022, UT-023)
**Postconditions:** N/A
**Pass/Fail Criteria:** Both paths correct at respective commits → PASS; otherwise FAIL

---

---

<a id="ut-020"></a>

#### UT-020: Non-Existent Symbol Lookup Returns 404

| Field | Value |
|-------|-------|
| **ID** | UT-020 |
| **Priority** | Medium |
| **Type** | Negative / Unit |
| **Requirement** | FR-RET-01 |
| **Preconditions** | Snapshot snap-001 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `symbolByName(snap-001, "NonExistentSymbol")` | Returns 404 with 0 results |

**Test Data:** `retrieval-testdata.csv` row 15 (UT-024)
**Postconditions:** N/A
**Pass/Fail Criteria:** 404 returned → PASS; 200 or other → FAIL

---

---

<a id="ut-021"></a>

#### UT-021: Vector Query with Large Limit — AC-09

| Field | Value |
|-------|-------|
| **ID** | UT-021 |
| **Priority** | Medium |
| **Type** | Functional / Unit |
| **Requirement** | FR-RET-04, AC-09 |
| **Preconditions** | Snapshot snap-001 with 100+ chunks |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `vectorSearch(embedding-set-001, queryEmbedding, 1000)` | Returns up to 100 results (capped by dataset) |
| 2 | Verify all results belong to snap-001 | Scoped correctly |

**Test Data:** `retrieval-testdata.csv` row 16 (UT-025)
**Postconditions:** N/A
**Pass/Fail Criteria:** Large limit handled, scoped → PASS; otherwise FAIL

---

---

<a id="pbt-08"></a>

#### PBT-08: Vector Search Isolation Property

| Field | Value |
|-------|-------|
| **ID** | PBT-08 |
| **Priority** | High |
| **Type** | Property-Based |
| **Requirement** | FR-RET-04 |

**Property:** Vector search on random multi-snapshot dataset never returns cross-snapshot chunks.

**Test:** fast-check generates random multi-snapshot embeddings → zero leakage.

---

---

