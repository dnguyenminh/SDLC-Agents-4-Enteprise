# Software Test Cases (STC) — Detailed — SA4E-422

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-422 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 2 — Runtime Token Budget |
| **Số test case** | 7 |
| **Nguồn section STC epic** | §4.11 Phase 2: Runtime Token Budget (SA4E-422) · §4.17 Property-Based Tests (PBT) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-056 | Runtime Tokenizer — Real llama.cpp /tokenize Count | High |
| 2 | UT-057 | Budget Formula — Available Input Tokens Calculation | High |
| 3 | UT-058 | Tier Resolution — Small/Medium/Large from Real n_ctx | High |
| 4 | UT-059 | Escalation Order — Compress → Drop Steering → Min Loadout | High |
| 5 | UT-060 | Role-Scope Reduction Under Budget Pressure — AC-17, AC-15 | High |
| 6 | UT-061 | Tool Schema Token Cap — Explicit 1000 Trim | Medium |
| 7 | PBT-04 | Budget Formula Property | High |

<a id="ut-056"></a>

#### UT-056: Runtime Tokenizer — Real llama.cpp /tokenize Count

| Field | Value |
|-------|-------|
| **ID** | UT-056 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-TOK-01, AC-17 |
| **Preconditions** | llama.cpp /tokenize endpoint available (mocked in test via fetchFn) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `countTokens("test prompt")` via injected fetchFn | Returns exact token count (e.g., 4200) |
| 2 | Verify count replaces estimate | No estimation used |
| 3 | Verify budget decision uses real count | Budget computed from real tokens |

**Test Data:** `token-budget-testdata.csv` row 12 (UT-056)
**Postconditions:** Real tokenizer used
**Pass/Fail Criteria:** Real count returned, budget uses real count → PASS; estimate used → FAIL

---

---

<a id="ut-057"></a>

#### UT-057: Budget Formula — Available Input Tokens Calculation

| Field | Value |
|-------|-------|
| **ID** | UT-057 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-TOK-02 |
| **Preconditions** | Model n_ctx, all token components known |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compute `available_input_tokens = n_ctx - max_output - safety - system_prompt - tool_schemas - history - user_msg - framing - tool_results_must_remain` | Formula matches FR-TOK-02 exactly |
| 2 | Verify evidence_budget = available after all above | Correct remainder |

**Test Data:** `token-budget-testdata.csv` rows 2-4 (UT-046, UT-047, UT-048)
**Postconditions:** Budget calculated
**Pass/Fail Criteria:** Formula exact for small/medium/large models → PASS; deviation → FAIL

---

---

<a id="ut-058"></a>

#### UT-058: Tier Resolution — Small/Medium/Large from Real n_ctx

| Field | Value |
|-------|-------|
| **ID** | UT-058 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-TOK-03 |
| **Preconditions** | Models with n_ctx = 8192, 32768, 128000 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | n_ctx=8192 → tier=small, staticTokens ≤ staticBudget | Small tier resolved |
| 2 | n_ctx=32768 → tier=medium | Medium tier resolved |
| 3 | n_ctx=128000 → tier=large | Large tier resolved |

**Test Data:** `token-budget-testdata.csv` rows 2-4 (UT-046, UT-047, UT-048)
**Postconditions:** Tiers resolved
**Pass/Fail Criteria:** Tier matches n_ctx, staticTokens ≤ staticBudget → PASS; otherwise FAIL

---

---

<a id="ut-059"></a>

#### UT-059: Escalation Order — Compress → Drop Steering → Min Loadout

| Field | Value |
|-------|-------|
| **ID** | UT-059 |
| **Priority** | High |
| **Type** | Functional / Integration |
| **Requirement** | FR-TOK-04, FR-INT-03 |
| **Preconditions** | Budget exceeded scenarios |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Budget exceeded → Escalation 1: compress history/steering | shouldCompress = true |
| 2 | Still exceeded → Escalation 2: drop steering (steeringBudget halved) | minLoadout flag, steeringBudget halved |
| 3 | Still exceeded → Escalation 3: min loadout (SYSTEM/CRITICAL only) | role-scope reduced 5→1, only critical tools |

**Test Data:** `token-budget-testdata.csv` rows 5-9 (UT-049..053)
**Postconditions:** Escalation verified
**Pass/Fail Criteria:** All 3 escalation steps trigger in order → PASS; wrong order/missing → FAIL

---

---

<a id="ut-060"></a>

#### UT-060: Role-Scope Reduction Under Budget Pressure — AC-17, AC-15

| Field | Value |
|-------|-------|
| **ID** | UT-060 |
| **Priority** | High |
| **Type** | Functional / Integration |
| **Requirement** | FR-TOK-04, FR-INT-03 |
| **Preconditions** | Budget pressure scenario |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger min-loadout escalation | Role-scope reduced from 5 skills to 1 |
| 2 | Verify only SYSTEM/CRITICAL tools available | Tool loadout filtered |

**Test Data:** `token-budget-testdata.csv` row 10 (UT-054)
**Postconditions:** Role-scope reduced
**Pass/Fail Criteria:** 5→1 reduction verified → PASS; otherwise FAIL

---

---

<a id="ut-061"></a>

#### UT-061: Tool Schema Token Cap — Explicit 1000 Trim

| Field | Value |
|-------|-------|
| **ID** | UT-061 |
| **Priority** | Medium |
| **Type** | Functional / Unit |
| **Requirement** | FR-TOK-04, FR-INT-03 |
| **Preconditions** | Tool schemas with >1000 tokens |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compute tool schema tokens | If > 1000, trim to 1000 |
| 2 | Verify cap enforced in budget calculation | Cap applied |

**Test Data:** `token-budget-testdata.csv` row 11 (UT-055)
**Postconditions:** Cap enforced
**Pass/Fail Criteria:** 1000 token cap applied → PASS; otherwise FAIL

---

---

<a id="pbt-04"></a>

#### PBT-04: Budget Formula Property

| Field | Value |
|-------|-------|
| **ID** | PBT-04 |
| **Priority** | High |
| **Type** | Property-Based |
| **Requirement** | FR-TOK-02 |

**Property:** available_input_tokens = n_ctx - sum(all_components) for random valid inputs.

**Test:** fast-check generates random model configs → formula holds.

---

---

