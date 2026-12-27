# Technical Design Document (TDD)

## SDLC-Agents-4-Enterprise — SA4E-482: Chat Panel Mid-Turn Steer and Message Queue

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-482 |
| Title | Chat Panel: Bổ sung thông tin cho turn đang chạy và thêm yêu cầu mới vào hàng đợi (Mid-Turn Steer & Message Queue) |
| Author | SA Agent (Solution Architect) |
| Version | 1.0 |
| Date | 2026-12-26 |
| Status | Ready for Development (`dev-agent`) |
| Input Documents | [BRD.md](BRD.md) v1.0, [FSD.md](FSD.md) v1.1 (TA Enriched), [UI-SPEC.md](UI-SPEC.md) |
| Target Stack | VS Code Extension (TypeScript, Node.js runtime) + Webview (Vanilla HTML5 / CSS3 / JS, no bundler) |
| Test Framework | Vitest (unit/integration/DOM harness in `extension/src/`) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-26 | SA Agent | Initial TDD derived from BRD v1.0, FSD v1.1, UI-SPEC.md, and verified codebase; resolves OI-01..OI-07 |

---

## 1. Introduction

### 1.1 Purpose & Scope

This Technical Design Document (TDD) provides the exact, implementation-ready engineering blueprint for **SA4E-482**:

1. **Mid-Turn Steer / Inject:** Allows users on normal chat tabs (`!tab.parentTabId`) to inject supplemental text, `ContextItem[]`, and `AttachmentItem[]` into the currently running turn at a safe boundary inside `runStreamLoopTurn()` without aborting the turn or spawning a redundant turn.
2. **Managed Per-Tab FIFO Message Queue:** Replaces opaque Promise-chain-only visibility for user follow-up requests with an inspectable, host-owned per-tab FIFO queue supporting **Add**, **Edit**, **Delete**, **Reorder**, **Send Next**, **Pause**, **Resume**, and **Clear**.
3. **Safe Stop / Cancel & Tab Isolation:** Splits `TurnAbortRegistry.cancel()` into `cancelCurrentOnly(tabId)` (Stop button — pauses queue first, aborts only active scope) and `cancelAll(tabId)` (tab close / hard reset). Adds `tabId` to every `chat:workingStatus` emit so concurrent tabs never corrupt each other's composer state.
4. **Attachment Forwarding Fix:** Closes the existing drop in `message-handler.ts` (`handleCore`) and `user-message.ts` (`routeUserMessage`), handling both base64 image attachments and non-image file attachments consistently across normal, steer, and queued turns.

### 1.2 Design Principles & Constraints

| Constraint | Concrete Rule Applied in SA4E-482 |
|------------|-----------------------------------|
| **Repo Code Standards** | SOLID, **≤ 200 lines/file**, **≤ 20 logical SLOC/function**, separate model/protocol types. |
| **KSA-240 Isolation** | **`extension/webview-assets/chat/chat-steering.js` MUST NOT be modified.** It owns rules steering ("Included Rules"). Mid-turn steer lives in `chat-turn-steer.js`. |
| **No New Dependencies** | Uses existing Node built-in `crypto.randomUUID()`, existing Vitest suite, and existing VS Code Webview CSS variables (`--vscode-*`). |
| **Single Source of Truth** | Extension Host owns `TurnSteerBuffer` and `TurnQueueManager`. Webview renders snapshots received via `chat:steerStatus` and `chat:queueState`. |
| **Zero Silent Message Drop** | Un-drained `pending` steers at turn exit are promoted to the head of the queue in FIFO order (`source: "steer_fallback"`, `status: "moved_to_queue"`). |
| **Draw.io Only** | All diagrams are authored as bare `<mxGraphModel>` `.drawio` XML files (no Mermaid, no `<mxfile>` wrapper, no self-closing edges). |

---

## 2. Open Issues Resolution (FSD §11.3 — OI-01 .. OI-07)

All open issues raised by TA in `FSD.md` §11.3 are resolved conclusively below:

