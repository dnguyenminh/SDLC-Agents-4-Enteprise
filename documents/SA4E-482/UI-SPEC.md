# UI Design Specification — SA4E-482: Chat Panel Mid-Turn Steer & Message Queue

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-482 |
| Feature | Chat Panel: Mid-Turn Steer & FIFO Message Queue |
| Source BRD | [BRD.md](BRD.md) (US-01 .. US-07, BR-01 .. BR-08) |
| Frontend Stack | VS Code Webview — Vanilla HTML5 / CSS3 / JS (no bundler, load order in `ChatHtmlBuilder.SCRIPTS`) |
| Existing Base Assets | `extension/webview-assets/chat/{index.html, chat.css, chat-blocks.css, chat-input.js, chat-send.js, chat-inbox.js, chat-toolbar.js}` |
| Author | UI/UX Designer Agent |
| Date | 2026-12-26 |
| Status | Draft (awaiting BA business-correctness review) |

> **Naming Disambiguation (KSA-240):** `extension/webview-assets/chat/chat-steering.js` owns **steering rules** ("Included Rules" panel and hook badges). It MUST remain untouched. Mid-turn chat steering & FIFO queue UI belong in dedicated new modules: `chat-turn-steer.js`, `chat-queue.js`, and `chat-queue.css` (each ≤ 200 lines).

---

## 1. Existing Design System (Extracted from `extension/webview-assets/chat/chat.css`)

| Token / Pattern | Existing Value / Variable | Usage in SA4E-482 |
|-----------------|---------------------------|-------------------|
| Font Family | `var(--vscode-font-family, system-ui, sans-serif)` | All queue panel, composer controls, steer badges |
| Monospace Font | `var(--vscode-editor-font-family, monospace)` | Queue index (`#1..#N`), shortcut hints |
| Base Font Size | `var(--vscode-font-size, 13px)` | Body text, input, queue summaries |
| Secondary / Badge Font Size | **`12px`** (enforced ≥ 12px for Design Gate `tiny-text`) | Badges, meta labels, inline action buttons |
| Primary Surface | `var(--vscode-editor-background)` / `var(--vscode-sideBar-background)` | Queue panel background |
| Elevated Surface | `var(--vscode-editorWidget-background)` | Queue row cards, paused banner surface |
| Border | `var(--vscode-panel-border)` / `var(--vscode-editorWidget-border)` | Tray & row borders (`1px solid`) |
| Focus Ring | `var(--vscode-focusBorder)` | `2px solid` on `:focus-visible` for all interactive elements |
| Primary Button | `var(--vscode-button-background)` / `var(--vscode-button-foreground)` | `Queue` (running), `Send` (idle), `Resume`, `Save` |
| Secondary Button | `var(--vscode-button-secondaryBackground)` / `var(--vscode-button-secondaryForeground)` | `Steer`, `Edit`, `Move Up`, `Send Next`, `Cancel` |
| Hover Background | `var(--vscode-list-hoverBackground)` | Icon buttons & queue row hover |
| Input Background / Border | `var(--vscode-input-background)` / `var(--vscode-input-border)` | Inline queue editor input |
| Success / Injected | `var(--vscode-charts-green)` | `Injected into turn` badge, `Waiting` pill |
| Warning / Pending / Paused | `var(--vscode-inputValidation-warningBackground)` + `var(--vscode-editorWarning-foreground)` + `var(--vscode-inputValidation-warningBorder)` | `Pending injection` badge, `Queue paused` banner & pill |
| Info / Fallback Queued | `var(--vscode-inputValidation-infoBackground)` + `var(--vscode-editorInfo-foreground)` + `var(--vscode-inputValidation-infoBorder)` | `Moved to queue` badge, `steer_fallback` tag |
| Error / Destructive | `var(--vscode-errorForeground)` / `var(--vscode-inputValidation-errorBackground)` | `Not injected` badge, `Stop`, `Delete`, `Clear` |
| Muted Text | `var(--vscode-descriptionForeground)` | Placeholders, empty/hint copy, secondary metadata |
| Spacing Scale | `4px`, `8px`, `12px`, `16px` | Strictly on 4/8px grid (Design Gate `C3`) |
| Border Radius | `4px` (buttons/badges), `8px` (panels/inputs) | Matches existing `.context-notice`, `.input-wrapper`, `.work-trace` |
| Easing | `ease-out` (`transition: background 0.15s ease-out`) | Avoid bounce/elastic easing |
| Responsive Breakpoints | `≤ 400px` (compact labels/truncate), `≤ 320px` (tighter padding & wrap actions) | Matches existing `.context-notice` media queries |

