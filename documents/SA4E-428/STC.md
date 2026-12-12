# Software Test Cases (STC) — Detailed — SA4E-428

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-428 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 4 — Token/Eviction Integration Tests |
| **Số test case** | 2 |
| **Nguồn section STC epic** | §4.15 Phase 4: Token/Eviction Integration Tests (SA4E-428) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | IT-01 | Backend Token/Eviction Integration — 13 Tests | High |
| 2 | IT-02 | Extension Token/Eviction Integration — 9 Tests | High |

<a id="it-01"></a>

#### IT-01: Backend Token/Eviction Integration — 13 Tests

| Field | Value |
|-------|-------|
| **ID** | IT-01 |
| **Priority** | High |
| **Type** | Automated (vitest + Hono app.request()) |
| **File** | `backend/src/engine/scratchpad/__tests__/token-eviction.integration.test.ts` |
| **Traces To** | FR-INT-01 |

**Test Scenarios (13):**
1. Scratchpad canonical parse with referencedEvidenceIds
2. BatchEvict exempts referenced evidence IDs
3. S_evict score calculation exact
4. Tombstone format verification
5. Eviction target selection correct
6. No budget overflow after eviction
7. No eviction when no pressure (< 75%)
8. Eviction at 75% threshold
9. Eviction at 90% threshold
10. In-use items score = -Infinity (exempt)
11. Multiple eviction rounds
12. Scratchpad interaction with tool calls
13. Full turn: scratchpad → tool → evidence → evict

**Test Data:** `token-eviction.integration.test.ts` fixtures
**Postconditions:** All 13 pass
**Pass/Fail Criteria:** All 13 backend integration tests pass → PASS; any fail → FAIL

---

---

<a id="it-02"></a>

#### IT-02: Extension Token/Eviction Integration — 9 Tests

| Field | Value |
|-------|-------|
| **ID** | IT-02 |
| **Priority** | High |
| **Type** | Automated (vitest) |
| **File** | `extension/src/pi-agent/__tests__/token-eviction.integration.test.ts` |
| **Traces To** | FR-INT-02 |

**Test Scenarios (9):**
1. Real tokenizer tiers with exact count 700
2. Eviction algorithm exact S_evict match
3. Scratchpad interaction with eviction
4. Budget gate escalation order (SYSTEM→CRITICAL→HIGH→MEDIUM→LOW)
5. Actionable error messages
6. Role-scope reduction (5→1 skills)
7. Tool schema cap (explicit 1000 trim)
7. Scoped steering integration
8. RoleScopeFilter integration
9. buildSessionToolLoadout composition

**Test Data:** `token-budget-testdata.csv` scenarios
**Postconditions:** All 9 pass
**Pass/Fail Criteria:** All 9 extension integration tests pass → PASS; any fail → FAIL

---

---

