# Business Requirements Document (BRD)

## SDLC-Agents-4-Enterprise — SA4E-482: Chat Panel Mid-Turn Steer and Message Queue

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-482 |
| Title | Chat Panel: Bổ sung thông tin cho turn đang chạy và thêm yêu cầu mới vào hàng đợi (Mid-Turn Steer & Message Queue) |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-26 |
| Status | Draft |
| Issue Type | Story |
| Priority | Medium |
| Labels | `chat-panel`, `extension`, `queue`, `steer` |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Senior Business Analyst | Author BRD from SA4E-482 and verified AS-IS codebase |
| Peer Reviewer | Scrum Master / Product Owner – To be assigned | Review business scope, user stories, and acceptance criteria |
| Technical Reviewer | TA / SA Agent – To be assigned | Validate feasibility and design in FSD/TDD phases |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-26 | BA Agent | Initial draft generated from Jira ticket SA4E-482 with AS-IS codebase verification |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| Product Owner / Stakeholder | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| Engineering Lead (Extension) | ☐ I agree and confirm all criteria on this BRD as expected requirements |

---

## Executive Summary

When an AI agent executes a long-running chat turn (for example, multi-step tool calls, code analysis, or document generation), developers often realize they need to add a clarification, attach a missing file/context, or queue the next follow-up task. Today, users cannot explicitly steer the active turn without stopping and restarting it, and queued messages are buried inside an opaque Promise chain that cannot be viewed, edited, reordered, paused, or safely stopped.

**SA4E-482** introduces two distinct, user-visible capabilities inside the VS Code Chat Panel:

1. **Mid-Turn Steer / Inject:** Send supplemental notes, instructions, context chips, or attachments directly into the **currently running turn** at a safe boundary (between tool calls / stream-loop steps) without aborting the turn or creating a redundant turn.
2. **Managed FIFO Message Queue:** Add one or more new requests into a **visible, per-tab FIFO queue** while a turn is active, with full pre-execution controls (**Edit**, **Delete**, **Move Up / Reorder**, **Send Next**, **Pause / Resume**, **Clear**) and safe completion semantics (auto-dequeue on normal completion; **pause** instead of auto-running when the user clicks **Stop / Cancel**).

---

## Problem Statement

1. **No mid-turn course correction:** While `chat-input.js` keeps `#chat-input` editable on normal tabs during a running turn, pressing `Enter` or clicking Send always dispatches a generic `chat:userMessage`, which queues a brand-new turn behind the active one. The user cannot inject clarifications into the active turn's context.
2. **Opaque, unmanageable queue:** `adapter-turn-runner.ts` already serializes overlapping turns using a Promise chain (`turnInFlight`), but users only see a transient working-bar text (`"Finishing previous message — your message is queued next."`). They cannot inspect the queue count, read queued summaries, edit typos, delete stale items, reorder priority, or move an item to run next.
3. **Unsafe Stop/Cancel semantics:** When the user clicks **Stop**, `TurnAbortRegistry.cancel(tabId)` aborts all live scopes tagged with that `tabId` (both running and queued), and `runTurn()` chains `prev.catch(() => {}).then(...)` so subsequent work can still advance immediately after a cancelled turn. There is no explicit **Queue Paused** state protecting queued work from running unexpectedly after Stop.
4. **Attachment forwarding gap on `chat:userMessage`:** `message-handler.ts` (`handleCore`) forwards `(msg.text, msg.context, msg.tabId)` to `handleUserMessage()` without passing `msg.attachments`, so image/file attachments sent from the webview are currently dropped on the extension-host boundary.
5. **Terminology collision in existing code:** `extension/webview-assets/chat/chat-steering.js` handles **steering rules** ("Included Rules" panel and hook badges from KSA-240), and `SessionHost` uses `steering` for **prompt/rules budget** (`scopedSteering`, `steeringBudget`). Naming and module boundaries for mid-turn chat steering must avoid confusion with KSA-240 rules steering.

---

## 1. Introduction

### 1.1 Scope

**In Scope (SA4E-482):**
- Keeping `#chat-input` and send controls enabled on normal user tabs while a turn is running (while preserving read-only lock on subagent worker tabs).
- Clear UI differentiation between **Steer (inject into active turn)** and **Queue (append to FIFO message queue)** via explicit action controls and keyboard shortcuts.
- Mid-turn steer delivery supporting text, context chips (`ContextItem[]`), and attachments (`AttachmentItem[]`).
- Safe-boundary injection inside the active turn loop (between tool calls / stream-loop steps) with explicit fallback if the turn finishes before injection occurs.
- Visual status indicators for steered messages inside the active turn bubble (`Pending injection`, `Injected into turn`, `Moved to queue`).
- Per-tab visible FIFO queue panel showing queue count, status (`Active` / `Paused`), order index (`#1..#N`), and summarized content (with attachment/context badges).
- Pre-execution queue actions: **Edit**, **Delete**, **Move Up / Reorder**, **Send Next** (promote to head), **Resume Queue**, and **Clear Queue**.
- Automatic FIFO dequeue and execution of the next queued request when the active turn completes normally.
- Safe **Stop / Cancel** behavior: abort only the active turn and transition the queue to **Paused** so queued items never auto-run after Stop.
- Webview–Extension message protocol extensions in `message-protocol.ts` and handlers in `message-handler.ts` / `chat-inbox.js`.
- Fixing attachment forwarding on the `chat:userMessage` path where shared with Queue/Steer.
- Unit tests and E2E/integration tests covering both mid-turn steer and multi-item FIFO queue flows.

### 1.2 Out of Scope