---

## 2. Wireframe & Visual Overview

![Chat Panel Mid-Turn Steer & FIFO Message Queue Wireframe](diagrams/ui-chat-steer-queue.png)
*[Edit in draw.io](diagrams/ui-chat-steer-queue.drawio)*

> **Note:** PNG export from draw.io CLI is blocked in this sandbox environment (Electron subprocess does not emit output file). The `.drawio` XML source is validated (bare `<mxGraphModel>`, no `<mxfile>`, no self-closing edges, 10px grid, semantic 7-color palette). Export outside sandbox with:
> `draw.io.exe -x -f png -b 10 --width 2000 -o documents/SA4E-482/diagrams/ui-chat-steer-queue.png documents/SA4E-482/diagrams/ui-chat-steer-queue.drawio`

---

## 3. Screen / Component Specifications

### 3.1 Composer Controls During Active Turn (US-01)

#### Scope Rules
- **Normal user tab (`!tab.parentTabId`) + Idle (`tabRunning[tabId] === false`):**
  - Existing behavior unchanged: `#chat-input` editable, single `#send-btn` (`Send ↑`), `Enter` posts `chat:userMessage`.
  - `#steer-btn` and `#queue-btn` are hidden via `.hidden`.
- **Normal user tab (`!tab.parentTabId`) + Running (`tabRunning[tabId] === true`):**
  - `#chat-input` **remains unlocked and editable** (text, `#` context chips, file/image attachments all work).
  - `#chat-input` `aria-placeholder` updates dynamically to:
    `"Type to queue (Enter) or steer current turn (Ctrl+Enter)..."`
  - Toolbar displays **two clearly differentiated actions** alongside **Stop**:
    1. **`#steer-btn`** (Secondary/Info accent) — Label: `Steer` + subtle shortcut hint `Ctrl+↵` (on macOS `⌘+↵`; `Alt+Enter` also bound). Sends `chat:steerMessage` into active turn.
    2. **`#queue-btn`** (Primary `--vscode-button-background`) — Label: `Queue` + subtle shortcut hint `↵`. Sends `chat:queueAdd` to tab's FIFO queue.
    3. **`#stop-btn`** (Destructive/Error accent, visible in `.input-toolbar-left` AND mirrored by `#cancel-btn` in `#working-bar`) — Aborts **only** the active turn and transitions queue to `paused` (BR-04).
- **Subagent worker tab (`tab.parentTabId` set — SA4E-411):**
  - `#chat-input` stays `contenteditable="false"`, `aria-disabled="true"`, placeholder `"Subagent tab — read-only (use Stop to cancel)"`.
  - `#send-btn`, `#steer-btn`, `#queue-btn` disabled/hidden.
  - `#queue-panel` hidden.
  - `#stop-btn` remains enabled.

#### Why `Enter` = Queue (Safe Default) when Running?
- Matches developer muscle memory and minimizes accidental disruption to a running turn.
- Explicit **Steer** intent requires clicking `Steer` or pressing `Ctrl+Enter` / `Alt+Enter`.
- Both actions are always clickable, labeled, and hinted in placeholder + `title` tooltip.

#### Element Matrix — Composer