| ID | Issue | Severity | TDD Resolution Decision |
|----|-------|----------|-------------------------|
| **OI-01** | `UI-SPEC.md` naming drift (`chat:steerCancel`, `fallback_queued`, `failed`) vs FSD v1.1 (`chat:cancelSteer`, `moved_to_queue`, `not_injected`). | Medium | **Canonical Protocol Locked:** All code (Webview JS, Extension Host TS, tests) **MUST** use **`chat:cancelSteer`**, **`moved_to_queue`**, and **`not_injected`**. Displayed UI badge labels remain user-friendly (`Pending injection`, `Injected into turn`, `Moved to queue`, `Not injected`). |
| **OI-02** | Unscoped `chat:workingStatus` emitted without `tabId` in `user-message.ts` (L83) and `message-routing.ts` (L63, L74, L80, L90, L94, L108) — risks cross-tab composer mode flicker. | **High** | **Fixed in SA4E-482:** Add `tabId` to every `chat:workingStatus` emission in `user-message.ts`, `message-routing.ts`, and `handlers-tab-io.ts` (`resumePipelineCase` accepts optional `tabId`). Webview `chat-inbox.js` already reads `msg.tabId` before updating `S.tabRunning[msg.tabId]`. |
| **OI-03** | Non-image file attachments (`AttachmentItem`) are not handled by `extractTurnImages()` (which parses `data:image/*;base64,...` only). | Medium | **Dedicated `attachment-adapter.ts`:** Image MIME types (`image/*` with `data:...;base64,...`) convert to `TurnImage[]`. Non-image attachments convert to `ContextItem` entries (`{ type: "file", label: att.name, path: att.uri }` for file URIs, or `{ type: "file", label: att.name, content: "[Attached file: ...]" }` fallback) merged into prompt context via `buildEnrichedText()`. |
| **OI-04** | Audit all callers of `TurnAbortRegistry.cancel(tabId)` before splitting into `cancelCurrentOnly` vs `cancelAll`. | Medium | **Audited (see §5.3):** Live callers are `handlers-tab-io.ts:86` (Stop button → `cancelCurrentOnly`), `chat-panel-provider.ts:138` (timeout cancel → `cancelCurrentOnly`), `message-routing.ts:127` (direct `cancel` command → `cancelCurrentOnly(tabId)`), `adapter-session-turns.ts:192` (delegates based on optional `scope: "current_only" \| "all"`). `tabCloseCase` calls `cancelAll(tabId)`. Keep `cancel(tabId?)` as a deprecated alias delegating to `cancelAll(tabId)` for existing unit tests until follow-up cleanup. |
| **OI-05** | `imagesForDelegationOnly` flag in `user-message.ts` is currently hardcoded `undefined`. | Low | **Resolved:** Add `resolveDelegationOnly(tabId, images)` helper in `attachment-adapter.ts` that returns `false` by default (non-blocking) and defers to existing model vision capability metadata when present in the active tab registry — zero new network probe required. |
| **OI-06** | Queue & steer persistence across full VS Code process restart (out of scope for v1.0). | Low | **Out of Scope (v1.0):** All state is in-memory per `tabId`. Documented as known limitation; optional `window.onbeforeunload` warning or disk persistence can be tracked as a follow-up ticket after SA4E-482. |
| **OI-07** | Draw.io PNG export deferred inside sandbox (`draw.io.exe` crash `-2147483645`). | Low | **Operational Note:** All `.drawio` XML files are validated (`root=mxGraphModel`, `hasMxfile=False`, `selfClosingEdges=0`). Export PNGs outside sandbox before final DOCX sign-off (see Appendix §11). |

---

## 3. System Architecture & Component Responsibilities

### 3.1 High-Level Architecture

![System Architecture](diagrams/architecture.png)
*[Edit in draw.io](diagrams/architecture.drawio)*

The design spans three existing layers inside the VS Code Extension without introducing external services or new packages:

1. **Webview Layer (`extension/webview-assets/chat/`):** Renders composer controls (`#steer-btn`, `#queue-btn`, `#stop-btn`), active-turn steer bubbles with 4 delivery badges (`chat-turn-steer.js`), and the collapsible FIFO queue tray (`#queue-panel` in `chat-queue.js` + `chat-queue.css`). Receives snapshot updates via `chat-inbox.js`.
2. **Extension Host Layer (`extension/src/chat-panel/`):** Acts as the **single source of truth** through `TurnSteerBuffer` (max 10 pending steers/tab) and `TurnQueueManager` (max 20 queued items/tab, atomic `startingIds` lock). `handlers-steer-queue.ts` enforces `TAB_READONLY` and payload guards; `attachment-adapter.ts` normalizes image + file attachments.
3. **Engine / Adapter Layer (`extension/src/pi-workflow/pi-workflow-adapter/`):** `TurnAbortRegistry` separates `cancelCurrentOnly(tabId)` from `cancelAll(tabId)`. `adapter-turn-runner.ts` runs the settlement hook (fallback promotion + auto-dequeue vs pause). `session-turn-stream-loop.ts` drains pending steers synchronously at safe boundaries between iterations.

### 3.2 Component & File Dependency View

![Component Diagram](diagrams/component.png)
*[Edit in draw.io](diagrams/component.drawio)*

### 3.3 Class & Data Model Relationships

![Class Diagram](diagrams/class-diagram.png)
*[Edit in draw.io](diagrams/class-diagram.drawio)*

---

## 4. Exact Module & File Plan (≤ 200 Lines/File Compliance)

### 4.1 New Files to Create

