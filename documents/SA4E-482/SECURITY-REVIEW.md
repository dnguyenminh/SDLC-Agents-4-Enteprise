# Security Design Review — SA4E-482 (Phase 3.7)

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-482 |
| Feature | Chat Panel Mid-Turn Steer & Managed Per-Tab FIFO Message Queue |
| Phase | Phase 3.7 — Security Design Review |
| Date | 2026-12-26 |
| Reviewer | Security Agent |
| Reviewed Artifacts | [TDD.md](TDD.md) v1.0, [FSD.md](FSD.md) v1.1 (§3.9, §3.10, §6.4–§6.7, §9), plus existing codebase files (`ChatHtmlBuilder.ts`, `message-handler.ts`, `user-message.ts`, `message-routing.ts`, `handlers-tab-io.ts`, `adapter-turn-abort.ts`, `chat-inbox.js`) |
| **Verdict** | **Approve with conditions** |

---

## Executive Summary

The SA4E-482 design demonstrates solid security fundamentals: **Extension Host as single source of truth**, **explicit `tabId` scoping** (fixing the existing unscoped `chat:workingStatus` leak via OI-02), **subagent `TAB_READONLY` enforcement** on the host, **strict CSP** (`default-src 'none'; script-src 'nonce-...'; connect-src 'none'`), **no new third-party dependencies**, **KSA-240 isolation** (`chat-steering.js` untouched), and **synchronous `splice()` atomicity** for cancel-vs-drain and double-click `Send Next` races.

However, the review identified **3 High**, **5 Medium**, **3 Low**, and **2 Informational** findings (0 Critical) that must be addressed as implementation conditions during Phase 5 (`dev-agent`) and verified in Phase 5.7/6.3. The highest-priority gaps are: (1) **prompt delimiter breakout / XML tag spoofing** in `buildEnrichedText()` and `<mid_turn_steer>` wrapping; (2) **missing attachment byte/count/MIME allowlist and workspace path validation** in `attachment-adapter.ts`; and (3) **IPC/memory DoS via full base64 attachment payloads inside `chat:queueState` broadcasts** combined with unbounded text lengths.

**Overall Risk Rating:** Medium (pre-implementation design review)

| Severity | Count |
|----------|-------|
| Critical | 0 |
| High | 3 |
| Medium | 5 |
| Low | 3 |
| Informational | 2 |

---

## Verdict

> **Verdict: `Approve with conditions`**
>
> SA4E-482 may proceed to **Phase 5 (Implementation)** provided `dev-agent` satisfies the **High** and **Medium** remediation conditions listed below (specifically SEC-01 through SEC-08). No architectural redesign is required.

---

## Findings Summary Table

