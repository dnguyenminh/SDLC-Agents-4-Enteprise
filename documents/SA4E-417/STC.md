# Software Test Cases (STC) — Detailed — SA4E-417

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-417 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 1 & 3 — Patch Protocol & Security Sandbox |
| **Số test case** | 6 |
| **Nguồn section STC epic** | §4.6 Phase 1 & 3: Patch Protocol & Security Sandbox (SA4E-417, 424) |

> ⚠️ Phần 4.6 của STC epic là chung cho SA4E-417 (patch protocol) và SA4E-424 (sandbox). File này chứa UT-029..034; UT-031 (Path Traversal — AC-13, AC-15) liên quan cả sandbox.

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-029 | Valid Staged Patch — AC-13 | High |
| 2 | UT-030 | Stale Base Hash Rejection — AC-13 | High |
| 3 | UT-031 | Path Traversal Rejection — AC-13, AC-15 | High |
| 4 | UT-032 | Patch Applied After Approval — AC-14 | High |
| 5 | UT-033 | Patch Rejected on REJECTED Approval — AC-14 | High |
| 6 | UT-034 | Patch Discarded After Rejection — AC-14 | Medium |

<a id="ut-029"></a>

#### UT-029: Valid Staged Patch — AC-13

| Field | Value |
|-------|-------|
| **ID** | UT-029 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-PAT-01, AC-13 |
| **Preconditions** | Workspace at commit-001; base hash matches |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `stage(patch)` with valid unified diff | Returns { changeSetId, approvalId }; change_set status = OPEN |
| 2 | Verify approval_request created with decision = PENDING | approval_request exists |
| 3 | Verify execution_run created for validation | execution_run status = VALIDATION |
| 4 | Verify working tree unchanged | File bytes identical to pre-stage |

**Test Data:** `patch-testdata.csv` rows 2-4 (UT-036, UT-037, UT-038)
**Postconditions:** Patch staged, not applied
**Pass/Fail Criteria:** Staged correctly, working tree untouched → PASS; applied prematurely → FAIL

---

---

<a id="ut-030"></a>

#### UT-030: Stale Base Hash Rejection — AC-13

| Field | Value |
|-------|-------|
| **ID** | UT-030 |
| **Priority** | High |
| **Type** | Negative / Unit |
| **Requirement** | FR-PAT-02, AC-13 |
| **Preconditions** | Workspace at commit-002 (different from patch base commit-001) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `stage(patch)` with base_commit_id = commit-001 | Stage succeeds (validation only) |
| 2 | Call `applyAfterApproval(changeSetId, approvalId)` | Returns 409 STALE_BASE_HASH; change_set stays OPEN |
| 3 | Verify working tree unchanged | File bytes identical |

**Test Data:** `patch-testdata.csv` row 5 (UT-039)
**Postconditions:** Patch rejected
**Pass/Fail Criteria:** 409 error, change_set OPEN, tree unchanged → PASS; otherwise FAIL

---

---

<a id="ut-031"></a>

#### UT-031: Path Traversal Rejection — AC-13, AC-15

| Field | Value |
|-------|-------|
| **ID** | UT-031 |
| **Priority** | High |
| **Type** | Security / Negative |
| **Requirement** | FR-PAT-03, AC-15 |
| **Preconditions** | Workspace at commit-001 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Stage patch targeting `../../etc/passwd` | Stage returns 400 PATH_TRAVERSAL |
| 2 | Stage patch targeting `/absolute/path/Test.java` | Stage returns 400 PATH_TRAVERSAL |
| 3 | Stage patch targeting `src/../Test.java` | Stage returns 400 PATH_TRAVERSAL |

**Test Data:** `patch-testdata.csv` rows 6-8 (UT-040, UT-041, UT-042)
**Postconditions:** No file written outside workspace
**Pass/Fail Criteria:** All 3 traversal attempts rejected → PASS; any accepted → FAIL

---

---

<a id="ut-032"></a>

#### UT-032: Patch Applied After Approval — AC-14

| Field | Value |
|-------|-------|
| **ID** | UT-032 |
| **Priority** | High |
| **Type** | Functional / Integration |
| **Requirement** | FR-PAT-02, AC-14 |
| **Preconditions** | Patch staged (change_set OPEN, approval PENDING) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Set approval_request.decision = APPROVED | approval_request updated |
| 2 | Call `applyAfterApproval(changeSetId, approvalId)` | Patch applied atomically; change_set = APPLIED |
| 3 | Verify working tree now reflects patch | File bytes match patched content |
| 4 | Verify execution_run exit_code = 0 | execution_run completed |

**Test Data:** `patch-testdata.csv` row 9 (UT-043)
**Postconditions:** Patch applied
**Pass/Fail Criteria:** Applied only after APPROVED, tree changed → PASS; otherwise FAIL

---

---

<a id="ut-033"></a>

#### UT-033: Patch Rejected on REJECTED Approval — AC-14

| Field | Value |
|-------|-------|
| **ID** | UT-033 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-PAT-02, AC-14 |
| **Preconditions** | Patch staged, approval_request.decision = REJECTED |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `applyAfterApproval(changeSetId, approvalId)` | Returns 400 NOT_APPROVED; change_set stays OPEN |
| 2 | Verify working tree unchanged | File bytes identical to pre-stage |

**Test Data:** `patch-testdata.csv` row 10 (UT-044)
**Postconditions:** Patch not applied
**Pass/Fail Criteria:** Rejected, tree unchanged → PASS; otherwise FAIL

---

---

<a id="ut-034"></a>

#### UT-034: Patch Discarded After Rejection — AC-14

| Field | Value |
|-------|-------|
| **ID** | UT-034 |
| **Priority** | Medium |
| **Type** | Functional / Unit |
| **Requirement** | FR-PAT-02, AC-14 |
| **Preconditions** | Patch staged, approval REJECTED |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Discard change_set | change_set status = DISCARDED |
| 2 | Verify no further apply possible | applyAfterApproval returns error |

**Test Data:** `patch-testdata.csv` row 11 (UT-045)
**Postconditions:** Change set discarded
**Pass/Fail Criteria:** Status DISCARDED, no apply → PASS; otherwise FAIL

---

---

