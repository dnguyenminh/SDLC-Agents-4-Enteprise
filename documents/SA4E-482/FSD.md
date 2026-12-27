# Functional Specification Document (FSD)

## SDLC-Agents-4-Enterprise — SA4E-482: Chat Panel Mid-Turn Steer and Message Queue

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-482 |
| Title | Chat Panel: Bổ sung thông tin cho turn đang chạy và thêm yêu cầu mới vào hàng đợi (Mid-Turn Steer & Message Queue) |
| Author | BA Agent |
| Version | 1.1 (TA Enriched) |
| Date | 2026-12-26 |
| Status | Enriched — Ready for SA (TDD) |
| Related BRD | `documents/SA4E-482/BRD.md` |
| Related UI Spec | `documents/SA4E-482/UI-SPEC.md` *(aligned by TA — see §3.9 & §3.10)* |
| Source Code Base | `extension/src/chat-panel/`, `extension/webview-assets/chat/`, `extension/src/pi-workflow/pi-workflow-adapter/` |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-26 | BA Agent | Initial FSD draft derived from BRD v1.0 and verified AS-IS codebase (`message-protocol.ts`, `message-handler.ts`) |
| 1.1 | 2026-12-26 | TA Agent | Technical enrichment: aligned naming/contracts with `UI-SPEC.md` (`#queue-btn`, `#steer-btn`, `#stop-btn`, `#queue-panel`, 4 steer badges, `chat:cancelSteer`), exact TS contracts vs `message-protocol.ts`, pseudocode (`TurnSteerBuffer`, `TurnQueueManager`, `TurnAbortRegistry.cancelCurrentOnly`/`cancelAll`, attachment forwarding fix), concurrency/edge cases, and SA open issues |

---

## 1. Introduction

### 1.1 Purpose

This Functional Specification Document (FSD) defines **how** the VS Code Chat Panel implements **Mid-Turn Steer** (injecting supplemental guidance, context chips, and attachments into an active turn at a safe boundary) and a **Managed Per-Tab FIFO Message Queue** (adding, editing, deleting, reordering, prioritizing, pausing, resuming, and clearing queued requests).

It serves as the primary functional contract for:
- **UI Agent** (`documents/SA4E-482/UI-SPEC.md` and wireframes)
- **TA Agent** (technical feasibility enrichment and codebase alignment)
- **SA Agent** (`TDD.md` — physical data structures, concurrency primitives, and module decomposition)
- **QA Agent** (`STP.md` / `STC.md` — unit and E2E test planning)

### 1.2 Scope

**In Scope:**
- Functional behavior of active-turn composer controls (**Steer** vs **Queue**), keyboard shortcuts, and delivery status badges.
- Per-tab `TurnSteerBuffer` lifecycle (`pending`, `injected`, `moved_to_queue`, `cancelled`, `not_injected`) and safe-boundary draining in `session-turn-stream-loop.ts`.
- Per-tab `TurnQueueStore` lifecycle (`queued`, `editing`, `starting`, `running`, `completed`, `cancelled`, `paused`) with atomic dequeue and mutation guards.
- Typed IPC message protocol extensions compatible with `extension/src/chat-panel/message-protocol.ts`.
- Attachment forwarding fix on `message-handler.ts` (`handleCore` → `handleUserMessage`).
- Safe **Stop / Cancel** semantics (`TurnAbortRegistry` aborting only the active turn scope and pausing the queue).
- Multi-tab isolation (`tabId` scoping) and subagent read-only tab rejection (`TAB_READONLY`).

**Out of Scope:**
- Modifying **steering rules** (`chat-steering.js`, `AGENTS.md`, `GEMINI.md`, `scopedSteering`) from KSA-240 / SA4E-355.
- Allowing input, steer, or queue operations on read-only subagent worker tabs (`tab.parentTabId` set; governed by SA4E-411).
- Interrupting an in-progress tool/shell command mid-execution to inject a steer message.
- Cross-tab global queue merging.
- Persisting pending steer/queue items across full VS Code process restarts (v1.0 uses extension-host in-memory state per `tabId`).
- Python FastAPI orchestration changes unrelated to Chat Panel turn steering/queuing.

### 1.3 Definitions & Acronyms

| Term | Definition |
|------|------------|
| **Active Turn** | The single chat/agent turn currently executing in a tab (`tabRunning[tabId] === true`). |
| **Mid-Turn Steer** | Supplemental instruction/context/attachment injected into the active turn at a safe boundary without aborting the turn or spawning a new user turn. |
| **Safe Boundary** | A deterministic pause point inside `runStreamLoopTurn()` (immediately after a tool call finishes or between loop iterations) where appending supplemental context will not corrupt tool-call pairing or abort running I/O. |
| **FIFO Queue** | Per-tab First-In, First-Out list of pending requests waiting to run sequentially after the active turn completes normally. |
| **Send Next** | Queue action promoting an item from position `#2..#N` directly to position `#1` (head of the queue). |
| **Atomic Dequeue** | Single synchronous state transition (`queued` → `starting`) executed inside `TurnQueueStore` on the extension host so concurrent edits/deletes cannot race against turn startup. |
| **Steering Rules (KSA-240)** | Project instruction files rendered by `chat-steering.js`. **Unrelated** to mid-turn chat steering (`chat-turn-steer.js`). |
| **IPC** | Inter-Process Communication via VS Code `postMessage` between Webview and Extension Host. |

### 1.4 References

| Document / File | Location |
|-----------------|----------|
| BRD v1.0 | `documents/SA4E-482/BRD.md` |
| UI Specification *(pending/separate)* | `documents/SA4E-482/UI-SPEC.md` |
| Message Protocol | `extension/src/chat-panel/message-protocol.ts` |
| Message Handler | `extension/src/chat-panel/message-handler.ts` |
| User Message Handler | `extension/src/chat-panel/message-handler/user-message.ts` |
| Webview Input | `extension/webview-assets/chat/chat-input.js` |
| Webview Send | `extension/webview-assets/chat/chat-send.js` |
| Webview Inbox | `extension/webview-assets/chat/chat-inbox.js` |
| Rules Steering (KSA-240, untouched) | `extension/webview-assets/chat/chat-steering.js` |
| Turn Runner | `extension/src/pi-workflow/pi-workflow-adapter/adapter-turn-runner.ts` |
| Turn Abort Registry | `extension/src/pi-workflow/pi-workflow-adapter/adapter-turn-abort.ts` |
| Stream Loop | `extension/src/pi-workflow/pi-workflow-adapter/session-turn-stream-loop.ts` |

---

## 2. System Overview

### 2.1 System Context Diagram

![System Context](diagrams/system-context.png)
*[Edit in draw.io](diagrams/system-context.drawio)*

The Chat Panel operates across three layers inside the VS Code Extension boundary:
1. **Webview Layer** (`extension/webview-assets/chat/`): Renders the active composer, distinct **Steer** and **Queue** controls, inline steer status badges (`chat-turn-steer.js`), and the collapsible Queue Panel (`chat-queue.js`). All inbound host updates arrive through `chat-inbox.js` scoped by `tabId`.
2. **Extension Host Layer** (`extension/src/chat-panel/`): Acts as the **single source of truth** via `MessageHandler`, `TurnSteerBuffer`, `TurnQueueStore`, and `TurnAbortRegistry`. Validates payloads, enforces `TAB_READONLY` and capacity caps, forwards attachments, and broadcasts `chat:steerStatus` / `chat:queueState`.
3. **Adapter / Engine Layer** (`extension/src/pi-workflow/pi-workflow-adapter/`): Executes the active turn in `adapter-turn-runner.ts` and `session-turn-stream-loop.ts`. Drains pending steers at safe boundaries, handles turn settlement (auto-dequeue on normal completion vs pause on Stop/Error), promotes un-injected steers to queue (`moved_to_queue`), and cleans up per-turn attachments.

### 2.2 System Architecture & Naming Disambiguation

| Layer | Existing Module (Keep / Touch) | New / Focused Module (Target) | Responsibility |
|-------|-------------------------------|-------------------------------|----------------|
| Webview | `chat-input.js`, `chat-send.js`, `chat-inbox.js` | `chat-turn-steer.js`, `chat-queue.js` | Steer bubble/badge rendering and FIFO Queue Panel interactions |
| Webview | `chat-steering.js` (**DO NOT MODIFY**) | — | KSA-240 rules steering ("Included Rules") — explicitly isolated |
| Extension Host | `message-protocol.ts`, `message-handler.ts`, `user-message.ts` | `turn-steer-buffer.ts`, `turn-queue-store.ts` | Typed IPC messages, validation, per-tab state stores, attachment forwarding |
| Engine | `adapter-turn-runner.ts`, `adapter-turn-abort.ts`, `session-turn-stream-loop.ts` | — | Active-only abort, pause-on-stop/error, safe-boundary steer drain hook |

---

## 3. Functional Requirements

### 3.1 UC-01: Active Input & Explicit Steer vs Queue Controls

**Source:** BRD `US-01` (MUST HAVE)

#### 3.1.1 Description

On normal user tabs (`!tab.parentTabId`), the composer remains editable while a turn is running and clearly presents separate **Steer (current turn)** and **Queue (next turn)** actions. When idle, pressing `Enter` or clicking Send dispatches the existing `chat:userMessage` unchanged. Read-only subagent tabs remain locked per SA4E-411.

#### 3.1.2 Use Case

