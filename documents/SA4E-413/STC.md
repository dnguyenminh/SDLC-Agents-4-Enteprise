# Software Test Cases (STC) — Detailed — SA4E-413

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-413 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 1 — Snapshot/Revision Data Model |
| **Số test case** | 10 |
| **Nguồn section STC epic** | §4.2 Phase 1: Snapshot/Revision Data Model (SA4E-413) · §4.17 Property-Based Tests (PBT) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-001 | Valid Snapshot Creation — AC-01 Baseline | High |
| 2 | UT-002 | Re-index Same Commit with New Adapter — AC-01 | High |
| 3 | UT-003 | Two Embedding Models on Same Snapshot — AC-02 | High |
| 4 | UT-004 | Invalid Snapshot Creation — Missing Required Fields | Medium |
| 5 | UT-005 | Merge Commit Indexing — AC-06 | High |
| 6 | UT-006 | Composite FK Triggers Enforce Same-Snapshot Ownership — AC-07 | High |
| 7 | UT-007 | CHECK Constraints Enforce Data Integrity | Medium |
| 8 | UT-008 | Dual-Dialect Migration — SQLite and PostgreSQL | High |
| 9 | PBT-01 | Snapshot ID Uniqueness Property | Medium |
| 10 | PBT-02 | Composite FK Violation Property | High |

<a id="ut-001"></a>

#### UT-001: Valid Snapshot Creation — AC-01 Baseline

| Field | Value |
|-------|-------|
| **ID** | UT-001 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-SNAP-07, AC-01 |
| **Preconditions** | Clean SQLite DB; pre-seeded repo-001, commit-001 from `pre-seeded-data.csv` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `createSnapshot(repo-001, commit-001, cfg-001, model-001, toolchain-001)` | Returns snapshot ID with status READY |
| 2 | Verify `code_index_snapshot` row created with correct repository_id, commit_id, config_fingerprint, code_model_version | Row matches input; status = READY |
| 3 | Verify UNIQUE constraint on (repository_id, commit_id, config_fingerprint, code_model_version) | Duplicate creation with same params returns existing snapshot |

**Test Data:** `create-snapshot-testdata.csv` row 2 (UT-001)
**Postconditions:** Snapshot snap-001 created
**Pass/Fail Criteria:** Snapshot created with READY status → PASS; otherwise FAIL

---

---

<a id="ut-002"></a>

#### UT-002: Re-index Same Commit with New Adapter — AC-01

| Field | Value |
|-------|-------|
| **ID** | UT-002 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-SNAP-07, AC-01 |
| **Preconditions** | Snapshot snap-001 exists (READY) from UT-001 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `createSnapshot(repo-001, commit-001, cfg-002, model-001, toolchain-001)` with NEW config_fingerprint | Returns NEW snapshot ID (snap-006) with status READY |
| 2 | Verify original snap-001 remains READY with unchanged symbol/chunk counts | snap-001 status = READY; counts unchanged |
| 3 | Verify new snapshot snap-006 contains only the new adapter output | New artifact rows reference snap-006 only |

**Test Data:** `create-snapshot-testdata.csv` row 3 (UT-002)
**Postconditions:** Two snapshots for same commit, different config_fingerprint
**Pass/Fail Criteria:** Old snapshot intact, new snapshot separate → PASS; corruption or mixing → FAIL

---

---

<a id="ut-003"></a>

#### UT-003: Two Embedding Models on Same Snapshot — AC-02

| Field | Value |
|-------|-------|
| **ID** | UT-003 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-SNAP-10, FR-SNAP-11, AC-02 |
| **Preconditions** | Snapshot snap-001 exists (READY) with code_chunks populated |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create `embedding_set` for `text-embedding-3-small` on snap-001 | embedding-set-001 created |
| 2 | Create `embedding_set` for `custom-model` on snap-001 | embedding-set-002 created |
| 3 | Generate embeddings for both sets against same chunks | code_embedding rows reference correct embedding_set_id |
| 4 | Query vector search with `text-embedding-3-small` | Returns only chunks from embedding-set-001 |
| 5 | Query vector search with `custom-model` | Returns only chunks from embedding-set-002 |

**Test Data:** `create-snapshot-testdata.csv` rows 4-5 (UT-004, UT-005); `pre-seeded-data.csv` embedding sets
**Postconditions:** Two embedding sets on same snapshot, no vector mixing
**Pass/Fail Criteria:** Zero cross-model vector contamination → PASS; any mixing → FAIL

---

---

<a id="ut-004"></a>

#### UT-004: Invalid Snapshot Creation — Missing Required Fields

| Field | Value |
|-------|-------|
| **ID** | UT-004 |
| **Priority** | Medium |
| **Type** | Negative / Unit |
| **Requirement** | FR-SNAP-07 |
| **Preconditions** | Clean SQLite DB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call createSnapshot with missing repository_id | Returns FAILED with error "Missing repository_id" |
| 2 | Call createSnapshot with missing commit_id | Returns FAILED with error "Missing commit_id" |
| 3 | Call createSnapshot with missing config_fingerprint | Returns FAILED with error "Missing config_fingerprint" |
| 4 | Call createSnapshot with missing code_model_version | Returns FAILED with error "Missing code_model_version" |
| 5 | Call createSnapshot with missing toolchain_manifest | Returns FAILED with error "Missing toolchain_manifest" |