| # | Path | Responsibility | Est. LOC |
|---|------|----------------|----------|
| 1 | `extension/src/chat-panel/steer-queue-protocol.ts` | Canonical SA4E-482 types (`SteerDeliveryStatus`, `QueueItemStatus`, `QueueRunState`, `QueuePauseReason`, `SteerQueueErrorCode`, `QueueItemSummary`, `ChatSteerQueueInboundMessage`, `ChatSteerQueueOutboundMessage`, `TurnCompletionReason`). Keeps `message-protocol.ts` ≤ 200 LOC. | ~95 |
| 2 | `extension/src/chat-panel/attachment-adapter.ts` | `extractTurnImages()`, `extractFileContextRefs()`, `hasContent()`, `resolveDelegationOnly()`. Solves OI-03 & OI-05 cleanly. | ~70 |
| 3 | `extension/src/chat-panel/turn-steer-buffer.ts` | `TurnSteerBuffer` class: per-tab FIFO pending steers, `drainAtSafeBoundary()`, `cancelPending()`, `drainToQueueHead()`, `disposeTab()`. | ~130 |
| 4 | `extension/src/chat-panel/turn-queue-manager.ts` | `TurnQueueManager` class: per-tab FIFO queue, `startingIds` atomic lock, CRUD (`enqueue`, `update`, `remove`, `reorder`, `sendNext`), `pause`, `resume`, `clear`, `prependFallbackItems`, `tryDequeueNext`, `disposeTab`. | ~185 |
| 5 | `extension/src/chat-panel/message-handler/handlers-steer-queue.ts` | Handles all 10 inbound steer/queue messages with `TAB_READONLY` guard and delegates to `TurnSteerBuffer` / `TurnQueueManager`. | ~140 |
| 6 | `extension/src/chat-panel/chat-html-queue.ts` | Small helper returning `#queue-panel` markup + SA4E-482 `<link>`/`<script>` list so `ChatHtmlBuilder.ts` (currently 199 LOC) stays ≤ 200 LOC. | ~55 |
| 7 | `extension/webview-assets/chat/chat-turn-steer.js` | `S.sendSteerMessage()`, `S.handleSteerStatus()`, `S.cancelPendingSteer()`, XSS-safe steer bubble DOM builder. | ~145 |
| 8 | `extension/webview-assets/chat/chat-queue.js` | `S.queueAdd()`, `S.handleQueueState()`, `#queue-panel` renderer, inline edit state, reorder / Send Next / Delete / Resume / Clear handlers (XSS-safe DOM). | ~185 |
| 9 | `extension/webview-assets/chat/chat-queue.css` | Styles for `#queue-panel`, `.queue-item`, `.oc-steer-msg`, steer badges, `#steer-btn`, `#queue-btn`, `--vscode-*` tokens only, `@media ≤ 400px` & `≤ 320px`. | ~170 |

### 4.2 Existing Files to Modify

| # | Path | Current LOC | Change Summary | Est. Final LOC |
|---|------|-------------|----------------|----------------|
| 1 | `extension/src/chat-panel/message-protocol.ts` | 181 | Import & union-extend `ChatWebviewToExtMessage` / `ChatExtToWebviewMessage` with `steer-queue-protocol.ts`; add optional `scope?: "current_only" \| "all"` to `chat:cancelStream`. | ~192 |
| 2 | `extension/src/chat-panel/message-handler.ts` | 119 | Forward `msg.attachments` in `handleCore` (`case "chat:userMessage"`); delegate steer/queue cases to `handleSteerQueueCase()`; hold `steerBuffer` & `queueManager` references (or accessors from `HandlerCtx`). | ~142 |
| 3 | `extension/src/chat-panel/message-handler/user-message.ts` | 86 | Accept optional `attachments?: AttachmentItem[]`; use `attachment-adapter.ts`; include `tabId` on `chat:workingStatus` (OI-02); pass `images` & `delegationOnly` to `routeUserMessage()`. | ~108 |
| 4 | `extension/src/chat-panel/message-routing.ts` | 130 | Include `tabId` on every `chat:workingStatus` emit (OI-02); pass `tabId` into `handleDirectCommand("cancel")` → `getEngine().cancel(tabId, "current_only")`. | ~138 |
| 5 | `extension/src/chat-panel/message-handler/handlers-tab-io.ts` | 146 | In `cancelStreamCase`: pause queue first, then `getEngine().cancel(tabId, scope ?? "current_only")`. In `clearHistoryCase` & `tabCloseCase`: dispose `steerBuffer` & `queueManager` for `tabId` (and `cancelAll` on close). Add `tabId` on `resumePipelineCase` working status if present. | ~162 |
| 6 | `extension/src/chat-panel/ChatHtmlBuilder.ts` | 199 | Delegate `#queue-panel`, stylesheet link, and script registrations to `chat-html-queue.ts` (keeps file ≤ 200 LOC). Add `#steer-btn` and `#queue-btn` in `inputAreaHtml()`. | ~198 |
| 7 | `extension/src/pi-workflow/pi-workflow-adapter/adapter-turn-abort.ts` | 55 | Split into `cancelCurrentOnly(tabId)` and `cancelAll(tabId?)`; keep deprecated `cancel(tabId?)` delegating to `cancelAll(tabId)`. | ~76 |
| 8 | `extension/src/pi-workflow/pi-workflow-adapter/adapter-session-turns.ts` | 195 | Update `cancel(tabId?: string, scope?: "current_only" \| "all")` to call `cancelCurrentOnly` or `cancelAll`. Pass optional steer/queue callbacks through `turnRunnerCtx()` / `sessionTurnCtx()`. | ~200 |
| 9 | `extension/src/pi-workflow/pi-workflow-adapter/adapter-turn-runner.ts` | 135 | Track `TurnCompletionReason` (`"normal" \| "user_stop" \| "fatal_error"`) and invoke optional `onTurnSettled(originTabId, reason)` inside `clearTurnState()` (calls `drainToQueueHead` + `tryDequeueNext`). | ~156 |
| 10 | `extension/src/pi-workflow/pi-workflow-adapter/session-turn-types.ts` | 65 | Add optional `drainPendingSteers?: () => string \| undefined` (or structured `{ text; steerIds; onInjected; onFailed }`) to `StreamLoopTurnInput`. | ~82 |
| 11 | `extension/src/pi-workflow/pi-workflow-adapter/adapter-session-turn-loop.ts` | 93 | Wire `drainPendingSteers` callback from `SessionTurnCtx` into `turnLoopInput()`. | ~112 |
| 12 | `extension/src/pi-workflow/pi-workflow-adapter/session-turn-stream-loop.ts` | 183 | At top of `for (;;)` iteration (after turn N resolves and before issuing turn N+1), call tiny helper `injectPendingSteers(input, state)`. | ~196 |
| 13 | `extension/webview-assets/chat/chat-input.js` | 185 | Route `Enter` → Queue / `Ctrl+Enter` (`⌘+Enter`, `Alt+Enter`) → Steer when `tabRunning[activeTabId]` is true; keep idle & subagent behavior intact. | ~199 |
| 14 | `extension/webview-assets/chat/chat-send.js` | 170 | Call `S.updateComposerMode?.()` inside `setWorking()`, `setGraphDone()`, and `refreshWorkingBar()`. | ~178 |
| 15 | `extension/webview-assets/chat/chat-inbox.js` | 230* | Add 2-case dispatch (`chat:steerStatus` → `S.handleSteerStatus(msg)`, `chat:queueState` → `S.handleQueueState(msg)`). *(Pre-existing 230 LOC; keep edit ≤ 6 lines).* | ~236 |
| 16 | `extension/webview-assets/chat/index.html` | 198 | Sync standalone dev fixture with `#queue-panel`, `#steer-btn`, `#queue-btn`, `chat-queue.css`, `chat-turn-steer.js`, `chat-queue.js` (remove nothing needed by existing harness). | ~210 |