- Enabling user chat input, steering, or queuing on read-only **subagent worker tabs** (`tab.parentTabId` set; governed by SA4E-411).
- Changing or replacing **steering rules** (`chat-steering.js`, `AGENTS.md`, `GEMINI.md`, `scopedSteering`) from KSA-240 / SA4E-355.
- Cross-tab global queue merging (queues and steer buffers are strictly isolated per `tabId`).
- Interrupting or killing an in-progress OS/shell command or tool call mid-execution solely to inject a steer message (injection happens only at safe boundaries between tool calls / loop steps).
- Persisting queued/in-flight steer messages across full VS Code process restarts (can be evaluated as a follow-up enhancement; session-level memory is required for v1.0).
- Backend Python FastAPI orchestration changes unrelated to Chat Panel turn steering/queuing.

### 1.3 Preliminary Requirement

- Existing extension Chat Panel (`extension/src/chat-panel/` and `extension/webview-assets/chat/`) and `PiWorkflowAdapter` (`extension/src/pi-workflow/pi-workflow-adapter/`) must remain backward compatible with normal single-turn `chat:userMessage` execution, `/compact`, `/<agent>`, and ticket commands.
- Existing `cancel(tabId)` tab-isolation semantics (`TurnAbortRegistry`, SA4E-454) must be preserved so stopping Tab A never affects Tab B's active turn or queue.
- Repo coding standards apply: ≤200 lines per file, ≤20 logical SLOC per function, separate protocol/model types where appropriate.

---

## 1.4 AS-IS vs TO-BE Gap Analysis (Verified Against Codebase)

| Component / File | Verified AS-IS Behavior | Gap vs SA4E-482 | TO-BE Target |
|------------------|--------------------------|-----------------|--------------|
| `extension/webview-assets/chat/chat-input.js` | `#chat-input` and `#send-btn` stay enabled during a normal running turn (`updateInputEnabled` only locks subagent tabs with `t.parentTabId`). | Only one send trigger exists (`Enter` / click `#send-btn` → `S.sendMessage()`). No mode selector, split button, or shortcut distinguishing Steer vs Queue. | Keep input unlocked; provide explicit **Steer** and **Queue** triggers + shortcuts when `tabRunning[activeTabId]` is true. |
| `extension/webview-assets/chat/chat-send.js` | `S.sendMessage()` always appends a normal user bubble, sets `tabRunning=true`, resets `graphDone=false`, and posts `chat:userMessage`. | No message kind (`normal`/`steer`/`queued`), no delivery-state badge, no queue state/controls. | Route active-turn submissions to `chat:steerMessage` or `chat:queueAdd`; track delivery badges and render queue panel state. |
| `extension/webview-assets/chat/chat-inbox.js` | Handles `chat:workingStatus`, `chat:streamChunk`, `chat:streamComplete`, `chat:toolCall`, `chat:toolCallUpdate`, `chat:error`, etc. | No handlers for steer acknowledgement or queue state updates. | Handle `chat:steerStatus` and `chat:queueState` (active/paused, FIFO items, counts, errors) scoped by `tabId`. |
| `extension/webview-assets/chat/chat-steering.js` | Renders **steering rules** ("Included Rules" panel + hook badges, KSA-240). | Filename can mislead developers — NOT mid-turn chat steering. | Keep untouched for rules; place mid-turn steer/queue UI logic in dedicated modules (e.g., `chat-queue.js` / `chat-turn-steer.js`). |
| `extension/src/chat-panel/message-protocol.ts` | Webview→Ext only has `chat:userMessage` and `chat:cancelStream`; Ext→Webview only has `chat:workingStatus` label strings. | Missing typed protocol messages for steer submission, steer status updates, and full queue CRUD/reorder/pause/resume. | Add typed `chat:steerMessage`, `chat:queueAdd`, `chat:queueUpdate`, `chat:queueRemove`, `chat:queueReorder`, `chat:queuePause`, `chat:queueResume`, `chat:queueClear`, `chat:steerStatus`, and `chat:queueState`. |
| `extension/src/chat-panel/message-handler.ts` & `message-handler/user-message.ts` | `handleCore()` calls `handleUserMessage(text, context, tabId, userDeps)` — **`attachments` are not forwarded**; `handleUserMessage()` always fires `promptSubmit` hooks and `chat:workingStatus(true, "Working...")`. | Attachments dropped on `chat:userMessage`; no dispatch branch for steer or queue operations. | Forward `attachments` cleanly; dispatch steer/queue commands without overwriting active turn's `Working...` state or firing spurious `promptSubmit` hooks for steer/enqueue. |
| `extension/src/pi-workflow/pi-workflow-adapter/adapter-turn-runner.ts` | Already has a FIFO Promise-chain serializer (`ctx.turnInFlight`), emits `"Finishing previous message — your message is queued next."`, and isolates per-turn `images`. | Queue is an opaque Promise chain: cannot inspect, edit, delete, reorder, promote, or pause. After cancel, `prev.catch(() => {}).then(...)` still advances. | Replace opaque chaining for user-queued messages with an inspectable per-tab FIFO queue store supporting CRUD, reorder, send-next, and pause-on-cancel. |
| `extension/src/pi-workflow/pi-workflow-adapter/adapter-turn-abort.ts` | `TurnAbortRegistry.cancel(tabId)` aborts **every** live scope tagged with `tabId` (running + queued). | Cancelling the active turn also aborts queued turns rather than leaving them paused for user review. | Abort **only** the currently executing turn scope for `tabId` and set the tab's queue status to `paused`. |
| `extension/src/pi-workflow/pi-workflow-adapter/adapter-session-turn-loop.ts` & `session-turn-stream-loop.ts` | `runStreamLoopTurn()` runs bounded loop iterations with callbacks (`onToken`, `onToolEvent`, `onThinking`) and batch/loop continuations. | No pending-steer buffer and no safe-boundary drain/inject hook between tool calls or loop steps. | Add a per-tab pending-steer buffer drained at safe boundaries (between tool calls / loop iterations), emitting `chat:steerStatus` (`injected` or `fallback_queued`). |