- **Use Case ID:** UC-01
- **Actor:** Developer
- **Preconditions:** Chat Panel webview is open and loaded (`ready` handshake complete).
- **Postconditions:** On normal tabs during an active turn, user can compose text/context/attachments and explicitly choose Steer or Queue; on subagent tabs, input stays disabled.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Developer | | Starts a normal prompt on Tab A. |
| 2 | | Webview | Sets `tabRunning[tabId] = true`, keeps `#chat-input` enabled, and switches send area to display **Queue** (primary) and **Steer** (secondary/split action) with shortcut tooltips. |
| 3 | Developer | | Types supplemental text, optionally adds `#` context chips or attaches files. |
| 4 | Developer | | Clicks **Queue** / presses `Enter` (queue mode) **OR** clicks **Steer** / presses `Ctrl+Enter` (steer mode). |
| 5 | | Webview | Dispatches `chat:queueAdd` (UC-04) or `chat:steerMessage` (UC-02) for `activeTabId`. |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Tab A is idle (`tabRunning[tabId] === false`) | Composer shows default Send button. `Enter` / click Send emits standard `chat:userMessage` (backward-compatible). |
| AF-2 | User switches keyboard shortcut preference (if configured in settings) | Tooltip and placeholder dynamically reflect the active shortcut mapping. |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Tab is a subagent worker tab (`tab.parentTabId` set) | Webview keeps `#chat-input`, Steer, and Queue disabled; only **Stop** is clickable. If an inbound steer/queue IPC message arrives for that `tabId`, host rejects with `TAB_READONLY` (BR-07). |
| EF-2 | Payload is empty (trimmed text empty and `attachments.length === 0`) | Webview disables submission / ignores empty submit with inline hint; host also rejects empty payloads. |
| EF-3 | User triggers Steer right after active turn finished | Host returns `NO_ACTIVE_TURN` (or routes seamlessly via fallback per BR-03) and surfaces a clear non-fatal notice — no message loss. |

#### 3.1.3 Business Rules Applied

`BR-06`, `BR-07`

#### 3.1.4 UI Specification Reference

See `documents/SA4E-482/UI-SPEC.md` (Section: Composer Running State — `#chat-input`, Queue/Send button, Steer split/action button, shortcut hint placeholder).

---

### 3.2 UC-02: Submit Mid-Turn Steer with Context & Attachments

**Source:** BRD `US-02` (MUST HAVE)

#### 3.2.1 Description

Allows the developer to inject supplemental instructions (including `ContextItem[]` and `AttachmentItem[]`) into the currently running turn at the next safe boundary without aborting the turn or spawning a redundant turn. Fixes the existing attachment forwarding gap in `message-handler.ts` (`handleCore`).

#### 3.2.2 Use Case

- **Use Case ID:** UC-02
- **Actor:** Developer
- **Preconditions:** Normal tab has an active turn (`tabRunning[tabId] === true`).
- **Postconditions:** Steer item is buffered in `TurnSteerBuffer[tabId]`, emitted as `pending`, drained at the next safe boundary in FIFO order, and injected into the active turn context (or promoted to queue if turn ends first).

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Developer | | Types supplemental guidance (with optional context chips/attachments) and invokes **Steer**. |
| 2 | | Webview | Generates `steerId` (UUID), renders steer bubble inside the active turn with badge `pending`, and posts `chat:steerMessage`. |
| 3 | | MessageHandler | Validates `!isSubagentTab(tabId)`, active turn exists, non-empty payload, buffer `< MAX_STEER_PER_TURN (10)`, and preserves `context` + `attachments`. |
| 4 | | TurnSteerBuffer | Appends steer record to `tabId`'s FIFO buffer (`state = "pending"`). Emits `chat:steerStatus` (`status: "pending"`). |
| 5 | | StreamLoop | Reaches next safe boundary (after current tool call or loop iteration). Drains all `pending` steers for `tabId` in FIFO order. |
| 6 | | StreamLoop | Appends drained steer content + context + attachments into the active turn prompt context and emits `chat:steerStatus` (`status: "injected"`) per `steerId`. |
| 7 | | Webview | Updates each steer bubble badge in-place to `"Injected into turn"`. |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Multiple steers (`S1`, `S2`) submitted before next safe boundary | Both remain buffered in order `[S1, S2]` and are injected together in FIFO order at the next boundary (BR-02). |
| AF-2 | Active turn completes normally before steer is drained | Settlement hook pops remaining `pending` steers, promotes them to the head of `TurnQueueStore[tabId]` with `source: "steer_fallback"`, and emits `chat:steerStatus` (`status: "moved_to_queue"`) + `chat:queueState` (BR-03). |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | No active turn exists on `tabId` | Host emits `chat:steerStatus` (`status: "not_injected"`, `errorCode: "NO_ACTIVE_TURN"`) and optionally offers one-click Queue/Send. |
| EF-2 | Buffer exceeds `MAX_STEER_PER_TURN` (10) | Host rejects with `STEER_BUFFER_FULL` and keeps user draft in `#chat-input` untouched. |
| EF-3 | Context-window overflow or serialization error during injection | Host emits `chat:steerStatus` (`status: "not_injected"`, `errorCode: "STEER_INJECT_FAILED"`, `reason`), retaining the bubble with a **Move to Queue** action. |
| EF-4 | Subagent worker tab | Host rejects immediately with `TAB_READONLY`. |

#### 3.2.3 Business Rules Applied

`BR-01`, `BR-02`, `BR-03`, `BR-06`, `BR-07`

#### 3.2.4 Data Specifications

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| `steerId` | `string` (UUID) | Y | Non-empty unique ID | Client-generated correlation ID |
| `tabId` | `string` | Y | Valid non-subagent tab | Owning chat tab |
| `text` | `string` | Y* | Non-empty if `attachments` empty | Supplemental instruction text |
| `context` | `ContextItem[]` | N | Valid protocol enum types | Context chips preserved for injection |
| `attachments` | `AttachmentItem[]` | N | Non-empty `name`/`uri` | Image/file attachments forwarded cleanly |

---

### 3.3 UC-03: Steer Delivery Status Visibility & Cancel Pending Steer

**Source:** BRD `US-03` (MUST HAVE)

#### 3.3.1 Description

Displays each steered message attached to the active turn bubble with live delivery status badges driven by `chat:steerStatus`, and allows cancelling a steer while it is still `pending`.

#### 3.3.2 Use Case

- **Use Case ID:** UC-03
- **Actor:** Developer
- **Preconditions:** At least one steer message has been submitted for the active turn.
- **Postconditions:** Badge accurately reflects current state (`pending`, `injected`, `moved_to_queue`, `cancelled`, `not_injected`); cancelling a `pending` steer removes it from the buffer before drain.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | | Webview | Renders steer bubble visually indented/tagged inside the active turn with status badge `Pending injection` and a **Cancel** action button. |
| 2 | | Extension Host | Emits `chat:steerStatus` when state transitions (`injected`, `moved_to_queue`, `not_injected`, or `cancelled`). |
| 3 | | Webview | Matches `(tabId, steerId)` in `chat-inbox.js` and updates the badge in-place without duplicating bubbles. |
| 4 | Developer | | Clicks **Cancel** on a `pending` steer bubble. |
| 5 | | Webview | Posts `chat:cancelSteer { tabId, steerId }`. |
| 6 | | TurnSteerBuffer | Atomically removes the item if still `pending`, marks `cancelled`, and emits `chat:steerStatus(status: "cancelled")`. |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Steer failed (`not_injected`) | Bubble displays error tooltip and a **Move to Queue** action that dispatches `chat:queueAdd` with `source: "steer_fallback"`. |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | User clicks **Cancel** right as `StreamLoop` drains the steer | Host rejects cancellation with `STEER_CANCEL_TOO_LATE` and emits current `chat:steerStatus(status: "injected")`. Webview updates badge to `"Injected into turn"` and shows non-fatal toast. |

#### 3.3.3 Business Rules Applied

`BR-01`, `BR-03`, `BR-06`

---

### 3.4 UC-04: Add Requests to Visible FIFO Message Queue

**Source:** BRD `US-04` (MUST HAVE)

#### 3.4.1 Description

Enables queueing one or more follow-up requests into a per-tab visible FIFO Queue Panel while a turn is active (or while the queue is paused).

#### 3.4.2 Use Case

- **Use Case ID:** UC-04
- **Actor:** Developer
- **Preconditions:** Normal tab open (`!isSubagentTab(tabId)`).
- **Postconditions:** Request appended to `TurnQueueStore[tabId]` at tail position `#N`; Queue Panel updates with count, status pill, and summarized content.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Developer | | Enters prompt text (with optional context/attachments) and invokes **Queue**. |
| 2 | | Webview | Posts `chat:queueAdd { tabId, text, context, attachments }`. |
| 3 | | MessageHandler | Validates `!isSubagentTab(tabId)`, non-empty payload, and `queue.length < MAX_QUEUE_PER_TAB (20)`. |
| 4 | | TurnQueueStore | Generates `queueItemId` (UUID), appends item (`status: "queued"`, `source: "user"`), and broadcasts `chat:queueState`. |
| 5 | | Webview | Clears composer draft **after acceptance**, opens/updates collapsible Queue Panel showing `Queue (N)`, status pill (`Active`/`Waiting` or `Paused`), and row `#N`. |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Queue currently `paused` and user adds a new item | Item is appended in FIFO order with queue remaining `paused` until user clicks **Resume** (BR-04). |
| AF-2 | User switches from Tab A (2 items) to Tab B (0 items) | Tab B's Queue Panel hides; Tab A's queue remains untouched (BR-06). |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Queue already at capacity (`20` items) | Host rejects with `QUEUE_FULL`, keeps draft intact in `#chat-input`, and surfaces error notice. |
| EF-2 | Subagent worker tab | Host rejects with `TAB_READONLY`. |

#### 3.4.3 Business Rules Applied

`BR-02`, `BR-06`, `BR-07`

---

