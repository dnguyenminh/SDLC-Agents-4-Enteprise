# Software Test Cases (STC) — Detailed — SA4E-412

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-412 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 0 — Scope Decision |
| **Số test case** | 1 |
| **Nguồn section STC epic** | §4.1 Phase 0: Scope Decision (SA4E-412) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | TC-001 | ADR-001 Document Exists and Contains Required Decisions | High |

<a id="tc-001"></a>

#### TC-001: ADR-001 Document Exists and Contains Required Decisions

| Field | Value |
|-------|-------|
| **ID** | TC-001 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | ES-01, ADR-001 |
| **Preconditions** | Project repository checked out |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify `documents/SA4E-411/ADR-001-engine-storage-and-language-mvp.md` exists | File exists and is readable |
| 2 | Verify document records: SQLite for engine store, PostgreSQL for platform DB | Decision explicitly stated |
| 3 | Verify language MVP documented (Java, TypeScript primary; others syntax-only) | Language list present |
| 4 | Verify trigger conditions for PostgreSQL engine migration explicitly stated | Three conditions documented: (a) multi-team collaboration, (b) cross-repo search, (c) concurrent writers |

**Test Data:** N/A
**Postconditions:** N/A
**Pass/Fail Criteria:** All 4 verifications pass → PASS; any missing → FAIL

---

---

