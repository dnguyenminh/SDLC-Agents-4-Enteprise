# Software Test Cases (STC) — Detailed — SA4E-420

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-420 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 2 — 4 Core Agent Tools |
| **Số test case** | 5 |
| **Nguồn section STC epic** | §4.9 Phase 2: 4 Core Agent Tools (SA4E-420) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-044 | search_symbols — Hybrid Search with Session Pinning | High |
| 2 | UT-045 | get_file_skeleton — Class Structure Without Body | High |
| 3 | UT-046 | read_code_block — Bounded Line Reading (Max 120 Lines) | High |
| 4 | UT-047 | query_call_graph — CALLERS/CALLEES/IMPLEMENTATIONS | High |
| 5 | UT-048 | Tool Output DSL Format Verification | Medium |

<a id="ut-044"></a>

#### UT-044: search_symbols — Hybrid Search with Session Pinning

| Field | Value |
|-------|-------|
| **ID** | UT-044 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-UX-03, FR-UX-07 |
| **Preconditions** | Valid ToolContext with repository_id, commit_id, index_snapshot_id |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `search_symbols({ q: "processTransaction", limit: 10 }, context)` | Returns ToolResult with resultId, summary, snippets, evidenceIds |
| 2 | Verify output DSL format: `[FOUND N SYMBOLS | BUDGET_USED: X tokens]` | DSL format matches spec |
| 3 | Call without valid context | Returns error: session pinning required |

**Test Data:** `pre-seeded-data.csv` chat sessions
**Postconditions:** N/A
**Pass/Fail Criteria:** Search works, DSL format, pinning enforced → PASS; otherwise FAIL

---

---

<a id="ut-045"></a>

#### UT-045: get_file_skeleton — Class Structure Without Body

| Field | Value |
|-------|-------|
| **ID** | UT-045 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-UX-04, FR-UX-07 |
| **Preconditions** | Valid ToolContext; file exists in snapshot |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `get_file_skeleton({ file_path: "src/service/PaymentService.java" }, context)` | Returns class structure, fields, signatures (no body) |
| 2 | Verify DSL output includes signatures only | No method bodies in output |
| 3 | Verify BUDGET_USED in output | Token count present |

**Test Data:** `pre-seeded-data.csv` chat sessions
**Postconditions:** N/A
**Pass/Fail Criteria:** Skeleton returned, no body, DSL format → PASS; otherwise FAIL

---

---

<a id="ut-046"></a>

#### UT-046: read_code_block — Bounded Line Reading (Max 120 Lines)

| Field | Value |
|-------|-------|
| **ID** | UT-046 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-UX-05, FR-UX-07 |
| **Preconditions** | Valid ToolContext; file exists |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `read_code_block({ file_path, start_line: 45, end_line: 92 }, context)` | Returns lines 45-92 (48 lines) |
| 2 | Call with range > 120 lines | Returns error: max 120 lines exceeded |
| 3 | Verify DSL output with BUDGET_USED | Token count present |

**Test Data:** `pre-seeded-data.csv` chat sessions
**Postconditions:** N/A
**Pass/Fail Criteria:** Bounded read works, limit enforced → PASS; otherwise FAIL

---

---

<a id="ut-047"></a>

#### UT-047: query_call_graph — CALLERS/CALLEES/IMPLEMENTATIONS

| Field | Value |
|-------|-------|
| **ID** | UT-047 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-UX-06, FR-UX-07 |
| **Preconditions** | Valid ToolContext; symbol exists in snapshot |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `query_call_graph({ symbol_id, direction: "CALLEES" }, context)` | Returns callees in DSL format |
| 2 | Call with direction: "CALLERS" | Returns callers |
| 3 | Call with direction: "IMPLEMENTATIONS" | Returns implementations |
| 4 | Verify all results scoped to pinned snapshot | snapshot_id matches context |

**Test Data:** `pre-seeded-data.csv` chat sessions
**Postconditions:** N/A
**Pass/Fail Criteria:** All 3 directions work, scoped, DSL format → PASS; otherwise FAIL

---

---

<a id="ut-048"></a>

#### UT-048: Tool Output DSL Format Verification

| Field | Value |
|-------|-------|
| **ID** | UT-048 |
| **Priority** | Medium |
| **Type** | Functional / Unit |
| **Requirement** | FR-UX-07 |
| **Preconditions** | Any tool executed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify output contains: resultId, summary, snippets[], evidenceIds[], truncated, cursor? | All fields present |
| 2 | Verify summary line: `[FOUND N SYMBOLS | BUDGET_USED: X tokens]` | Format exact |
| 3 | Verify snippets are compact (not raw JSON) | Human-readable DSL |

**Test Data:** N/A
**Postconditions:** N/A
**Pass/Fail Criteria:** DSL format matches specification exactly → PASS; deviation → FAIL

---

---