---

## 2. Business Requirements

### 2.1 High Level Process Map

The diagrams below illustrate the use cases and end-to-end cross-functional flow for **Mid-Turn Steer** and **FIFO Message Queue**.

![Use Case Diagram](diagrams/use-case.png)
*[Edit in draw.io](diagrams/use-case.drawio)*

![Business Flow Diagram](diagrams/business-flow.png)
*[Edit in draw.io](diagrams/business-flow.drawio)*

### 2.2 List of User Stories / Use Cases

| # | ID | Story / Use Case | Priority | Source Ticket |
|---|----|------------------|----------|---------------|
| 1 | US-01 | As a developer, I want the chat input to remain active while a turn is running and clearly distinguish between **Steer (current turn)** and **Queue (next turn)** so that I never lose momentum or accidentally trigger the wrong action. | MUST HAVE | SA4E-482 |
| 2 | US-02 | As a developer, I want to send supplemental instructions (with optional context chips and attachments) into the currently running turn at a safe boundary so that the AI adjusts course without stopping or starting a redundant turn. | MUST HAVE | SA4E-482 |
| 3 | US-03 | As a developer, I want to see the exact delivery status of each steered message (`Pending injection`, `Injected into turn`, or `Moved to queue`) so that I know whether the AI has actually applied my update in the active turn. | MUST HAVE | SA4E-482 |
| 4 | US-04 | As a developer, I want to add one or more new requests into a visible FIFO message queue while a turn is running so that I can line up follow-up tasks ahead of time. | MUST HAVE | SA4E-482 |
| 5 | US-05 | As a developer, I want to edit, delete, reorder (move up/down), or prioritize (**Send Next**) any queued item before it starts executing so that I stay in control of pending work. | MUST HAVE | SA4E-482 |
| 6 | US-06 | As a developer, I want the first queued item to start automatically when the current turn finishes normally, and for the queue to **pause** (not auto-run) when I click **Stop / Cancel**, so that cancelled work never triggers unwanted follow-up turns. | MUST HAVE | SA4E-482 |
| 7 | US-07 | As a developer, I want to resume or clear a paused queue (and keep queues isolated per chat tab) so that multi-tab workflows remain predictable and safe. | SHOULD HAVE | SA4E-482 |

---

### 2.3 Details of User Stories

---

#### Business Flow

**Step 1:** User submits a prompt on a normal Chat Panel tab; Turn A begins executing (`tabRunning[tabId] = true`).

**Step 2:** While Turn A is running, `#chat-input` remains unlocked. The UI displays two distinct send modes/actions: **Steer (Add to Current Turn)** and **Queue (Send After Turn)**.

**Step 3 (Steer Path):** User types supplemental guidance (optionally attaching context chips/files) and chooses **Steer**. The webview appends a steer bubble attached to Turn A with badge `Pending injection` and sends `chat:steerMessage`.

**Step 4:** The extension host validates the message, preserves its text/context/attachments, and buffers it in the active tab's pending-steer buffer.

**Step 5:** At the next safe boundary inside `runStreamLoopTurn` (between tool calls or stream-loop steps), the engine drains buffered steer messages, injects them into Turn A's active context, and emits `chat:steerStatus` (`status: "injected"`). The UI updates the badge to `Injected into turn`.

**Step 6 (Steer Fallback):** If Turn A finishes before a safe boundary is reached, the un-injected steer message is automatically promoted to the head of the tab's FIFO queue (or surfaced as `fallback_queued`) with badge `Moved to queue`, ensuring no user input is lost.

**Step 7 (Queue Path):** User types a new request and chooses **Queue**. The webview sends `chat:queueAdd`. The extension host appends the item to the tab's FIFO queue store and broadcasts `chat:queueState`. The UI shows the Queue Panel with total count, FIFO index (`#1..#N`), status (`Active` or `Paused`), and summarized text.

**Step 8 (Queue Management):** Before an item starts executing, the user may **Edit**, **Delete**, **Move Up / Down**, or click **Send Next** (moves item to index `#1`). Each operation updates the extension-host store and re-syncs `chat:queueState`.

**Step 9 (Normal Turn Completion):** When Turn A completes normally (`stopReason` ≠ cancelled) and the queue is `active` and non-empty, the extension host dequeues item `#1` and starts Turn B automatically.

**Step 10 (Stop / Cancel):** If the user clicks **Stop / Cancel** during Turn A, the extension host aborts **only** Turn A and sets the tab's queue status to `paused`. All queued items are preserved untouched and the UI shows a `Queue paused` banner with **Resume** and **Clear** actions.

> **Note:** All steer buffers, queue items, and pause states are strictly keyed by `tabId`. Actions in Tab A never affect Tab B.

---

#### STORY 1 (US-01): Active Input & Explicit Steer vs Queue Controls

> As a developer, I want the chat input to remain active while a turn is running and clearly distinguish between **Steer (current turn)** and **Queue (next turn)** so that I never lose momentum or accidentally trigger the wrong action.