| ID | Title | Severity | Area | OWASP / CWE | Reference | Status |
|----|-------|----------|------|-------------|-----------|--------|
| **SEC-01** | XML Delimiter Breakout & Prompt Injection in `buildEnrichedText()` / `<mid_turn_steer>` | **High** | Prompt Injection & Attachment Spoofing | A03:2021 / CWE-74 | `message-routing.ts:36-37`, `TDD.md` §6.5 | Open |
| **SEC-02** | Missing Attachment Size, Count, MIME Allowlist (`image/svg+xml`) & Workspace Path Validation | **High** | Input Validation & Attachment Spoofing | A03:2021 / CWE-22, CWE-434 | `TDD.md` §6.4 (`attachment-adapter.ts`) | Open |
| **SEC-03** | Full Base64 Attachment URIs Broadcast in `chat:queueState` + Missing Text Length Caps (Memory/IPC DoS) | **High** | Input Validation & DoS | A04:2021 / CWE-770, CWE-400 | `TDD.md` §5.1, `FSD.md` §3.9 | Open |
| **SEC-04** | `chat:cancelStream` with Missing `tabId` Falls Back to `cancelAll(undefined)` (Cross-Tab Abort) | **Medium** | Cross-Tab Isolation | A01:2021 / CWE-284 | `handlers-tab-io.ts:83-88`, `adapter-turn-abort.ts:49` | Open |
| **SEC-05** | `reorder()` Bounds Check Vulnerable to `NaN` / Non-Integer `toIndex` | **Medium** | Input Validation | A04:2021 / CWE-20 | `FSD.md` §6.5, `TDD.md` §6.2 | Open |
| **SEC-06** | `TAB_READONLY` Guard Not Explicitly Applied to `chat:userMessage` Attachment Forwarding Path | **Medium** | Cross-Tab Isolation / AuthZ | A01:2021 / CWE-862 | `message-handler.ts:71`, `TDD.md` §4.2 | Open |
| **SEC-07** | `tryDequeueNext()` Lock (`startingIds`) Not Released in `finally` & Item Dropped Before Turn Launch | **Medium** | Race Condition & Reliability | A04:2021 / CWE-362 | `FSD.md` §6.5, `TDD.md` §6.2 | Open |
| **SEC-08** | Untrusted `text` / `att.name` / `reason` Must Never Pass Through `innerHTML` or `escapeHtml()` Templates | **Medium** | XSS & Webview DOM | A03:2021 / CWE-79 | `TDD.md` §8 (`chat-turn-steer.js`, `chat-queue.js`) | Open |
| **SEC-09** | `drainToQueueHead()` Capacity Conflict Against `MAX_QUEUE_PER_TAB = 20` | **Low** | Input Validation / BR-03 | A04:2021 / CWE-770 | `TDD.md` §6.1, §6.2 | Open |
| **SEC-10** | Duplicate Client-Generated `steerId` Not Rejected in `TurnSteerBuffer.enqueue()` | **Low** | Input Validation / Race Condition | A04:2021 / CWE-362 | `FSD.md` §6.4, `TDD.md` §6.1 | Open |
| **SEC-11** | `resumePipelineCase()` `tabId` Optionality Risks Unscoped `chat:workingStatus` Regression | **Low** | Cross-Tab Isolation | A01:2021 / CWE-284 | `handlers-tab-io.ts:92-97`, `TDD.md` §4.2 | Open |
| **SEC-12** | Pre-Existing `style-src 'unsafe-inline'` in Webview CSP | **Informational** | XSS & Webview DOM | A05:2021 / CWE-693 | `ChatHtmlBuilder.ts:82` | Noted |
| **SEC-13** | No Per-Tab IPC Rate Limiting on Queue/Steer Mutations | **Informational** | DoS | A04:2021 / CWE-770 | `TDD.md` §4.1 (`handlers-steer-queue.ts`) | Noted |

---

## Review by Assessment Dimension

### 1. Input Validation & Limits

| Check | Design Status | Notes |
|-------|---------------|-------|
| Queue max size (`MAX_QUEUE_PER_TAB = 20`) | Pass (with note) | Defined in `TurnQueueManager`. Clarify overflow behavior when `drainToQueueHead()` promotes up to 10 steers onto a full queue (**SEC-09**). |
| Steer buffer max size (`MAX_STEER_PER_TURN = 10`) | Pass | Defined in `TurnSteerBuffer`. |
| Text length limit (`text`, `context[].content`, `context[].label`) | **Missing** | No max char/byte limit specified in `FSD.md` §3.2.4 or `TDD.md` §5.1 (**SEC-03**). |
| Attachment size, count, and MIME allowlist | **Incomplete** | `extractTurnImages()` checks `att.type.startsWith("image/")` and regex only; no byte/count cap, no MIME allowlist (allows `image/svg+xml`), no path traversal check (**SEC-02**). |
| Reorder index bounds (`0 <= toIndex < items.length`) | **Incomplete** | `NaN < 0` and `NaN >= len` both evaluate to `false` in JS (**SEC-05**). |
| `steerId` uniqueness & `tabId` non-empty check | **Incomplete** | Validate `typeof tabId === "string" && tabId.trim().length > 0` and reject duplicate `steerId` (**SEC-10**). |