### 3.5 UC-05: Manage Queued Requests (Edit, Delete, Reorder, Send Next)

**Source:** BRD `US-05` (MUST HAVE)

#### 3.5.1 Description

Allows developers to edit, delete, reorder (move up/down or drag/index move), or promote (**Send Next**) any queued item before atomic dequeue starts executing it.

#### 3.5.2 Use Case

- **Use Case ID:** UC-05
- **Actor:** Developer
- **Preconditions:** Tab has ≥ 1 item in `TurnQueueStore[tabId]` with item state `queued` or `paused`.
- **Postconditions:** Mutation is applied atomically on the extension host and refreshed `chat:queueState` is broadcast.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Developer | | Clicks **Edit**, **Delete**, **Move Up/Down**, or **Send Next** on queue item `itemId`. |
| 2 | | Webview | For **Edit**, transitions local row to `editing` mode; on Save posts `chat:queueUpdate`. For **Delete** posts `chat:queueRemove`. For **Move Up/Down** posts `chat:queueReorder`. For **Send Next** posts `chat:queueSendNext`. |
| 3 | | TurnQueueStore | Verifies `itemId` is still present and NOT in `starting` / `running` state. Applies mutation atomically. |
| 4 | | Extension Host | Emits updated `chat:queueState` with re-indexed `#1..#N`. |
| 5 | | Webview | Re-renders Queue Panel rows in updated order. |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | User cancels inline **Edit** | Row exits `editing` back to `queued` (or `paused`) with no IPC call and no mutation. |
| AF-2 | User clicks **Send Next** on item `#1` | No-op; host still returns valid `chat:queueState` (idempotent). |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Item transitioned to `starting` or `running` just before mutation arrived | Host rejects with `QUEUE_ITEM_ALREADY_STARTED` (BR-08) and emits refreshed `chat:queueState`. Webview shows non-fatal notice `"Item has already started executing"`. |
| EF-2 | `chat:queueUpdate` submits empty text with zero attachments | Host rejects with `INVALID_PAYLOAD`; editor stays open for correction. |
| EF-3 | `chat:queueReorder` target index out of bounds | Host clamps or rejects with `INVALID_REORDER_INDEX` without corrupting queue order. |

#### 3.5.3 Business Rules Applied

`BR-02`, `BR-06`, `BR-08`

---

### 3.6 UC-06: Auto-Dequeue on Normal Completion & Safe Pause on Stop/Error

**Source:** BRD `US-06` (MUST HAVE)

#### 3.6.1 Description

Governs how `adapter-turn-runner.ts` transitions between turns when items exist in `TurnQueueStore[tabId]`:
- Normal completion + `queueStatus === "active"` → atomic dequeue `#1` and start next turn.
- User **Stop / Cancel** → abort **only** the active turn scope and set `queueStatus = "paused"` (preserving all pending items).
- Fatal turn error → set `queueStatus = "paused"` (avoid cascading failures).

#### 3.6.2 Use Case

- **Use Case ID:** UC-06
- **Actor:** System / Developer
- **Preconditions:** Turn A is executing on `tabId` with ≥ 1 item in `TurnQueueStore[tabId]`.
- **Postconditions:** Either item `#1` starts cleanly as Turn B (normal exit) or queue transitions to `paused` with all items preserved (Stop / fatal error).

**Main Flow (Normal Completion):**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | | TurnRunner | Turn A finishes normally (`stopReason !== "cancelled"` and no fatal error). |
| 2 | | TurnRunner | Settlement hook promotes any leftover `pending` steers to queue head (`moved_to_queue`, BR-03) and clears Turn A's images/attachments. |
| 3 | | TurnQueueStore | Checks `queueStatus === "active" && items.length > 0`. Atomically dequeues `#1` (`queued` → `starting`). |
| 4 | | Extension Host | Emits updated `chat:queueState` (item removed from pending list), appends Turn B user bubble, transitions item to `running`, and invokes Turn B. |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Developer clicks **Stop / Cancel** during Turn A | Host calls `pauseQueue(tabId)` first (if items exist or queue active), then `TurnAbortRegistry.cancelActive(tabId)` (active scope only). Pending items stay intact (`paused`). Host emits `chat:queueState(status: "paused", pauseReason: "stopped")` (BR-04). |
| AF-2 | Turn A exits with fatal error | Host pauses queue (`pauseReason: "error"`), emits `chat:queueState(status: "paused")`, and leaves pending items for user review (BR-05). |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Turn A had `0` queued items on normal completion | `TurnQueueStore` stays empty; tab returns to idle (`tabRunning[tabId] = false`). |
| EF-2 | Race where user clicks **Resume** while Turn A is still winding down | `queueStatus` flips to `active`, and Turn B starts only after Turn A settles (never overlaps two active turns in the same tab). |

#### 3.6.3 Business Rules Applied

`BR-02`, `BR-03`, `BR-04`, `BR-05`, `BR-06`, `BR-08`

---

### 3.7 UC-07: Pause, Resume, Clear Queue & Tab Lifecycle Cleanup

**Source:** BRD `US-07` (SHOULD HAVE)

#### 3.7.1 Description

Lets developers manually pause an active queue, resume a paused queue, clear all pending items, and guarantees clean resource disposal when clearing chat history or closing a tab.

#### 3.7.2 Use Case

- **Use Case ID:** UC-07
- **Actor:** Developer
- **Preconditions:** Normal tab exists with a queue in `active` or `paused` state.
- **Postconditions:** Queue transitions cleanly between `active`/`paused`/`empty` without affecting any other open tab.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Developer | | Clicks **Pause** (`chat:queuePause`), **Resume** (`chat:queueResume`), or **Clear** (`chat:queueClear`). |
| 2 | | TurnQueueStore | Updates `queueStatus` (`paused` / `active`) or removes all pending items (`cancelled` / cleared). |
| 3 | | TurnRunner | On **Resume**, if tab is currently **idle** and queue is non-empty, immediately triggers atomic dequeue and starts `#1`. If a turn is running, keeps `queueStatus = "active"` to auto-dequeue when it finishes. |
| 4 | | Extension Host | Broadcasts updated `chat:queueState`. |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | User clicks **Clear Chat History** on Tab A | Host clears `TurnSteerBuffer[tabId]` and `TurnQueueStore[tabId]` for Tab A only. |
| AF-2 | User closes Tab A (`tab:close`) | Host aborts Tab A's active turn, disposes Tab A's steer buffer & queue store, and leaves Tab B completely unaffected (BR-06). |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | User clicks **Resume** on an empty queue | Host resets `queueStatus = "active"` (no-op dequeue) and emits `chat:queueState`. |
| EF-2 | Subagent tab invokes pause/resume/clear | Host rejects with `TAB_READONLY`. |

#### 3.7.3 Business Rules Applied

`BR-04`, `BR-06`, `BR-07`

---

### 3.8 Consolidated Business Rules & Validation Matrix

| Rule ID | Rule Name | Exact Functional Enforcement | Validation / Guard |
|---------|-----------|------------------------------|--------------------|
| BR-01 | Safe-Boundary Injection | Drain `TurnSteerBuffer[tabId]` **only** between completed tool calls or stream-loop iterations in `session-turn-stream-loop.ts`. Never kill active tool I/O. | Hook runs post-tool / pre-next-iteration only |
| BR-02 | FIFO Ordering Guarantee | Steers drain in insertion order; queue dequeues from index `#1` unless explicitly reordered via `chat:queueReorder` / `chat:queueSendNext`. | Array order preserved per `tabId` |
| BR-03 | No Silent Message Drop | Un-drained `pending` steers at turn settlement are promoted to queue head with `source: "steer_fallback"` and `status: "moved_to_queue"`. | Settlement hook runs in `finally` / exit path |
| BR-04 | Pause on Stop/Cancel | `chat:cancelStream` pauses `TurnQueueStore[tabId]` and aborts **only** the active turn scope. Zero queued items may auto-execute. | `pauseQueue(tabId)` invoked before abort completes |
| BR-05 | Pause on Fatal Error | Unhandled/fatal turn errors transition queue status to `paused` with `pauseReason: "error"`. | Checked before auto-dequeue trigger |
| BR-06 | Strict Tab Isolation | Every steer buffer, queue list, pause state, and abort scope is keyed by `tabId`. | Cross-tab mutations forbidden; `tab:close` disposes per `tabId` |
| BR-07 | Subagent Read-Only Enforcement | Tabs with `parentTabId` reject all user send/steer/queue mutations in both Webview and Extension Host. | Return `TAB_READONLY` |
| BR-08 | Atomic Dequeue Mutation Guard | Once an item moves from `queued` → `starting` → `running`, edit/delete/reorder/sendNext requests for that `itemId` fail gracefully. | Return `QUEUE_ITEM_ALREADY_STARTED` + re-sync |

---

### 3.9 Message Protocol Draft (Compatible with `extension/src/chat-panel/message-protocol.ts`)

> **Design Note:** Types below extend the existing `ChatWebviewToExtMessage` and `ChatExtToWebviewMessage` discriminated unions in `extension/src/chat-panel/message-protocol.ts` without breaking any existing message variant.

