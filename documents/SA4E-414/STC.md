# Software Test Cases (STC) — Detailed — SA4E-414

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-414 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 1 — Indexing Pipeline |
| **Số test case** | 3 |
| **Nguồn section STC epic** | §4.3 Phase 1: Indexing Pipeline (SA4E-414) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-009 | Pipeline Executes Stages A→J in Order | High |
| 2 | UT-010 | Per-Language Isolation — AC-11 | High |
| 3 | UT-011 | Semantic Re-run After Dependency Change — AC-10 | High |

<a id="ut-009"></a>

#### UT-009: Pipeline Executes Stages A→J in Order

| Field | Value |
|-------|-------|
| **ID** | UT-009 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-IDX-01, FR-IDX-02 |
| **Preconditions** | Repository with Java + TypeScript files; clean DB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Start indexing pipeline for repository | Pipeline executes |
| 2 | Verify stage execution order: A → B → C → D → E → F → G → H → I → J | Logs show strict sequential order |
| 3 | Verify Stage E (dependency resolution) completes before Stage F (semantic) for each language | No F start before E complete per language |
| 4 | Verify capability metadata published per language (SUPPORTED/PARTIAL/UNSUPPORTED/FAILED) | Metadata present for each language |

**Test Data:** Test repository with Java + TS files
**Postconditions:** Pipeline completes
**Pass/Fail Criteria:** Order verified, E-before-F per language, metadata published → PASS; deviation → FAIL

---

---

<a id="ut-010"></a>

#### UT-010: Per-Language Isolation — AC-11

| Field | Value |
|-------|-------|
| **ID** | UT-010 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-IDX-03, AC-11 |
| **Preconditions** | Repository with TypeScript (working) and Java (broken classpath) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run pipeline | Pipeline completes (not aborted) |
| 2 | Verify TypeScript capability = SUPPORTED | TS symbols, relationships, chunks created |
| 3 | Verify Java capability = FAILED (never SUPPORTED) | Java marked FAILED; Stage F never ran for Java |
| 4 | Verify snapshot still publishes READY (soft language failure) | Snapshot status = READY |

**Test Data:** Test repo with broken Java config
**Postconditions:** Snapshot READY with partial capability
**Pass/Fail Criteria:** TS works, Java FAILED, no fake coverage, snapshot READY → PASS; otherwise FAIL

---

---

<a id="ut-011"></a>

#### UT-011: Semantic Re-run After Dependency Change — AC-10

| Field | Value |
|-------|-------|
| **ID** | UT-011 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-IDX-02, AC-10 |
| **Preconditions** | Snapshot snap-001 exists for commit-001; source unchanged |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Modify dependency/classpath (e.g., add library) | config_fingerprint changes |
| 2 | Re-run indexing for same commit | New snapshot snap-007 created |
| 3 | Verify Stage E→F re-ran for affected language | New dependency_resolution_snapshot, new symbol_relationship |
| 4 | Verify original snap-001 untouched | snap-001 artifacts unchanged |

**Test Data:** `pre-seeded-data.csv` snapshots
**Postconditions:** New snapshot with updated semantic index
**Pass/Fail Criteria:** Re-run triggered, new snapshot, old intact → PASS; otherwise FAIL

---

---

