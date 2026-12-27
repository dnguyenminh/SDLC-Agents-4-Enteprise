# Software Test Cases (STC)

## SDLC-Agents-4-Enterprise — SA4E-482: Chat Panel Mid-Turn Steer and Message Queue

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-482 |
| Title | Chat Panel: Bổ sung thông tin cho turn đang chạy và thêm yêu cầu mới vào hàng đợi (Mid-Turn Steer & Message Queue) |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-26 |
| Status | Draft — Pending BA Review |
| Related STP | `documents/SA4E-482/STP.md` (v1.0) |
| Related BRD | `documents/SA4E-482/BRD.md` (v1.0) |
| Related FSD | `documents/SA4E-482/FSD.md` (v1.1 TA Enriched) |
| Related UI Spec | `documents/SA4E-482/UI-SPEC.md` |
| Related TDD | `documents/SA4E-482/TDD.md` (v1.0) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-26 | QA Agent | Initial STC with 38 detailed test cases across 6 levels (PBT, UT, IT, E2E-API, E2E-UI, SIT) and 100% RTM |

---

## Test Case Summary

| Category | ID Range | Count | Levels |
|----------|----------|-------|--------|
| Functional — Happy Path | TC-001 to TC-005 | 5 | E2E-API (3), E2E-UI (2) |
| Functional — Alternative Flows | TC-101 to TC-102 | 2 | E2E-API (2) |
| Functional — Exception / Race Flows | TC-201 to TC-204 | 4 | IT (4) |
| Business Rule & Protocol Validation | TC-301 to TC-306 | 6 | UT (6) |
| Boundary & Negative Testing | TC-401 to TC-404 | 4 | UT (4) |
| UI/UX, Accessibility & Visual | TC-501 to TC-506 | 6 | E2E-UI (3), SIT (3) |
| Non-Functional (PBT, Security, Design Gate) | TC-601 to TC-605 | 5 | PBT (4), SIT (1) |
| Integration & Concurrency | TC-701 to TC-705 | 5 | IT (5) |
| Regression | TC-801 | 1 | E2E-UI (1) |
| **Total** | — | **38** | **34 Automated (89.5%) / 4 Manual (10.5%)** |

> **Target Test Files (for `dev-agent` in Phase 5 — NOT created in Phase 4):**
> - UT / PBT: `extension/src/chat-panel/__tests__/{turn-queue-manager,turn-steer-buffer,attachment-adapter,steer-queue-pbt}.test.ts`
> - IT / E2E-API: `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts`, `extension/src/pi-workflow/pi-workflow-adapter/__tests__/adapter-turn-abort.test.ts`
> - E2E-UI: `extension/src/chat-panel/__tests__/chat-steer-queue-ui.test.ts` (uses existing `chat-webview-harness.ts`)

---

## 1. Functional Test Cases — Happy Path

### TC-001: Normal Turn Completion Auto-Dequeues First Item