```ts
// === New Shared Types (SA4E-482) ===

export type SteerDeliveryStatus =
  | "pending"
  | "injected"
  | "moved_to_queue"
  | "cancelled"
  | "not_injected";

export type QueueItemStatus =
  | "queued"
  | "editing"
  | "starting"
  | "running"
  | "completed"
  | "cancelled"
  | "paused";

export type QueueRunState = "active" | "paused";
export type QueuePauseReason = "user" | "stopped" | "error";

export type SteerQueueErrorCode =
  | "QUEUE_ITEM_ALREADY_STARTED"
  | "NO_ACTIVE_TURN"
  | "STEER_CANCEL_TOO_LATE"
  | "TAB_READONLY"
  | "QUEUE_FULL"
  | "STEER_BUFFER_FULL"
  | "INVALID_PAYLOAD"
  | "INVALID_REORDER_INDEX"
  | "STEER_INJECT_FAILED";

export interface QueueItemSummary {
  id: string;
  tabId: string;
  text: string;
  context?: ContextItem[];
  attachments?: AttachmentItem[];
  status: QueueItemStatus;
  source: "user" | "steer_fallback";
  enqueuedAt: string; // ISO-8601
}

// === Inbound: Webview → Extension Host (add to ChatWebviewToExtMessage) ===

export type ChatSteerQueueInboundMessage =
  | { type: "chat:steerMessage"; steerId: string; tabId: string; text: string; context?: ContextItem[]; attachments?: AttachmentItem[] }
  | { type: "chat:cancelSteer"; steerId: string; tabId: string }
  | { type: "chat:queueAdd"; tabId: string; text: string; context?: ContextItem[]; attachments?: AttachmentItem[] }
  | { type: "chat:queueUpdate"; tabId: string; itemId: string; text: string; context?: ContextItem[]; attachments?: AttachmentItem[] }
  | { type: "chat:queueRemove"; tabId: string; itemId: string }
  | { type: "chat:queueReorder"; tabId: string; itemId: string; toIndex: number }
  | { type: "chat:queueSendNext"; tabId: string; itemId: string }
  | { type: "chat:queuePause"; tabId: string }
  | { type: "chat:queueResume"; tabId: string }
  | { type: "chat:queueClear"; tabId: string };

// === Outbound: Extension Host → Webview (add to ChatExtToWebviewMessage) ===

export type ChatSteerQueueOutboundMessage =
  | {
      type: "chat:steerStatus";
      tabId: string;
      steerId: string;
      status: SteerDeliveryStatus;
      reason?: string;
      errorCode?: SteerQueueErrorCode;
      movedQueueItemId?: string;
      updatedAt: string; // ISO-8601
    }
  | {
      type: "chat:queueState";
      tabId: string;
      status: QueueRunState;
      pauseReason?: QueuePauseReason;
      items: QueueItemSummary[];
      activeItemId?: string;
      errorCode?: SteerQueueErrorCode;
      errorMessage?: string;
    };
```

> **TA Note (Protocol Alignment with `message-protocol.ts` & `UI-SPEC.md`):**
> - In `extension/src/chat-panel/message-protocol.ts`, `ContextItem` (`{ type, label, path?, content? }`) and `AttachmentItem` (`{ name, type, size, uri }`) already exist and are reused directly — do NOT redefine them.
> - **Cancel steer message name:** `UI-SPEC.md` §3.2/§4 used `chat:steerCancel`; this FSD standardizes on **`chat:cancelSteer`** to match existing `chat:cancelStream` naming in `message-protocol.ts`. `UI-SPEC.md` and `TDD.md` MUST use `chat:cancelSteer`.
> - **`chat:queueUpdate` attachment preservation:** Because `UI-SPEC.md` §4 sends `{ tabId, itemId, text }` during inline edit, `attachments` and `context` MUST remain **optional** on `chat:queueUpdate`. When `attachments === undefined` (omitted), the host **MUST preserve existing item attachments** rather than clearing them to `[]`.
> - **`chat:workingStatus` scoping:** Current `user-message.ts` and `message-routing.ts` emit `chat:workingStatus` **without `tabId`**. All SA4E-482 status emissions MUST include `tabId` so background queue transitions never flip another tab's composer mode.

<!-- TA enrichment -->
```ts
// === Exact Union Integration in extension/src/chat-panel/message-protocol.ts ===
// Reuses existing exported interfaces:
//   import type { ContextItem, AttachmentItem } from "./message-protocol";

export type TurnCompletionReason = "normal" | "user_stop" | "fatal_error";

export type ChatWebviewToExtMessageWithSteerQueue =
  | ChatWebviewToExtMessage
  | ChatSteerQueueInboundMessage;

export type ChatExtToWebviewMessageWithSteerQueue =
  | ChatExtToWebviewMessage
  | ChatSteerQueueOutboundMessage;

// Note: Existing message updated behavior (no breaking schema change):
//   { type: "chat:cancelStream"; streamId?: string; tabId?: string; scope?: "current_only" | "all" }
//   Default scope for user Stop button = "current_only" (pauses queue, never aborts pending items).
//   Tab close / dispose uses scope = "all" via TurnAbortRegistry.cancelAll(tabId).
```

#### Protocol Summary Table

| Direction | Message Type | Purpose | Error Codes Possible |
|-----------|--------------|---------|----------------------|
| Webview → Host | `chat:steerMessage` | Buffer supplemental note/context/attachments for active turn | `NO_ACTIVE_TURN`, `TAB_READONLY`, `STEER_BUFFER_FULL`, `INVALID_PAYLOAD` |
| Webview → Host | `chat:cancelSteer` | Best-effort cancel of a `pending` steer before drain | `STEER_CANCEL_TOO_LATE`, `TAB_READONLY` |
| Webview → Host | `chat:queueAdd` | Append new request to tail of tab's FIFO queue | `QUEUE_FULL`, `TAB_READONLY`, `INVALID_PAYLOAD` |
| Webview → Host | `chat:queueUpdate` | Save edited text/context/attachments of a queued item | `QUEUE_ITEM_ALREADY_STARTED`, `TAB_READONLY`, `INVALID_PAYLOAD` |
| Webview → Host | `chat:queueRemove` | Delete a single queued item before dequeue | `QUEUE_ITEM_ALREADY_STARTED`, `TAB_READONLY` |
| Webview → Host | `chat:queueReorder` | Move a queued item to target 0-based index `toIndex` | `QUEUE_ITEM_ALREADY_STARTED`, `INVALID_REORDER_INDEX`, `TAB_READONLY` |
| Webview → Host | `chat:queueSendNext` | Promote item `#2..#N` directly to index `0` (`#1`) | `QUEUE_ITEM_ALREADY_STARTED`, `TAB_READONLY` |
| Webview → Host | `chat:queuePause` | Pause auto-dequeue for `tabId` (preserving items) | `TAB_READONLY` |
| Webview → Host | `chat:queueResume` | Resume queue (`active`); if idle, start `#1` immediately | `TAB_READONLY` |
| Webview → Host | `chat:queueClear` | Remove all pending items from `tabId` queue | `TAB_READONLY` |
| Host → Webview | `chat:steerStatus` | Push delivery lifecycle updates for one `steerId` | Optional `errorCode` |
| Host → Webview | `chat:queueState` | Full snapshot sync of tab queue status and FIFO items | Optional `errorCode` |

---

### 3.10 UI Specifications Summary

Detailed visual layouts, wireframes, spacing, accessibility labels, and keyboard interaction specs are owned by **ui-agent** in `documents/SA4E-482/UI-SPEC.md`. Key functional UI contracts:

| Surface | Element | Functional Requirement |
|---------|---------|------------------------|
| Composer (`#chat-input`) | Active-turn input | Remains editable on normal tabs (`!tab.parentTabId`); locked (`contenteditable="false"`, `aria-disabled="true"`) on subagent tabs |
| Send Controls | **`#queue-btn`**, **`#steer-btn`**, **`#stop-btn`** | Visually distinct while `tabRunning[tabId] === true`: `#queue-btn` (Primary, **`Enter`**), `#steer-btn` (Secondary/Info, **`Ctrl+Enter`** / **`Alt+Enter`**, macOS **`⌘+Enter`**), `#stop-btn` (Destructive, mirrored by `#cancel-btn` in `#working-bar`). Idle tabs show existing `#send-btn` (`Enter` → `chat:userMessage`). |
| Active Turn Bubble | Steer sub-bubble (`chat-turn-steer.js`) | Indented inside active turn (`.oc-steer-msg`); shows 4 visible delivery badge states (see mapping table below) + **Cancel** (`pending` → `chat:cancelSteer`) / **Queue** (`not_injected` → `chat:queueAdd`) |
| Queue Panel | **`#queue-panel`** (`chat-queue.js`) | Collapsible tray docked directly above `#chat-input-area`, hidden when `items.length === 0`; shows count `Queue (N)`, status pill (`Waiting`/`Paused`), **Resume** (when paused), and **Clear** |
| Queue Row | `#1..#N` row (`.queue-item`) | Truncated summary + context/attachment count badges + **Edit**, **Move Up (`↑`)**, **Send Next**, **Delete** controls |
| Pause Banner | `.queue-paused-banner` inside `#queue-panel` | Displayed when `pauseReason === "stopped"` or `"error"`, explaining why auto-dequeue paused |

<!-- TA enrichment -->
#### Canonical Steer Badge Mapping (FSD Protocol ↔ `UI-SPEC.md` §3.2)

| Protocol `SteerDeliveryStatus` | `UI-SPEC.md` §3.2 Legacy Token | Rendered Badge Label | Trailing Action | UI Behavior |
|--------------------------------|-------------------------------|----------------------|-----------------|-------------|
| `pending` | `pending` | **Pending injection** | `Cancel` (`chat:cancelSteer`) | Warning tokens; waits for next safe boundary |
| `injected` | `injected` | **Injected into turn** | None (timestamp tooltip) | Success tokens; updated in-place, Cancel removed |
| `moved_to_queue` | `fallback_queued` | **Moved to queue** | None (shown at `#1` in `#queue-panel`) | Info tokens; promoted automatically on turn exit (BR-03) |
| `not_injected` | `failed` | **Not injected** | `Queue` (`chat:queueAdd`) | Error tokens; tooltip shows `reason`/`errorCode` |
| `cancelled` | *(removed on cancel)* | *(Bubble removed or subtle muted "Cancelled")* | None | Emitted on `chat:cancelSteer` success; no duplicate toast |