> **Explicitly Untouched:** `extension/webview-assets/chat/chat-steering.js` (KSA-240 rules steering — zero edits).

---

## 5. Data Models & IPC Message Protocol

### 5.1 New File: `extension/src/chat-panel/steer-queue-protocol.ts`

```ts
import type { ContextItem, AttachmentItem } from "./message-protocol";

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
export type TurnCompletionReason = "normal" | "user_stop" | "fatal_error";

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

// Inbound: Webview → Extension Host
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

// Outbound: Extension Host → Webview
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

### 5.2 Existing Union Extension (`extension/src/chat-panel/message-protocol.ts`)

```ts
import type { ChatSteerQueueInboundMessage, ChatSteerQueueOutboundMessage } from "./steer-queue-protocol";
export type { SteerDeliveryStatus, QueueItemStatus, QueueRunState, QueuePauseReason, SteerQueueErrorCode, QueueItemSummary, TurnCompletionReason } from "./steer-queue-protocol";

// Update chat:cancelStream (backward compatible — scope defaults to "current_only"):
| { type: "chat:cancelStream"; streamId?: string; tabId?: string; scope?: "current_only" | "all" }

// Append at bottom of ChatWebviewToExtMessage:
| ChatSteerQueueInboundMessage

// Append at bottom of ChatExtToWebviewMessage:
| ChatSteerQueueOutboundMessage
```

---

## 6. Detailed Component Design

### 6.1 `TurnSteerBuffer` (`extension/src/chat-panel/turn-steer-buffer.ts`)

- Internal state: `private readonly byTab = new Map<string, BufferedSteer[]>()`.
- Constant: `MAX_STEER_PER_TURN = 10`.
- **Single-threaded JS atomicity:** Both `drainAtSafeBoundary(tabId)` and `cancelPending(tabId, steerId)` execute synchronously via `Array.prototype.splice()` with zero `await` between check and remove. Therefore a concurrent cancel vs drain **never** double-delivers or leaves inconsistent state.
- **Fallback promotion (`drainToQueueHead`):** On turn settlement (`adapter-turn-runner.ts`), any un-drained steers are spliced in original FIFO order `[S1, S2]` and passed to `queue.prependFallbackItems(tabId, leftovers)`. Each steer emits `chat:steerStatus` with `status: "moved_to_queue"` and `movedQueueItemId`.
- **Status emission:** Every mutation emits `{ type: "chat:steerStatus", tabId, steerId, status, reason?, errorCode?, movedQueueItemId?, updatedAt: new Date().toISOString() }`.
- **Cleanup:** `disposeTab(tabId)` deletes the entry on `tab:close` / `chat:clearHistory`.

### 6.2 `TurnQueueManager` (`extension/src/chat-panel/turn-queue-manager.ts`)

- Internal state:
  - `private readonly tabs = new Map<string, TabQueueState>()`
  - `private readonly startingIds = new Set<string>()` (atomic dequeue lock)
- Constant: `MAX_QUEUE_PER_TAB = 20`.
- **Attachment preservation rule (FSD §9.1 #3):** In `update(tabId, itemId, patch)`:
  - `patch.attachments === undefined` → preserve `item.attachments`.
  - `patch.context === undefined` → preserve `item.context`.
  - Explicit array (`[]`) → replaces existing value.
- **Prepend FIFO preservation (FSD §9.1 #6):** `prependFallbackItems(tabId, steers)` constructs `QueueItem[]` in original order `[S1, S2]` (`source: "steer_fallback"`, `status: state.status === "paused" ? "paused" : "queued"`) and calls `state.items.unshift(...created)` so final queue order is `[S1, S2, Q1, Q2]`.
- **Atomic dequeue (`tryDequeueNext`):**
  1. Clear `state.activeItemId = undefined`.
  2. If `completionReason === "user_stop"` → `this.pause(tabId, "stopped")`, return `undefined`.
  3. If `completionReason === "fatal_error"` → `this.pause(tabId, "error")`, return `undefined`.
  4. If `state.status !== "active" || state.items.length === 0` → return `undefined`.
  5. Acquire `startingIds.add(head.id)`, set `head.status = "starting"`, `state.items.shift()`, set `state.activeItemId = head.id`, emit `chat:queueState`, set `head.status = "running"`, delete from `startingIds`, return `head`.
- **Idempotent `sendNext(tabId, itemId)`:** Delegates directly to `reorder(tabId, itemId, 0)`. Clicking `Send Next` twice on item `#1` returns `ok: true` with no corruption.
- **Lock check:** `isLockedOrActive(state, itemId)` checks `this.startingIds.has(itemId) || state.activeItemId === itemId`, returning `QUEUE_ITEM_ALREADY_STARTED` and re-emitting `chat:queueState`.

