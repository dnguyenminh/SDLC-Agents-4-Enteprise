# Software Test Cases (STC) — Detailed — SA4E-426

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-426 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 3 — API Pinned index_snapshot_id Enforcement |
| **Số test case** | 7 |
| **Nguồn section STC epic** | §4.13 Phase 3: API Pinned index_snapshot_id Enforcement (SA4E-426) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-066 | Valid Session with Matching Snapshot — 200 OK | High |
| 2 | UT-067 | Missing session_id — 400 MISSING_SESSION_ID | High |
| 3 | UT-068 | Missing index_snapshot_id — 400 MISSING_INDEX_SNAPSHOT_ID | High |
| 4 | UT-069 | Snapshot Mismatch with Session Pin — 400 SNAPSHOT_MISMATCH | High |
| 5 | UT-070 | Snapshot Not READY — 400 SNAPSHOT_NOT_READY | High |
| 6 | UT-071 | Non-Existent Snapshot — 404 SNAPSHOT_NOT_FOUND | Medium |
| 7 | UT-072 | Session Pinned to Different Snapshot — 400 SNAPSHOT_MISMATCH | Medium |

<a id="ut-066"></a>

#### UT-066: Valid Session with Matching Snapshot — 200 OK

| Field | Value |
|-------|-------|
| **ID** | UT-066 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-API-01, FR-API-02 |
| **Preconditions** | Chat session session-001 pinned to snap-001 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call API with `session_id=session-001`, `index_snapshot_id=snap-001` | Returns 200 OK |

**Test Data:** `api-pin-testdata.csv` rows 2, 8-13 (UT-074, UT-079..085)
**Postconditions:** N/A
**Pass/Fail Criteria:** 200 OK → PASS; otherwise FAIL

---

---

<a id="ut-067"></a>

#### UT-067: Missing session_id — 400 MISSING_SESSION_ID

| Field | Value |
|-------|-------|
| **ID** | UT-067 |
| **Priority** | High |
| **Type** | Negative / Unit |
| **Requirement** | FR-API-01, FR-API-02 |
| **Preconditions** | N/A |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call API with missing `session_id`, valid `index_snapshot_id` | Returns 400 MISSING_SESSION_ID |

**Test Data:** `api-pin-testdata.csv` row 3 (UT-075)
**Postconditions:** N/A
**Pass/Fail Criteria:** 400 with correct error code → PASS; otherwise FAIL

---

---

<a id="ut-068"></a>

#### UT-068: Missing index_snapshot_id — 400 MISSING_INDEX_SNAPSHOT_ID

| Field | Value |
|-------|-------|
| **ID** | UT-068 |
| **Priority** | High |
| **Type** | Negative / Unit |
| **Requirement** | FR-API-01, FR-API-02 |
| **Preconditions** | Valid session_id |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call API with `session_id`, missing `index_snapshot_id` | Returns 400 MISSING_INDEX_SNAPSHOT_ID |

**Test Data:** `api-pin-testdata.csv` row 4 (UT-076)
**Postconditions:** N/A
**Pass/Fail Criteria:** 400 with correct error code → PASS; otherwise FAIL

---

---

<a id="ut-069"></a>

#### UT-069: Snapshot Mismatch with Session Pin — 400 SNAPSHOT_MISMATCH

| Field | Value |
|-------|-------|
| **ID** | UT-069 |
| **Priority** | High |
| **Type** | Negative / Unit |
| **Requirement** | FR-API-02, AC-13 |
| **Preconditions** | Session session-001 pinned to snap-001 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call API with `session_id=session-001`, `index_snapshot_id=snap-002` | Returns 400 SNAPSHOT_MISMATCH |

**Test Data:** `api-pin-testdata.csv` row 5 (UT-077)
**Postconditions:** N/A
**Pass/Fail Criteria:** 400 SNAPSHOT_MISMATCH → PASS; otherwise FAIL

---

---

<a id="ut-070"></a>

#### UT-070: Snapshot Not READY — 400 SNAPSHOT_NOT_READY

| Field | Value |
|-------|-------|
| **ID** | UT-070 |
| **Priority** | High |
| **Type** | Negative / Unit |
| **Requirement** | FR-API-02, AC-13 |
| **Preconditions** | Session session-001; snap-003 status = PENDING |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call API with `index_snapshot_id=snap-003` | Returns 400 SNAPSHOT_NOT_READY |

**Test Data:** `api-pin-testdata.csv` row 6 (UT-078)
**Postconditions:** N/A
**Pass/Fail Criteria:** 400 SNAPSHOT_NOT_READY → PASS; otherwise FAIL

---

---

<a id="ut-071"></a>

#### UT-071: Non-Existent Snapshot — 404 SNAPSHOT_NOT_FOUND

| Field | Value |
|-------|-------|
| **ID** | UT-071 |
| **Priority** | Medium |
| **Type** | Negative / Unit |
| **Requirement** | FR-API-02 |
| **Preconditions** | Valid session |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call API with `index_snapshot_id=non-existent` | Returns 404 SNAPSHOT_NOT_FOUND |

**Test Data:** `api-pin-testdata.csv` row 9 (UT-081)
**Postconditions:** N/A
**Pass/Fail Criteria:** 404 SNAPSHOT_NOT_FOUND → PASS; otherwise FAIL

---

---

<a id="ut-072"></a>

#### UT-072: Session Pinned to Different Snapshot — 400 SNAPSHOT_MISMATCH

| Field | Value |
|-------|-------|
| **ID** | UT-072 |
| **Priority** | Medium |
| **Type** | Negative / Unit |
| **Requirement** | FR-API-02 |
| **Preconditions** | Session session-004 pinned to different snapshot |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call API with `session_id=session-004`, `index_snapshot_id=snap-001` | Returns 400 SNAPSHOT_MISMATCH |

**Test Data:** `api-pin-testdata.csv` row 10 (UT-082)
**Postconditions:** N/A
**Pass/Fail Criteria:** 400 SNAPSHOT_MISMATCH → PASS; otherwise FAIL

---

---

