# Software Test Cases (STC) — Detailed — SA4E-419

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-419 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 2 — AST Skeleton/Body Chunking |
| **Số test case** | 4 |
| **Nguồn section STC epic** | §4.8 Phase 2: AST Skeleton/Body Chunking (SA4E-419) · §4.17 Property-Based Tests (PBT) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-041 | AST Chunker Produces Skeleton and Body | High |
| 2 | UT-042 | Embedding Input = [fp] + [sig] + [doc] + [deps.calls] — Not Body | High |
| 3 | UT-043 | Embedding Set Decoupled from Snapshot — Model Swap Without Reparse | High |
| 4 | PBT-07 | Embedding Set Uniqueness Property | Medium |

<a id="ut-041"></a>

#### UT-041: AST Chunker Produces Skeleton and Body

| Field | Value |
|-------|-------|
| **ID** | UT-041 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-UX-02 |
| **Preconditions** | TypeScript/Java source file |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run AST chunker on source file | Produces ASTCodeChunk with skeleton + body |
| 2 | Verify skeleton contains: class/interface, fields, signatures, no body | Skeleton = signatures only |
| 3 | Verify body contains full method source | Body = complete implementation |
| 4 | Verify external libs: only .d.ts/header signatures extracted | No external source bodies |

**Test Data:** Test source files
**Postconditions:** Chunks created
**Pass/Fail Criteria:** Skeleton/body separation correct, external libs handled → PASS; otherwise FAIL

---

---

<a id="ut-042"></a>

#### UT-042: Embedding Input = [fp] + [sig] + [doc] + [deps.calls] — Not Body

| Field | Value |
|-------|-------|
| **ID** | UT-042 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-UX-02, AC-02 |
| **Preconditions** | ASTCodeChunk produced |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Generate embedding input for chunk | Input = concatenation of fp, sig, doc, deps.calls |
| 2 | Verify body NOT included in embedding input | Body tokens not in embedding |
| 3 | Verify embedding_set created per model_key | Separate embedding_set per model |

**Test Data:** `create-snapshot-testdata.csv` row 5 (UT-005)
**Postconditions:** Embeddings generated
**Pass/Fail Criteria:** Embedding input correct, body excluded, model separation → PASS; otherwise FAIL

---

---

<a id="ut-043"></a>

#### UT-043: Embedding Set Decoupled from Snapshot — Model Swap Without Reparse

| Field | Value |
|-------|-------|
| **ID** | UT-043 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-SNAP-10, FR-SNAP-11, AC-02 |
| **Preconditions** | Snapshot snap-001 with embedding-set-001 (text-embedding-3-small) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create new embedding_set for `custom-model` on same snap-001 | embedding-set-002 created referencing same snapshot |
| 2 | Generate embeddings for embedding-set-002 | code_embedding rows link to embedding-set-002 |
| 3 | Verify original embedding-set-001 unchanged | embedding-set-001 embeddings intact |

**Test Data:** `pre-seeded-data.csv` embedding sets
**Postconditions:** Two embedding sets on one snapshot
**Pass/Fail Criteria:** Model swap without reparse verified → PASS; otherwise FAIL

---

---

<a id="pbt-07"></a>

#### PBT-07: Embedding Set Uniqueness Property

| Field | Value |
|-------|-------|
| **ID** | PBT-07 |
| **Priority** | Medium |
| **Type** | Property-Based |
| **Requirement** | FR-SNAP-10 |

**Property:** UNIQUE(snapshot, model_key, model_ver, preprocessing_ver) holds for random combinations.

**Test:** fast-check generates random embedding set params → uniqueness verified.

---

---