> **TA Note:** `UI-SPEC.md` §3.2 defines the 4 active/terminal visible badge states (`Pending injection`, `Injected into turn`, `Moved to queue`, `Not injected`). The 5th protocol state (`cancelled`) removes the pending steer bubble from the active turn UI per `UI-SPEC.md` §4 (or optionally shows a transient muted label in debug mode).

---

## 4. Data Model & State Machine

### 4.1 State Machines Diagram

![State Machines](diagrams/state-steer-queue.png)
*[Edit in draw.io](diagrams/state-steer-queue.drawio)*

### 4.2 Steer Message State Machine

| State | Meaning | Allowed Outgoing Transitions |
|-------|---------|------------------------------|
| `pending` | Buffered in `TurnSteerBuffer[tabId]`, waiting for next safe boundary | `injected`, `moved_to_queue`, `cancelled`, `not_injected` |
| `injected` | *(Terminal)* Successfully drained and injected into active turn context | — |
| `moved_to_queue` | *(Terminal)* Turn ended before drain (or user promoted failed steer); spawned a `QueueItem` at queue head | — |
| `cancelled` | *(Terminal)* Removed by `chat:cancelSteer` before drain occurred | — |
| `not_injected` | Injection failed (e.g., context overflow / serialization error) | `moved_to_queue` (user clicks Move to Queue) |

### 4.3 Queue Item State Machine

| State | Meaning | Allowed Outgoing Transitions |
|-------|---------|------------------------------|
| `queued` | Waiting in FIFO queue (`#1..#N`) | `editing`, `paused`, `starting`, `cancelled` |
| `editing` | User opened inline editor (UI state; host still allows save via `chat:queueUpdate` if not `starting`) | `queued`, `paused`, `cancelled` *(or `QUEUE_ITEM_ALREADY_STARTED` if dequeued)* |
| `paused` | Held while tab queue is paused after Stop, Error, or manual Pause | `queued` (Resume), `cancelled` (Remove/Clear) |
| `starting` | Atomic dequeue lock acquired on extension host; mutations (`update`/`remove`/`reorder`/`sendNext`) blocked | `running` |
| `running` | Actively executing as the tab's current turn | `completed`, `cancelled` (Stop), `paused` *(re-enqueue is NOT performed on Stop; only pending items pause)* |
| `completed` | *(Terminal)* Turn finished normally | — |
| `cancelled` | *(Terminal)* Deleted by user, cleared, or stopped while running | — |

### 4.4 Logical Entities

> **Note:** Physical TypeScript interfaces and storage classes are specified in TDD §4. All state is in-memory per `tabId` for v1.0.

#### Entity: `SteerMessage`

| Attribute | Type | Required | Rule | Description |
|-----------|------|----------|------|-------------|
| `steerId` | UUID string | Y | Unique per tab | Correlation ID |
| `tabId` | string | Y | BR-06 | Owning tab ID |
| `text` | string | Y | Non-empty or has attachments | Supplemental note |
| `context` | `ContextItem[]` | N | Preserved | Attached context chips |
| `attachments` | `AttachmentItem[]` | N | Preserved | Attached files/images |
| `status` | `SteerDeliveryStatus` | Y | State machine §4.2 | Current lifecycle state |
| `createdAt` | ISO-8601 string | Y | FIFO order | Submission timestamp |
| `movedQueueItemId` | string | N | BR-03 | Set when promoted to queue |

#### Entity: `QueueItem`

| Attribute | Type | Required | Rule | Description |
|-----------|------|----------|------|-------------|
| `id` | UUID string | Y | Unique | Queue item ID |
| `tabId` | string | Y | BR-06 | Owning tab ID |
| `text` | string | Y | Non-empty or has attachments | Prompt text |
| `context` | `ContextItem[]` | N | Preserved | Attached context chips |
| `attachments` | `AttachmentItem[]` | N | Preserved | Attached files/images |
| `status` | `QueueItemStatus` | Y | State machine §4.3 | Current lifecycle state |
| `source` | `"user" \| "steer_fallback"` | Y | BR-03 | Origin of item |
| `enqueuedAt` | ISO-8601 string | Y | FIFO tie-break | Enqueue timestamp |

#### Entity: `TabQueueState`

| Attribute | Type | Required | Rule | Description |
|-----------|------|----------|------|-------------|
| `tabId` | string | Y | BR-06 | Key in host map |
| `status` | `"active" \| "paused"` | Y | BR-04, BR-05 | Controls auto-dequeue |
| `pauseReason` | `"user" \| "stopped" \| "error"` | N | BR-04, BR-05 | Displayed in UI banner |
| `items` | `QueueItem[]` | Y | Max 20 | Ordered FIFO list (`items[0]` = `#1`) |
| `activeItemId` | string | N | BR-08 | Currently executing dequeued item |

---

## 5. Integration Specifications

### 5.1 Webview ↔ Extension Host IPC

| Aspect | Specification |
|--------|---------------|
| Mechanism | Existing VS Code `webview.postMessage` / `MessageHandler.handle()` |
| Compatibility | Purely additive union variants in `extension/src/chat-panel/message-protocol.ts` |
| Scoping | Every inbound and outbound message carries explicit `tabId` |
| Attachment Fix | `MessageHandler.handleCore()` MUST forward `msg.attachments` to `handleUserMessage(text, context, tabId, deps, attachments)` so attachments are never dropped on normal, steer, or dequeued turns |

### 5.2 Extension Host ↔ `PiWorkflowAdapter`

| Integration Point | Direction | Contract |
|-------------------|-----------|----------|
| `session-turn-stream-loop.ts` | Engine → `TurnSteerBuffer` | Calls `drainPendingSteers(tabId)` at each safe boundary (post-tool / pre-iteration). Emits `chat:steerStatus` after injection or failure. |
| `adapter-turn-runner.ts` | Engine → `TurnQueueStore` | On turn settlement, promotes leftover `pending` steers (`moved_to_queue`), checks `queueStatus === "active"`, and performs atomic dequeue for next turn. |
| `adapter-turn-abort.ts` | Host → `TurnAbortRegistry` | Separates **`cancelCurrentOnly(tabId)`** (aborts **only** the running scope for `tabId`, after `pauseQueue(tabId)`) from **`cancelAll(tabId)`** (aborts running + any queued adapter scopes, used on `tab:close` / dispose). |
| Tab Lifecycle (`tab:close`, `chat:clearHistory`) | Host → Stores | Disposes `TurnSteerBuffer[tabId]` and `TurnQueueManager[tabId]` cleanly without touching other tabs. |

> **TA Note (Codebase Verification):**
> - In existing `extension/src/pi-workflow/pi-workflow-adapter/adapter-turn-abort.ts`, `TurnAbortRegistry` currently exposes only `cancel(tabId?: string): boolean`, which aborts **all** scopes matching `tabId`. It MUST be split into `cancelCurrentOnly(tabId)` and `cancelAll(tabId)` (see §6.6).
> - In existing `extension/src/chat-panel/message-handler.ts` (`handleCore`, line 71), `handleUserMessage((msg as any).text, (msg as any).context, (msg as any).tabId, this.userDeps())` drops `msg.attachments`.
> - In existing `extension/src/chat-panel/message-handler/user-message.ts` (line 85), `routeUserMessage(...)` already accepts `images?: Array<{ data: string; mimeType: string }>` and `imagesForDelegationOnly?: boolean`, but line 85 passes `undefined, undefined, tabId`. See §6.7 for the exact forwarding fix.
> - **Store/Manager naming:** FSD uses `TurnQueueStore` conceptually for per-tab state storage; implementation may expose **`TurnQueueManager`** (facade owning per-tab `TabQueueState` map, validation, and atomic transitions).

---

## 6. Processing Logic

### 6.1 Sequence Diagram

![Sequence Diagram](diagrams/sequence-steer-queue.png)
*[Edit in draw.io](diagrams/sequence-steer-queue.drawio)*

### 6.2 Safe-Boundary Steer Drain (`session-turn-stream-loop.ts`)

1. Turn loop completes a tool call (or finishes an iteration and is about to issue the next LLM call).
2. Calls `drainPendingSteers(tabId)`. If empty, continues with zero overhead.
3. Validates context-window budget for drained steers (text + context + attachments).
4. **If fits:** Appends drained steers in FIFO order into the active turn context, emits `chat:steerStatus(status: "injected")` for each `steerId`, and continues the same turn.
5. **If fails (overflow / serialization error):** Marks steer `not_injected` with `errorCode: "STEER_INJECT_FAILED"`, emits `chat:steerStatus`, and does NOT abort the active turn.

### 6.3 Atomic Dequeue on Turn Settlement (`adapter-turn-runner.ts`)

1. Active turn exits (`normal`, `cancelled`, or `error`).
2. **Cleanup first:** Release per-turn image/attachment references for the completed turn.
3. **Steer fallback (BR-03):** Pop any remaining `pending` steers for `tabId`, prepend them to `TurnQueueStore[tabId]` in FIFO order with `source: "steer_fallback"`, and emit `chat:steerStatus(status: "moved_to_queue", movedQueueItemId)` for each.
4. **If `cancelled` or `error` (BR-04 / BR-05):** Set `queueStatus = "paused"` with `pauseReason = "stopped" | "error"`, emit `chat:queueState`, and return tab to idle.
5. **If `normal` and `queueStatus === "active"` and `items.length > 0`:** Atomically pop `items[0]`, mark `starting`, emit `chat:queueState`, append user bubble, mark `running`, and start the next turn.