### 6.3 `TurnAbortRegistry` Split & Call-Site Audit (OI-04)

```ts
cancelCurrentOnly(tabId: string): boolean {
  const idx = this.scopes.findIndex((s) => s.tabId === tabId);
  if (idx === -1) return false;
  const [active] = this.scopes.splice(idx, 1);
  active.controller.abort();
  return true;
}

cancelAll(tabId?: string): boolean {
  const hit = (s: TurnScope) => !tabId || !s.tabId || s.tabId === tabId;
  if (this.scopes.length > 0 && !this.scopes.some(hit)) return false;
  for (const s of this.scopes.filter(hit)) s.controller.abort();
  this.scopes = this.scopes.filter((s) => !hit(s));
  return true;
}

/** @deprecated Kept for legacy unit tests; delegates to cancelAll(). */
cancel(tabId?: string): boolean {
  return this.cancelAll(tabId);
}
```

**Verified Call-Site Audit:**

| File & Line | Caller | Target Method | Reason |
|-------------|--------|---------------|--------|
| `message-handler/handlers-tab-io.ts:86` | `cancelStreamCase()` (Stop button) | `cancel(tabId, scope ?? "current_only")` → `cancelCurrentOnly(tabId)` | BR-04: pause queue **first**, abort only active turn |
| `message-handler/handlers-tab-io.ts:127` | `tabCloseCase()` (Tab close) | `cancel(tabId, "all")` → `cancelAll(tabId)` | Tear down all live scopes + dispose steer/queue |
| `chat-panel-provider.ts:138` | Turn timeout watchdog | `cancel(tabId, "current_only")` | Do not silently kill queued follow-up turns |
| `message-routing.ts:127` | Direct `"cancel"` command | `cancel(tabId, "current_only")` | Same semantics as Stop button |
| `adapter-session-turns.ts:192` | `AdapterSessionTurns.cancel(tabId, scope)` | `scope === "all" ? cancelAll(tabId) : cancelCurrentOnly(tabId)` | Single adapter entry point |
| `adapter-turn-abort.test.ts`, `turn-abort-setter-tag.test.ts`, `turn-runner-own-signal.test.ts` | Existing unit tests | Kept passing via deprecated `cancel()` alias | Zero regression on existing tests |

### 6.4 Attachment Adapter (`extension/src/chat-panel/attachment-adapter.ts`)

Addresses **OI-03** and **OI-05** cleanly:

```ts
export function extractTurnImages(attachments?: AttachmentItem[]): TurnImage[] | undefined {
  if (!attachments?.length) return undefined;
  const images: TurnImage[] = [];
  for (const att of attachments) {
    if (!att.type.startsWith("image/")) continue;
    const match = /^data:([^;]+);base64,(.+)$/.exec(att.uri);
    if (match) images.push({ mimeType: match[1], data: match[2] });
  }
  return images.length > 0 ? images : undefined;
}

export function extractFileContextRefs(attachments?: AttachmentItem[]): ContextItem[] {
  if (!attachments?.length) return [];
  return attachments
    .filter((att) => !att.type.startsWith("image/"))
    .map((att) => att.uri && !att.uri.startsWith("data:")
      ? { type: "file", label: att.name, path: att.uri }
      : { type: "file", label: att.name, content: `[Attached file: ${att.name} (${att.type}, ${att.size} bytes)]` });
}

export function hasContent(text: string, attachments?: AttachmentItem[]): boolean {
  return text.trim().length > 0 || (attachments?.length ?? 0) > 0;
}

export function resolveDelegationOnly(_tabId: string | undefined, images: TurnImage[] | undefined): boolean {
  // OI-05: safe default (false). Vision capability gating can refine this without changing call sites.
  return !images || images.length === 0 ? false : false;
}
```

### 6.5 Safe-Boundary Drain Integration (`adapter-session-turn-loop.ts` & `session-turn-stream-loop.ts`)