| Element ID | Tag / Type | State Visible | Label / Text | Shortcut | `aria-label` | Action / IPC |
|------------|------------|---------------|--------------|----------|--------------|--------------|
| `#chat-input` | `div[contenteditable]` | Always (locked on subagent) | Placeholder switches by state | — | `"Chat input"` | Draft text + chips |
| `#stop-btn` | `<button type="button">` | Running (normal & subagent) | `■ Stop` | — | `"Stop current turn"` | `chat:cancelStream` |
| `#send-btn` | `<button type="button">` | Idle (normal tab) | `↑` | `Enter` | `"Send message"` | `chat:userMessage` |
| `#steer-btn` | `<button type="button">` | Running (normal tab) | `Steer` | `Ctrl+Enter` / `Alt+Enter` | `"Steer current turn (Ctrl+Enter)"` | `chat:steerMessage` |
| `#queue-btn` | `<button type="button">` | Running (normal tab) | `Queue` | `Enter` | `"Add to message queue (Enter)"` | `chat:queueAdd` |

#### Validation & Error Handling
- Both `#steer-btn` and `#queue-btn` are disabled when input is empty **and** `pastedAttachments.length === 0`.
- Input clears **only after** extension accepts `chat:queueAdd` or `chat:steerMessage` (restore draft on error toast).
- Sending a Steer message MUST NOT call `setWorking(true)` with a new timer, reset `turnStartTime`, or overwrite the active turn's `workingText`.

#### Keyboard & Accessibility
- All new buttons are native `<button type="button">` (never clickable `<div>`/`<span>`).
- Focus ring: `outline: 2px solid var(--vscode-focusBorder); outline-offset: 2px;` on `:focus-visible`.
- Live state changes announced via `role="status"` / `aria-live="polite"`.
- Tab order inside composer: `#chat-input` → `#ctx-btn` → `#attach-btn` → `#stop-btn` → `#model-btn` → `#autopilot-toggle` → `#steer-btn` → `#queue-btn` (or `#send-btn`).

---

### 3.2 Steer Delivery Status Badges (US-02, US-03)

Steered messages render inside the active turn transcript (`.oc-steer-msg`), visually distinct from top-level `.oc-user` turns using subtle indentation (`margin-left: 16px`), a compact `"Steered into current turn"` meta header, and a full `1px solid` bordered card (no heavy colored `border-left` side-tab).

#### Status States & Token Mapping

| Status (`msg.status`) | Badge Label | Visual Tokens | Trailing Action | Behavior |
|-----------------------|-------------|---------------|-----------------|----------|
| `pending` | `Pending injection` | Bg: `var(--vscode-inputValidation-warningBackground)`<br>Border: `var(--vscode-inputValidation-warningBorder)`<br>Text: `var(--vscode-editorWarning-foreground)` | `<button class="steer-cancel-btn">Cancel</button>` (best-effort) | Waiting for next safe boundary between tool calls / loop steps. Clicking `Cancel` sends `chat:steerCancel { tabId, steerId }`. |
| `injected` | `Injected into turn` | Bg: `transparent` + subtle tint<br>Border: `var(--vscode-charts-green)`<br>Text: `var(--vscode-charts-green)` | None (read-only timestamp tooltip) | Badge updates **in-place** inside the same bubble on `chat:steerStatus`. Cancel button removed. |
| `fallback_queued` | `Moved to queue` | Bg: `var(--vscode-inputValidation-infoBackground)`<br>Border: `var(--vscode-inputValidation-infoBorder)`<br>Text: `var(--vscode-editorInfo-foreground)` | None (item now visible at `#1` in Queue Panel) | Active turn finished before safe boundary; promoted to head of FIFO queue automatically (BR-03). |
| `failed` | `Not injected` | Bg: `var(--vscode-inputValidation-errorBackground)`<br>Border: `var(--vscode-errorForeground)`<br>Text: `var(--vscode-errorForeground)` | `<button class="steer-retry-queue-btn">Queue</button>` | Tooltip displays failure reason (e.g., context limit). Action queues text/attachments via `chat:queueAdd`. |