<!-- TA enrichment -->
### 6.4 Pseudocode: `TurnSteerBuffer` (Per-Tab Safe-Boundary Buffer)

```ts
// File target: extension/src/chat-panel/turn-steer-buffer.ts (≤ 200 lines)
const MAX_STEER_PER_TURN = 10;

interface BufferedSteer {
  steerId: string;
  tabId: string;
  text: string;
  context?: ContextItem[];
  attachments?: AttachmentItem[];
  status: SteerDeliveryStatus; // "pending" | "injected" | "moved_to_queue" | "cancelled" | "not_injected"
  createdAt: string;
  movedQueueItemId?: string;
}

class TurnSteerBuffer {
  private readonly byTab = new Map<string, BufferedSteer[]>();

  enqueue(input: Omit<BufferedSteer, "status" | "createdAt">): { ok: true; item: BufferedSteer } | { ok: false; code: SteerQueueErrorCode } {
    if (!hasContent(input.text, input.attachments)) return { ok: false, code: "INVALID_PAYLOAD" };
    const list = this.byTab.get(input.tabId) ?? [];
    if (list.length >= MAX_STEER_PER_TURN) return { ok: false, code: "STEER_BUFFER_FULL" };
    const item: BufferedSteer = { ...input, status: "pending", createdAt: new Date().toISOString() };
    list.push(item);
    this.byTab.set(input.tabId, list);
    this.emitStatus(item); // chat:steerStatus { tabId, steerId, status: "pending", updatedAt }
    return { ok: true, item };
  }

  /** Called ONLY at safe boundary in session-turn-stream-loop.ts (post-tool / pre-next-iteration). */
  drainAtSafeBoundary(tabId: string): BufferedSteer[] {
    const list = this.byTab.get(tabId);
    if (!list || list.length === 0) return [];
    // Synchronous splice prevents race with cancelPending() and double-drain.
    const drained = list.splice(0, list.length);
    return drained;
  }

  markInjected(items: BufferedSteer[]): void {
    for (const item of items) {
      item.status = "injected";
      this.emitStatus(item);
    }
  }

  markInjectFailed(items: BufferedSteer[], reason: string): void {
    for (const item of items) {
      item.status = "not_injected";
      this.emitStatus(item, "STEER_INJECT_FAILED", reason);
    }
  }

  /** Atomic cancel: succeeds ONLY if steerId is still inside the pending array. */
  cancelPending(tabId: string, steerId: string): { ok: true } | { ok: false; code: "STEER_CANCEL_TOO_LATE" } {
    const list = this.byTab.get(tabId);
    const idx = list ? list.findIndex((s) => s.steerId === steerId) : -1;
    if (idx === -1) {
      // Already drained/injected/moved — caller must keep UI in actual state.
      return { ok: false, code: "STEER_CANCEL_TOO_LATE" };
    }
    const [removed] = list!.splice(idx, 1);
    removed.status = "cancelled";
    this.emitStatus(removed);
    return { ok: true };
  }

  /** Fallback on turn settlement (BR-03): prepend un-drained steers to queue head in FIFO order. */
  drainToQueueHead(tabId: string, queue: TurnQueueManager): BufferedSteer[] {
    const leftovers = this.drainAtSafeBoundary(tabId);
    if (leftovers.length === 0) return [];
    const createdIds = queue.prependFallbackItems(tabId, leftovers);
    leftovers.forEach((steer, i) => {
      steer.status = "moved_to_queue";
      steer.movedQueueItemId = createdIds[i];
      this.emitStatus(steer);
    });
    return leftovers;
  }

  disposeTab(tabId: string): void {
    this.byTab.delete(tabId);
  }
}
```

### 6.5 Pseudocode: `TurnQueueManager` (Per-Tab FIFO Queue + Atomic Dequeue Guard)

```ts
// File target: extension/src/chat-panel/turn-queue-manager.ts (≤ 200 lines)
const MAX_QUEUE_PER_TAB = 20;

class TurnQueueManager {
  private readonly tabs = new Map<string, TabQueueState>();
  // In-flight starting lock per itemId prevents double-dequeue / race with Edit/Delete/SendNext.
  private readonly startingIds = new Set<string>();

  private getOrCreate(tabId: string): TabQueueState {
    let state = this.tabs.get(tabId);
    if (!state) {
      state = { tabId, status: "active", items: [] };
      this.tabs.set(tabId, state);
    }
    return state;
  }

  enqueue(tabId: string, text: string, context?: ContextItem[], attachments?: AttachmentItem[], source: "user" | "steer_fallback" = "user") {
    if (!hasContent(text, attachments)) return this.fail(tabId, "INVALID_PAYLOAD");
    const state = this.getOrCreate(tabId);
    if (state.items.length >= MAX_QUEUE_PER_TAB) return this.fail(tabId, "QUEUE_FULL");
    const item: QueueItem = {
      id: randomUUID(), tabId, text, context, attachments,
      status: state.status === "paused" ? "paused" : "queued",
      source, enqueuedAt: new Date().toISOString(),
    };
    state.items.push(item);
    this.emitQueueState(tabId);
    return { ok: true, item };
  }

  update(tabId: string, itemId: string, patch: { text: string; context?: ContextItem[]; attachments?: AttachmentItem[] }) {
    const state = this.getOrCreate(tabId);
    if (this.isLockedOrActive(state, itemId)) return this.fail(tabId, "QUEUE_ITEM_ALREADY_STARTED");
    const item = state.items.find((i) => i.id === itemId);
    if (!item) return this.fail(tabId, "QUEUE_ITEM_ALREADY_STARTED");
    // Preserve existing attachments/context when omitted (undefined) by inline edit UI.
    const nextAttachments = patch.attachments !== undefined ? patch.attachments : item.attachments;
    const nextContext = patch.context !== undefined ? patch.context : item.context;
    if (!hasContent(patch.text, nextAttachments)) return this.fail(tabId, "INVALID_PAYLOAD");
    item.text = patch.text;
    item.context = nextContext;
    item.attachments = nextAttachments;
    this.emitQueueState(tabId);
    return { ok: true };
  }

  remove(tabId: string, itemId: string) {
    const state = this.getOrCreate(tabId);
    if (this.isLockedOrActive(state, itemId)) return this.fail(tabId, "QUEUE_ITEM_ALREADY_STARTED");
    const idx = state.items.findIndex((i) => i.id === itemId);
    if (idx === -1) return this.fail(tabId, "QUEUE_ITEM_ALREADY_STARTED");
    state.items.splice(idx, 1);
    this.emitQueueState(tabId);
    return { ok: true };
  }

  reorder(tabId: string, itemId: string, toIndex: number) {
    const state = this.getOrCreate(tabId);
    if (this.isLockedOrActive(state, itemId)) return this.fail(tabId, "QUEUE_ITEM_ALREADY_STARTED");
    const fromIndex = state.items.findIndex((i) => i.id === itemId);
    if (fromIndex === -1) return this.fail(tabId, "QUEUE_ITEM_ALREADY_STARTED");
    if (toIndex < 0 || toIndex >= state.items.length) return this.fail(tabId, "INVALID_REORDER_INDEX");
    const [moved] = state.items.splice(fromIndex, 1);
    state.items.splice(toIndex, 0, moved);
    this.emitQueueState(tabId);
    return { ok: true };
  }

  sendNext(tabId: string, itemId: string) {
    // Idempotent promotion to head (#1 = index 0); double-click on already-#1 item is a safe no-op.
    return this.reorder(tabId, itemId, 0);
  }

  pause(tabId: string, reason: QueuePauseReason = "user"): void {
    const state = this.getOrCreate(tabId);
    state.status = "paused";
    state.pauseReason = reason;
    for (const item of state.items) { if (item.status === "queued") item.status = "paused"; }
    this.emitQueueState(tabId);
  }

  resume(tabId: string, isTabRunning: boolean): QueueItem | undefined {
    const state = this.getOrCreate(tabId);
    state.status = "active";
    state.pauseReason = undefined;
    for (const item of state.items) { if (item.status === "paused") item.status = "queued"; }
    this.emitQueueState(tabId);
    // Only start immediately if tab is idle; otherwise auto-dequeue fires on current turn exit.
    return !isTabRunning ? this.tryDequeueNext(tabId, "normal") : undefined;
  }

  clear(tabId: string): void {
    const state = this.getOrCreate(tabId);
    state.items = [];
    state.pauseReason = undefined;
    this.emitQueueState(tabId);
  }

  /** Called ONCE on active turn settlement inside adapter-turn-runner.ts. */
  tryDequeueNext(tabId: string, completionReason: TurnCompletionReason): QueueItem | undefined {
    const state = this.getOrCreate(tabId);
    state.activeItemId = undefined;
    if (completionReason === "user_stop") { this.pause(tabId, "stopped"); return undefined; }
    if (completionReason === "fatal_error") { this.pause(tabId, "error"); return undefined; }
    if (state.status !== "active" || state.items.length === 0) return undefined;
    const head = state.items[0];
    if (this.startingIds.has(head.id)) return undefined;
    // Atomic synchronous transition: queued -> starting -> splice -> activeItemId.
    this.startingIds.add(head.id);
    head.status = "starting";
    state.items.shift();
    state.activeItemId = head.id;
    this.emitQueueState(tabId);
    head.status = "running";
    this.startingIds.delete(head.id);
    return head;
  }

  private isLockedOrActive(state: TabQueueState, itemId: string): boolean {
    return this.startingIds.has(itemId) || state.activeItemId === itemId;
  }

  disposeTab(tabId: string): void {
    this.tabs.delete(tabId);
  }
}
```

### 6.6 Pseudocode: `TurnAbortRegistry` — `cancelCurrentOnly(tabId)` vs `cancelAll(tabId)`

