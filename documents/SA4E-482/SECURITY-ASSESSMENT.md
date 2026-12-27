# 🔒 Security Assessment Report — SA4E-482 (Phase 5.7)

## Document Information

| Field | Value |
|-------|-------|
| Project | SDLC-Agents-4-Enterprise (`extension/`) |
| Jira Ticket | SA4E-482 |
| Feature | Chat Panel Mid-Turn Steer & Managed Per-Tab FIFO Message Queue |
| Phase | Phase 5.7 — Security Code Review |
| Scope | Verification of `SEC-01`–`SEC-11` from [SECURITY-REVIEW.md](SECURITY-REVIEW.md) + OWASP Top 10 / XSS / Path Traversal / Secrets / Prototype Pollution / ReDoS scan across 14 source files |
| Date | 2026-12-26 |
| Assessor | Security Agent |
| Version | 1.0 |
| **Verdict** | **Approve with conditions** |

---

## Executive Summary

A direct line-by-line security code review was performed against the actual SA4E-482 implementation across all 14 target source files (and supporting `ChatHtmlBuilder.ts`, `chat-inbox.js`, `chat-send.js`, and `chat-steer-queue-ui.test.ts`).

**All 11 Phase 3.7 findings (`SEC-01` through `SEC-11`) are FIXED & VERIFIED in the source code.** No Critical, High, or blocking regressions were introduced. Webview DOM handling in `chat-turn-steer.js` and `chat-queue.js` is completely free of `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `new Function`, and `document.write`, backed by automated XSS tests in `chat-steer-queue-ui.test.ts` and a strict nonce-based CSP in `ChatHtmlBuilder.ts:74`.

Four minor residual / defense-in-depth findings (`NEW-01`–`NEW-04`, 1 Medium + 3 Low) and one Informational note (`NEW-05`) were identified alongside the two pre-existing notes (`SEC-12`, `SEC-13`). None represent an exploitable Critical/High vulnerability in the local VS Code extension threat model.

**Overall Risk Rating:** Low (post-remediation code review)

| Severity | Count |
|----------|-------|
| 🔴 Critical | 0 |
| 🟠 High | 0 |
| 🟡 Medium | 1 (`NEW-01`) |
| 🔵 Low | 3 (`NEW-02`, `NEW-03`, `NEW-04`) |
| ℹ️ Informational | 3 (`NEW-05`, `SEC-12`, `SEC-13`) |

> **Verdict: `Approve with conditions`**
>
> All Phase 3.7 conditions (`SEC-01`–`SEC-11`) are verified fixed. SA4E-482 may proceed to **Phase 6 (Testing)**. Address `NEW-01` (`context[].content`/`label` length caps + `typeof text === "string"` check) and `NEW-02` (`CSS.escape` in `chat-turn-steer.js:104`) before release or track as a hardening follow-up.

---

## SEC-01 – SEC-11 Remediation Verification Matrix

| ID | Original Severity | Summary | Verified Status | Evidence (Actual Source File:Line) |
|----|------------------|---------|-----------------|-------------------------------------|
| **SEC-01** | High | XML delimiter breakout & prompt injection in `buildEnrichedText()` / `<mid_turn_steer>` | **FIXED / VERIFIED** | `message-routing.ts:32-59` (`ALLOWED_CTX_TYPES`, `escapeXmlAttr()`, `escapeClosingTag()`); `stream-loop-steer.ts:7-20` (`escapeSteerClosingTag()`). Minor note: opening `<mid_turn_steer>` not escaped (`NEW-05`). |
| **SEC-02** | High | Missing attachment size, count, MIME allowlist (`image/svg+xml`) & workspace path check | **FIXED / VERIFIED** | `attachment-adapter.ts:19-70` (`ALLOWED_IMAGE_MIMES` excludes `image/svg+xml`, `DATA_IMAGE_RE`, `MAX_ATTACHMENTS_PER_ITEM = 5`, `MAX_IMAGE_BASE64_BYTES = 5 MiB`, `isPathWithinWorkspace()`, `sanitizeAttachmentName()`). Note: lexical path check only (`NEW-03`). |
| **SEC-03** | High | Full base64 URIs in `chat:queueState` + missing text length caps | **FIXED / VERIFIED** (with gap `NEW-01`) | `steer-queue-protocol.ts:12-16,48-63` (`AttachmentSummary` has `{name,type,size}` only, no `uri`; `MAX_TEXT_LENGTH = 50_000`); `turn-queue-validation.ts:41-62` (`summarizeQueueItem()` strips `uri`); `turn-steer-buffer.ts:132-140`. Gap: `context[].content`/`label` length caps & `typeof text === "string"` check (`NEW-01`). |
| **SEC-04** | Medium | `chat:cancelStream` with missing `tabId` falling back to `cancelAll(undefined)` | **FIXED / VERIFIED** | `handlers-tab-io.ts:84-93` (`cancelStreamCase` resolves `targetTabId` and skips `cancel` if empty); `handlers-tab-io.ts:138-147` (`tabCloseCase` returns early if `!tabId?.trim()`); `handlers-steer-queue.ts:144-149` (`rejectMissingTab`). |
| **SEC-05** | Medium | `reorder()` vulnerable to `NaN` / non-integer `toIndex` | **FIXED / VERIFIED** | `turn-queue-manager.ts:95-97` (`if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex >= state.items.length)`). |
| **SEC-06** | Medium | `TAB_READONLY` guard missing on `chat:userMessage` | **FIXED / VERIFIED** | `message-handler.ts:112-119` (`isSubagentTabHost(m.tabId)` returns `TAB_READONLY` error before calling `handleUserMessage`); `handlers-steer-queue.ts:16-27,150-153` enforces same guard on all 10 steer/queue messages. |
| **SEC-07** | Medium | `startingIds` lock cleanup missing `try ... finally` & `disposeTab()` cleanup | **FIXED / VERIFIED** | `turn-queue-manager.ts:144-156` (`try { ... } finally { this.startingIds.delete(head.id); }`); `turn-queue-manager.ts:170-177` (`disposeTab()` deletes `items` & `activeItemId` from `startingIds`). |
| **SEC-08** | Medium | Prohibition of `innerHTML` for dynamic steer/queue content | **FIXED / VERIFIED** | Zero `innerHTML`/`outerHTML`/`insertAdjacentHTML` in `chat-turn-steer.js` and `chat-queue.js`; all dynamic text uses `.textContent`/`.title`/`.setAttribute("aria-label", ...)`. Verified by `chat-steer-queue-ui.test.ts:53-117`. |
| **SEC-09** | Low | `drainToQueueHead()` capacity conflict vs `MAX_QUEUE_PER_TAB` | **FIXED / VERIFIED** | `steer-queue-protocol.ts:11` (`MAX_QUEUE_FALLBACK_CEILING = 30`); `turn-queue-manager.ts:57-67` (`prependFallbackItems()` caps at ceiling 30 while `enqueue()` keeps user limit 20). |
| **SEC-10** | Low | Duplicate client-generated `steerId` not rejected | **FIXED / VERIFIED** | `turn-steer-buffer.ts:126-146` (rejects empty `steerId` and duplicate `steerId` in `byTab.get(tabId)` with `INVALID_PAYLOAD`). |
| **SEC-11** | Low | `resumePipelineCase()` `tabId` optionality | **FIXED / VERIFIED** | `handlers-tab-io.ts:29-31,96-106` (passes explicit `tabId`, falls back to `getActiveTabId()`, attaches `tabTag` to both `working: true` and `working: false` emits). |

---

## OWASP Top 10 (2021) & Targeted Static Scan

| Check Category | Result | Notes |
|----------------|--------|-------|
| **XSS (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`)** | ✅ Clean | 0 hits in executable code across all 14 reviewed files. Comment references only in `chat-turn-steer.js:3` and `chat-queue.js:3`. |
| **Dynamic Code Execution (`eval`, `new Function`)** | ✅ Clean | 0 hits across all 14 reviewed files. |
| **Hardcoded Secrets / API Keys / Tokens** | ✅ Clean | 0 hardcoded credentials. Only `getSecrets` dependency-injection getter in `message-handler.ts:51,131`. |
| **Prototype Pollution (`__proto__`, `constructor.prototype`)** | ✅ Clean | 0 hits across all 14 reviewed files. Host stores use `Map` (`byTab`, `tabs`). |
| **ReDoS** | ✅ Clean | `DATA_IMAGE_RE = /^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/` (`attachment-adapter.ts:21`) has disjoint character classes and linear runtime. `new RegExp(\`</\\s*${tagName}\\s*>\`, "gi")` (`message-routing.ts:44`) only uses allowlisted literal `tagName` values. |
| **Path Traversal (CWE-22)** | ⚠️ Minor Note | `isPathWithinWorkspace()` checks `path.resolve` + `path.relative` properly; does not call `fs.realpathSync` for symlink targets (`NEW-03`). |
| **A01:2021 — Broken Access Control** | ✅ Clean | `TAB_READONLY` enforced host-side on both `chat:userMessage` and all 10 steer/queue handlers. `tabId` isolation verified in `chat-inbox.js`, `TurnSteerBuffer`, `TurnQueueManager`, and `cancelStreamCase`. |
| **A02:2021 — Cryptographic Failures** | ✅ Clean | Uses Node `node:crypto` `randomUUID()` (`turn-queue-manager.ts:7`) and `window.crypto.randomUUID()` (`chat-turn-steer.js:18-20`). |
| **A03:2021 — Injection** | ✅ Clean (Info note) | XML tag allowlist + escaping in `message-routing.ts` and `</mid_turn_steer>` escaping in `stream-loop-steer.ts`. See `NEW-02` (CSS selector escaping) and `NEW-05` (opening tag). |
| **A04:2021 — Insecure Design** | ⚠️ Minor Gap | See `NEW-01` (`context[].content`/`label` length caps & runtime `typeof text === "string"` check). |
| **A05:2021 — Security Misconfiguration** | ℹ️ Pre-existing | `style-src 'unsafe-inline'` in `ChatHtmlBuilder.ts:74` (`SEC-12`). |
| **A06:2021 — Vulnerable Components** | ✅ Clean | Zero new third-party dependencies added by SA4E-482. |
| **A07:2021 — Auth Failures** | N/A | Local VS Code Extension Host ↔ Webview IPC. |
| **A08:2021 — Data Integrity Failures** | ✅ Clean | Host is single source of truth; synchronous `splice()` atomicity prevents double-delivery. |
| **A09:2021 — Logging & Monitoring** | ✅ Clean | `user-message.ts:89` logs truncated text (`slice(0, 80)`) and counts only; no base64 URIs logged. |
| **A10:2021 — SSRF** | ✅ Clean | Webview CSP sets `connect-src 'none'`. No outbound HTTP calls added in SA4E-482. |