**Requirement Details:**
1. On normal user tabs (`!tab.parentTabId`), `#chat-input` and send controls stay enabled whenever a turn is running.
2. On subagent tabs (`tab.parentTabId` present), input stays disabled/read-only as required by SA4E-411.
3. While idle (no running turn), default send (`Enter` / click Send) behaves exactly as today (`chat:userMessage`).
4. While a turn is running, the composer displays clear visual distinction between **Steer (Current Turn)** and **Queue (Next Turn)** (e.g., split button / mode toggle with explicit label + tooltip showing keyboard shortcuts).
5. Recommended default shortcut mapping (configurable/adjustable in FSD/UI design):
   - **Steer** (inject into active turn): explicit **Steer** button / `Ctrl+Enter` (or `Alt+Enter`)
   - **Queue** (append to FIFO queue): explicit **Queue** button / `Enter`
   - Final default binding for `Enter` during a running turn must be clearly indicated in the composer placeholder and button tooltip so users never guess.

**Acceptance Criteria:**
1. **Given** a normal tab has an active running turn, **when** the user clicks inside `#chat-input`, **then** the user can type text, add `#` context chips, and attach files without the input being locked.
2. **Given** a normal tab has an active running turn, **when** the user views the send area, **then** two distinct actions/labels are visible: one for **Steer (current turn)** and one for **Queue (next turn)** with tooltip/shortcut hints.
3. **Given** a subagent read-only tab (`parentTabId` set) is open, **when** the user views the composer, **then** input remains disabled with the existing read-only notice and only **Stop** is active.
4. **Given** the tab is idle (`tabRunning[tabId] === false`), **when** the user presses `Enter` or clicks Send, **then** the message is sent immediately as a normal `chat:userMessage`.

**UI Specifications:**

| No. | Name | Type | Required | Description | Note |
|-----|------|------|----------|-------------|------|
| 1 | `#chat-input` | ContentEditable Input | Yes | Remains editable during active turns on normal tabs | Placeholder updates to hint active-turn Steer/Queue shortcuts |
| 2 | Primary Send / Queue Button | Button / Split Button | Yes | Default action during active turn (Queue or configured mode) | Displays tooltip with shortcut |
| 3 | Steer Button / Dropdown Option | Button / Menu Item | Yes | Sends `chat:steerMessage` for the currently active turn | Visually differentiated icon/label (e.g., arrow-in / lightning icon) |

**Validation Rules:**
- Empty text with zero attachments cannot be submitted in either mode.
- Read-only subagent tabs reject both Steer and Queue commands in both webview and extension host.

**Error Handling:**
- If user submits Steer when the turn has just ended, extension host falls back gracefully to starting a normal turn or promoting to Queue (no dropped message).

---

#### STORY 2 (US-02): Mid-Turn Steer / Inject with Context & Attachments

> As a developer, I want to send supplemental instructions (with optional context chips and attachments) into the currently running turn at a safe boundary so that the AI adjusts course without stopping or starting a redundant turn.

**Requirement Details:**
1. Submitting a Steer message sends `chat:steerMessage` carrying `steerId`, `tabId`, `text`, optional `context` (`ContextItem[]`), and optional `attachments` (`AttachmentItem[]`).
2. The extension host resolves/enriches context items and forwards attachments (fixing the current `handleCore` gap where `attachments` are omitted).
3. Steer messages are buffered per `tabId` and drained at the next **safe boundary** in `runStreamLoopTurn` (between completed tool calls or stream-loop iterations).
4. Injected steer content is appended to the **same active turn's** conversation/prompt context — no new user turn is created and prior turn context is preserved.
5. Multiple steer messages submitted before the next safe boundary are injected in submission order (FIFO within the steer buffer).
6. Sending a steer message must **not** overwrite the active turn's `tabRunning` state, cancel its `AbortController`, or reset its turn timer.

**Data Fields:**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| `steerId` | string (UUID) | Yes | Unique ID for tracking delivery status updates | `"steer-8f3a1..."` |
| `tabId` | string | Yes | Owning chat tab ID | `"tab-uuid-123"` |
| `text` | string | Yes | Supplemental note/instruction (or `"(attached files)"`) | `"Use strict TypeScript types"` |
| `context` | `ContextItem[]` | No | Optional context chips attached to the steer | `[{ type: "file", label: "index.ts", path: "..." }]` |
| `attachments` | `AttachmentItem[]` | No | Optional image/file attachments | `[{ name: "mock.png", type: "image/png", ... }]` |
| `createdAt` | string (ISO-8601) | Yes | Submission timestamp | `"2026-12-26T21:40:00Z"` |

**Acceptance Criteria:**
1. **Given** Turn A is actively running tool calls, **when** the user submits a Steer message `"Focus only on backend/src"`, **then** the extension buffers it without aborting Turn A or spawning a second turn.
2. **Given** Turn A reaches the next safe boundary (after the current tool call / loop step finishes), **when** pending steer messages exist for `tabId`, **then** the engine injects them into Turn A's context and continues Turn A using the updated instructions.
3. **Given** a Steer message includes a context chip or image attachment, **when** it is injected into Turn A, **then** the context/attachment payload is preserved (not dropped) when building the next prompt step.
4. **Given** two Steer messages S1 and S2 are submitted before the next safe boundary, **when** the boundary is reached, **then** both are injected in order `[S1, S2]`.

**Validation Rules:**
- Reject empty steer payload (no trimmed text and no attachments).
- Reject steer submission for invalid or read-only subagent `tabId`.
- Enforce maximum steer buffer size per turn (default `10` pending steers; excess rejected with clear inline warning or routed to queue with user notice).

**Error Handling:**
- If injection fails due to context-window pressure or serialization error, emit `chat:steerStatus` with `status: "failed"` and reason, keeping the message visible with a quick **Move to Queue / Retry** action.
- If Turn A finishes naturally before the steer message could be injected, automatically move the steer message into the FIFO queue (`status: "fallback_queued"`) rather than discarding it.

---

#### STORY 3 (US-03): Steer Delivery Status Visibility