```ts
// File target: extension/src/pi-workflow/pi-workflow-adapter/adapter-turn-abort.ts
export class TurnAbortRegistry {
  private scopes: TurnScope[] = []; // scopes[0] = oldest (currently running) per tab

  /** Stop button (BR-04): abort ONLY the currently executing scope for `tabId`. */
  cancelCurrentOnly(tabId: string): boolean {
    const idx = this.scopes.findIndex((s) => s.tabId === tabId);
    if (idx === -1) return false;
    const [active] = this.scopes.splice(idx, 1);
    active.controller.abort();
    return true;
  }

  /** Tab close / hard reset: abort EVERY live scope owned by `tabId` (or all if omitted). */
  cancelAll(tabId?: string): boolean {
    const hit = (s: TurnScope) => !tabId || !s.tabId || s.tabId === tabId;
    if (this.scopes.length > 0 && !this.scopes.some(hit)) return false;
    for (const s of this.scopes.filter(hit)) s.controller.abort();
    this.scopes = this.scopes.filter((s) => !hit(s));
    return true;
  }

  /** @deprecated Keep temporarily if any caller still invokes cancel(); delegates to cancelAll(). */
  cancel(tabId?: string): boolean {
    return this.cancelAll(tabId);
  }
}

// Host handler order on chat:cancelStream (CRITICAL — pause BEFORE abort):
//   if (msg.scope === "all") {
//     turnAbortRegistry.cancelAll(msg.tabId);
//   } else {
//     if (msg.tabId) queueManager.pause(msg.tabId, "stopped");
//     turnAbortRegistry.cancelCurrentOnly(msg.tabId);
//   }
```

### 6.7 Pseudocode: Attachment Forwarding Fix (`message-handler.ts` → `user-message.ts` → `message-routing.ts`)

```ts
// 1) message-handler.ts (handleCore): forward msg.attachments instead of dropping it
case "chat:userMessage":
  await handleUserMessage(
    msg.text,
    msg.context,
    msg.tabId,
    this.userDeps(),
    msg.attachments, // NEW — previously omitted at line 71
  );
  return true;

// 2) user-message.ts (handleUserMessage): convert AttachmentItem[] -> TurnImage[] + file refs
function extractTurnImages(attachments?: AttachmentItem[]): Array<{ data: string; mimeType: string }> | undefined {
  if (!attachments || attachments.length === 0) return undefined;
  const images: Array<{ data: string; mimeType: string }> = [];
  for (const att of attachments) {
    if (!att.type.startsWith("image/")) continue;
    const match = /^data:([^;]+);base64,(.+)$/.exec(att.uri);
    if (match) images.push({ mimeType: match[1], data: match[2] });
  }
  return images.length > 0 ? images : undefined;
}

// Inside handleUserMessage(..., attachments?: AttachmentItem[]):
const images = extractTurnImages(attachments);
// Non-image file attachments stay attached as ContextItem refs in resolveUserMessageText(...)
deps.sendToWebview({ type: "chat:workingStatus", working: true, label: "Working...", tabId }); // Always include tabId!
await firePromptSubmitHook(deps, finalText);
await routeUserMessage(
  finalText,
  enrichedText,
  deps.getEngine,
  deps.sendToWebview,
  deps.onTurnComplete,
  images,     // NEW — previously hardcoded `undefined`
  undefined,  // imagesForDelegationOnly (resolved by SA against model vision capability)
  tabId,
);
```

> **TA Note:** `message-routing.ts` already accepts `images` and `tabId` and passes them to `getEngine().invokeChat(enrichedText, images, imagesForDelegationOnly, tabId)`. No breaking signature change is needed on `routeUserMessage()`.

---

## 7. Security Requirements

### 7.1 Authorization & Tab Isolation

| Role / Context | Permissions | Enforcement |
|----------------|-------------|-------------|
| Normal User Tab (`!parentTabId`) | Send, Steer, Cancel Steer, Queue CRUD, Reorder, Send Next, Pause, Resume, Clear | Allowed on own `tabId` only (BR-06) |
| Subagent Worker Tab (`parentTabId` set) | Read-only + Stop | All steer/queue mutations rejected with `TAB_READONLY` (BR-07) |

### 7.2 Data Handling & Attachment Safety

- Attachments (`AttachmentItem[]`) and `ContextItem[]` are scoped strictly to the owning `steerId` or `queueItemId` and released immediately when the turn settles or the item is deleted/cleared.
- Queue/steer contents are kept in extension-host memory only (no unintended writes to disk or shared logs).
- Audit/debug logs (`debugLog`) record metadata only (`tabId`, `steerId`, `itemId`, `status`, `errorCode`) — never raw attachment data URIs.

---

## 8. Non-Functional Requirements

| Category | Requirement | Target / Acceptance Criteria |
|----------|-------------|------------------------------|
| Performance | UI feedback on Steer / Queue action | Pending steer bubble or updated Queue Panel row renders in **≤ 100 ms** |
| Performance | Dequeue transition latency | After normal turn exit, next queued turn begins executing within **≤ 500 ms** (excluding LLM TTFT) |
| Reliability | Zero silent message loss | **0%** of accepted steer or queue messages dropped across turn boundaries (fallback promotion per BR-03) |
| Reliability | Safe Stop/Cancel guarantee | **100%** of Stop actions with queued items result in `status: "paused"` and zero auto-triggered follow-up turns |
| Scalability | Per-tab capacity limits | Support **20** queued items and **10** pending steers per tab with immediate cleanup on `tab:close` |
| Usability | Visual clarity & accessibility | Clear labels, shortcut tooltips, `aria-label` attributes, and keyboard-accessible Queue Panel actions |
| Maintainability | Repo code standards | New/modified TS modules follow **≤ 200 lines/file**, **≤ 20 logical SLOC/function**, strict types (no `any` leaks in `message-protocol.ts`) |

---

## 9. Error Handling & Race Conditions

| Error Code | Severity | Trigger Condition | User-Facing Message | System / Recovery Behavior |
|------------|----------|-------------------|---------------------|----------------------------|
| `QUEUE_ITEM_ALREADY_STARTED` | Warning | User submits Edit, Remove, Reorder, or Send Next for an item that just transitioned to `starting` / `running` | `"This queued item has already started executing."` | Reject mutation atomically; emit refreshed `chat:queueState`; leave running turn untouched (BR-08). |
| `NO_ACTIVE_TURN` | Warning | User submits `chat:steerMessage` when no turn is currently running on `tabId` | `"No active turn to steer into. Send as a new message or queue instead."` | Emit `chat:steerStatus(status: "not_injected", errorCode: "NO_ACTIVE_TURN")`; keep draft/bubble with option to send normally. |
| `STEER_CANCEL_TOO_LATE` | Info | User clicks Cancel on a steer right as the stream loop drained and injected it | `"Too late to cancel — this note was already injected into the turn."` | Keep turn running; emit `chat:steerStatus(status: "injected")` so badge reflects actual state. |
| `TAB_READONLY` | Error | Steer or Queue command targets a subagent worker tab (`parentTabId` set) | `"Subagent tabs are read-only. You can stop the worker, but cannot steer or queue messages."` | Reject immediately at handler guard before touching stores (BR-07). |
| `QUEUE_FULL` | Warning | `chat:queueAdd` when tab queue already has 20 items | `"Queue is full (max 20 items). Wait for a turn to finish or remove an item."` | Reject without clearing `#chat-input` draft. |
| `STEER_BUFFER_FULL` | Warning | `chat:steerMessage` when tab buffer already has 10 pending steers | `"Too many pending notes for this turn (max 10). Add to queue instead."` | Reject without clearing `#chat-input` draft. |
| `STEER_INJECT_FAILED` | Warning | Context overflow or serialization error during safe-boundary drain | `"Could not inject note into the active turn."` | Emit `chat:steerStatus(status: "not_injected")`; offer one-click **Move to Queue**; active turn continues. |
| `INVALID_PAYLOAD` | Warning | Empty trimmed text with zero attachments | `"Please enter a message or attach a file."` | Reject mutation; keep draft/inline editor open. |
| `INVALID_REORDER_INDEX` | Warning | `toIndex` out of `[0, items.length - 1]` | `"Unable to reorder item to that position."` | Reject cleanly; re-sync `chat:queueState`. |

<!-- TA enrichment -->
### 9.1 Edge Cases & Concurrency Notes