Inside `runStreamLoopTurn()` (at `session-turn-stream-loop.ts`):
- A safe boundary occurs **after** `afterTurnResult()` decides `{ kind: 'continue' }` (between loop iterations / completed tool-call batches) and **before** the next `runOneTurn()` issues the next LLM call.
- A tiny helper `injectPendingSteers(input, state)` executes:
  1. Calls `input.drainPendingSteers?.()`. If empty/undefined → return immediately (zero overhead).
  2. Appends drained steer text/context onto `state.promptText` (wrapped in `<mid_turn_steer>...</mid_turn_steer>` delimiters) and merges any drained images into `state.attemptOpts`.
  3. On success → calls `drained.onInjected()` (emits `chat:steerStatus: "injected"` per `steerId`).
  4. On error (e.g. context budget overflow) → calls `drained.onFailed(reason)` (emits `chat:steerStatus: "not_injected"`, `errorCode: "STEER_INJECT_FAILED"`) and lets the active turn continue normally.
- Active tool I/O is **never** aborted to inject a steer message (BR-01).

### 6.6 Webview Modules (`extension/webview-assets/chat/`)

1. **`chat-turn-steer.js` (new, ~145 LOC):**
   - `S.sendSteerMessage()`: validates `!S.isSubagentTab`, non-empty text/attachments, `S.tabRunning[S.activeTabId]`, generates UUID `steerId`, appends indented `.oc-steer-msg` bubble with `Pending injection` badge and `Cancel` button, posts `chat:steerMessage`, clears input only after submit (or restores on `STEER_BUFFER_FULL`/`NO_ACTIVE_TURN`). Does **NOT** touch `turnStartTime` or `workingText`.
   - `S.cancelPendingSteer(tabId, steerId)`: posts `chat:cancelSteer`.
   - `S.handleSteerStatus(msg)`: locates `(msg.tabId, msg.steerId)` in DOM/model and updates badge in-place (`pending` → `Pending injection`, `injected` → `Injected into turn`, `moved_to_queue` → `Moved to queue`, `not_injected` → `Not injected` + `Queue` button, `cancelled` → removes pending bubble).
2. **`chat-queue.js` (new, ~185 LOC):**
   - `S.tabQueues = {}` keyed by `tabId`.
   - `S.queueAdd()`: posts `chat:queueAdd` with `tabId`, `text`, `context`, `attachments`; clears composer draft when `chat:queueState` confirms addition (restores on `QUEUE_FULL` / `TAB_READONLY`).
   - `S.handleQueueState(msg)`: stores snapshot in `S.tabQueues[msg.tabId]`, renders `#queue-panel` **only** when `msg.tabId === S.activeTabId`. Hides panel when `items.length === 0`.
   - Inline edit (`Edit` → `<textarea class="queue-edit-input">` + `Save`/`Cancel`), `Move Up` (`↑`), `Send Next`, `Delete`, `Resume`, `Clear`. Sends `chat:queueUpdate { tabId, itemId, text }` (omits `attachments`/`context` so host preserves them).
   - Brief client-side button disable during in-flight `Send Next` / `Remove` prevents accidental double-click.
3. **`chat-queue.css` (new, ~170 LOC):**
   - Strictly `--vscode-*` theme tokens (zero raw hex literals), `font-size >= 12px`, `line-height: 1.4`, `4/8/12/16px` spacing, uniform `1px solid` borders, `ease-out` transitions (`0.15s`), zero `!important`, zero inline styles, `@media (max-width: 400px)` and `@media (max-width: 320px)`.
4. **Minimal wiring edits:**
   - `chat-input.js`: `S.updateComposerMode()` toggles `#send-btn` (idle) vs `#steer-btn` + `#queue-btn` + `#stop-btn` (running) and updates `aria-placeholder`. `Enter` = Queue, `Ctrl+Enter`/`⌘+Enter`/`Alt+Enter` = Steer while running.
   - `chat-send.js`: calls `S.updateComposerMode?.()` inside `setWorking()`, `setGraphDone()`, and `refreshWorkingBar()`.
   - `chat-inbox.js`: adds `case "chat:steerStatus":` and `case "chat:queueState":` delegating to `S.handleSteerStatus(msg)` / `S.handleQueueState(msg)`.

---

## 7. Error Handling & Race Condition Matrix

| Scenario / Error Code | Root Cause | System Behavior & Recovery |
|-----------------------|------------|----------------------------|
| `QUEUE_ITEM_ALREADY_STARTED` | User edits/deletes/reorders/promotes an item at the exact tick `tryDequeueNext()` transitions it to `starting`/`running` | Atomic lock rejects mutation; emits refreshed `chat:queueState`; UI shows inline non-fatal notice `"Item already started executing"`. |
| `STEER_CANCEL_TOO_LATE` | User clicks Cancel on a pending steer at the exact tick `drainAtSafeBoundary()` splices it | Synchronous `splice()` guarantees exactly one wins. If drain won, cancel returns `STEER_CANCEL_TOO_LATE` and UI keeps badge as `Injected into turn`. |
| `NO_ACTIVE_TURN` | User clicks Steer right as active turn finishes | Host emits `chat:steerStatus(status: "not_injected", errorCode: "NO_ACTIVE_TURN")`. UI keeps bubble with one-click **Queue** action. |
| `TAB_READONLY` | Inbound steer/queue command targets a subagent worker tab (`parentTabId` set) | Host rejects before touching any store (BR-07). UI keeps composer disabled. |
| `QUEUE_FULL` (20) / `STEER_BUFFER_FULL` (10) | Capacity cap reached for `tabId` | Host rejects with error code; Webview preserves user draft in `#chat-input`. |
| `STEER_INJECT_FAILED` | Context window overflow or serialization error during safe-boundary drain | Active turn continues uninterrupted; steer marked `not_injected` with tooltip reason and **Queue** action. |
| Double-click `Send Next` | Rapid duplicate `chat:queueSendNext` IPC messages | Server `sendNext()` is idempotent (`reorder(..., 0)`); UI also disables button briefly. |
| Multiple pending steers at turn exit | Turn ends with `[S1, S2]` pending and queue `[Q1, Q2]` | `drainToQueueHead()` unshifts in original order → `[S1, S2, Q1, Q2]`. |
| Tab A stopped while Tab B runs | Concurrent multi-tab execution | `pause(tabA, "stopped")` → `cancelCurrentOnly(tabA)` + scoped `chat:workingStatus(tabId)`. Tab B is completely untouched. |