> As a developer, I want to see the exact delivery status of each steered message (`Pending injection`, `Injected into turn`, or `Moved to queue`) so that I know whether the AI has actually applied my update in the active turn.

**Requirement Details:**
1. Steered messages render visually attached to / inside the active turn (distinct styling/indent/label from a normal top-level user turn).
2. Each steer bubble displays a live status badge updated by `chat:steerStatus` events from the extension host:
   - `pending` → `"Waiting for next step…"` / `"Pending injection"`
   - `injected` → `"Injected into turn"` (with optional timestamp or step note)
   - `fallback_queued` → `"Turn ended first — moved to queue"`
   - `failed` → `"Not injected"` (with error tooltip + Retry/Queue button)
3. Users can **cancel/remove** a `pending` steer message before it is injected (best-effort if not yet drained).

**Acceptance Criteria:**
1. **Given** the user submits a Steer message while Turn A is mid-tool-call, **when** the bubble renders, **then** it displays a `"Steered into current turn"` marker and a `"Pending injection"` badge.
2. **Given** the engine drains and injects that steer message at a safe boundary, **when** `chat:steerStatus(status: "injected")` arrives in the webview, **then** the badge updates in-place to `"Injected into turn"` within the same turn without duplicating the bubble.
3. **Given** Turn A finishes before the steer message is drained, **when** `chat:steerStatus(status: "fallback_queued")` arrives, **then** the badge updates to `"Moved to queue"` and the item appears in the Queue Panel.

---

#### STORY 4 (US-04): Add Requests to Visible FIFO Message Queue

> As a developer, I want to add one or more new requests into a visible FIFO message queue while a turn is running so that I can line up follow-up tasks ahead of time.

**Requirement Details:**
1. Submitting a request in **Queue** mode sends `chat:queueAdd` carrying `tabId`, `text`, optional `context`, and optional `attachments`.
2. The extension host assigns a unique `queueItemId`, appends the item to the tail of the `tabId`'s FIFO queue, and emits `chat:queueState` to the webview.
3. The webview renders a compact, collapsible **Queue Panel** docked above the chat composer whenever the queue has ≥ 1 item (or is paused with remaining items).
4. The Queue Panel header displays:
   - Item count badge (e.g., `Queue (3)`)
   - Queue status pill (`Waiting` / `Paused`)
5. Each queue row displays:
   - FIFO position (`#1`, `#2`, `#3`)
   - Truncated text summary (with full text available on expand/edit)
   - Context/attachment count indicator if present
   - Action controls (Edit, Move Up, Send Next, Delete)

**Data Fields:**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| `id` | string (UUID) | Yes | Unique queue item ID | `"q-item-42a9..."` |
| `tabId` | string | Yes | Owning chat tab ID | `"tab-uuid-123"` |
| `text` | string | Yes | Queued prompt text | `"Write unit tests for queue store"` |
| `context` | `ContextItem[]` | No | Context chips attached at enqueue time | `[]` |
| `attachments` | `AttachmentItem[]` | No | Image/file attachments preserved until dequeue | `[]` |
| `enqueuedAt` | string (ISO-8601) | Yes | Creation timestamp | `"2026-12-26T21:41:00Z"` |
| `source` | `"user" \| "steer_fallback"` | Yes | Origin of queued item | `"user"` |

**Acceptance Criteria:**
1. **Given** Turn A is running, **when** the user queues Q1 and then Q2, **then** the Queue Panel shows count `2` in FIFO order: `#1 Q1`, `#2 Q2`.
2. **Given** Q1 contains a context chip and an image attachment, **when** Q1 is stored and later dequeued to start Turn B, **then** Turn B receives Q1's exact text, context, and attachments without leaking them to Turn A or Q2.
3. **Given** the user switches from Tab A (2 queued items) to Tab B (0 queued items), **when** Tab B renders, **then** Tab B's Queue Panel is hidden and Tab A's queue remains intact.

**Validation Rules:**
- Maximum queue capacity per tab: default `20` items (configurable). Attempting to enqueue beyond capacity returns a clear error toast without losing draft input in `#chat-input`.
- Draft input clears only after the extension accepts `chat:queueAdd` (or optimistically restores on error).

---

#### STORY 5 (US-05): Manage Queued Requests (Edit, Delete, Reorder, Send Next)

> As a developer, I want to edit, delete, reorder (move up/down), or prioritize (**Send Next**) any queued item before it starts executing so that I stay in control of pending work.

**Requirement Details:**
1. **Edit:** Opens an inline editor for the queued item's text (preserving attached context/attachments unless removed). Saving dispatches `chat:queueUpdate`.
2. **Delete / Cancel Item:** Removes the queued item immediately via `chat:queueRemove` and re-indexes remaining items.
3. **Move Up / Reorder:** Moves an item up/down one position in the queue via `chat:queueReorder`.
4. **Send Next (Prioritize):** Promotes any item (`#2..#N`) directly to position `#1` so it executes immediately after the active turn completes.
5. **Race-Condition Guard:** If the user tries to edit/delete an item at the exact instant the extension host dequeues it to start a turn, the extension host rejects the stale mutation with `QUEUE_ITEM_ALREADY_STARTED` and re-syncs the latest `chat:queueState`.