**Test Data:** `create-snapshot-testdata.csv` rows 6-10 (UT-005..009)
**Postconditions:** No snapshot created
**Pass/Fail Criteria:** All 5 invalid inputs rejected with correct error → PASS; any accepted → FAIL

---

---

<a id="ut-005"></a>

#### UT-005: Merge Commit Indexing — AC-06

| Field | Value |
|-------|-------|
| **ID** | UT-005 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-SNAP-03, AC-06 |
| **Preconditions** | repo-001 with commit-001, commit-002; merge commit commit-003 with two parents |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create snapshot for merge commit commit-003 | Snapshot snap-004 created with status READY |
| 2 | Verify `git_commit_parent` has two rows for commit-003 with parent_order 0 and 1 | Parents: commit-001 (order 0), commit-002 (order 1) |
| 3 | Verify symbols from both parent branches resolvable in snap-004 | Symbol queries return results from both lineages |

**Test Data:** `create-snapshot-testdata.csv` row 11 (UT-010); `pre-seeded-data.csv` commits
**Postconditions:** Merge commit indexed correctly
**Pass/Fail Criteria:** Snapshot READY, parents ordered, symbols from both parents → PASS; otherwise FAIL

---

---

<a id="ut-006"></a>

#### UT-006: Composite FK Triggers Enforce Same-Snapshot Ownership — AC-07

| Field | Value |
|-------|-------|
| **ID** | UT-006 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-SNAP-09, AC-07 |
| **Preconditions** | Two snapshots snap-001, snap-002 for same repo; symbol in snap-001 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Attempt to insert `code_symbol` with parent_id from snap-001 but snapshot_id = snap-002 | SQLite trigger rejects insert (constraint violation) |
| 2 | Attempt to insert `code_chunk` with symbol_id from snap-001 but snapshot_id = snap-002 | SQLite trigger rejects insert |
| 3 | Attempt to insert `relationship_evidence` crossing snapshots | SQLite trigger rejects insert |

**Test Data:** `pre-seeded-data.csv` snapshots
**Postconditions:** No cross-snapshot artifacts
**Pass/Fail Criteria:** All 3 cross-snapshot inserts rejected by triggers → PASS; any accepted → FAIL

---

---

<a id="ut-007"></a>

#### UT-007: CHECK Constraints Enforce Data Integrity

| Field | Value |
|-------|-------|
| **ID** | UT-007 |
| **Priority** | Medium |
| **Type** | Negative / Unit |
| **Requirement** | FR-SNAP-18 |
| **Preconditions** | Clean SQLite DB with V6 migration applied |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Insert code_chunk with start_line > end_line | CHECK constraint rejects |
| 2 | Insert symbol_occurrence with confidence < 0 or > 1 | CHECK constraint rejects |
| 3 | Insert code_index_snapshot with invalid status | CHECK constraint rejects |
| 4 | Insert git_commit_parent with parent_order < 0 | CHECK constraint rejects |

**Test Data:** N/A (direct SQL inserts)
**Postconditions:** No invalid rows
**Pass/Fail Criteria:** All 4 constraint violations rejected → PASS; any accepted → FAIL

---

---

<a id="ut-008"></a>

#### UT-008: Dual-Dialect Migration — SQLite and PostgreSQL

| Field | Value |
|-------|-------|
| **ID** | UT-008 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FR-SNAP-19 |
| **Preconditions** | PostgreSQL test instance available; migration-v6-pg.ts |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run V6 migration on SQLite (in-memory) | All 29 tables created, triggers installed |
| 2 | Run V6 migration on PostgreSQL via ddl-translator | All 29 tables created with PG-compatible types |
| 3 | Verify idempotency: run migration twice on each | Second run succeeds (no-op per-table checks) |

**Test Data:** N/A
**Postconditions:** Both dialects migrated
**Pass/Fail Criteria:** Both dialects pass → PASS; any failure → FAIL

---

---

<a id="pbt-01"></a>

#### PBT-01: Snapshot ID Uniqueness Property

| Field | Value |
|-------|-------|
| **ID** | PBT-01 |
| **Priority** | Medium |
| **Type** | Property-Based |
| **Requirement** | FR-SNAP-07 |

**Property:** For any random repository_id, commit_id, config_fingerprint, code_model_version, the snapshot ID generated is unique and deterministic.

**Test:** fast-check generates 1000 random combinations → verify no collisions.

---

---

<a id="pbt-02"></a>

#### PBT-02: Composite FK Violation Property

| Field | Value |
|-------|-------|
| **ID** | PBT-02 |
| **Priority** | High |
| **Type** | Property-Based |
| **Requirement** | FR-SNAP-09 |

**Property:** Any random insert attempting to cross snapshot boundaries is rejected by triggers.

**Test:** fast-check generates random cross-snapshot artifact inserts → all rejected.

---

---

