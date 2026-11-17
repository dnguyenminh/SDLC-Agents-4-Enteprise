# Software Test Cases (STC) — Detailed — SA4E-418

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-418 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 2 — Repository Map |
| **Số test case** | 4 |
| **Nguồn section STC epic** | §4.7 Phase 2: Agent UX — Repository Map (SA4E-418) · §4.17 Property-Based Tests (PBT) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-039 | Repo Map PageRank Generation | High |
| 2 | UT-040 | Repo Map Binary-Search Token Packing — ≤1,500 Tokens | High |
| 3 | PBT-05 | PageRank Convergence Property | Medium |
| 4 | PBT-06 | Binary Search Packing Property | Medium |

<a id="ut-039"></a>

#### UT-039: Repo Map PageRank Generation

| Field | Value |
|-------|-------|
| **ID** | UT-039 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-UX-01 |
| **Preconditions** | Repository with AST symbol graph built |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Build AST call graph across repository | Graph nodes = symbols, edges = CALLS |
| 2 | Compute edge weights: `W(A→B, s) = Multiplier(s) × √freq(A,s) × ln(N/(df(s)+1))` | Weights calculated per formula |
| 3 | Apply query personalization vector | Matched files = 100/len_matched, others = 1/N |
| 4 | Run PageRank (α=0.85) | Scores converge |

**Test Data:** Test repository
**Postconditions:** PageRank scores computed
**Pass/Fail Criteria:** Graph built, weights correct, personalization applied, PageRank converges → PASS; otherwise FAIL

---

---

<a id="ut-040"></a>

#### UT-040: Repo Map Binary-Search Token Packing — ≤1,500 Tokens

| Field | Value |
|-------|-------|
| **ID** | UT-040 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-UX-01 |
| **Preconditions** | PageRank scores computed for repository |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Pack top-ranked symbols into DSL format via binary search | Output ≤ 1,500 tokens |
| 2 | Verify DSL format matches specification | Format: `[REPOSITORY_MAP] filepath: lines: signature` |
| 3 | Verify query-matched files boosted in output | Personalization reflected |

**Test Data:** Test repository
**Postconditions:** Repo map generated
**Pass/Fail Criteria:** Token count ≤ 1,500, DSL format correct → PASS; otherwise FAIL

---

---

<a id="pbt-05"></a>

#### PBT-05: PageRank Convergence Property

| Field | Value |
|-------|-------|
| **ID** | PBT-05 |
| **Priority** | Medium |
| **Type** | Property-Based |
| **Requirement** | FR-UX-01 |

**Property:** PageRank on random AST graphs converges within 100 iterations (α=0.85).

**Test:** fast-check generates random graphs → convergence verified.

---

---

<a id="pbt-06"></a>

#### PBT-06: Binary Search Packing Property

| Field | Value |
|-------|-------|
| **ID** | PBT-06 |
| **Priority** | Medium |
| **Type** | Property-Based |
| **Requirement** | FR-UX-01 |

**Property:** Binary search packing always produces output ≤ 1,500 tokens for any ranked symbol list.

**Test:** fast-check generates random ranked lists → token count ≤ 1500.

---

---