**Acceptance Criteria:**
1. **Given** the queue contains `[#1 Q1, #2 Q2, #3 Q3]`, **when** the user edits Q2's text and saves, **then** Q2's updated text is stored on the extension host and reflected in the Queue Panel without changing its FIFO position.
2. **Given** the queue contains `[#1 Q1, #2 Q2, #3 Q3]`, **when** the user clicks **Move Up** on Q3, **then** the order becomes `[#1 Q1, #2 Q3, #3 Q2]`.
3. **Given** the queue contains `[#1 Q1, #2 Q2, #3 Q3]`, **when** the user clicks **Send Next** on Q3, **then** the order becomes `[#1 Q3, #2 Q1, #3 Q2]`.
4. **Given** the queue contains `[#1 Q1, #2 Q2]`, **when** the user deletes Q1, **then** only `[#1 Q2]` remains and Q1 never executes.
5. **Given** Q1 just transitioned to active execution when the user clicks Delete on Q1, **when** the host receives `chat:queueRemove(Q1)`, **then** the host returns a non-fatal notice (`"Item has already started executing"`) and does not crash or corrupt the remaining queue.

---

#### STORY 6 (US-06): Auto-Dequeue on Normal Completion & Safe Pause on Stop

> As a developer, I want the first queued item to start automatically when the current turn finishes normally, and for the queue to **pause** (not auto-run) when I click **Stop / Cancel**, so that cancelled work never triggers unwanted follow-up turns.

**Requirement Details:**
1. **Normal Completion:** When Turn A completes normally (without user cancellation) and the tab's queue status is `active` and non-empty, the extension host atomically dequeues item `#1`, emits the updated `chat:queueState`, appends the user bubble for item `#1`, and starts Turn B.
2. **User Stop / Cancel:** When the user clicks **Stop** (`chat:cancelStream` or direct `cancel` command):
   - Abort **only** the currently executing turn scope for `tabId` (do NOT abort or drop queued items).
   - Transition the tab's queue status to `paused` (if the queue has ≥ 1 item).
   - Emit `chat:queueState` with `status: "paused"` so the webview displays a clear banner: `"Queue paused — turn was stopped."`
3. **Error Completion:** If Turn A fails with a fatal error while items are queued, pause the queue by default (do not blindly cascade failing turns) and let the user click **Resume** or **Clear** (configurable future option).
4. **Queue State Isolation:** `TurnAbortRegistry` / turn runner must distinguish cancelling the **active** turn from clearing queued items.

**Acceptance Criteria:**
1. **Given** Turn A is running and the queue is `active` with `[#1 Q1, #2 Q2]`, **when** Turn A completes normally, **then** Q1 is automatically dequeued and starts as Turn B, leaving `[#1 Q2]` in the queue.
2. **Given** Turn A is running and the queue is `active` with `[#1 Q1, #2 Q2]`, **when** the user clicks **Stop**, **then** Turn A stops immediately, Q1 and Q2 remain intact in the queue, queue status becomes `paused`, and Q1 does **not** start automatically.
3. **Given** Turn A stops with an unhandled error while `[#1 Q1]` is queued, **when** the error state is emitted, **then** the queue transitions to `paused` so Q1 does not auto-run blindly over a broken state.

---

#### STORY 7 (US-07): Resume / Clear Paused Queue & Multi-Tab Isolation

> As a developer, I want to resume or clear a paused queue (and keep queues isolated per chat tab) so that multi-tab workflows remain predictable and safe.

**Requirement Details:**
1. When a tab's queue is `paused`, the Queue Panel shows **Resume Queue** (runs `#1` immediately if the tab is idle, or switches state back to `active` if a turn is running) and **Clear Queue** (removes all pending items after lightweight confirmation if count > 1).
2. Clicking **Clear Chat History** for a tab clears that tab's queue and pending steer buffer.
3. Closing a tab clears that tab's queue and pending steer buffer without affecting any other open tab.

**Acceptance Criteria:**
1. **Given** Tab A's queue is `paused` with `[#1 Q1, #2 Q2]` and Tab A is idle, **when** the user clicks **Resume Queue**, **then** queue status becomes `active`, Q1 dequeues immediately and starts executing, and Q2 remains queued.
2. **Given** Tab A's queue is `paused` with `[#1 Q1, #2 Q2]`, **when** the user clicks **Clear Queue**, **then** the queue becomes empty (`0` items) and the Queue Panel collapses/hides.
3. **Given** Tab A and Tab B both have running turns and queued items, **when** the user clicks **Stop** on Tab A, **then** only Tab A's turn stops and Tab A's queue pauses; Tab B continues running normally.

---

## 3. Business Rules

| Rule ID | Rule Name | Description |
|---------|-----------|-------------|
| BR-01 | Safe-Boundary Injection | Steer messages are injected **only** at safe boundaries (between completed tool calls or stream-loop iterations). An actively executing tool call must never be abruptly killed to inject a steer message. |
| BR-02 | FIFO Ordering Guarantee | Both pending steer buffers and message queues preserve strict FIFO order unless explicitly reordered by a user action (`move up/down` or `send next`). |
| BR-03 | No Silent Message Drop | If an active turn finishes before a buffered steer message is injected, the message MUST be promoted to the queue (`fallback_queued`) rather than discarded. |
| BR-04 | Pause on Stop/Cancel | Clicking **Stop / Cancel** MUST pause the tab's queue (preserving all pending items) and MUST NOT auto-execute the next queued item. |
| BR-05 | Pause on Fatal Error | If an active turn terminates with a fatal error, the tab's queue pauses to avoid cascading failures until the user explicitly resumes. |
| BR-06 | Strict Tab Isolation | Steer buffers, FIFO queues, and queue pause states are keyed by `tabId`. Operations or cancellations on Tab A never affect Tab B. |
| BR-07 | Subagent Read-Only Enforcement | Tabs with `parentTabId` (subagent worker tabs) reject all user send, steer, and queue actions in both webview and extension host. |
| BR-08 | Atomic Dequeue Mutation Guard | Once an item is dequeued and starts executing, edit/delete/reorder requests targeting that item ID must be rejected gracefully with `QUEUE_ITEM_ALREADY_STARTED`. |