### 2. Cross-Tab Isolation (`tabId` Scoping)

| Component | Design Status | Notes |
|-----------|---------------|-------|
| `chat:workingStatus` | Pass (with minor note) | OI-02 adds `tabId` to `user-message.ts:83`, `message-routing.ts:64,74,80,90,94,108`, and `handlers-tab-io.ts`. Make `tabId` explicit in `resumePipelineCase()` (**SEC-11**). |
| `TurnSteerBuffer` | Pass | Keyed by `Map<string, BufferedSteer[]>`; `disposeTab(tabId)` called on `tab:close` / `clearHistory`. |
| `TurnQueueManager` | Pass | Keyed by `Map<string, TabQueueState>`; `disposeTab(tabId)` called on `tab:close` / `clearHistory`. Also ensure `startingIds` entries for the closed tab are cleared on dispose. |
| `TurnAbortRegistry` | **Conditional** | Split into `cancelCurrentOnly(tabId)` and `cancelAll(tabId)` is correct. Guard against `tabId === undefined` triggering `cancelAll` on all tabs (**SEC-04**). Also verify `begin(tabId)` always attaches a non-empty `tabId`. |
| `TAB_READONLY` enforcement | **Conditional** | Specified for all 10 new steer/queue handlers in `handlers-steer-queue.ts`. Extend the same guard to `chat:userMessage` in `message-handler.ts` (**SEC-06**). |
| Webview `chat-inbox.js` routing | Pass | `handleQueueState` updates `#queue-panel` only when `msg.tabId === S.activeTabId`. Ensure `handleSteerStatus` also scopes DOM updates by `(msg.tabId, msg.steerId)`. |

### 3. XSS & Webview DOM Security

| Check | Design Status | Notes |
|-------|---------------|-------|
| CSP configuration (`ChatHtmlBuilder.ts:82`) | Pass | `default-src 'none'; script-src 'nonce-${nonce}'; style-src ${csp} 'unsafe-inline'; img-src ${csp} data:; font-src ${csp}; connect-src 'none';` — strong nonce-based CSP, no external egress. Note pre-existing `'unsafe-inline'` for styles (**SEC-12**). |
| DOM API usage (`textContent` vs `innerHTML`) | **Conditional** | TDD §8 mandates `createElement` + `textContent`. Remove the allowance for `S.escapeHtml()` where dynamic strings (`text`, `att.name`, `reason`, `errorMessage`, tooltips, badges) are rendered (**SEC-08**). |
| Inline event handlers & styles | Pass | `chat-queue.css` uses `--vscode-*` tokens only with zero inline styles; nonce CSP blocks inline `<script>`. |
| `image/svg+xml` data URI rendering | **Conditional** | Excluded by MIME allowlist in **SEC-02**. |

### 4. Prompt Injection & Attachment Spoofing Risks

| Check | Design Status | Notes |
|-------|---------------|-------|
| Delimiter escaping in `buildEnrichedText()` | **High Risk** | `message-routing.ts:36-37` interpolates `item.type`, `item.label`, `item.path`, and `item.content` raw into XML-like tags (**SEC-01**). |
| `<mid_turn_steer>` wrapping (`TDD.md` §6.5) | **High Risk** | Steer text containing `</mid_turn_steer>` can break out of the wrapper and spoof assistant/system instructions (**SEC-01**). |
| Non-image attachment serialization (`attachment-adapter.ts`) | **High Risk** | Arbitrary `att.uri` passed as `path` without workspace containment check; `att.name`/`att.type` interpolated into `[Attached file: ...]` without sanitization (**SEC-02**). |
| Direct command / `/compact` interaction on dequeue | Informational | Confirm in implementation whether dequeued items run through `handleUserMessage()` (enabling `/compact` and ticket routing) or directly through `invokeChat()`. |

### 5. Race Condition & DoS Risks

