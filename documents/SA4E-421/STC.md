# Software Test Cases (STC) — Detailed — SA4E-421

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-421 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 2 — Scratchpad & Context Eviction |
| **Số test case** | 8 |
| **Nguồn section STC epic** | §4.10 Phase 2: Scratchpad & Context Eviction (SA4E-421) · §4.17 Property-Based Tests (PBT) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-049 | Scratchpad Format Enforced Before Tool Call | High |
| 2 | UT-050 | S_evict Formula Correctly Implemented | High |
| 3 | UT-051 | Tombstones Preserve tool_call_id — FR-EV-03 | High |
| 4 | UT-052 | Referenced Evidence Immune from Eviction — FR-EV-03 | High |
| 5 | UT-053 | Batch Eviction at ~75% Budget Threshold — FR-EV-04 | High |
| 6 | UT-054 | Integration Test — Scratchpad → ReferencedEvidenceIds → BatchEvict | High |
| 7 | UT-055 | Integration Test — Extension Token/Eviction Composition | High |
| 8 | PBT-03 | S_evict Formula Property | High |

<a id="ut-049"></a>

#### UT-049: Scratchpad Format Enforced Before Tool Call

| Field | Value |
|-------|-------|
| **ID** | UT-049 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-EV-01 |
| **Preconditions** | Agent turn starting |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Agent emits scratchpad before tool call | XML format with Goal, DeadEnds, Facts, Plan |
| 2 | Verify Goal = 1-sentence objective | Present |
| 3 | Verify DeadEnds = file:lines -> brief reason | Present |
| 4 | Verify Facts = file:lines -> critical logic + 1-3 code lines | Present |
| 5 | Verify Plan = next tool call + reason | Present |

**Test Data:** N/A
**Postconditions:** Scratchpad emitted
**Pass/Fail Criteria:** All 4 sections present, format correct → PASS; missing/invalid → FAIL

---

---

<a id="ut-050"></a>

#### UT-050: S_evict Formula Correctly Implemented

| Field | Value |
|-------|-------|
| **ID** | UT-050 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-EV-02 |
| **Preconditions** | Scratchpad with multiple entries of varying age, tokens, references |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compute S_evict = Age_in_Turns × 200 + Token_Count – Is_Referenced × 1000 | Scores calculated per formula |
| 2 | Verify entry with Age=3, Tokens=500, Not Referenced → S=1100 | 3×200 + 500 - 0 = 1100 |
| 3 | Verify entry with Age=1, Tokens=200, Referenced → S=-600 | 1×200 + 200 - 1000 = -600 |
| 4 | Verify in-use items score = -Infinity | Exempt from eviction |

**Test Data:** `token-budget-testdata.csv` scenarios
**Postconditions:** Scores computed
**Pass/Fail Criteria:** Formula matches exactly → PASS; deviation → FAIL

---

---

<a id="ut-051"></a>

#### UT-051: Tombstones Preserve tool_call_id — FR-EV-03

| Field | Value |
|-------|-------|
| **ID** | UT-051 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-EV-03 |
| **Preconditions** | Scratchpad entries eligible for eviction |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger batch eviction | Evicted entries become tombstones |
| 2 | Verify tombstone content = `[evicted tool_call_id=<id>]` | Exact format |
| 3 | Verify tool_call_id preserved for traceability | ID matches original |

**Test Data:** `token-eviction.integration.test.ts` scenarios
**Postconditions:** Tombstones created
**Pass/Fail Criteria:** Tombstone format exact, tool_call_id preserved → PASS; otherwise FAIL

---

---

<a id="ut-052"></a>

#### UT-052: Referenced Evidence Immune from Eviction — FR-EV-03

| Field | Value |
|-------|-------|
| **ID** | UT-052 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-EV-03 |
| **Preconditions** | Scratchpad with some evidence IDs referenced in current Goal/Facts/Plan |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger batch eviction at 75% budget | Eviction runs |
| 2 | Verify referenced evidence IDs NOT evicted | Referenced entries remain intact |
| 3 | Verify non-referenced entries evicted per S_evict | Only unreferenced evicted |

**Test Data:** `token-eviction.integration.test.ts` scenarios
**Postconditions:** Eviction selective
**Pass/Fail Criteria:** Referenced immune, non-referenced evicted → PASS; otherwise FAIL

---

---

<a id="ut-053"></a>

#### UT-053: Batch Eviction at ~75% Budget Threshold — FR-EV-04

| Field | Value |
|-------|-------|
| **ID** | UT-053 |
| **Priority** | High |
| **Type** | Functional / Integration |
| **Requirement** | FR-EV-04 |
| **Preconditions** | Scratchpad at various token utilization levels |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Fill scratchpad to 70% budget | No eviction triggered |
| 2 | Fill to 76% budget | Batch eviction triggered |
| 3 | Fill to 90% budget | Eviction reduces to under threshold |

**Test Data:** `token-budget-testdata.csv` budget scenarios
**Postconditions:** Budget managed
**Pass/Fail Criteria:** 75% threshold triggers eviction, no pressure = no eviction → PASS; otherwise FAIL

---

---

<a id="ut-054"></a>

#### UT-054: Integration Test — Scratchpad → ReferencedEvidenceIds → BatchEvict

| Field | Value |
|-------|-------|
| **ID** | UT-054 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FR-INT-01 |
| **Preconditions** | Full agent turn with scratchpad, tool call, evidence |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute agent turn: scratchpad → tool call → evidence stored | Evidence IDs in retrieval_evidence |
| 2 | Next turn: scratchpad references evidence IDs | referencedEvidenceIds parsed |
| 3 | Trigger batchEvict() | Canonical parse, exempt refs, verify score/tombstone/target/no-overflow |

**Test Data:** `token-eviction.integration.test.ts` (backend 13 tests)
**Postconditions:** Integration verified
**Pass/Fail Criteria:** All 13 backend integration tests pass → PASS; any fail → FAIL

---

---

<a id="ut-055"></a>

#### UT-055: Integration Test — Extension Token/Eviction Composition

| Field | Value |
|-------|-------|
| **ID** | UT-055 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FR-INT-02 |
| **Preconditions** | Extension budget-gate modules loaded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compose `resolveContextBudget` + `tryRuntimeTokenCount` + `runSessionBudgetGate` + `scopedSteering` + `RoleScopeFilter` + `buildSessionToolLoadout` | Composed per scenario |
| 2 | Verify real tokenizer tiers (exact count 700) | Tier resolution correct |
| 3 | Verify eviction algorithm exact | S_evict matches |
| 4 | Verify scratchpad interaction | Referenced immune |
| 5 | Verify budget gate escalation order | SYSTEM→CRITICAL→HIGH→MEDIUM→LOW |
| 6 | Verify actionable error messages | Errors descriptive |
| 7 | Verify role-scope reduction (5→1 skills) | Reduction triggers |
| 8 | Verify tool schema cap (explicit 1000 trim) | Cap enforced |

**Test Data:** `token-eviction.integration.test.ts` (extension 9 tests)
**Postconditions:** Extension integration verified
**Pass/Fail Criteria:** All 9 extension integration tests pass → PASS; any fail → FAIL

---

---

<a id="pbt-03"></a>

#### PBT-03: S_evict Formula Property

| Field | Value |
|-------|-------|
| **ID** | PBT-03 |
| **Priority** | High |
| **Type** | Property-Based |
| **Requirement** | FR-EV-02 |

**Property:** For random Age, Token_Count, Is_Referenced, S_evict = Age×200 + Tokens - Referenced×1000 holds.

**Test:** fast-check generates 10000 random tuples → formula matches exactly.

---

---