---

## 4. Dependencies

| Dependency | Type | Related Ticket | Description |
|------------|------|----------------|-------------|
| Chat Panel Webview (`extension/webview-assets/chat/`) | Internal / UI | SA4E-391, SA4E-454 | Composer (`chat-input.js`), send pipeline (`chat-send.js`), message inbox (`chat-inbox.js`), tab state (`chat-tabs.js`). |
| Extension Message Protocol (`extension/src/chat-panel/message-protocol.ts`) | Internal / IPC | KSA-210, KSA-230 | Typed postMessage contract between webview and extension host. |
| PiWorkflowAdapter Turn Runner (`adapter-turn-runner.ts`, `adapter-turn-abort.ts`) | Internal / Engine | SA4E-445, SA4E-454 | Existing FIFO turn serializer and per-tab abort registry. |
| Session Stream Loop (`session-turn-stream-loop.ts`) | Internal / Engine | CHAT-LOOP-CONT, SA4E-445 | Safe-boundary point where pending steer messages are drained and injected. |
| Subagent Read-Only Lock | Internal / Governance | SA4E-411 | Ensures worker tabs remain read-only (`isSubagentTab`). |
| Knowledge Base (MCP `memory` module) | Infrastructure | N/A | Currently returning HTTP 503 during BRD creation — does not block SA4E-482 feature implementation, only doc ingestion. |

---

## 5. Stakeholders

| Role | Name / Team | Responsibility | Source |
|------|-------------|----------------|--------|
| End User / Developer | Extension users | Uses Chat Panel for long-running SDLC/coding turns | SA4E-482 |
| Product Owner | To be confirmed | Confirms UX defaults (e.g., `Enter` vs `Ctrl+Enter` shortcut while running) | SA4E-482 |
| BA Agent | AI SDLC Pipeline | Authored BRD and diagrams | Pipeline |
| Engineering (Extension) | DEV Agent / Extension Team | Implements webview UI, protocol, queue store, and safe-boundary steer hook | Pipeline |
| QA Team | QA Agent | Authors STP/STC and validates unit + E2E tests for steer and queue flows | Pipeline |

---

## 6. Risks and Assumptions

### 6.1 Risks

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| **Race condition on dequeue vs edit/delete:** User edits Q1 at the exact moment Turn A finishes and dequeues Q1. | Medium | Medium | Implement atomic dequeue in the extension-host queue store (single source of truth); return `QUEUE_ITEM_ALREADY_STARTED` and emit refreshed `chat:queueState`. |
| **Mid-turn steer lost if Turn A completes before safe boundary:** User expects steer to apply to Turn A but Turn A already returned final answer. | Medium | Medium | Automatically promote un-injected steers to queue head (`fallback_queued`) and update the bubble badge to `"Turn ended first — moved to queue"`. |
| **Unintended shortcut confusion:** Users habitually press `Enter` and accidentally steer when they meant to queue (or vice versa). | Medium | High | Provide clear visual labels on buttons, live shortcut hint inside the composer placeholder while running, and allow instant **Cancel pending** (steer) or **Delete/Edit** (queue). |
| **Context window overflow from large steer attachments:** Injecting extra files/images mid-turn exceeds model context budget. | High | Medium | Validate/reuse existing context pressure checks before injection; if injection cannot fit safely, emit `failed` status with option to move the item to the queue (where compaction/fresh turn handling applies). |
| **File-size standard violation during refactor:** Adding queue/steer logic directly to `chat-send.js` or `adapter-turn-runner.ts` pushes files over 200 lines. | Low | High | Decompose into focused modules (e.g., `chat-queue.js`, `turn-queue-store.ts`, `turn-steer-buffer.ts`) adhering to the 200-line/file, 20-SLOC/function repo standard. |
| **Terminology confusion with `chat-steering.js`:** Developers mistakenly edit rules-steering code instead of mid-turn steer code. | Low | Medium | Document distinction explicitly in BRD/FSD/TDD and use unambiguous naming (`turnSteer` / `steerMessage`) for mid-turn injection. |

### 6.2 Assumptions