| Check | Design Status | Notes |
|-------|---------------|-------|
| Double-click `Send Next` | Pass | Idempotent `reorder(tabId, itemId, 0)` + UI button disable. |
| Cancel vs safe-boundary drain | Pass | Synchronous `splice()` in single-threaded JS guarantees exactly one wins (`cancelled` vs `STEER_CANCEL_TOO_LATE`). |
| `startingIds` atomic dequeue lock | **Conditional** | Wrap `emitQueueState(tabId)` in `try ... finally { this.startingIds.delete(head.id); }` so an exception never permanently locks the item (**SEC-07**). |
| Snapshot broadcast payload size | **High Risk** | `QueueItemSummary` includes full `attachments?: AttachmentItem[]` (base64 data URIs), amplifying memory/IPC on every `queueAdd`/`queueReorder`/`queueUpdate` (**SEC-03**). |
| Flooding steer/queue | Informational | Count caps (10 / 20) exist; consider a lightweight per-tab IPC rate limit or cooldown (**SEC-13**). |

---

## Detailed Findings & Remediation

### SEC-01: XML Delimiter Breakout & Prompt Injection in `buildEnrichedText()` / `<mid_turn_steer>`

| Attribute | Value |
|-----------|-------|
| **Severity** | High |
| **OWASP Category** | A03:2021 — Injection |
| **CWE** | CWE-74 (Improper Neutralization of Special Elements in Output Used by a Downstream Component) |
| **Location** | `extension/src/chat-panel/message-routing.ts:36-37`, `TDD.md` §6.5 |

**Description:**
`buildEnrichedText()` constructs XML-like context tags by directly interpolating `item.type`, `item.label`, `item.path`, and `item.content` without escaping or allowlisting `item.type`. Similarly, `TDD.md` §6.5 wraps drained steers in `<mid_turn_steer>...</mid_turn_steer>`. A user-supplied attachment name, context label, or steer message containing `</mid_turn_steer>`, `</context>`, `<system>`, or `"` can break out of the data delimiter and spoof trusted instructions or context blocks.

**Evidence (`extension/src/chat-panel/message-routing.ts:36-37`):**
```ts
for (const item of context) {
  if (item.content) { sections.push(`<${item.type} name="${item.label}">\n${item.content}\n</${item.type}>`); }
  else if (item.path) { sections.push(`<${item.type} name="${item.label}" path="${item.path}" />`); }
}
```

**Remediation:**
1. Allowlist `item.type` against valid `ContextItem["type"]` values (rejecting unknown tags like `system` or `instruction`).
2. XML-escape attribute values (`label`, `path`) and neutralize closing delimiter sequences (`</mid_turn_steer>`, `</context>`) inside untrusted text/content.

```ts
const ALLOWED_CTX_TYPES = new Set([
  "file", "spec", "gitDiff", "terminal", "problems", "folder", "currentFile", "steering", "mcp",
]);

function escapeXmlAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeClosingTag(value: string, tagName: string): string {
  return value.replace(new RegExp(`</\\s*${tagName}\\s*>`, "gi"), `<\\/${tagName}>`);
}

export function buildEnrichedText(text: string, context?: ContextItem[]): string {
  if (!context || context.length === 0) return text;
  const sections: string[] = [];
  for (const item of context) {
    const tag = ALLOWED_CTX_TYPES.has(item.type) ? item.type : "file";
    const label = escapeXmlAttr(item.label ?? "");
    if (item.content) {
      const safeContent = escapeClosingTag(escapeClosingTag(item.content, tag), "context");
      sections.push(`<${tag} name="${label}">\n${safeContent}\n</${tag}>`);
    } else if (item.path) {
      sections.push(`<${tag} name="${label}" path="${escapeXmlAttr(item.path)}" />`);
    }
  }
  return sections.length > 0 ? `<context>\n${sections.join("\n")}\n</context>\n\n${text}` : text;
}
```

For `injectPendingSteers()` in `session-turn-stream-loop.ts`, apply `escapeClosingTag(steerText, "mid_turn_steer")` (or wrap with a per-drain random boundary nonce attribute).

