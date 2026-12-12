# Software Test Cases (STC) — Detailed — SA4E-425

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-425 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 3 — SSE Durable Event Log & Replay |
| **Số test case** | 4 |
| **Nguồn section STC epic** | §4.12 Phase 3: SSE Durable Event Log & Replay (SA4E-425) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-062 | SSE Event Append Before Publish | High |
| 2 | UT-063 | SSE Replay from Last-Event-ID — No Duplicates, No Gaps — AC-16 | High |
| 3 | UT-064 | SSE Gap Detection — SseGapError | High |
| 4 | UT-065 | SSE Retention and Reconnect Stress | Medium |

<a id="ut-062"></a>

#### UT-062: SSE Event Append Before Publish

| Field | Value |
|-------|-------|
| **ID** | UT-062 |
| **Priority** | High |
| **Type** | Functional / Unit |
| **Requirement** | FR-SSE-01 |
| **Preconditions** | SSEStream instance |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `append(event)` | Returns monotonic event_id |
| 2 | Verify event persisted in `agent_event` table before SSE broadcast | DB row exists before client receives |
| 3 | Verify event_id auto-increments | Sequential integers |

**Test Data:** `sse-testdata.csv` rows 2-6 (UT-057..061)
**Postconditions:** Events persisted
**Pass/Fail Criteria:** Append-before-publish, monotonic IDs → PASS; otherwise FAIL

---

---

<a id="ut-063"></a>

#### UT-063: SSE Replay from Last-Event-ID — No Duplicates, No Gaps — AC-16

| Field | Value |
|-------|-------|
| **ID** | UT-063 |
| **Priority** | High |
| **Type** | Functional / Integration |
| **Requirement** | FR-SSE-02, AC-16 |
| **Preconditions** | Session with events 1..7 persisted |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Client connects, receives events 1..3 | Events received |
| 2 | Network disconnect after event 3 | Connection lost |
| 3 | Client reconnects with `Last-Event-ID: 3` | Replay returns events 4..7 |
| 4 | Verify combined sequence: 1,2,3,4,5,6,7 | 0 duplicates, 0 gaps |
| 5 | Verify ordering by event_id | Sequential |

**Test Data:** `sse-testdata.csv` rows 7-8, 13-17 (UT-062, UT-063, UT-068..072)
**Postconditions:** Replay verified
**Pass/Fail Criteria:** No duplicates, no gaps, ordered → PASS; any violation → FAIL

---

---

<a id="ut-064"></a>

#### UT-064: SSE Gap Detection — SseGapError

| Field | Value |
|-------|-------|
| **ID** | UT-064 |
| **Priority** | High |
| **Type** | Negative / Unit |
| **Requirement** | FR-SSE-03, AC-16 |
| **Preconditions** | Events 1..5 exist |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Client requests replay from event 6 (non-existent) | Throws SseGapError |
| 2 | Client requests replay from event 0 | Returns all events 1..5 |

**Test Data:** `sse-testdata.csv` rows 9, 18 (UT-064, UT-073)
**Postconditions:** Gap detected
**Pass/Fail Criteria:** SseGapError for gap, event 0 returns all → PASS; otherwise FAIL

---

---

<a id="ut-065"></a>

#### UT-065: SSE Retention and Reconnect Stress

| Field | Value |
|-------|-------|
| **ID** | UT-065 |
| **Priority** | Medium |
| **Type** | Integration / Performance |
| **Requirement** | FR-SSE-04 |
| **Preconditions** | Configurable retention; long-running session |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run extended session with multiple disconnect/reconnect cycles | All replays correct |
| 2 | Verify retention policy respects config | Old events purged per config |
| 3 | Verify no memory leaks | Stable memory |

**Test Data:** N/A
**Postconditions:** Stress tested
**Pass/Fail Criteria:** Extended cycles pass, retention works → PASS; otherwise FAIL

---

---