- Normal chat turns run through `PiWorkflowAdapter.invokeChat()` / `runStreamLoopTurn()`. Legacy fallback paths (if any) will either support the same queue store and promote steers to queue, or surface a clear `"Steer not supported on legacy turn — queued instead"` notice.
- Exact default keyboard shortcut binding (`Enter` = Queue vs `Enter` = Steer during an active turn) will be finalized in FSD/UI specification; both actions MUST always be clickable via explicit UI controls.
- Queue state lives in extension-host RAM keyed by `tabId` for v1.0; surviving full VS Code restarts is out of scope unless requested in a follow-up ticket.
- Unit and E2E tests (Acceptance Criterion #6 in SA4E-482) will run inside the existing extension test suite.

---

## 7. Non-Functional Requirements

| Category | Requirement | Target / Details |
|----------|-------------|------------------|
| Performance | UI responsiveness on Steer / Queue actions | Webview reflects `Pending injection` bubble or updated Queue Panel row in **≤ 100 ms** (optimistic or local IPC round-trip). |
| Performance | Dequeue transition latency | After Turn A finishes normally, Turn B starts within **≤ 500 ms** (excluding LLM TTFT). |
| Reliability | Zero silent message loss | **0%** of accepted steer or queue messages dropped across turn boundaries (auto-fallback to queue if turn ends before steer injection). |
| Reliability | Safe Stop/Cancel guarantee | **100%** of Stop/Cancel actions during a running turn with queued items result in `queueStatus = "paused"` with zero unintended follow-up turns. |
| Scalability | Queue and steer capacity limits | Support at least **20** queued items and **10** pending steer items per tab without UI lag or memory leaks; clean up immediately on `tab:close`. |
| Usability | Visual clarity & discoverability | Steer vs Queue actions visually distinct during running turns with tooltips and accessible `aria-label` attributes; Queue Panel supports keyboard navigation for edit/delete actions. |
| Maintainability | Code & architecture standards | New/modified TS modules follow repo standard (**≤ 200 lines/file**, **≤ 20 logical SLOC/function**), zero `any` leaks in `message-protocol.ts`. |
| Security / Safety | Attachment & input isolation | Attachments/images are scoped strictly to their owning turn/item ID and cleared immediately after turn settlement (`clearTurnState`). |

---

## 8. Related Tickets

| Ticket Key | Summary | Status | Type | Relationship |
|------------|---------|--------|------|--------------|
| SA4E-482 | Chat Panel: Bổ sung thông tin cho turn đang chạy và thêm yêu cầu mới vào hàng đợi | In Progress | Story | Main ticket |
| SA4E-454 | Chat Panel running state, turn abort isolation, model switch & retry handling | Related | Story | Existing `TurnAbortRegistry` and `tabRunning` foundation |
| SA4E-445 | Serialized turn runner (FIFO Promise chain) & sub-agent orchestration | Related | Story | Existing `adapter-turn-runner.ts` foundation |
| SA4E-411 | Subagent read-only tab enforcement | Related | Story | Governs `isSubagentTab` lock |
| SA4E-391 | Cross-tab stream routing & multimodal image attachments | Related | Story | Existing `originTabId` and per-turn image isolation |
| KSA-240 | Steering Rules ("Included Rules") & hook badges (`chat-steering.js`) | Related | Story | Naming disambiguation (rules steering vs mid-turn steer) |

---

## 9. Appendix

### 9.1 Glossary

| Term | Definition |
|------|------------|
| **Active Turn** | The single chat/agent turn currently executing in a given tab (`tabRunning[tabId] === true`). |
| **Mid-Turn Steer / Inject** | Sending supplemental text, context, or attachments into an **already running turn** without aborting it or creating a new turn. |
| **Safe Boundary** | A deterministic pause point inside the turn execution loop (after a tool call completes or between stream-loop iterations) where injecting extra context will not corrupt tool-call pairing or abort active I/O. |
| **FIFO Message Queue** | First-In, First-Out ordered list of pending user requests waiting to run sequentially after the active turn completes. |
| **Send Next** | Queue action that promotes a queued item from index `#2..#N` directly to index `#1` (head of the queue). |
| **Queue Paused** | State where pending items remain safely stored in the queue, but auto-dequeue is disabled until the user explicitly clicks **Resume**. |
| **Steering Rules (KSA-240)** | Repository/project instruction files (e.g., `AGENTS.md`, `GEMINI.md`) rendered by `chat-steering.js`. Distinct from mid-turn chat steering. |

### 9.2 Reference Documents & Codebase Files

| Document / File | Location |
|-----------------|----------|
| BRD Template | `documents/templates/BRD-TEMPLATE.md` |
| Webview Input & Bindings | `extension/webview-assets/chat/chat-input.js` |
| Webview Send & Working State | `extension/webview-assets/chat/chat-send.js` |
| Webview Message Inbox | `extension/webview-assets/chat/chat-inbox.js` |
| Webview Rules Steering (KSA-240) | `extension/webview-assets/chat/chat-steering.js` |
| IPC Message Protocol | `extension/src/chat-panel/message-protocol.ts` |
| Extension Message Handler | `extension/src/chat-panel/message-handler.ts` |
| User Message Handler | `extension/src/chat-panel/message-handler/user-message.ts` |
| Message Routing | `extension/src/chat-panel/message-routing.ts` |
| Adapter Session Turns | `extension/src/pi-workflow/pi-workflow-adapter/adapter-session-turns.ts` |
| Serialized Turn Runner | `extension/src/pi-workflow/pi-workflow-adapter/adapter-turn-runner.ts` |
| Per-Tab Abort Registry | `extension/src/pi-workflow/pi-workflow-adapter/adapter-turn-abort.ts` |
| Session Turn Loop | `extension/src/pi-workflow/pi-workflow-adapter/adapter-session-turn-loop.ts` |
| Stream Loop Turn Runner | `extension/src/pi-workflow/pi-workflow-adapter/session-turn-stream-loop.ts` |

### 9.3 Diagram Index

| Diagram | Type | Draw.io Source | PNG Export Path | Status |
|---------|------|----------------|-----------------|--------|
| Use Case Diagram | UML Use Case | `documents/SA4E-482/diagrams/use-case.drawio` | `documents/SA4E-482/diagrams/use-case.png` | Draw.io XML validated; PNG export blocked in sandbox (see SM report) |
| Business Flow Diagram | Cross-Functional Swimlane | `documents/SA4E-482/diagrams/business-flow.drawio` | `documents/SA4E-482/diagrams/business-flow.png` | Draw.io XML validated; PNG export blocked in sandbox (see SM report) |

### 9.4 Traceability Notes

- **KB Ingestion Note:** At the time of drafting, MCP KB endpoints (`mem_search` / `mem_ingest`) returned HTTP 503 (`memory` module error). Document is stored on disk at `documents/SA4E-482/BRD.md` and should be ingested into KB once the `memory` module recovers.
- **Next Step:** Hand off to **SA4E-482 FSD** (Phase 2 — Specification) to define exact IPC schemas, shortcut bindings, `turn-queue-store` & `turn-steer-buffer` architecture, and UI wireframes.