---

### SEC-02: Missing Attachment Size, Count, MIME Allowlist & Workspace Path Validation

| Attribute | Value |
|-----------|-------|
| **Severity** | High |
| **OWASP Category** | A03:2021 — Injection / A04:2021 — Insecure Design |
| **CWE** | CWE-22 (Path Traversal), CWE-434 (Unrestricted Upload of File with Dangerous Type) |
| **Location** | `TDD.md` §6.4 (`extension/src/chat-panel/attachment-adapter.ts`) |

**Description:**
The proposed `attachment-adapter.ts` accepts any `att.type.startsWith("image/")` without verifying that the data URI MIME type matches `att.type` or belongs to a safe raster allowlist (allowing `image/svg+xml`). It also imposes no per-item attachment count or byte limit, and forwards non-`data:` `att.uri` strings verbatim as `path` without workspace boundary validation.

**Remediation:**
```ts
import * as path from "node:path";

const ALLOWED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
export const MAX_ATTACHMENTS_PER_ITEM = 5;
export const MAX_IMAGE_BASE64_BYTES = 5 * 1024 * 1024; // ~5 MB per image

export function extractTurnImages(attachments?: AttachmentItem[]): TurnImage[] | undefined {
  if (!attachments?.length) return undefined;
  const images: TurnImage[] = [];
  for (const att of attachments.slice(0, MAX_ATTACHMENTS_PER_ITEM)) {
    const match = /^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(att.uri);
    if (!match) continue;
    const uriMime = match[1].toLowerCase();
    if (!ALLOWED_IMAGE_MIMES.has(uriMime) || uriMime !== att.type.toLowerCase()) continue;
    if (match[2].length > MAX_IMAGE_BASE64_BYTES) continue;
    images.push({ mimeType: uriMime, data: match[2] });
  }
  return images.length > 0 ? images : undefined;
}

export function isPathWithinWorkspace(candidate: string, workspaceRoot: string): boolean {
  if (!workspaceRoot) return false;
  const resolvedRoot = path.resolve(workspaceRoot);
  const resolvedTarget = path.resolve(resolvedRoot, candidate);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}
```
For fallback text labels, sanitize control characters/newlines and truncate `att.name` (e.g., max 200 chars).

---

### SEC-03: Full Base64 Attachment URIs Broadcast in `chat:queueState` + Missing Text Length Caps

| Attribute | Value |
|-----------|-------|
| **Severity** | High |
| **OWASP Category** | A04:2021 — Insecure Design |
| **CWE** | CWE-770 (Allocation of Resources Without Limits or Throttling), CWE-400 (Resource Exhaustion) |
| **Location** | `TDD.md` §5.1 (`QueueItemSummary`), `FSD.md` §3.9 |

**Description:**
1. `QueueItemSummary` includes `attachments?: AttachmentItem[]`, where `AttachmentItem.uri` holds full base64 data URIs. Every `chat:queueAdd`, `chat:queueUpdate`, `chat:queueReorder`, or `chat:queueRemove` emits a full `chat:queueState` snapshot across IPC containing **all** items' base64 payloads (up to 20 items × multiple MB per mutation), causing severe memory/IPC DoS.
2. Neither `FSD.md` nor `TDD.md` specifies a max character length for `text`, `context[].content`, or `context[].label`.

**Remediation:**
1. Introduce `AttachmentSummary` (metadata only, **no `uri`**) for `QueueItemSummary` sent in `chat:queueState`:
   ```ts
   export interface AttachmentSummary {
     name: string;
     type: string;
     size: number;
   }
   ```
   Keep full `AttachmentItem[]` strictly in Extension Host memory inside `TurnQueueManager`.
2. Enforce explicit length caps in `handlers-steer-queue.ts` and the stores:
   - `MAX_TEXT_LENGTH = 50_000` characters (return `INVALID_PAYLOAD` if exceeded)
   - `MAX_CONTEXT_ITEMS_PER_ITEM = 20`
   - `MAX_ATTACHMENTS_PER_ITEM = 5`