#### Attachment & Context Display on Steer Bubble
- Reuse `.oc-user-images` for image thumbnails (each `<img>` MUST have descriptive `alt` attribute).
- Display compact context chip count pill (e.g., `2 context items`) when `context.length > 0`.

---

### 3.3 FIFO Queue Panel (`#queue-panel`) (US-04, US-05, US-06, US-07)

#### Placement & Visibility
- Docked directly **above `#chat-input-area`** (and below `#context-notice`).
- **Hidden completely (`.hidden` class, zero height)** whenever the active tab has `queue.items.length === 0`.
- Per-tab state (`tabQueues[tabId]`): switching tabs immediately renders only that tab's queue (BR-06).

#### Header Bar (`.queue-header`)
- Collapsible toggle button (`.queue-toggle`, `aria-expanded="true|false"`, `aria-controls="queue-list"`): chevron + **`Queue (N)`** label.
- Status pill (`.queue-status-pill`):
  - **`Waiting`** (`--vscode-charts-green`) when `status === "active"`.
  - **`Paused`** (`--vscode-editorWarning-foreground` + warning border) when `status === "paused"`.
- Header actions (right-aligned):
  - **`Resume`** button (`.queue-resume-btn`, primary style) — visible **only** when `status === "paused"`. Dispatches `chat:queueResume { tabId }`.
  - **`Clear`** button (`.queue-clear-btn`, secondary/destructive hover) — dispatches `chat:queueClear { tabId }` (lightweight inline confirmation if `items.length > 1`, e.g., button text switches briefly to `Confirm clear?`).

#### Paused State Banner (`.queue-paused-banner`)
- Visible inside `#queue-panel` (below `.queue-header`) whenever `status === "paused"` and `items.length > 0`.
- `role="status"`, `aria-live="polite"`.
- Copy by reason:
  - User clicked Stop: `"Queue paused — turn was stopped. Pending items will not auto-run."`
  - Fatal error: `"Queue paused — previous turn failed. Review items before resuming."`

#### Queue Item Row (`.queue-item`)
- Flex row (`gap: 8px; padding: 8px 12px; align-items: center;`), max visible list height `200px` with vertical scroll.
- Columns:
  1. **Index badge** (`.queue-idx`): `#1`, `#2`, …, `#N` (monospace, `min-width: 24px`).
  2. **Content summary** (`.queue-summary`): single-line ellipsis truncation with full text in `title` tooltip; click expands full text inline (`aria-expanded`).
  3. **Meta badges** (`.queue-meta`):
     - Attachment count pill (`📎 2`, `aria-label="2 attachments"`) if `attachments.length > 0`.
     - Origin pill (`From steer`) if `source === "steer_fallback"`.
  4. **Inline actions** (`.queue-actions`, native `<button type="button">` with `aria-label` + `title`):
     - **`Edit`** (`aria-label="Edit queued item #N"`) — opens inline edit state.
     - **`↑`** Move Up (`aria-label="Move item #N up"`) — hidden or disabled on `#1`.
     - **`Send Next`** (`aria-label="Move item #N to front of queue"`) — hidden on `#1`.
     - **`Delete`** (`aria-label="Delete queued item #N"`) — removes item immediately via `chat:queueRemove`.

#### Inline Edit State (`.queue-item.editing`)
- Replaces the summary text and action row with:
  - `<textarea class="queue-edit-input" rows="2" aria-label="Edit queued message #N">` (pre-filled with full item text).
  - Existing attachment/context badges preserved read-only below input (so attachments are never silently lost).
  - Action buttons: **`Save`** (primary, `chat:queueUpdate`) and **`Cancel`** (secondary, discards local edits).
- Keyboard: `Enter` (without Shift) saves, `Shift+Enter` inserts newline, `Esc` cancels edit and returns focus to the row's `Edit` button.

