# Software Test Cases (STC) — Detailed — SA4E-429

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-429 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 4 — SA4E Regression Test Suite |
| **Số test case** | 3 |
| **Nguồn section STC epic** | §4.16 Phase 4: SA4E Regression Test Suite (SA4E-429) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | E2E-API-17 | AC-18 Build + Test Green (Regression Gate) | Critical |
| 2 | E2E-API-18 | F2 Code Intelligence Regression | High |
| 3 | E2E-API-19 | Extension Role Boundaries Regression | High |

<a id="e2e-api-17"></a>

#### E2E-API-17: AC-18 Build + Test Green (Regression Gate)

| Field | Value |
|-------|-------|
| **ID** | E2E-API-17 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/regression/__tests__/sa4e-regression.test.ts` + composed gate |
| **Traces To** | BRD ES-16, AC-18 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `npm run build` at repository root | Exit 0 |
| 2 | Run `npm test` at repository root | Exit 0 |
| 3 | Verify backend: 531 files / 4160 passed / 21 skipped (2026-11-17) | Counts match |
| 4 | Verify extension: 466 files / 3654 passed / 2 skipped (2026-11-17) | Counts match |
| 5 | Run `npm run test:regression` | Exit 0 |
| 6 | Verify backend regression: 13 files / 98 tests (96 passed + 2 skipped) | SM pipeline, F12, enrichment, budget, F2, F4, role boundaries |
| 7 | Verify extension regression: 20 files / 155 tests | 7-phase order, PhaseRouter, 9-agent matrix, SM guard, cross-agent guards |
| 8 | Verify no role boundary violations detected | Matrix enforced |

**Test Data:** N/A (full suite)
**Postconditions:** Regression gate passed
**Pass/Fail Criteria:** All gates exit 0, counts match, no violations → PASS; any failure → FAIL

---

---

<a id="e2e-api-18"></a>

#### E2E-API-18: F2 Code Intelligence Regression

| Field | Value |
|-------|-------|
| **ID** | E2E-API-18 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/regression/__tests__/sa4e-regression.test.ts` |
| **Traces To** | FR-REG-01 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify migration V6 additive proof: legacy files/symbols/FTS5/triggers/relationships intact | Legacy tables untouched |
| 2 | Verify FK pragma = 1 | Foreign keys enforced |
| 3 | Verify host-file export on disconnect | Export works |
| 4 | Verify F4 AIContextService assembly on V6 DB | Assembly works |
| 5 | Verify legacy symbol vs snapshot retrieval isolation | No cross-contamination |

**Test Data:** N/A
**Postconditions:** F2/F4 regression verified
**Pass/Fail Criteria:** All F2/F4 checks pass → PASS; any regression → FAIL

---

---

<a id="e2e-api-19"></a>

#### E2E-API-19: Extension Role Boundaries Regression

| Field | Value |
|-------|-------|
| **ID** | E2E-API-19 |
| **Priority** | High |
| **Type** | Automated (vitest) |
| **File** | `extension/src/__tests__/sa4e-regression.test.ts` |
| **Traces To** | FR-REG-02 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify 7-phase canonical order + PhaseRouter transitions + abort HALTED | Order enforced |
| 2 | Verify 9-agent role matrix | All 9 roles present |
| 3 | Verify prompt existence for all agents | Prompts defined |
| 4 | Verify SM coordinator-only guard | SM cannot create/forbid |
| 5 | Verify no create/forbid overlap | Mutually exclusive |
| 6 | Verify critical cross-agent guards | Guards active |
| 7 | Verify role-scope: 8 roles + fail-open | Scope correct |

**Test Data:** N/A
**Postconditions:** Role boundaries verified
**Pass/Fail Criteria:** All role boundary checks pass → PASS; any violation → FAIL

---

---