---

### SEC-04: `chat:cancelStream` with Missing `tabId` Falls Back to `cancelAll(undefined)`

| Attribute | Value |
|-----------|-------|
| **Severity** | Medium |
| **OWASP Category** | A01:2021 — Broken Access Control |
| **CWE** | CWE-284 (Improper Access Control) |
| **Location** | `extension/src/chat-panel/message-handler/handlers-tab-io.ts:83-88`, `extension/src/pi-workflow/pi-workflow-adapter/adapter-turn-abort.ts:49` |

**Description:**
`TurnAbortRegistry.cancelAll(tabId?: string)` uses `!tabId || !s.tabId || s.tabId === tabId`. If an inbound `chat:cancelStream` or `tab:close` message omits `tabId` (or sends `""`), calling `cancelAll(undefined)` aborts **every running turn across all open tabs**.

**Remediation:**
- In `cancelStreamCase`: require a non-empty `tabId` (or resolve strictly to `h.getEngine().getActiveTabId()`), and **never** pass `undefined` to `cancelAll()`.
- In `tabCloseCase`: return early if `!tabId`.
- In `handlers-steer-queue.ts`: reject any message where `typeof msg.tabId !== "string" || !msg.tabId.trim()`.

---

### SEC-05: `reorder()` Bounds Check Vulnerable to `NaN` / Non-Integer `toIndex`

| Attribute | Value |
|-----------|-------|
| **Severity** | Medium |
| **OWASP Category** | A04:2021 — Insecure Design |
| **CWE** | CWE-20 (Improper Input Validation) |
| **Location** | `FSD.md` §6.5, `TDD.md` §6.2 (`TurnQueueManager.reorder()`) |

**Description:**
Checking `if (toIndex < 0 || toIndex >= state.items.length)` allows `NaN` (and non-integers like `1.5`) through because both comparisons evaluate to `false` for `NaN`. `Array.prototype.splice(NaN, 0, moved)` coerces `NaN` to `0`, silently promoting the item to queue head.

**Remediation:**
```ts
if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex >= state.items.length) {
  return this.fail(tabId, "INVALID_REORDER_INDEX");
}
```

---

### SEC-06: `TAB_READONLY` Guard Not Explicitly Applied to `chat:userMessage`

| Attribute | Value |
|-----------|-------|
| **Severity** | Medium |
| **OWASP Category** | A01:2021 — Broken Access Control |
| **CWE** | CWE-862 (Missing Authorization) |
| **Location** | `extension/src/chat-panel/message-handler.ts:71`, `TDD.md` §4.2 |

**Description:**
`TDD.md` §4.1 correctly enforces `!isSubagentTab(tabId)` (`TAB_READONLY`) in `handlers-steer-queue.ts`. However, `chat:userMessage` (now updated to forward `msg.attachments`) is not explicitly listed as checking `!isSubagentTab(tabId)` on the host. A bypassed webview UI could submit prompts or attachments to a read-only subagent tab.

**Remediation:**
Reuse the shared `isSubagentTab(tabId)` check in `handleCore()` for `case "chat:userMessage":` (when `tabId` is present) and return an error / `TAB_READONLY` without invoking `handleUserMessage()`.

---

### SEC-07: `startingIds` Lock Cleanup Missing `try ... finally`

| Attribute | Value |
|-----------|-------|
| **Severity** | Medium |
| **OWASP Category** | A04:2021 — Insecure Design |
| **CWE** | CWE-362 (Concurrent Execution using Shared Resource with Improper Synchronization) |
| **Location** | `FSD.md` §6.5, `TDD.md` §6.2 (`TurnQueueManager.tryDequeueNext()`) |

**Description:**
If `this.emitQueueState(tabId)` throws synchronously during `tryDequeueNext()`, `this.startingIds.delete(head.id)` is never reached, leaving `head.id` permanently locked. Also, `disposeTab(tabId)` does not purge `startingIds` entries belonging to the closed tab.