#### Stale Mutation Guard Notice
- If the host responds with `QUEUE_ITEM_ALREADY_STARTED` (BR-08), display a non-fatal inline toast inside `.queue-header` (`"Item already started executing"`) and re-render from the latest `chat:queueState`.

---

## 4. State Transitions & IPC Mapping

| Event / Action | Webview → Extension Message | Extension → Webview Update | UI Effect |
|----------------|----------------------------|---------------------------|-----------|
| User clicks **Steer** / `Ctrl+Enter` | `chat:steerMessage { steerId, tabId, text, context?, attachments? }` | `chat:steerStatus { steerId, tabId, status, reason? }` | Append steer bubble with `Pending injection`; update badge in-place |
| User clicks **Cancel** on pending steer | `chat:steerCancel { steerId, tabId }` | `chat:steerStatus { steerId, tabId, status: "cancelled" }` or remove | Remove pending bubble if not yet drained; else show `Injected into turn` |
| User clicks **Queue** / `Enter` (running) | `chat:queueAdd { tabId, text, context?, attachments? }` | `chat:queueState { tabId, status, pauseReason?, items }` | Show `#queue-panel`, append item `#N`, clear composer draft |
| User saves inline edit | `chat:queueUpdate { tabId, itemId, text }` | `chat:queueState` | Exit edit mode, update text in-place |
| User clicks **Move Up** / **Send Next** | `chat:queueReorder { tabId, itemId, toIndex }` | `chat:queueState` | Re-render rows in new order (`toIndex = 0` for Send Next) |
| User clicks **Delete** | `chat:queueRemove { tabId, itemId }` | `chat:queueState` | Remove row; hide panel if `items.length === 0` |
| User clicks **Stop** | `chat:cancelStream { tabId }` | `chat:workingStatus(false)` + `chat:queueState(status="paused")` | Stop active turn; show paused banner & `Resume` button |
| User clicks **Resume** | `chat:queueResume { tabId }` | `chat:queueState(status="active")` | Start `#1` immediately if idle, else resume auto-dequeue |
| User clicks **Clear** | `chat:queueClear { tabId }` | `chat:queueState(items=[])` | Hide `#queue-panel` |

---

## 5. Implementation Handoff (Module Decomposition)

To comply with repo standards (**≤ 200 lines/file**, **≤ 20 logical SLOC/function**):

| File | Type | Responsibility | Reuses / Touches |
|------|------|----------------|------------------|
| `extension/webview-assets/chat/chat-queue.css` | New | Styles for `#queue-panel`, `.queue-item`, `.queue-edit-input`, `.oc-steer-msg`, steer status badges, `#steer-btn` / `#queue-btn`, responsive rules | Linked in `index.html` after `chat-blocks.css` |
| `extension/webview-assets/chat/chat-turn-steer.js` | New | `S.sendSteerMessage()`, `S.handleSteerStatus()`, `S.cancelPendingSteer()`, steer bubble DOM builder | Loaded before `chat-inbox.js` & `chat-send.js` |
| `extension/webview-assets/chat/chat-queue.js` | New | `S.queueAdd()`, `S.handleQueueState()`, `#queue-panel` renderer, inline edit state, reorder/send-next/delete/resume/clear handlers | Loaded before `chat-inbox.js` |
| `extension/webview-assets/chat/index.html` | Edit | Add `#queue-panel` container above `#chat-input-area`, add `#steer-btn` & `#queue-btn` in `.input-toolbar-right`, include new CSS/JS | Keep `#stop-btn` class-based (`.hidden`), avoid inline `style` |
| `extension/webview-assets/chat/chat-input.js` | Edit | Active-turn shortcut routing (`Enter` → Queue, `Ctrl+Enter`/`Alt+Enter` → Steer), placeholder switching, button visibility toggle | Preserves SA4E-411 subagent read-only lock |
| `extension/webview-assets/chat/chat-send.js` | Edit | Trigger `S.updateComposerMode()` when `tabRunning` changes (`setWorking`, `setGraphDone`, `refreshWorkingBar`) | Keep idle path unchanged |
| `extension/webview-assets/chat/chat-inbox.js` | Edit | Route `chat:steerStatus` → `S.handleSteerStatus` and `chat:queueState` → `S.handleQueueState` | Scoped by `tabId` |