| # | Scenario / Race Condition | Root Cause / Risk | Required Handling |
|---|---------------------------|-------------------|-------------------|
| 1 | **Double-click `Send Next`** | Two rapid `chat:queueSendNext { itemId }` IPC messages arrive before Webview re-renders. | `sendNext()` delegates to `reorder(tabId, itemId, 0)`. Second call sees item already at index `0` and returns idempotent `ok: true` + `chat:queueState` (or `QUEUE_ITEM_ALREADY_STARTED` if dequeued between clicks). Webview should also debounce/disable the button briefly while request is in flight. |
| 2 | **Cancel race with safe-boundary drain** | User clicks **Cancel** on a `pending` steer at the exact tick `session-turn-stream-loop.ts` enters `drainAtSafeBoundary()`. | Because JS event loop runs `drainAtSafeBoundary()` and `cancelPending()` synchronously (no `await` inside `splice()`), exactly one wins: if `cancelPending` runs first → `cancelled` and loop drains nothing; if `drainAtSafeBoundary` runs first → `cancelPending` returns `STEER_CANCEL_TOO_LATE`, loop emits `injected`, Webview removes Cancel button and keeps badge as `Injected into turn`. |
| 3 | **Attachment dropped when editing queue item** | `UI-SPEC.md` §4 sends `chat:queueUpdate { tabId, itemId, text }` without `attachments` field; naive overwrite (`item.attachments = msg.attachments`) silently deletes attachments. | `TurnQueueManager.update()` MUST treat `attachments === undefined` and `context === undefined` as "keep existing value" (see §6.5). Only an explicit array (`[]`) clears them. |
| 4 | **Tab closed or switched while queue is running** | User switches from Tab A (running + queued) to Tab B, or closes Tab A mid-turn. | **Switch:** Tab A continues running & auto-dequeuing strictly scoped to `tabA`; Tab B renders only Tab B's queue. **Close (`tab:close`):** Host calls `cancelAll(tabA)`, `steerBuffer.disposeTab(tabA)`, and `queueManager.disposeTab(tabA)` immediately so no orphaned turn or memory leak remains. |
| 5 | **Unscoped `chat:workingStatus` leaking across tabs** | Existing `user-message.ts` line 83 and `message-routing.ts` lines 63/74/80/90/94/108 emit `chat:workingStatus` **without `tabId`**. | When Tab A finishes a turn while Tab B is running, an unscoped `working: false` can erroneously flip Tab B back to idle composer mode. Fix as part of SA4E-482 by passing `tabId` on every `chat:workingStatus` emit. |
| 6 | **Fallback steer order when multiple steers pending at exit** | Turn exits with `[S1, S2]` still pending and queue already containing `[Q1, Q2]`. | `drainToQueueHead()` MUST prepend in original FIFO order so final queue is `[S1, S2, Q1, Q2]` (NOT reversed `[S2, S1, Q1, Q2]`). |

---

## 10. Testing Considerations & Traceability Matrix

### 10.1 BRD → FSD Traceability Matrix

| BRD User Story | FSD Use Case | Business Rules | Protocol Messages | Priority |
|----------------|--------------|----------------|-------------------|----------|
| US-01 | UC-01 | BR-06, BR-07 | `chat:userMessage`, `chat:steerMessage`, `chat:queueAdd` | MUST HAVE |
| US-02 | UC-02 | BR-01, BR-02, BR-03, BR-06, BR-07 | `chat:steerMessage`, `chat:steerStatus` | MUST HAVE |
| US-03 | UC-03 | BR-01, BR-03, BR-06 | `chat:steerStatus`, `chat:cancelSteer` | MUST HAVE |
| US-04 | UC-04 | BR-02, BR-06, BR-07 | `chat:queueAdd`, `chat:queueState` | MUST HAVE |
| US-05 | UC-05 | BR-02, BR-06, BR-08 | `chat:queueUpdate`, `chat:queueRemove`, `chat:queueReorder`, `chat:queueSendNext`, `chat:queueState` | MUST HAVE |
| US-06 | UC-06 | BR-02, BR-03, BR-04, BR-05, BR-06, BR-08 | `chat:cancelStream`, `chat:queueState`, `chat:steerStatus` | MUST HAVE |
| US-07 | UC-07 | BR-04, BR-06, BR-07 | `chat:queuePause`, `chat:queueResume`, `chat:queueClear`, `tab:close` | SHOULD HAVE |

### 10.2 Key Test Scenarios

| ID | Scenario | Expected Output | Priority |
|----|----------|-----------------|----------|
| TC-01 | Type & submit Steer during active tool-call turn | Steer buffered (`pending`), drained at next safe boundary (`injected`), single turn continues | High |
| TC-02 | Submit Steer with context chip + image attachment | Both preserved and passed through to next loop step (no drop) | High |
| TC-03 | Turn finishes before pending Steer is drained | Steer promoted to queue head (`moved_to_queue`, `source: "steer_fallback"`) | High |
| TC-04 | Cancel `pending` Steer before vs after drain | Before → `cancelled`; After → `STEER_CANCEL_TOO_LATE` + badge stays `injected` | High |
| TC-05 | Queue Q1, Q2, Q3 then Edit Q2, Move Up Q3, Send Next Q2 | Final order `[#1 Q2-edited, #2 Q1, #3 Q3]` reflected in UI & host | High |
| TC-06 | Delete Q1 right as Turn A completes and dequeues Q1 | `QUEUE_ITEM_ALREADY_STARTED`, Q1 runs, Q2 remains safe | High |
| TC-07 | Normal Turn A completion with active queue `[Q1, Q2]` | Q1 auto-dequeues and runs as Turn B; Q2 remains `#1` | High |
| TC-08 | Stop/Cancel Turn A with active queue `[Q1, Q2]` | Turn A aborts, queue transitions to `paused`, neither Q1 nor Q2 runs | High |
| TC-09 | Resume paused queue when tab is idle | Queue flips to `active`, Q1 starts immediately | Medium |
| TC-10 | Tab A stopped while Tab B has running turn + queue | Only Tab A pauses; Tab B continues uninterrupted | High |
| TC-11 | Attempt Steer / Queue on subagent worker tab | Blocked in UI and rejected with `TAB_READONLY` on host | High |
| TC-12 | Enqueue 21st item or 11th pending steer | Rejected with `QUEUE_FULL` / `STEER_BUFFER_FULL`; draft preserved | Medium |

---

## 11. Appendix

### 11.1 Diagram Index

| Diagram | Type | Draw.io Source | PNG Export Path | Validation Status |
|---------|------|----------------|-----------------|-------------------|
| System Context Diagram | System Context | `documents/SA4E-482/diagrams/system-context.drawio` | `documents/SA4E-482/diagrams/system-context.png` | XML validated (bare `<mxGraphModel>`, 0 self-closing edges); PNG export deferred (sandbox `draw.io.exe` crash `-2147483645`) |
| Sequence Diagram — Steer, Queue & Stop | UML Sequence | `documents/SA4E-482/diagrams/sequence-steer-queue.drawio` | `documents/SA4E-482/diagrams/sequence-steer-queue.png` | XML validated (bare `<mxGraphModel>`, 0 self-closing edges); PNG export deferred |
| State Machines — Steer & Queue | UML State Machine | `documents/SA4E-482/diagrams/state-steer-queue.drawio` | `documents/SA4E-482/diagrams/state-steer-queue.png` | XML validated (bare `<mxGraphModel>`, 0 self-closing edges); PNG export deferred |

### 11.2 Change Log from BRD

| Item | BRD v1.0 | FSD v1.0 Clarification |
|------|----------|------------------------|
| Steer state names | `pending`, `injected`, `fallback_queued`, `failed` | Normalized to `pending`, `injected`, `moved_to_queue`, `cancelled`, `not_injected` |
| Queue item states | Implicit queue + `active`/`paused` | Explicit lifecycle: `queued`, `editing`, `starting`, `running`, `completed`, `cancelled`, `paused` |
| Cancel pending steer | Mentioned conceptually in US-03 | Formalized via `chat:cancelSteer` and `STEER_CANCEL_TOO_LATE` |
| Manual queue pause | Implicit via Stop/Error | Formalized via `chat:queuePause` alongside `chat:queueResume` and `chat:queueClear` |
| Default shortcut binding | Recommended (`Enter` = Queue, `Ctrl+Enter` = Steer) | Kept consistent with BRD; final visual spec confirmed in `UI-SPEC.md` |

<!-- TA enrichment -->
### 11.3 Open Issues & Technical Risks for SA (TDD Phase)

| ID | Risk / Open Issue | Severity | Owner | Target / Action for SA |
|----|-------------------|----------|-------|------------------------|
| OI-01 | **`UI-SPEC.md` protocol name drift:** `UI-SPEC.md` uses `chat:steerCancel` and `fallback_queued`/`failed`; FSD v1.1 standardizes on `chat:cancelSteer` and `moved_to_queue`/`not_injected` (mapped in §3.10). | Medium | UI Agent / SA Agent | Sync `UI-SPEC.md` §3.2 & §4 labels during TDD/review so DEV implements one canonical protocol. |
| OI-02 | **Unscoped `chat:workingStatus` in `user-message.ts` / `message-routing.ts`:** Existing calls omit `tabId`, risking cross-tab composer mode flicker during concurrent tab execution. | High | SA Agent / DEV Agent | Include `tabId` on all `chat:workingStatus` emissions in TDD §3 & implementation. |
| OI-03 | **Non-image file attachments on steer/queue:** `extractTurnImages()` handles `data:image/*;base64,...` only; confirm how non-image file attachments (`AttachmentItem`) should be serialized into `ContextItem[]` or file links. | Medium | SA Agent | Specify exact non-image attachment adapter in TDD §4/§6. |
| OI-04 | **`TurnAbortRegistry.cancel()` backward compatibility:** Existing callers may invoke `cancel(tabId)` expecting all scopes aborted; confirm all callers before deprecating or switching Stop handler to `cancelCurrentOnly(tabId)`. | Medium | SA Agent | Audit all call sites of `TurnAbortRegistry.cancel` in TDD §6. |
| OI-05 | **Vision capability flag (`imagesForDelegationOnly`):** `user-message.ts` currently passes `undefined`; verify whether queued/steered turns on non-vision models need `imagesForDelegationOnly` resolved before `routeUserMessage()`. | Low | SA Agent | Confirm with existing SA4E-391 vision check helper in TDD. |
| OI-06 | **Queue & steer persistence across VS Code restart:** Out of scope for v1.0 (in-memory per `tabId`); confirm whether user warning is needed on window reload when pending items exist. | Low | BA / PO | Track as potential follow-up ticket after SA4E-482. |
| OI-07 | **Draw.io PNG exports deferred in sandbox:** `system-context.drawio`, `sequence-steer-queue.drawio`, `state-steer-queue.drawio`, and `ui-chat-steer-queue.drawio` need PNG export outside sandbox. | Low | DevOps / SM | Export PNGs with `draw.io.exe` before final DOCX export/sign-off. |