**Remediation:**
```ts
this.startingIds.add(head.id);
try {
  head.status = "starting";
  state.items.shift();
  state.activeItemId = head.id;
  this.emitQueueState(tabId);
  head.status = "running";
  return head;
} finally {
  this.startingIds.delete(head.id);
}
```
On `disposeTab(tabId)`, delete any `id` in `state.items` and `state.activeItemId` from `this.startingIds`.

---

### SEC-08: Strict Prohibition of `innerHTML` for All Dynamic Steer/Queue Content

| Attribute | Value |
|-----------|-------|
| **Severity** | Medium |
| **OWASP Category** | A03:2021 — Injection (XSS) |
| **CWE** | CWE-79 (Improper Neutralization of Input During Web Page Generation) |
| **Location** | `TDD.md` §8 (`chat-turn-steer.js`, `chat-queue.js`) |

**Description:**
`TDD.md` §8 recommends `textContent` and notes `(or S.escapeHtml() where unavoidable for static entities)`. Using template-string `innerHTML` even with partial escaping increases risk of attribute-context XSS for tooltips (`title`), `aria-label`, badge labels, queued text, attachment names, and error messages.

**Remediation:**
- Build **all** steer bubbles, badge pills, attachment chips, tooltips, and queue rows strictly with `document.createElement()`, `.textContent`, `.title = ...`, and `.setAttribute("aria-label", ...)`.
- Zero `innerHTML` calls inside `chat-turn-steer.js` and `chat-queue.js`.
- Verify with an XSS payload unit test in `chat-steer-queue-ui.test.ts` (e.g., `<img src=x onerror=alert(1)>` and `" onmouseover="alert(1)` in `text`, `att.name`, and `errorMessage`).

---

### SEC-09: `drainToQueueHead()` Capacity Conflict Against `MAX_QUEUE_PER_TAB`

| Attribute | Value |
|-----------|-------|
| **Severity** | Low |
| **OWASP Category** | A04:2021 — Insecure Design |
| **CWE** | CWE-770 (Allocation of Resources Without Limits or Throttling) |
| **Location** | `TDD.md` §6.1, §6.2 |

**Description:**
If a tab already has `20` queued items and `10` pending steers when the active turn ends, `prependFallbackItems()` could either reject (violating BR-03 zero silent drop) or silently exceed `MAX_QUEUE_PER_TAB = 20`.

**Remediation:**
Explicitly allow `prependFallbackItems()` to exceed `MAX_QUEUE_PER_TAB` by up to `MAX_STEER_PER_TURN` (hard ceiling `30`) while continuing to reject new user `chat:queueAdd` requests at `>= 20`. Document this in code comments and unit tests.

---

### SEC-10: Duplicate Client-Generated `steerId` Not Rejected

| Attribute | Value |
|-----------|-------|
| **Severity** | Low |
| **OWASP Category** | A04:2021 — Insecure Design |
| **CWE** | CWE-362 (Race Condition) |
| **Location** | `FSD.md` §6.4, `TDD.md` §6.1 |

**Description:**
`steerId` is generated client-side. If a duplicate `steerId` is submitted to `TurnSteerBuffer.enqueue()`, `cancelPending()` (`findIndex`) and Webview status matching will affect only the first matching entry.

**Remediation:**
In `TurnSteerBuffer.enqueue()`, validate `typeof input.steerId === "string" && input.steerId.trim().length > 0` and reject duplicates currently in `byTab.get(tabId)` with `INVALID_PAYLOAD`.

---

### SEC-11: `resumePipelineCase()` `tabId` Optionality

| Attribute | Value |
|-----------|-------|
| **Severity** | Low |
| **OWASP Category** | A01:2021 — Broken Access Control |
| **CWE** | CWE-284 (Improper Access Control) |
| **Location** | `extension/src/chat-panel/message-handler/handlers-tab-io.ts:92-97`, `TDD.md` §4.2 |