> **Important:** Remember to register `chat-turn-steer.js`, `chat-queue.js`, and `chat-queue.css` in `ChatHtmlBuilder.SCRIPTS` / styles list on the extension host so CSP and webview load order stay intact.

---

## 6. Design Gate Compliance Checklist (`design_gate_list_rules`)

DEV MUST satisfy every rule below so `design_gate_run` passes on the first run (threshold `≥ 0.80`, zero `HIGH` / `MEDIUM` findings):

| Rule ID | Severity | Requirement | How SA4E-482 Complies |
|---------|----------|-------------|----------------------|
| `A1` | **HIGH** | `<img>` missing `alt` | Every attachment thumbnail in steer bubbles uses descriptive `alt={att.name}` |
| `A2` | **HIGH** | Empty `<button>` / `<a>` | Every icon-only button (`↑`, `×`, `▾`, `■ Stop`) has non-empty `aria-label` and/or visible text |
| `A3` | **MEDIUM** | `onClick` on `<div>`/`<span>` without `role`/`tabIndex` | All interactive queue/steer controls use native `<button type="button">` |
| `B1` | **MEDIUM** | Fixed pixel width ≥ 300px | `#queue-panel`, `.queue-item`, `.queue-edit-input` use `width: 100%` / `flex: 1` / `min-width: 0` |
| `B2` | **MEDIUM** | Excessive `position: absolute` | Queue tray and composer split actions use standard Flexbox (zero `position: absolute`) |
| `B3` | **MEDIUM** | Stylesheet > 200 lines without `@media` | Keep `chat-queue.css` ≤ 200 lines **and** include `@media (max-width: 400px)` and `@media (max-width: 320px)` |
| `tiny-text` | **MEDIUM** | Font size `< 12px` | Enforce `font-size: 12px` minimum on all new buttons, badges, pills, and queue rows |
| `C1` | LOW | Hardcoded color literals | Use **only** `--vscode-*` theme tokens (avoid raw `#hex` literals in `chat-queue.css`) |
| `C2` | LOW | `!important` usage | Zero `!important` declarations; rely on `.hidden` selector specificity |
| `C3` | LOW | Magic spacing (off 4/8 scale) | Use only `4px`, `8px`, `12px`, `16px` for padding, margin, and gap |
| `D1` | LOW | Inline `style` attributes | Use `.hidden` / state classes instead of `style="display:none;"` on new elements |
| `tight-leading` | LOW | `line-height < 1.3` | Set `line-height: 1.4` on queue summaries, banners, and steer badges |
| `side-tab` | LOW | Heavy colored `border-left` accent | Use uniform `1px solid` semantic border + subtle tinted background on steer bubbles & queue items |
| `bounce-easing` | LOW | Bounce/elastic transitions | Use `ease-out` (`0.15s ease-out`) only |

---

## 7. Responsive Behavior

| Viewport Width | Layout Adjustment |
|----------------|-------------------|
| `> 400px` (default sidebar/panel) | Single-row queue item: `#N` + summary + meta badges + inline actions (`Edit`, `↑`, `Send Next`, `Delete`). Composer toolbar shows `Steer` + `Queue` with shortcut hints. |
| `321px – 400px` | Hide shortcut text inside `Steer` / `Queue` buttons (keep in `title` tooltip + placeholder). Truncate queue summary aggressively (`min-width: 0; text-overflow: ellipsis`). |
| `≤ 320px` (narrow sidebar) | Wrap `.queue-actions` onto a compact second row aligned right; reduce container padding from `12px` to `8px`; hide `Send Next` text label to compact `Next`. |