---

## Remaining / New Findings

### NEW-01: Missing Length Caps on `context[].content` / `context[].label` and Runtime `typeof text === "string"` Check

| Attribute | Value |
|-----------|-------|
| **Severity** | Medium |
| **OWASP Category** | A04:2021 — Insecure Design |
| **CWE** | CWE-770 (Allocation of Resources Without Limits or Throttling), CWE-20 (Improper Input Validation) |
| **Location** | `extension/src/chat-panel/turn-queue-validation.ts:36-52`, `extension/src/chat-panel/turn-steer-buffer.ts:126-146` |
| **Status** | Open |

**Description:**
Both `validateQueuePayload()` and `TurnSteerBuffer.validateEnqueue()` cap `text.length <= MAX_TEXT_LENGTH` (50,000) and `context.length <= MAX_CONTEXT_ITEMS_PER_ITEM` (20), but do **not** cap the character length of individual `context[].content` or `context[].label` strings. Additionally, `text.length > MAX_TEXT_LENGTH` evaluates to `false` if a malformed non-string value (e.g., object/number) passes runtime validation.

**Evidence (`turn-queue-validation.ts:44-47`):**
```ts
if (text.length > MAX_TEXT_LENGTH) return { errorCode: "INVALID_PAYLOAD", errorMessage: `Text exceeds ${MAX_TEXT_LENGTH} chars` };
if ((context?.length ?? 0) > MAX_CONTEXT_ITEMS_PER_ITEM) {
  return { errorCode: "INVALID_PAYLOAD", errorMessage: `Too many context items (max ${MAX_CONTEXT_ITEMS_PER_ITEM})` };
}
```