**Description:**
`resumePipelineCase()` currently accepts `(h, threadId, runId)` with no `tabId`, emitting unscoped `chat:workingStatus`. `TDD.md` §4.2 mentions adding `tabId` "if present".

**Remediation:**
Pass `(msg as any).tabId || h.getEngine().getActiveTabId()` explicitly to `resumePipelineCase()` and include it in both `working: true` and `working: false` emits.

---

### SEC-12: Pre-Existing `style-src 'unsafe-inline'` in Webview CSP (Informational)

`ChatHtmlBuilder.ts:82` includes `style-src ${csp} 'unsafe-inline'`. This is pre-existing and not introduced by SA4E-482 (`chat-queue.css` avoids inline styles). Track tightening `style-src` as a separate hardening ticket.

---

### SEC-13: No Per-Tab IPC Rate Limiting on Steer/Queue Mutations (Informational)

Item counts are capped (`10` / `20`), which limits steady-state memory. For defense-in-depth, consider adding a lightweight per-tab throttle/window counter in `handlers-steer-queue.ts` if excessive rapid mutations are observed in testing.

---

## Security Controls Already Present (Positive Findings)

1. **Strong Webview CSP** (`ChatHtmlBuilder.ts:82`): `default-src 'none'`, per-render nonce `script-src`, and `connect-src 'none'`.
2. **Host as Single Source of Truth**: Webview renders snapshots; host owns `TurnSteerBuffer`, `TurnQueueManager`, and `TAB_READONLY` enforcement.
3. **OI-02 Fix**: Scopes `chat:workingStatus` by `tabId` across `user-message.ts` and `message-routing.ts`, closing a real cross-tab state-flicker bug.
4. **No New Dependencies**: Uses built-in `crypto.randomUUID()` and existing Vitest suite — zero new supply-chain risk.
5. **KSA-240 Isolation**: `chat-steering.js` (rules steering) is explicitly untouched.
6. **Synchronous Atomicity**: `splice()` prevents cancel-vs-drain double-delivery and makes `sendNext()` idempotent.
7. **Privacy-Safe Logging**: `TDD.md` §8 specifies logging metadata only (no raw `data:` URIs in `debugLog`).

---

## Conditions for Phase 5 Sign-Off

Before Phase 5.7 (`SECURITY-ASSESSMENT.md`) / Phase 6 (`PENTEST-REPORT.md`), `dev-agent` must verify:

- [ ] **SEC-01:** `buildEnrichedText()` allowlists `item.type`, escapes attributes, and neutralizes `</context>` / `</mid_turn_steer>` closing tags (with unit tests).
- [ ] **SEC-02:** `attachment-adapter.ts` enforces `ALLOWED_IMAGE_MIMES` (no `image/svg+xml`), `MAX_ATTACHMENTS_PER_ITEM`, `MAX_IMAGE_BASE64_BYTES`, and `isPathWithinWorkspace()` (with unit tests).
- [ ] **SEC-03:** `QueueItemSummary` sends attachment metadata only (`name`, `type`, `size` — no `uri`) in `chat:queueState`, and `MAX_TEXT_LENGTH` is enforced on steer/queue inputs.
- [ ] **SEC-04:** `cancelStreamCase` / `tabCloseCase` / `handlers-steer-queue.ts` never fall back to `cancelAll(undefined)`.
- [ ] **SEC-05:** `reorder()` validates `Number.isInteger(toIndex)` before bounds check.
- [ ] **SEC-06:** `isSubagentTab(tabId)` guard applied to `chat:userMessage` in addition to steer/queue handlers.
- [ ] **SEC-07:** `startingIds.delete()` wrapped in `try ... finally` and cleaned up on `disposeTab()`.
- [ ] **SEC-08:** Zero `innerHTML` usage in `chat-turn-steer.js` and `chat-queue.js` (covered by XSS test in `chat-steer-queue-ui.test.ts`).
