# Software Test Cases (STC) — Detailed — SA4E-423

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-423 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 1 & 3 — Agent Persistence & Recovery (Recovery) |
| **Số test case** | 1 |
| **Nguồn section STC epic** | §4.5 Phase 1 & 3: Agent Persistence & Recovery (SA4E-416, 423) |

> ⚠️ Phần 4.5 của STC epic là chung cho SA4E-416 (persistence) và SA4E-423 (recovery). File này trích UT-024 (Agent Resume After Restart — AC-12); các UT còn lại (022, 023, 025..028) thuộc SA4E-416.

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-024 | Agent Resume After Restart — AC-12 | High |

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