**Impact:**
A malformed or compromised webview message could enqueue up to 20 context items containing unbounded `content` strings, amplifying memory and IPC usage inside `chat:queueState` snapshots (which include `item.context`).

**Remediation:**
```ts
export const MAX_CONTEXT_CONTENT_LENGTH = 50_000;
export const MAX_CONTEXT_LABEL_LENGTH = 200;

if (typeof text !== "string") {
  return { errorCode: "INVALID_PAYLOAD", errorMessage: "Text must be a string" };
}
if (context?.some((c) => (c.content?.length ?? 0) > MAX_CONTEXT_CONTENT_LENGTH || (c.label?.length ?? 0) > MAX_CONTEXT_LABEL_LENGTH)) {
  return { errorCode: "INVALID_PAYLOAD", errorMessage: "Context item exceeds max length" };
}
```

---

### NEW-02: Unescaped CSS Attribute Selector Interpolation in `updateSteerBubbleDom()`

| Attribute | Value |
|-----------|-------|
| **Severity** | Low |
| **OWASP Category** | A03:2021 — Injection |
| **CWE** | CWE-20 (Improper Input Validation) |
| **Location** | `extension/webview-assets/chat/chat-turn-steer.js:104-105` |
| **Status** | Open |

**Description:**
`updateSteerBubbleDom()` concatenates `rec.steerId` and `rec.tabId` directly into a `document.querySelector()` CSS selector string. If either identifier contains `"` or `]`, `querySelector()` can throw a `SyntaxError` DOMException (breaking the status update) or match an unintended node. This is **not** XSS.