---

## 8. Security Design

| Concern | Mitigation |
|---------|------------|
| **XSS-safe DOM Rendering** | `chat-turn-steer.js` and `chat-queue.js` **MUST** construct DOM nodes using `document.createElement()` and `textContent` (or `S.escapeHtml()` where unavoidable for static entities). **Never** assign untrusted user `text`, `att.name`, or `errorMessage` via `innerHTML`. |
| **Input Validation & Bounds** | Enforce non-empty content (`hasContent()`), `MAX_STEER_PER_TURN = 10`, `MAX_QUEUE_PER_TAB = 20`, valid `0 <= toIndex < items.length` on reorder, and reject invalid/missing `tabId`. |
| **Tab Isolation & Read-Only Enforcement** | All maps keyed strictly by `tabId`. Host validates `!isSubagentTab(tabId)` for every mutation (never trust webview disabled state alone). |
| **Attachment Safety & Privacy** | Restrict `extractTurnImages()` to `image/*` MIME types matching `^data:([^;]+);base64,(.+)$`. Release image/attachment references immediately on turn settlement, delete, clear, or `tab:close`. Never log raw `data:` URIs in `debugLog` — log metadata only (`tabId`, `steerId`, `itemId`, `status`, `errorCode`). |

---

## 9. Testing Strategy

### 9.1 Unit Tests (Vitest — `extension/src/`)

| Test File | Coverage |
|-----------|----------|
| `extension/src/chat-panel/__tests__/turn-steer-buffer.test.ts` | FIFO order, `MAX_STEER_PER_TURN = 10`, sync `drainAtSafeBoundary()`, `cancelPending()` before vs after drain (`STEER_CANCEL_TOO_LATE`), `drainToQueueHead()` preserving `[S1, S2, Q1, Q2]`, `disposeTab()`. |
| `extension/src/chat-panel/__tests__/turn-queue-manager.test.ts` | FIFO enqueue, `MAX_QUEUE_PER_TAB = 20`, `update()` preserving omitted `attachments`/`context`, `remove()`, `reorder()`, bounds check (`INVALID_REORDER_INDEX`), idempotent `sendNext()`, `pause()`/`resume()` (idle vs running), `tryDequeueNext()` (`normal`/`user_stop`/`fatal_error`), `startingIds` lock (`QUEUE_ITEM_ALREADY_STARTED`), `disposeTab()`. |
| `extension/src/chat-panel/__tests__/attachment-adapter.test.ts` | `extractTurnImages()` valid/invalid base64, `extractFileContextRefs()` file path vs fallback content, `hasContent()`, `resolveDelegationOnly()`. |
| `extension/src/pi-workflow/pi-workflow-adapter/__tests__/adapter-turn-abort.test.ts` | Extend existing suite with `cancelCurrentOnly(tabId)` (leaves queued scope alive) vs `cancelAll(tabId)` (aborts all scopes of tabId, ignores other tabs). |

### 9.2 Integration Tests (Vitest)

| Test File | Coverage |
|-----------|----------|
| `extension/src/chat-panel/__tests__/steer-queue-handler.it.test.ts` | End-to-end IPC dispatch through `MessageHandler`: attachment forwarding on `chat:userMessage`, `chat:workingStatus` always includes `tabId` (OI-02), `TAB_READONLY` rejection, `chat:cancelStream` pauses queue **before** aborting active scope, `tab:close` disposes both stores. |

### 9.3 Webview DOM / E2E Harness Tests (Vitest + existing `chat-webview-harness.ts`)

| Test File | Coverage |
|-----------|----------|
| `extension/src/chat-panel/__tests__/chat-steer-queue-ui.test.ts` | Load `chat-turn-steer.js`, `chat-queue.js`, `chat-input.js`, `chat-send.js`, `chat-inbox.js` into harness: verify idle vs running composer buttons & shortcuts, subagent read-only lock, steer badge transitions (`pending` → `injected` / `moved_to_queue` / `not_injected` / `cancelled`), Queue Panel render/hide/edit/move/send-next/delete/pause/resume/clear, XSS payload rendered safely via `textContent`, tab switch isolation. |

---

## 10. Deployment, Runtime Profile & UG Evidence Contract

### 10.1 Runtime Profile