| Field | Value |
|-------|-------|
| **ID** | TC-001 |
| **Level** | E2E-API (Automated — Vitest) |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | `US-06`, `UC-06`, `BR-02` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` |
| **Preconditions** | Normal tab `tab-a` has active Turn A running (`tabRunning["tab-a"] = true`); queue status is `active` with `[#1 Q1, #2 Q2]`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Let Turn A resolve with `completionReason = "normal"` and no pending steers. | `onTurnSettled("tab-a", "normal")` invokes `tryDequeueNext("tab-a", "normal")`. |
| 2 | Observe outbound IPC messages and queue snapshot. | `Q1` transitions `queued → starting → running`, `chat:queueState` emits `items: [Q2]`, `activeItemId: Q1.id`, `status: "active"`. |
| 3 | Verify Turn B execution payload. | Turn B receives `Q1`'s exact `text`, `context`, and `attachments` without leaking Turn A or `Q2` data. |

**Test Data:** `tab-a`, `Q1="Write unit tests for queue store"` (with `mock.png`), `Q2="Run npm test"`
**Postconditions:** Turn B executes `Q1`; queue holds `[#1 Q2]`.

---

### TC-002: Mid-Turn Steer Buffered & Drained at Safe Boundary in FIFO Order

| Field | Value |
|-------|-------|
| **ID** | TC-002 |
| **Level** | E2E-API (Automated — Vitest) |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | `US-02`, `UC-02` (AF-1), `BR-01`, `BR-02` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` |
| **Preconditions** | Normal tab `tab-a` executes a multi-iteration `runStreamLoopTurn()` (iteration 1 running a tool call). |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Dispatch `chat:steerMessage` for `S1` (`steer-001`) during iteration 1 tool call. | Tool call is NOT aborted; `chat:steerStatus` emits `status: "pending"` for `steer-001`. |
| 2 | Dispatch `chat:steerMessage` for `S2` (`steer-002`) with `context: [file: index.ts]` before iteration 1 finishes. | `chat:steerStatus` emits `status: "pending"` for `steer-002`; Turn A remains a single active turn. |
| 3 | Let iteration 1 complete and reach the top of iteration 2 (`for (;;)` safe boundary). | `injectPendingSteers()` drains `[S1, S2]` in FIFO order, wraps them in `<mid_turn_steer>...</mid_turn_steer>`, and emits `chat:steerStatus` (`status: "injected"`) for both `steer-001` and `steer-002`. |

**Test Data:** `S1="Focus only on backend/src"`, `S2="Use strict TypeScript types"` + `context: [{ type: "file", label: "index.ts", path: "backend/src/index.ts" }]`
**Postconditions:** Turn A continues into iteration 2 with `[S1, S2]` injected; buffer for `tab-a` is empty.

---

### TC-003: Un-Drained Pending Steers Promoted to Queue Head on Turn Exit

| Field | Value |
|-------|-------|
| **ID** | TC-003 |
| **Level** | E2E-API (Automated — Vitest) |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | `US-02`, `US-03`, `US-06`, `UC-02` (AF-2), `BR-02`, `BR-03` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` |
| **Preconditions** | `tab-a` has active Turn A about to return final answer; pending steers `[S1, S2]` exist; queue already holds `[Q1, Q2]`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Finish Turn A normally without reaching another safe boundary. | `drainToQueueHead("tab-a", queueManager)` runs in settlement hook. |
| 2 | Inspect `chat:steerStatus` emissions. | Both `S1` and `S2` emit `status: "moved_to_queue"` with populated `movedQueueItemId`. |
| 3 | Inspect queue order in `chat:queueState`. | Queue order is strictly `[S1, S2, Q1, Q2]` (NOT reversed `[S2, S1, Q1, Q2]`), with `S1.source === "steer_fallback"` and `S2.source === "steer_fallback"`. |

**Test Data:** Pending `[S1="Note 1", S2="Note 2"]`, Existing queue `[Q1="Task 1", Q2="Task 2"]`
**Postconditions:** Zero messages dropped; `S1` is next to execute.

---

### TC-004: Composer Switches Between Idle Send and Active Queue/Steer Modes

| Field | Value |
|-------|-------|
| **ID** | TC-004 |
| **Level** | E2E-UI (Automated — Vitest + jsdom) |
| **Priority** | High |
| **Type** | Functional / UI |
| **Requirement** | `US-01`, `UC-01` (AF-1) |
| **Target File** | `extension/src/chat-panel/__tests__/chat-steer-queue-ui.test.ts` |
| **Preconditions** | Webview harness loaded with normal tab `tab-a` in idle state (`tabRunning["tab-a"] = false`). |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Type `"Hello"` and press `Enter` while idle. | `#send-btn` is visible; `#steer-btn`, `#queue-btn`, `#stop-btn` are hidden (`.hidden`); dispatches `chat:userMessage`. |
| 2 | Emit `chat:workingStatus { tabId: "tab-a", working: true, label: "Working..." }`. | `#chat-input` remains `contenteditable="true"`; `#send-btn` hides; `#steer-btn`, `#queue-btn`, `#stop-btn` become visible; placeholder hints Queue (`Enter`) / Steer (`Ctrl+Enter`). |
| 3 | Type `"Follow up task"` and press `Enter`. | Dispatches `chat:queueAdd` with `tabId: "tab-a"`. |
| 4 | Type `"Add strict types"` and press `Ctrl+Enter` (and test `Alt+Enter`). | Dispatches `chat:steerMessage` with `tabId: "tab-a"`, unique `steerId`, without resetting `turnStartTime` or overwriting `workingText`. |

**Test Data:** `tab-a`, idle prompt `"Hello"`, queue prompt `"Follow up task"`, steer note `"Add strict types"`
**Postconditions:** Composer tracks active vs idle states accurately.

---

### TC-005: Steer Bubble Updates Delivery Status Badge In-Place

| Field | Value |
|-------|-------|
| **ID** | TC-005 |
| **Level** | E2E-UI (Automated — Vitest + jsdom) |
| **Priority** | High |
| **Type** | Functional / UI |
| **Requirement** | `US-03`, `UC-03` (AF-1) |
| **Target File** | `extension/src/chat-panel/__tests__/chat-steer-queue-ui.test.ts` |
| **Preconditions** | `tab-a` running; steer bubble `steer-101` rendered in `.oc-steer-msg`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Dispatch `chat:steerStatus { tabId: "tab-a", steerId: "steer-101", status: "pending" }`. | Badge reads `"Pending injection"` and trailing `Cancel` button (`chat:cancelSteer`) is visible. |
| 2 | Dispatch `status: "injected"` for `steer-101`. | Same DOM node updates in-place (count of `.oc-steer-msg` remains 1); badge reads `"Injected into turn"`; `Cancel` button removed. |
| 3 | Repeat for `steer-102` with `status: "moved_to_queue"`. | Badge reads `"Moved to queue"`. |
| 4 | Repeat for `steer-103` with `status: "not_injected", reason: "Context limit"`. | Badge reads `"Not injected"` with tooltip `"Context limit"` and trailing `Queue` button (`chat:queueAdd`). |
| 5 | Repeat for `steer-104` with `status: "cancelled"`. | Pending steer bubble is removed from active turn UI without duplicate toast. |

**Test Data:** `steer-101`, `steer-102`, `steer-103`, `steer-104` on `tab-a`
**Postconditions:** All 5 protocol states map accurately to UI without duplicating bubbles.

---

## 2. Functional Test Cases — Alternative Flows

### TC-101: Stop / Cancel Pauses Queue Before Aborting Active Turn (No Auto-Dequeue)

| Field | Value |
|-------|-------|
| **ID** | TC-101 |
| **Level** | E2E-API (Automated — Vitest) |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | `US-06`, `UC-06` (AF-1), `BR-04`, `OI-04` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` |
| **Preconditions** | `tab-a` has active Turn A running and active queue `[#1 Q1, #2 Q2]`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Dispatch `chat:cancelStream { tabId: "tab-a" }` (default `scope: "current_only"`). | Host invokes `queueManager.pause("tab-a", "stopped")` **BEFORE** `turnAbortRegistry.cancelCurrentOnly("tab-a")`. |
| 2 | Allow Turn A's abort settlement handler to complete. | `tryDequeueNext("tab-a", "user_stop")` sees `paused` / `user_stop` and returns `undefined`. |
| 3 | Assert queue state and Turn B count. | `chat:queueState` emits `status: "paused"`, `pauseReason: "stopped"`, `items: [Q1, Q2]` intact; **zero** follow-up turns execute. |

**Test Data:** `tab-a`, active queue `[Q1="Task A", Q2="Task B"]`
**Postconditions:** Tab A is idle; queue is safely `paused` with both items preserved.

---

### TC-102: Resume Paused Queue When Idle vs When Running

| Field | Value |
|-------|-------|
| **ID** | TC-102 |
| **Level** | E2E-API (Automated — Vitest) |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | `US-07`, `UC-07` (EF-1), `BR-02`, `BR-04` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` |
| **Preconditions** | `tab-a` queue is `paused` with `[#1 Q1, #2 Q2]`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | With `tab-a` **idle**, dispatch `chat:queueResume { tabId: "tab-a" }`. | Queue status flips to `active`, `pauseReason` clears, `Q1` immediately dequeues and starts executing; `[#1 Q2]` remains queued. |
| 2 | Pause `tab-a` again while Turn B (`Q1`) is **running**, then dispatch `chat:queueResume { tabId: "tab-a" }`. | Queue status flips to `active`, `Q2` does **NOT** start concurrently (no overlapping turns); `Q2` waits until Turn B completes normally. |
| 3 | Dispatch `chat:queueResume` on an empty queue (`tab-b`). | Status resets to `active` with zero errors and zero dequeued turns. |

**Test Data:** `tab-a` (`[Q1, Q2]`), `tab-b` (`[]`)
**Postconditions:** Sequential execution invariant maintained.

---

## 3. Functional Test Cases — Exception / Race Flows

### TC-201: Fatal Turn Error Pauses Queue to Prevent Cascading Failures

| Field | Value |
|-------|-------|
| **ID** | TC-201 |
| **Level** | IT (Automated — Vitest, real stores) |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | `US-06`, `UC-06` (AF-2), `BR-05` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` |
| **Preconditions** | `tab-a` running Turn A with active queue `[#1 Q1]`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Reject Turn A with a fatal error (`completionReason = "fatal_error"`). | `tryDequeueNext("tab-a", "fatal_error")` pauses queue with `pauseReason: "error"` and returns `undefined`. |
| 2 | Inspect emitted `chat:queueState`. | `status: "paused"`, `pauseReason: "error"`, `items: [Q1]` preserved; `Q1` does not auto-run. |

**Test Data:** Simulated unhandled error `new Error("LLM upstream 500")`, queued `Q1="Next step"`
**Postconditions:** Queue paused safely awaiting user review.

---

### TC-202: Subagent Worker Tab Rejects All Steer & Queue IPC Commands

| Field | Value |
|-------|-------|
| **ID** | TC-202 |
| **Level** | IT (Automated — Vitest, real `MessageHandler`) |
| **Priority** | High |
| **Type** | Security / Exception Flow |
| **Requirement** | `US-01`, `UC-01` (EF-1), `UC-04` (EF-2), `UC-07` (EF-2), `BR-07` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` |
| **Preconditions** | `tab-sub-1` registered with `parentTabId: "tab-a"`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Send all 10 inbound commands (`chat:steerMessage`, `chat:cancelSteer`, `chat:queueAdd`, `chat:queueUpdate`, `chat:queueRemove`, `chat:queueReorder`, `chat:queueSendNext`, `chat:queuePause`, `chat:queueResume`, `chat:queueClear`) targeting `tab-sub-1`. | Every single command is rejected at handler guard with `errorCode: "TAB_READONLY"` before touching `TurnSteerBuffer` or `TurnQueueManager`. |
| 2 | Assert store contents for `tab-sub-1`. | Both steer buffer and queue remain empty (`0` items). |

**Test Data:** `tab-sub-1` (`parentTabId: "tab-a"`), payloads from `steer-testdata.csv` & `queue-testdata.csv`
**Postconditions:** Zero state mutated for read-only subagent tab.

---

### TC-203: Cancel Race With Safe-Boundary Drain (Single Winner Guarantee)

| Field | Value |
|-------|-------|
| **ID** | TC-203 |
| **Level** | IT (Automated — Vitest, real `TurnSteerBuffer`) |
| **Priority** | High |
| **Type** | Concurrency / Exception Flow |
| **Requirement** | `US-03`, `UC-03` (EF-1), `BR-01` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` |
| **Preconditions** | `tab-a` has pending steer `steer-race-1` in `TurnSteerBuffer`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | **Case A (Cancel wins):** Call `cancelPending("tab-a", "steer-race-1")` immediately before `drainAtSafeBoundary("tab-a")`. | Cancel returns `{ ok: true }` and emits `status: "cancelled"`. Subsequent `drainAtSafeBoundary()` returns `[]` (no double delivery). |
| 2 | **Case B (Drain wins):** Re-enqueue `steer-race-2`; call `drainAtSafeBoundary("tab-a")` immediately before `cancelPending("tab-a", "steer-race-2")`. | Drain splices `steer-race-2` and marks `injected`. Subsequent `cancelPending()` returns `{ ok: false, code: "STEER_CANCEL_TOO_LATE" }`; status stays `injected`. |

**Test Data:** `steer-race-1`, `steer-race-2` on `tab-a`
**Postconditions:** Exactly one operation wins in both orderings; zero duplicate or lost updates.

---

### TC-204: Steer Injection Failure Emits `not_injected` Without Aborting Turn

| Field | Value |
|-------|-------|
| **ID** | TC-204 |
| **Level** | IT (Automated — Vitest, real `TurnSteerBuffer` + stream loop) |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | `US-02`, `UC-02` (EF-3), `BR-01` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` |
| **Preconditions** | `tab-a` running Turn A; pending steer `steer-ovf-1` buffered. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Simulate context-window overflow / serialization error inside `injectPendingSteers()`. | `drained.onFailed("Context limit exceeded")` invokes `markInjectFailed()`. |
| 2 | Inspect `chat:steerStatus` and Turn A execution. | Emits `status: "not_injected"`, `errorCode: "STEER_INJECT_FAILED"`, `reason: "Context limit exceeded"`. Turn A continues to normal completion without aborting. |

**Test Data:** `steer-ovf-1="Large extra file"`, simulated error `"Context limit exceeded"`
**Postconditions:** Active turn completes; user sees `Not injected` with `Queue` action.

---

## 4. Business Rule & Protocol Validation

### TC-301: `TurnQueueManager.update()` Preserves Omitted Attachments & Context

| Field | Value |
|-------|-------|
| **ID** | TC-301 |
| **Level** | UT (Automated — Vitest) |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | `US-05`, `UC-05`, `BR-02` |
| **Target File** | `extension/src/chat-panel/__tests__/turn-queue-manager.test.ts` |
| **Preconditions** | `Q1` enqueued on `tab-a` with `attachments: [mock.png]` and `context: [file: app.ts]`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `update("tab-a", Q1.id, { text: "Updated text" })` (omitting `attachments` and `context`). | `Q1.text` updates to `"Updated text"`; existing `attachments` (`[mock.png]`) and `context` (`[app.ts]`) are **preserved**. |
| 2 | Call `update("tab-a", Q1.id, { text: "Cleared", attachments: [], context: [] })`. | Explicit empty arrays replace existing values (`attachments: []`, `context: []`). |

**Test Data:** `mock.png` (`image/png`), `app.ts` (`ContextItem`)
**Postconditions:** Inline text edit never silently drops attachments.

---

### TC-302: `TurnQueueManager.reorder()` & `sendNext()` FIFO Rules & Bounds

| Field | Value |
|-------|-------|
| **ID** | TC-302 |
| **Level** | UT (Automated — Vitest) |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | `US-05`, `UC-05` (EF-3), `BR-02` |
| **Target File** | `extension/src/chat-panel/__tests__/turn-queue-manager.test.ts` |
| **Preconditions** | `tab-a` queue holds `[Q1, Q2, Q3]`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `reorder("tab-a", Q3.id, 1)` (Move Up). | Order becomes `[Q1, Q3, Q2]`. |
| 2 | Call `sendNext("tab-a", Q2.id)`. | Order becomes `[Q2, Q1, Q3]`. |
| 3 | Call `reorder("tab-a", Q1.id, -1)` and `reorder("tab-a", Q1.id, 5)`. | Both return `errorCode: "INVALID_REORDER_INDEX"` and leave `[Q2, Q1, Q3]` unchanged. |

**Test Data:** `[Q1, Q2, Q3]`, invalid indices `-1`, `5`
**Postconditions:** Queue order strictly valid and re-indexed `#1..#N`.

---

### TC-303: `TurnQueueManager.clear()` and `disposeTab()` Cleanup

| Field | Value |
|-------|-------|
| **ID** | TC-303 |
| **Level** | UT (Automated — Vitest) |
| **Priority** | Medium |
| **Type** | Business Rule |
| **Requirement** | `US-07`, `UC-07` (AF-1, AF-2), `BR-06` |
| **Target File** | `extension/src/chat-panel/__tests__/turn-queue-manager.test.ts` |
| **Preconditions** | `tab-a` has `[Q1, Q2]` (paused); `tab-b` has `[Q3]` (active). |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `clear("tab-a")`. | `tab-a` becomes `items: []`, `pauseReason: undefined`; `tab-b` still holds `[Q3]` untouched. |
| 2 | Call `disposeTab("tab-a")`. | `tab-a` map entry removed cleanly; `tab-b` unaffected. |

**Test Data:** `tab-a` `[Q1, Q2]`, `tab-b` `[Q3]`
**Postconditions:** Zero memory leak or cross-tab side effect.

---

### TC-304: `TurnSteerBuffer` Rejects `NO_ACTIVE_TURN` & `INVALID_PAYLOAD`

| Field | Value |
|-------|-------|
| **ID** | TC-304 |
| **Level** | UT (Automated — Vitest) |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | `US-02`, `UC-02` (EF-1), `UC-01` (EF-2) |
| **Target File** | `extension/src/chat-panel/__tests__/turn-steer-buffer.test.ts` |
| **Preconditions** | `tab-a` is idle (`isTurnActive = false`). |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Submit `chat:steerMessage` while `tab-a` is idle. | Emits `chat:steerStatus` with `status: "not_injected"`, `errorCode: "NO_ACTIVE_TURN"`. |
| 2 | Submit `chat:steerMessage` with `text: "   "` and `attachments: []` while active. | Rejected with `errorCode: "INVALID_PAYLOAD"`; buffer remains empty. |

**Test Data:** Empty whitespace `"   "`, `attachments: []`
**Postconditions:** Invalid steers never enter buffer.

---

### TC-305: `TurnSteerBuffer.cancelPending()` Lifecycle

| Field | Value |
|-------|-------|
| **ID** | TC-305 |
| **Level** | UT (Automated — Vitest) |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | `US-03`, `UC-03` |
| **Target File** | `extension/src/chat-panel/__tests__/turn-steer-buffer.test.ts` |
| **Preconditions** | `tab-a` has pending steers `[S1, S2]`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `cancelPending("tab-a", S1.steerId)`. | Returns `{ ok: true }`; emits `status: "cancelled"`; only `[S2]` remains. |
| 2 | Call `cancelPending("tab-a", "unknown-id")`. | Returns `{ ok: false, code: "STEER_CANCEL_TOO_LATE" }`; `[S2]` untouched. |

**Test Data:** `S1`, `S2`, `"unknown-id"`
**Postconditions:** Pending cancellation is atomic and safe.

---

### TC-306: Canonical Protocol Naming Verification (`OI-01`)

| Field | Value |
|-------|-------|
| **ID** | TC-306 |
| **Level** | UT (Automated — Vitest) |
| **Priority** | Medium |
| **Type** | Contract / Protocol |
| **Requirement** | `OI-01` (TDD §2), `FSD §3.9` |
| **Target File** | `extension/src/chat-panel/__tests__/turn-steer-buffer.test.ts` |
| **Preconditions** | `steer-queue-protocol.ts` and `chat-turn-steer.js` implemented. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify emitted/handled protocol strings for cancel steer, fallback promotion, and injection failure. | Uses **`chat:cancelSteer`**, **`moved_to_queue`**, and **`not_injected`** exclusively; zero occurrences of deprecated drift names (`chat:steerCancel`, `fallback_queued`, `failed`). |

**Test Data:** Canonical union types from `steer-queue-protocol.ts`
**Postconditions:** Single canonical protocol contract across Host and Webview.

---

## 5. Boundary & Negative Testing

### TC-401: Queue Capacity Boundary (`MAX_QUEUE_PER_TAB = 20`)

| Field | Value |
|-------|-------|
| **ID** | TC-401 |
| **Level** | UT (Automated — Vitest) |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | `US-04`, `UC-04` (EF-1) |
| **Target File** | `extension/src/chat-panel/__tests__/turn-queue-manager.test.ts` |
| **Preconditions** | `tab-a` queue empty. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Enqueue items `1..20`. | All 20 items accepted (`ok: true`, `items.length === 20`). |
| 2 | Enqueue 21st item (`"Overflow item"`). | Rejected with `errorCode: "QUEUE_FULL"`; queue stays at `20` items; draft preserved in composer. |

**Test Data:** 21 distinct prompts `"Q-01"` .. `"Q-21"`
**Postconditions:** Queue capped cleanly at 20 items.

---

### TC-402: Steer Buffer Capacity Boundary (`MAX_STEER_PER_TURN = 10`)

| Field | Value |
|-------|-------|
| **ID** | TC-402 |
| **Level** | UT (Automated — Vitest) |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | `US-02`, `UC-02` (EF-2) |
| **Target File** | `extension/src/chat-panel/__tests__/turn-steer-buffer.test.ts` |
| **Preconditions** | `tab-a` active turn running; steer buffer empty. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Buffer steers `S1..S10`. | All 10 accepted (`status: "pending"`). |
| 2 | Submit 11th steer (`"Overflow steer"`). | Rejected with `errorCode: "STEER_BUFFER_FULL"`; buffer stays at `10` items; draft preserved. |

**Test Data:** 11 distinct steer notes `"S-01"` .. `"S-11"`
**Postconditions:** Steer buffer capped cleanly at 10 items.

---

### TC-403: Empty / Whitespace Payload Validation With & Without Attachments

| Field | Value |
|-------|-------|
| **ID** | TC-403 |
| **Level** | UT (Automated — Vitest) |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | `US-01`, `US-04`, `UC-01` (EF-2), `UC-05` (EF-2) |
| **Target File** | `extension/src/chat-panel/__tests__/turn-queue-manager.test.ts` |
| **Preconditions** | `tab-a` ready. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Enqueue `text: ""` and `text: "   \n\t "` with `attachments: []`. | Both rejected with `INVALID_PAYLOAD`. |
| 2 | Enqueue `text: ""` with `attachments: [mock.png]`. | Accepted (`hasContent()` returns `true`). |

**Test Data:** `""`, `"   \n\t "`, `mock.png` (`data:image/png;base64,...`)
**Postconditions:** Only genuinely empty submissions rejected.

---

### TC-404: `attachment-adapter.ts` Image & Non-Image Conversion

| Field | Value |
|-------|-------|
| **ID** | TC-404 |
| **Level** | UT (Automated — Vitest) |
| **Priority** | High |
| **Type** | Boundary / Negative |
| **Requirement** | `US-02`, `OI-03`, `OI-05` (TDD §6.4) |
| **Target File** | `extension/src/chat-panel/__tests__/attachment-adapter.test.ts` |
| **Preconditions** | None (pure unit functions). |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `extractTurnImages()` with valid `data:image/png;base64,iVBOR...` and invalid `data:text/plain;base64,...` / non-base64 URI. | Only valid `image/*` base64 returns `{ mimeType: "image/png", data: "iVBOR..." }`; others skipped cleanly. |
| 2 | Call `extractFileContextRefs()` with `file:///src/app.ts` and a `data:application/pdf;base64,...` attachment. | File URI yields `{ type: "file", label: "app.ts", path: "file:///src/app.ts" }`; data URI yields fallback `{ type: "file", label: "spec.pdf", content: "[Attached file: spec.pdf (application/pdf, 1024 bytes)]" }`. |
| 3 | Call `resolveDelegationOnly("tab-a", images)`. | Returns `false` safely without throwing or triggering network probe. |

**Test Data:** `mock.png`, `notes.txt`, `file:///src/app.ts`, `spec.pdf` (1024 bytes)
**Postconditions:** Both image and non-image attachments handled deterministically.

---

## 6. UI/UX, Accessibility & Visual Testing

### TC-501: `#queue-panel` Rendering, Inline Edit, Reorder, Pause Banner & Actions

| Field | Value |
|-------|-------|
| **ID** | TC-501 |
| **Level** | E2E-UI (Automated — Vitest + jsdom) |
| **Priority** | High |
| **Type** | UI/UX |
| **Requirement** | `US-04`, `US-05`, `US-07`, `UC-04`, `UC-05`, `UC-07` |
| **Target File** | `extension/src/chat-panel/__tests__/chat-steer-queue-ui.test.ts` |
| **Preconditions** | Webview harness loaded; `tab-a` active. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Emit `chat:queueState` with `items: []`. | `#queue-panel` has class `.hidden`. |
| 2 | Emit `items: [Q1, Q2, Q3]` with `status: "active"`. | Panel visible; header shows `Queue (3)` and `Waiting` pill; `#1` hides/disables `↑` and `Send Next`. |
| 3 | Click `Edit` on `Q2`, type `"Q2 edited"`, press `Enter` (Save). | Dispatches `chat:queueUpdate { tabId: "tab-a", itemId: Q2.id, text: "Q2 edited" }` (omitting `attachments`/`context`). |
| 4 | Emit `status: "paused", pauseReason: "stopped"`. | Pill shows `Paused`; `.queue-paused-banner` displays `"Queue paused — turn was stopped. Pending items will not auto-run."`; `Resume` button appears. |
| 5 | Click `Clear` twice (inline confirm when `items.length > 1`). | Dispatches `chat:queueClear { tabId: "tab-a" }`. |

**Test Data:** `[Q1, Q2, Q3]` on `tab-a`
**Postconditions:** All queue panel interactions match `UI-SPEC.md` §3.3.

---

### TC-502: Subagent Worker Tab Read-Only Lock in Webview

| Field | Value |
|-------|-------|
| **ID** | TC-502 |
| **Level** | E2E-UI (Automated — Vitest + jsdom) |
| **Priority** | High |
| **Type** | UI/UX / Security |
| **Requirement** | `US-01`, `UC-01` (EF-1), `BR-07` |
| **Target File** | `extension/src/chat-panel/__tests__/chat-steer-queue-ui.test.ts` |
| **Preconditions** | Active tab switched to subagent worker tab `tab-sub-1` (`parentTabId: "tab-a"`). |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Switch active tab to `tab-sub-1` while running. | `#chat-input` has `contenteditable="false"`, `aria-disabled="true"`, placeholder `"Subagent tab — read-only (use Stop to cancel)"`. |
| 2 | Inspect toolbar buttons & `#queue-panel`. | `#send-btn`, `#steer-btn`, `#queue-btn` disabled/hidden; `#queue-panel` hidden; `#stop-btn` remains enabled. |

**Test Data:** `tab-sub-1` (`parentTabId: "tab-a"`)
**Postconditions:** Read-only lock enforced per SA4E-411.

---

### TC-503: Tab Switching Isolation & Scoped `chat:workingStatus`

| Field | Value |
|-------|-------|
| **ID** | TC-503 |
| **Level** | E2E-UI (Automated — Vitest + jsdom) |
| **Priority** | High |
| **Type** | UI/UX / Isolation |
| **Requirement** | `US-04` (AF-2), `US-07`, `BR-06`, `OI-02` |
| **Target File** | `extension/src/chat-panel/__tests__/chat-steer-queue-ui.test.ts` |
| **Preconditions** | `tab-a` running with `[Q1, Q2]`; `tab-b` idle with `[]`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Switch active tab from `tab-a` to `tab-b`. | `#queue-panel` hides immediately; composer flips to idle (`#send-btn`). |
| 2 | Emit `chat:workingStatus { tabId: "tab-a", working: false, label: "" }` while viewing `tab-b` (which then starts running). | Only `S.tabRunning["tab-a"]` becomes `false`; `tab-b`'s composer mode does NOT flicker. |
| 3 | Switch back to `tab-a`. | `#queue-panel` reappears showing `[#1 Q1, #2 Q2]` intact. |

**Test Data:** `tab-a` (`[Q1, Q2]`), `tab-b` (`[]`)
**Postconditions:** Strict per-tab UI isolation verified.

---

### TC-504: Visual & Responsive Verification in VS Code Themes

| Field | Value |
|-------|-------|
| **ID** | TC-504 |
| **Level** | SIT (Manual — VS Code Extension Host `F5`) |
| **Priority** | Medium |
| **Type** | UI/UX / Visual |
| **Requirement** | `UI-SPEC §7`, `US-01`, `US-04` |
| **Preconditions** | Extension compiled (`npm run compile`), running in Extension Development Host (`F5`). |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Inspect `#queue-panel`, `#steer-btn`, `#queue-btn`, `#stop-btn`, `.oc-steer-msg` at default width (`>400px`) in **Dark+** and **Light+** themes. | Crisp contrast using `--vscode-*` tokens; zero raw hex clashes; badges legible (`≥ 12px`). |
| 2 | Resize Chat Panel sidebar to `360px` (`≤400px`) and `300px` (`≤320px`). | At `≤400px`: shortcut hints hide inside buttons, summaries truncate with ellipsis. At `≤320px`: `.queue-actions` wraps cleanly right-aligned with zero horizontal overflow. |

**Test Data:** Screenshot evidence saved to `documents/SA4E-482/evidence/`
**Postconditions:** Visual polish verified across widths and themes.

---

### TC-505: Live Extension Host End-to-End UX Flow (Steer → Queue → Stop → Resume)

| Field | Value |
|-------|-------|
| **ID** | TC-505 |
| **Level** | SIT (Manual — VS Code Extension Host `F5`) |
| **Priority** | High |
| **Type** | Exploratory / UX |
| **Requirement** | `US-02`, `US-06`, `US-07` |
| **Preconditions** | Extension Host running (`F5`) connected to live LLM profile. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Start a multi-step coding prompt that triggers ≥ 2 tool calls. | Turn A runs; `#steer-btn`, `#queue-btn`, `#stop-btn` appear. |
| 2 | Type a clarification and press `Ctrl+Enter` (`Steer`). | Steer bubble shows `Pending injection`, then transitions in-place to `Injected into turn` after the tool call. |
| 3 | Queue 2 follow-up prompts using `Enter` (`Queue`). | `#queue-panel` shows `Queue (2)` / `Waiting`. |
| 4 | Click **Stop**. | Turn A stops; `#queue-panel` shows `Paused` banner; neither queued item auto-runs. |
| 5 | Click **Resume**. | Item `#1` starts immediately; `#2` stays queued until `#1` completes. |

**Test Data:** Live prompt + 1 steer note + 2 queued follow-ups
**Postconditions:** End-to-end UX confirmed in real VS Code host.

---

### TC-506: Keyboard Navigation, Focus Order & Screen-Reader Accessibility

| Field | Value |
|-------|-------|
| **ID** | TC-506 |
| **Level** | SIT (Manual — VS Code Extension Host `F5`) |
| **Priority** | Medium |
| **Type** | Accessibility |
| **Requirement** | `UI-SPEC §3.1`, `UI-SPEC §3.3` |
| **Preconditions** | Chat Panel open with running turn and ≥ 2 queued items. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Press `Tab` through composer controls. | Focus follows `#chat-input → #ctx-btn → #attach-btn → #stop-btn → ... → #steer-btn → #queue-btn` with visible `2px` `--vscode-focusBorder` ring. |
| 2 | Open inline Edit on `#2`, press `Shift+Enter`, then press `Escape`. | `Shift+Enter` inserts newline; `Escape` cancels edit without IPC call and returns focus to `#2`'s `Edit` button. |
| 3 | Confirm all icon buttons expose meaningful `aria-label` / `title` attributes. | Zero unlabeled buttons or clickable `<div>`/`<span>` elements. |

**Test Data:** Queue with `[Q1, Q2]`
**Postconditions:** Keyboard-only workflow passes cleanly.

---

## 7. Non-Functional Testing (PBT, Security & Design Gate)

### TC-601: PBT — Arbitrary Queue Operation Sequences Preserve FIFO & Bounds

| Field | Value |
|-------|-------|
| **ID** | TC-601 |
| **Level** | PBT (Automated — `fast-check`) |
| **Priority** | High |
| **Type** | Property-Based |
| **Requirement** | `US-04`, `US-05`, `BR-02` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-pbt.test.ts` |
| **Preconditions** | `fast-check` runs `≥ 200` generated sequences. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Generate random sequences of `enqueue`, `reorder`, `sendNext`, `remove`, `pause`, `resume`, `tryDequeueNext`. | After every step: `items.length <= 20`, all item IDs in `items` are unique, and `activeItemId` never appears inside `items`. |

**Test Data:** `fc.array(fc.oneof(...))` (seed logged on failure)
**Postconditions:** Queue invariants hold universally across random inputs.

---

### TC-602: PBT — Multi-Tab Operations Preserve Strict Tab Isolation

| Field | Value |
|-------|-------|
| **ID** | TC-602 |
| **Level** | PBT (Automated — `fast-check`) |
| **Priority** | High |
| **Type** | Property-Based |
| **Requirement** | `US-07`, `BR-06` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-pbt.test.ts` |
| **Preconditions** | Two independent tabs `tab-a` and `tab-b`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute arbitrary mutating operations (including `pause`, `clear`, `disposeTab`) targeting `tab-a` only. | `tab-b`'s queue snapshot (`status`, `pauseReason`, `items`, `activeItemId`) and steer buffer remain byte-for-byte identical to before. |

**Test Data:** Generated operation streams on `tab-a` with random initial state on `tab-b`
**Postconditions:** `BR-06` holds across all interleavings.

---

### TC-603: PBT — Steer Fallback Promotion Preserves Exact FIFO Order & Zero Loss

| Field | Value |
|-------|-------|
| **ID** | TC-603 |
| **Level** | PBT (Automated — `fast-check`) |
| **Priority** | High |
| **Type** | Property-Based |
| **Requirement** | `US-02`, `US-06`, `BR-03` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-pbt.test.ts` |
| **Preconditions** | Generated pending steers `S` (`0..10` items) and existing queue `Q` (`0..20` items). |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `drainToQueueHead("tab-a", queue)` on turn exit. | Final queue text order is strictly `[...S.map(x => x.text), ...Q.map(x => x.text)]`; zero steers lost; steer buffer is empty afterward. |

**Test Data:** Random `S` (len `0..10`) and `Q` (len `0..20`)
**Postconditions:** `BR-03` zero-drop invariant verified.

---

### TC-604: PBT — XSS-Safe Rendering of Steer & Queue Text / Filenames

| Field | Value |
|-------|-------|
| **ID** | TC-604 |
| **Level** | PBT (Automated — `fast-check` + `jsdom`) |
| **Priority** | High |
| **Type** | Security / Property-Based |
| **Requirement** | `TDD §8` (XSS-safe DOM) |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-pbt.test.ts` |
| **Preconditions** | Webview harness mounted. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Render arbitrary HTML/XSS strings (`<img src=x onerror=alert(1)>`, `<script>window.__xss=1</script>`) as steer `text`, queue `text`, attachment `name`, and `errorMessage`. | Rendered DOM contains **zero** `<script>` tags, **zero** inline `onerror`/`onclick` attributes, and displays the literal text safely via `textContent`. |

**Test Data:** `fc.oneof(fc.constant('<img src=x onerror=alert(1)>'), fc.constant('<script>alert(1)</script>'), fc.string())`
**Postconditions:** Zero XSS execution vectors in `chat-turn-steer.js` or `chat-queue.js`.

---

### TC-605: Design Quality Gate (`design_gate_run`) on SA4E-482 UI Assets

| Field | Value |
|-------|-------|
| **ID** | TC-605 |
| **Level** | SIT (Gated Tool Check — Manual Trigger / Agent) |
| **Priority** | High |
| **Type** | Non-Functional — Design Quality |
| **Requirement** | `UI-SPEC §6`, `AGENTS.md Key Rule 8` |
| **Preconditions** | `chat-queue.css`, `chat-turn-steer.js`, `chat-queue.js`, and `index.html` implemented. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `design_gate_run` targeting `extension/webview-assets/chat/chat-queue.css` and `extension/webview-assets/chat/index.html`. | Gate status = **PASS**, score **`≥ 0.80`**, **zero** `HIGH` (`A1`, `A2`) and **zero** `MEDIUM` (`A3`, `B1`, `B2`, `B3`, `tiny-text`) findings. |
| 2 | Record gate evidence (`tool`, `runId`, `score`, `pass/fail`) in `TEST-REPORT.md`. | Evidence attached for SM Phase 6 gate approval. |

**Test Data:** `chat-queue.css`, `index.html`
**Postconditions:** Design quality gate satisfied.

---

## 8. Integration & Concurrency Testing

### TC-701: Attachment Forwarding Fix on `chat:userMessage` (`handleCore` → `routeUserMessage`)

| Field | Value |
|-------|-------|
| **ID** | TC-701 |
| **Level** | IT (Automated — Vitest, real `MessageHandler`) |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | `US-02`, `UC-02`, `OI-03`, `OI-05` (TDD §6.4) |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` |
| **Preconditions** | Real `MessageHandler` wired to spy `routeUserMessage` / `invokeChat`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Dispatch `chat:userMessage` with `text: "Review this"`, `attachments: [mock.png, spec.pdf]`, `tabId: "tab-a"`. | `handleCore()` forwards `msg.attachments` (not dropped). |
| 2 | Assert `invokeChat()` arguments. | Receives converted `images: [{ mimeType: "image/png", data: "..." }]`, non-image `spec.pdf` serialized in `enrichedText` context ref, and `tabId: "tab-a"`. |

**Test Data:** `mock.png` (`data:image/png;base64,iVBOR...`), `spec.pdf` (`file:///docs/spec.pdf`)
**Postconditions:** Zero dropped attachments on `chat:userMessage`.

---

### TC-702: `chat:workingStatus` Includes Explicit `tabId` on Every Emission (`OI-02`)

| Field | Value |
|-------|-------|
| **ID** | TC-702 |
| **Level** | IT (Automated — Vitest, real `MessageHandler`) |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | `US-01`, `US-07`, `BR-06`, `OI-02` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` |
| **Preconditions** | Outbound `sendToWebview` spy records all messages. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger normal message start, completion, error, cancel, and resume pipeline paths across `user-message.ts`, `message-routing.ts`, and `handlers-tab-io.ts`. | **Every** emitted `{ type: "chat:workingStatus" }` message has a defined, matching `tabId` string (never `undefined`). |

**Test Data:** `tab-a`, `tab-b`
**Postconditions:** Eliminates cross-tab composer flicker (`OI-02`).

---

### TC-703: `TurnAbortRegistry.cancelCurrentOnly()` vs `cancelAll()` & `tab:close` Cleanup

| Field | Value |
|-------|-------|
| **ID** | TC-703 |
| **Level** | IT (Automated — Vitest, real `TurnAbortRegistry` + stores) |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | `US-06`, `US-07`, `UC-07` (AF-2), `BR-04`, `BR-06`, `OI-04` |
| **Target File** | `extension/src/pi-workflow/pi-workflow-adapter/__tests__/adapter-turn-abort.test.ts` |
| **Preconditions** | `tab-a` has 2 scopes (`scopeA1` active, `scopeA2` queued) + steer/queue items; `tab-b` has 1 active scope (`scopeB1`). |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `cancelCurrentOnly("tab-a")`. | Only `scopeA1.signal.aborted === true`; `scopeA2` and `scopeB1` remain **NOT** aborted. |
| 2 | Dispatch `tab:close` for `tab-a`. | Calls `cancelAll("tab-a")` (aborts `scopeA2`), calls `steerBuffer.disposeTab("tab-a")` and `queueManager.disposeTab("tab-a")`; `scopeB1` remains active and untouched. |

**Test Data:** `scopeA1`, `scopeA2` on `tab-a`; `scopeB1` on `tab-b`
**Postconditions:** Active-only cancel and full tab disposal behave cleanly.

---

### TC-704: Queue Mutation Race Guard (`QUEUE_ITEM_ALREADY_STARTED`)

| Field | Value |
|-------|-------|
| **ID** | TC-704 |
| **Level** | IT (Automated — Vitest, real `TurnQueueManager`) |
| **Priority** | High |
| **Type** | Integration / Concurrency |
| **Requirement** | `US-05`, `UC-05` (EF-1), `BR-08` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` |
| **Preconditions** | `tab-a` has `[Q1, Q2]`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Dequeue `Q1` via `tryDequeueNext("tab-a", "normal")` so `activeItemId === Q1.id`. | `Q1` starts running; `Q2` stays `#1`. |
| 2 | Attempt `update`, `remove`, `reorder`, and `sendNext` targeting `Q1.id`. | All 4 return `errorCode: "QUEUE_ITEM_ALREADY_STARTED"`, re-emit refreshed `chat:queueState`, and leave `Q1` running and `Q2` safe. |

**Test Data:** `[Q1, Q2]` on `tab-a`
**Postconditions:** Zero crash or queue corruption under race condition.

---

### TC-705: Double-Click `Send Next` Is Idempotent

| Field | Value |
|-------|-------|
| **ID** | TC-705 |
| **Level** | IT (Automated — Vitest, real `MessageHandler` + `TurnQueueManager`) |
| **Priority** | High |
| **Type** | Integration / Concurrency |
| **Requirement** | `US-05`, `UC-05` (AF-2), `BR-02` |
| **Target File** | `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` |
| **Preconditions** | `tab-a` holds `[Q1, Q2, Q3]`. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Send two back-to-back `chat:queueSendNext { tabId: "tab-a", itemId: Q3.id }` IPC messages. | First call moves `Q3` to index `0` (`[Q3, Q1, Q2]`); second call sees `Q3` already at index `0` and returns idempotent `ok: true` with `[Q3, Q1, Q2]` intact (no duplicate item, no error). |
| 2 | Verify `chat:queueState` emits valid unique IDs. | `items.map(i => i.id)` equals `[Q3.id, Q1.id, Q2.id]`. |

**Test Data:** `[Q1, Q2, Q3]` on `tab-a`
**Postconditions:** Double-click `Send Next` produces exact expected state.

---

## 9. Regression Testing

### TC-801: Idle `chat:userMessage` & KSA-240 Rules Steering (`chat-steering.js`) Untouched

| Field | Value |
|-------|-------|
| **ID** | TC-801 |
| **Level** | E2E-UI (Automated — Vitest + jsdom) |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | `BRD §1.2`, `BRD §1.3`, `US-01` |
| **Target File** | `extension/src/chat-panel/__tests__/chat-steer-queue-ui.test.ts` |
| **Preconditions** | Webview harness mounted with idle `tab-a` and existing KSA-240 steering rules fixture. |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify `extension/webview-assets/chat/chat-steering.js` renders "Included Rules" panel / hook badges normally. | No conflicts or missing globals from adding `chat-turn-steer.js` / `chat-queue.js`. |
| 2 | Send a normal prompt while idle via `Enter`. | Dispatches standard `chat:userMessage` unchanged; `#queue-panel` stays hidden. |

**Test Data:** Standard idle prompt `"Explain repository layout"`
**Postconditions:** Zero regression to existing chat or KSA-240 rules steering.

---

## 10. Requirements Traceability Matrix (RTM)

| Requirement | Source | Covered Test Cases | Status |
|-------------|--------|--------------------|--------|
| **US-01** Active input & Steer vs Queue controls | BRD §2.3 | `TC-004`, `TC-202`, `TC-403`, `TC-502`, `TC-504`, `TC-702`, `TC-801` | Covered |
| **US-02** Mid-turn steer with context & attachments | BRD §2.3 | `TC-002`, `TC-003`, `TC-204`, `TC-304`, `TC-402`, `TC-404`, `TC-505`, `TC-603`, `TC-701` | Covered |
| **US-03** Steer delivery status & cancel pending | BRD §2.3 | `TC-003`, `TC-005`, `TC-203`, `TC-305` | Covered |
| **US-04** Visible FIFO message queue | BRD §2.3 | `TC-401`, `TC-403`, `TC-501`, `TC-503`, `TC-504`, `TC-601` | Covered |
| **US-05** Queue CRUD (Edit, Delete, Reorder, Send Next) | BRD §2.3 | `TC-301`, `TC-302`, `TC-501`, `TC-601`, `TC-704`, `TC-705` | Covered |
| **US-06** Auto-dequeue on normal exit & Pause on Stop/Error | BRD §2.3 | `TC-001`, `TC-003`, `TC-101`, `TC-201`, `TC-505`, `TC-603`, `TC-703` | Covered |
| **US-07** Pause/Resume/Clear & multi-tab isolation | BRD §2.3 | `TC-102`, `TC-303`, `TC-501`, `TC-503`, `TC-505`, `TC-602`, `TC-702`, `TC-703` | Covered |
| **UC-01** | FSD §3.1 | `TC-004`, `TC-202`, `TC-304`, `TC-403`, `TC-502` | Covered |
| **UC-02** | FSD §3.2 | `TC-002`, `TC-003`, `TC-204`, `TC-304`, `TC-402`, `TC-404`, `TC-701` | Covered |
| **UC-03** | FSD §3.3 | `TC-005`, `TC-203`, `TC-305` | Covered |
| **UC-04** | FSD §3.4 | `TC-202`, `TC-401`, `TC-501`, `TC-503` | Covered |
| **UC-05** | FSD §3.5 | `TC-301`, `TC-302`, `TC-403`, `TC-501`, `TC-704`, `TC-705` | Covered |
| **UC-06** | FSD §3.6 | `TC-001`, `TC-003`, `TC-101`, `TC-201`, `TC-703` | Covered |
| **UC-07** | FSD §3.7 | `TC-102`, `TC-202`, `TC-303`, `TC-501`, `TC-503`, `TC-703` | Covered |
| **BR-01** Safe-Boundary Injection | FSD §3.8 | `TC-002`, `TC-203`, `TC-204`, `TC-306` | Covered |
| **BR-02** FIFO Ordering Guarantee | FSD §3.8 | `TC-001`, `TC-002`, `TC-003`, `TC-102`, `TC-301`, `TC-302`, `TC-601`, `TC-705` | Covered |
| **BR-03** No Silent Message Drop | FSD §3.8 | `TC-003`, `TC-603` | Covered |
| **BR-04** Pause on Stop/Cancel | FSD §3.8 | `TC-101`, `TC-102`, `TC-703` | Covered |
| **BR-05** Pause on Fatal Error | FSD §3.8 | `TC-201` | Covered |
| **BR-06** Strict Tab Isolation | FSD §3.8 | `TC-303`, `TC-503`, `TC-602`, `TC-702`, `TC-703` | Covered |
| **BR-07** Subagent Read-Only Enforcement | FSD §3.8 | `TC-202`, `TC-502` | Covered |
| **BR-08** Atomic Dequeue Mutation Guard | FSD §3.8 | `TC-704` | Covered |
| **OI-01** Canonical protocol tokens | TDD §2 | `TC-306` | Covered |
| **OI-02** `chat:workingStatus` includes `tabId` | TDD §2 | `TC-503`, `TC-702` | Covered |
| **OI-03** Non-image file attachment adapter | TDD §2 | `TC-404`, `TC-701` | Covered |
| **OI-04** `TurnAbortRegistry` split audit | TDD §2 | `TC-101`, `TC-703` | Covered |
| **OI-05** `resolveDelegationOnly` safe default | TDD §2 | `TC-404`, `TC-701` | Covered |
| **Error Codes (9/9):** `QUEUE_ITEM_ALREADY_STARTED`, `NO_ACTIVE_TURN`, `STEER_CANCEL_TOO_LATE`, `TAB_READONLY`, `QUEUE_FULL`, `STEER_BUFFER_FULL`, `INVALID_PAYLOAD`, `INVALID_REORDER_INDEX`, `STEER_INJECT_FAILED` | FSD §9 / TDD §7 | `TC-704`, `TC-304`, `TC-203`/`TC-305`, `TC-202`, `TC-401`, `TC-402`, `TC-304`/`TC-403`, `TC-302`, `TC-204` | Covered |

**Coverage Summary:**

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| User Stories (`US-01..US-07`) | 7 | 7 | 100% |
| Use Cases (`UC-01..UC-07`) | 7 | 7 | 100% |
| Business Rules (`BR-01..BR-08`) | 8 | 8 | 100% |
| Open Issues (`OI-01..OI-05`) | 5 | 5 | 100% |
| Error Codes | 9 | 9 | 100% |
| **Overall** | **36** | **36** | **100%** |

---

## 11. Appendix

### Test Data CSV Index

- `documents/SA4E-482/testdata/pre-seeded-data.csv` — Baseline tabs (`tab-a`, `tab-b`, `tab-sub-1`) and reusable attachment/context fixtures
- `documents/SA4E-482/testdata/steer-testdata.csv` — Concrete inputs & expected results for steer submission, status transitions, cancel race, overflow, capacity boundary, attachment adapter, and XSS payloads
- `documents/SA4E-482/testdata/queue-testdata.csv` — Concrete inputs & expected results for queue CRUD, reorder, double-click `Send Next`, atomic dequeue race, pause/stop/resume/clear, multi-tab isolation, workingStatus `tabId`, regression, and SIT checks

### Environment Execution Commands (Phase 5/6)

```powershell
# Inside extension/
npm run compile
npm test
```