**Evidence (`chat-turn-steer.js:104-105`):**
```js
var selector = '.oc-steer-msg[data-steer-id="' + rec.steerId + '"][data-tab-id="' + rec.tabId + '"]';
var card = document.querySelector(selector);
```

**Remediation:**
```js
var cards = document.querySelectorAll(".oc-steer-msg");
var card = null;
for (var i = 0; i < cards.length; i++) {
  if (cards[i].getAttribute("data-steer-id") === rec.steerId && cards[i].getAttribute("data-tab-id") === rec.tabId) {
    card = cards[i];
    break;
  }
}
```

---

### NEW-03: `isPathWithinWorkspace()` Lexical-Only Check (No Symlink Resolution)

| Attribute | Value |
|-----------|-------|
| **Severity** | Low |
| **OWASP Category** | A01:2021 — Broken Access Control |
| **CWE** | CWE-59 (Improper Link Resolution Before File Access) |
| **Location** | `extension/src/chat-panel/attachment-adapter.ts:30-36` |
| **Status** | Open |

**Description:**
`isPathWithinWorkspace()` uses `path.resolve()` and `path.relative()` without resolving symlinks via `fs.realpathSync()`. A symlink inside the workspace pointing outside `workspaceRoot` would pass the lexical check.

**Remediation:**
When the target path exists on disk, compare `fs.realpathSync(resolvedRoot)` and `fs.realpathSync(resolvedTarget)` before evaluating `path.relative()`.

---

### NEW-04: Image Preview URI Prefix Check in `chat-turn-steer.js`

