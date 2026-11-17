# Software Test Cases (STC) — Detailed — SA4E-416

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-416 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 1 & 3 — Agent Persistence & Recovery |
| **Số test case** | 7 |
| **Nguồn section STC epic** | §4.5 Phase 1 & 3: Agent Persistence & Recovery (SA4E-416, 423) |

> ⚠️ Phần 4.5 của STC epic là chung cho SA4E-416 (persistence) và SA4E-423 (recovery). File này chứa toàn bộ UT-022..028; UT-024 (Resume After Restart) đồng thời thuộc SA4E-423.

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-022 | Create Agent Plan — AC-12 | High |
| 2 | UT-023 | Agent Step with Dependencies — AC-12 | High |
| 3 | UT-024 | Agent Resume After Restart — AC-12 | High |
| 4 | UT-025 | Approval Request Tracking — AC-12 | High |
| 5 | UT-026 | Step Failure After Retries — AC-12 | Medium |
| 6 | UT-027 | Tool Execution and Retrieval Evidence Linked — AC-12 | High |
| 7 | UT-028 | Plan Versioning — AC-12 | Medium |

<a id="ut-022"></a>

#### UT-022: Create Agent Plan — AC-12

| Field | Value |
|-------|-------|
| **ID** | UT-022 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-AGT-01, AC-12 |
| **Preconditions** | agent_run run-001 exists |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create plan with objective "Implement feature X", AC ["AC-1","AC-2"], version 1 | Plan plan-001 created with status DRAFT |
| 2 | Approve plan | Plan status = APPROVED |

**Test Data:** `agent-persistence-testdata.csv` row 2 (UT-026)
**Postconditions:** Plan created and approved
**Pass/Fail Criteria:** Plan persisted with correct fields → PASS; otherwise FAIL

---

---

<a id="ut-023"></a>

#### UT-023: Agent Step with Dependencies — AC-12

| Field | Value |
|-------|-------|
| **ID** | UT-023 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-AGT-02, AC-12 |
| **Preconditions** | Plan plan-001 APPROVED |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create step-001 with no dependencies | Step created, status PENDING |
| 2 | Start step-001 | Step status = RUNNING |
| 3 | Complete step-001 | Step status = DONE, attempts = 1 |
| 4 | Create step-002 depending on step-001 | Step created with dependency_ids = ["step-001"] |
| 5 | Create step-003 depending on step-001, step-002 | Step created with dependency_ids = ["step-001","step-002"] |

**Test Data:** `agent-persistence-testdata.csv` rows 3-5 (UT-027, UT-028, UT-029)
**Postconditions:** Steps with dependencies persisted
**Pass/Fail Criteria:** Dependencies stored as JSON array, statuses tracked → PASS; otherwise FAIL

---

---

<a id="ut-024"></a>

#### UT-024: Agent Resume After Restart — AC-12

| Field | Value |
|-------|-------|
| **ID** | UT-024 |
| **Priority** | High |
| **Type** | Functional / Integration |
| **Requirement** | FR-AGT-05, AC-12 |
| **Preconditions** | Agent run with plan APPROVED, step-001 DONE, step-002 RUNNING, approval pending |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Simulate process restart (new service instance, zero in-memory state) | New instance created |
| 2 | Call `summarizeForResume(agentRunId)` | Returns ResumeSummary: objective, APPROVED plan, nextStepIndex=1, pendingApproval |
| 3 | Verify fresh instance can continue from step-002 | Step-002 continues execution |

**Test Data:** `agent-persistence-testdata.csv` row 6 (UT-029)
**Postconditions:** Agent resumed
**Pass/Fail Criteria:** Resume summary correct, fresh instance continues → PASS; otherwise FAIL

---

---

<a id="ut-025"></a>

#### UT-025: Approval Request Tracking — AC-12

| Field | Value |
|-------|-------|
| **ID** | UT-025 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-AGT-01, FR-SNAP-16, AC-12 |
| **Preconditions** | Agent run with plan APPROVED |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create approval_request for patch action | approval_request created with decision PENDING |
| 2 | Human approves (decision = APPROVED, decision_time set) | approval_request updated |
| 3 | Verify decision_time and decided_by recorded | Timestamps and user present |

**Test Data:** `agent-persistence-testdata.csv` rows 7-8 (UT-030, UT-031)
**Postconditions:** Approval tracked
**Pass/Fail Criteria:** Approval lifecycle persisted correctly → PASS; otherwise FAIL

---

---

<a id="ut-026"></a>

#### UT-026: Step Failure After Retries — AC-12

| Field | Value |
|-------|-------|
| **ID** | UT-026 |
| **Priority** | Medium |
| **Type** | Functional / Unit |
| **Requirement** | FR-AGT-02, AC-12 |
| **Preconditions** | Step configured with max 3 retries |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute step that fails | Step status = FAILED after 3 attempts |
| 2 | Verify attempts = 3 recorded | attempts column = 3 |
| 3 | Verify agent_state_transition records FAILED | Transition logged |

**Test Data:** `agent-persistence-testdata.csv` row 9 (UT-032)
**Postconditions:** Failure recorded
**Pass/Fail Criteria:** Retries counted, transition logged → PASS; otherwise FAIL

---

---

<a id="ut-027"></a>

#### UT-027: Tool Execution and Retrieval Evidence Linked — AC-12

| Field | Value |
|-------|-------|
| **ID** | UT-027 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-AGT-01, FR-AGT-04, AC-12 |
| **Preconditions** | Step RUNNING |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute `search_symbols` tool | agent_tool_execution recorded with tool_name, args_ref, result_ref |
| 2 | Store retrieval results | retrieval_evidence created with snapshot_id, query, result_refs, score |
| 3 | Link evidence to step | step references evidence IDs |

**Test Data:** `agent-persistence-testdata.csv` rows 10-11 (UT-033, UT-034)
**Postconditions:** Tool execution and evidence linked
**Pass/Fail Criteria:** Both persisted and linked → PASS; otherwise FAIL

---

---

<a id="ut-028"></a>

#### UT-028: Plan Versioning — AC-12

| Field | Value |
|-------|-------|
| **ID** | UT-028 |
| **Priority** | Medium |
| **Type** | Functional / Unit |
| **Requirement** | FR-AGT-01, AC-12 |
| **Preconditions** | Plan plan-001 version 1 APPROVED |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create new plan version for same run | plan-002 created with version = 2 |
| 2 | Verify version increment | version = 2 |

**Test Data:** `agent-persistence-testdata.csv` row 12 (UT-035)
**Postconditions:** New plan version
**Pass/Fail Criteria:** Version incremented correctly → PASS; otherwise FAIL

---

---