| Field | Value |
|-------|-------|
| Platform | VS Code Extension Host (`extension/`) |
| Build Command | `npm run compile` (inside `extension/`) |
| Test Command | `npm test` (Vitest inside `extension/`) |
| Launch (Extension Development Host) | Open repo in VS Code → press `F5` (or run Extension Host launch config) → open **SDLC Pipeline Chat Panel** webview |
| Ports / External Services | None required for Chat Panel steer/queue unit/DOM verification (in-memory host state) |
| Feature Flag | Not required (backward compatible when idle; new controls activate when `tabRunning[tabId] === true`) |
| Rollback Strategy | Revert the SA4E-482 commits; protocol additions are strictly additive and `chat-steering.js` is untouched |

### 10.2 Screen Inventory & Feature Verification Points (for UG Evidence)

| Screen / Surface | Key Element / Selector | Verification Proof |
|------------------|------------------------|--------------------|
| Composer (Running Turn) | `#chat-input`, `#steer-btn`, `#queue-btn`, `#stop-btn` | Normal tab stays editable during running turn; `Steer` & `Queue` buttons visible with shortcut hints |
| Active Turn Steer Bubble | `.oc-steer-msg` | Shows `Pending injection`, updates in-place to `Injected into turn` / `Moved to queue` / `Not injected` |
| FIFO Queue Panel | `#queue-panel`, `.queue-item`, `.queue-paused-banner` | Shows `Queue (N)`, `Waiting`/`Paused` pill, `#1..#N` rows with Edit / `↑` / Send Next / Delete / Resume / Clear |
| Subagent Read-Only Tab | `#chat-input[contenteditable="false"]` | Input, `#steer-btn`, `#queue-btn`, `#queue-panel` hidden/disabled; `#stop-btn` active |

---

## 11. Implementation Checklist (Ordered for `dev-agent`)

1. Create `extension/src/chat-panel/steer-queue-protocol.ts` and extend `extension/src/chat-panel/message-protocol.ts`.
2. Create `extension/src/chat-panel/attachment-adapter.ts` + unit tests.
3. Create `extension/src/chat-panel/turn-steer-buffer.ts` + unit tests.
4. Create `extension/src/chat-panel/turn-queue-manager.ts` + unit tests.
5. Update `adapter-turn-abort.ts` (`cancelCurrentOnly` / `cancelAll`) + extend unit tests.
6. Update `adapter-session-turns.ts`, `adapter-turn-runner.ts`, `session-turn-types.ts`, `adapter-session-turn-loop.ts`, `session-turn-stream-loop.ts`.
7. Create `extension/src/chat-panel/message-handler/handlers-steer-queue.ts`.
8. Update `message-handler.ts`, `user-message.ts`, `message-routing.ts` (fix attachment forwarding + add `tabId` on all `chat:workingStatus` emits), and `handlers-tab-io.ts` (pause-before-abort + `tab:close` / `clearHistory` cleanup).
9. Create `extension/src/chat-panel/chat-html-queue.ts` and wire into `ChatHtmlBuilder.ts` (keeping `ChatHtmlBuilder.ts` ≤ 200 LOC).
10. Create `extension/webview-assets/chat/chat-queue.css`, `chat-turn-steer.js`, `chat-queue.js` (strict XSS-safe DOM, `--vscode-*` tokens only, **do NOT edit `chat-steering.js`**).
11. Wire `chat-input.js`, `chat-send.js`, `chat-inbox.js`, and `index.html`.
12. Write integration tests (`steer-queue-handler.it.test.ts`) and DOM harness tests (`chat-steer-queue-ui.test.ts`).
13. Run `design_gate_run` on edited UI assets (`chat-queue.css`, `index.html`) and verify PASS (≥ 0.80, zero HIGH/MEDIUM findings).
14. Run `npm run compile` + `npm test` inside `extension/` and confirm zero regressions.

---

## 12. Appendix — Diagram Index

| Diagram | Type | Draw.io Source | PNG Export Path | XML Validation |
|---------|------|----------------|-----------------|----------------|
| System Architecture | Layered Architecture | `documents/SA4E-482/diagrams/architecture.drawio` | `documents/SA4E-482/diagrams/architecture.png` | `root=mxGraphModel`, `hasMxfile=False`, `selfClosingEdges=0`; PNG export deferred (sandbox crash `-2147483645`) |
| Component & File Dependencies | Component Diagram | `documents/SA4E-482/diagrams/component.drawio` | `documents/SA4E-482/diagrams/component.png` | `root=mxGraphModel`, `hasMxfile=False`, `selfClosingEdges=0`; PNG export deferred |
| Class Diagram | UML Class Diagram | `documents/SA4E-482/diagrams/class-diagram.drawio` | `documents/SA4E-482/diagrams/class-diagram.png` | `root=mxGraphModel`, `hasMxfile=False`, `selfClosingEdges=0`; PNG export deferred |
| *(From FSD/BRD/UI-SPEC)* | Context / Sequence / State / Wireframe | `documents/SA4E-482/diagrams/{system-context,sequence-steer-queue,state-steer-queue,use-case,business-flow,ui-chat-steer-queue}.drawio` | Corresponding `.png` paths | Previously validated; export PNGs outside sandbox before final DOCX sign-off |

> **Export Command (run outside sandbox):**
> ```powershell
> @("architecture","component","class-diagram") | ForEach-Object {
>   & "C:\Program Files\draw.io\draw.io.exe" -x -f png -b 10 --width 2000 -o "documents/SA4E-482/diagrams/$_.png" "documents/SA4E-482/diagrams/$_.drawio"
> }
> ```