| Attribute | Value |
|-----------|-------|
| **Severity** | Low |
| **OWASP Category** | A03:2021 — Injection |
| **CWE** | CWE-79 / Defense-in-Depth |
| **Location** | `extension/webview-assets/chat/chat-turn-steer.js:88-90` |
| **Status** | Open |

**Description:**
`appendSteerAttachments()` checks `att.type.indexOf("image/") === 0 && att.uri && att.type !== "image/svg+xml"` before assigning `img.src = att.uri`. Although CSP (`img-src ${csp} data:;`) blocks external network URLs, verifying the actual `data:` URI prefix aligns the client check with the host's `ALLOWED_IMAGE_MIMES` allowlist.

**Remediation:**
```js
var safeDataUri = /^data:image\/(png|jpeg|webp|gif);base64,/i.test(att.uri || "");
if (safeDataUri && att.type !== "image/svg+xml") {
  var img = document.createElement("img");
  img.src = att.uri;
  img.alt = att.name || "Attached image";
  row.appendChild(img);
}
```

---

### NEW-05: Opening `<mid_turn_steer>` Tag Not Escaped in `stream-loop-steer.ts` (Informational)

`extension/src/pi-workflow/pi-workflow-adapter/stream-loop-steer.ts:8` escapes closing `</mid_turn_steer>` tags (preventing delimiter breakout) but does not escape opening `<mid_turn_steer>` tags inside steer text. Consider neutralizing both `<mid_turn_steer>` and `</mid_turn_steer>` (or adding a per-drain nonce attribute) for stricter prompt boundary hygiene.

---

### Pre-Existing Notes Retained

- **SEC-12 (Informational):** `style-src ${csp} 'unsafe-inline'` in `ChatHtmlBuilder.ts:74` (pre-existing, out of SA4E-482 scope).
- **SEC-13 (Informational):** No per-tab IPC rate limiting on rapid steer/queue mutations (mitigated by count caps `10` / `20`).

---

## Security Headers / Webview CSP Assessment

| Directive / Header | Status | Notes |
|--------------------|--------|-------|
| `default-src 'none'` | ✅ | Strict deny-by-default (`ChatHtmlBuilder.ts:74`). |
| `script-src 'nonce-${nonce}'` | ✅ | Per-render cryptographic nonce; blocks inline `<script>`. |
| `style-src ${csp} 'unsafe-inline'` | ⚠️ | Pre-existing (`SEC-12`); `chat-queue.css` uses no inline styles. |
| `img-src ${csp} data:` | ✅ | Blocks external image egress; SVG excluded in `attachment-adapter.ts` & `chat-turn-steer.js`. |
| `font-src ${csp}` | ✅ | Local webview fonts only. |
| `connect-src 'none'` | ✅ | Zero direct webview network egress. |

---

## Remediation Priority

| Priority | Finding | Effort | Impact |
|----------|---------|--------|--------|
| 1 | `NEW-01` — Cap `context[].content`/`label` lengths & validate `typeof text === "string"` | Low | Closes remaining IPC/memory DoS edge case in `chat:queueState`. |
| 2 | `NEW-02` — Replace CSS selector concatenation in `chat-turn-steer.js:104` | Low | Prevents `SyntaxError` on special chars in `steerId`/`tabId`. |
| 3 | `NEW-03` — Add `fs.realpathSync` check in `isPathWithinWorkspace()` | Low | Prevents symlink workspace escape. |
| 4 | `NEW-04` — Tighten `img.src` URI prefix check in `chat-turn-steer.js:88` | Low | Aligns webview preview check with host MIME allowlist. |
| 5 | `NEW-05` — Escape opening `<mid_turn_steer>` tag | Low | Prompt boundary hardening. |

---

## Appendix

### A. Scope Limitations
- Static code review of the 14 listed SA4E-482 files plus `ChatHtmlBuilder.ts`, `chat-inbox.js`, `chat-send.js`, and `chat-steer-queue-ui.test.ts`.
- Dynamic / runtime penetration testing in a live VS Code host is covered by **Phase 6**.
- Pre-existing unrelated working-tree changes were not audited.
