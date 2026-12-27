# UI Specification (UI-SPEC)

## SDLC-Agents-4-Enterprise — SA4E-483: Centralized Backend Tool Policy & Full Tool Catalog in Tools & Approvals Manager

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-483 |
| Epic | SA4E-411 — `[EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX` |
| Author | UI/UX Designer Agent |
| Version | 1.0 |
| Date | 2026-12-27 |
| Status | Draft (Pending BA Review Gate — Step 2b.5) |
| Source Requirements | [BRD.md](BRD.md) (US-4, US-5, US-6) |
| Existing UI References | `extension/src/sidebar/tool-approvals-panel.ts`, `extension/src/chat-panel/sandbox-approval-store.ts`, `extension/src/pi-agent/extensions/tool-definitions.ts`, `backend/src/server/routes/admin/mcp-admin-view.ts`, `backend/src/viewer/admin/index.html` |

---

## 1. Design Systems (Extracted from Existing Code)

### 1.1 Screen 1 — VS Code Extension Webview (`tool-approvals-panel.ts`)

| Token | Value / Variable | Notes |
|-------|------------------|-------|
| Font family | `var(--vscode-font-family)` | Inherited from VS Code host theme |
| Code font | `var(--vscode-editor-font-family)` | Used for tool names & approval keys |
| Text foreground | `var(--vscode-foreground)` | Primary body/row text |
| Muted foreground | `var(--vscode-descriptionForeground)` | Headers, subtitles, empty states |
| Border / Divider | `var(--vscode-panel-border, rgba(128,128,128,0.25))` | Table row borders, toolbar divider |
| Search input bg/fg | `var(--vscode-input-background)` / `var(--vscode-input-foreground)` | Border: `var(--vscode-input-border, rgba(128,128,128,0.4))` |
| Active pill / primary | `var(--vscode-button-background)` / `var(--vscode-button-foreground)` | Active filter pill |
| Secondary button | `var(--vscode-button-secondaryBackground)` / `var(--vscode-button-secondaryForeground)` | Inactive pills, `Refresh`, `Remove` |
| Danger button | `#dc2626` / `#ffffff` (disabled `opacity: 0.45`) | `Clear All` (matches existing `.danger`) |
| Workspace badge | `rgba(59,130,246,0.18)` bg / `#60a5fa` fg | Matches existing `.badge-ws` |
| Global badge | `rgba(245,158,11,0.20)` bg / `#fbbf24` fg | Matches existing `.badge-gl` |
| Kind badge | `rgba(148,163,184,0.18)` bg / `var(--vscode-foreground)` fg | Matches existing `.badge-kind` |
| Security / CSP | `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';` | Strict nonce-based CSP; HTML-escape all dynamic text |
| Border radius | `4px` (inputs/buttons), `10px` (pill badges) | Matches existing webview |

### 1.2 Screen 2 — Admin Portal SPA (`backend/src/viewer/admin/index.html`)

| Token | Value | Notes |
|-------|-------|-------|
| Font family | `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif` | Existing Admin Portal font |
| Page background | `#f8fafc` | Light canvas |
| Card surface | `#ffffff`, `border-radius: 8px`, `box-shadow: 0 1px 3px rgba(0,0,0,.1)` | Existing `.card` |
| Sidebar | `240px` fixed, `#1e293b` bg, `#e2e8f0` text, active `#3b82f6` | Existing `.sidebar` / `.nav-item.active` |
| Table header | `#f1f5f9` bg, `#475569` text, `font-weight: 600` | Existing `th` |
| Row border | `#e2e8f0` | Existing `td` divider |
| Expanded row | `#eff6ff` | Existing `tr.expanded-row` |
| Sub-table container | `#fafbfc` / `#fff`, `border: 1px solid #e2e8f0`, `border-radius: 6px` | Existing `.sub-table` |
| Primary / danger / success | `#3b82f6` / `#ef4444` / `#22c55e` | Existing `.btn-*` |
| Badges | Green `#dcfce7`/`#166534`, Red `#fee2e2`/`#991b1b`, Yellow `#fef3c7`/`#92400e`, Blue `#dbeafe`/`#1e40af`, Purple `#f3e8ff`/`#6b21a8` | Existing `.badge-*` |
| Toggle switch | `36px × 20px`, off `#cbd5e1`, on `#22c55e` | Existing `.toggle-switch` |
| Toast feedback | Success `#f0fdf4`/`#86efac`; Error `#fef2f2`/`#fca5a5` | Existing fixed bottom-right toast pattern |

---

## 2. Screen 1: VS Code Extension — Tools & Approvals Manager Webview

**User Stories:** US-5, US-6  
**Target File (DEV):** `extension/src/sidebar/tool-approvals-panel.ts`  
**Panel Title:** `Tools & Approvals` (replaces `Saved Tool Approvals`; viewType remains `sdlcToolApprovals`)

### 2.1 Wireframe

![Wireframe — VS Code Tools & Approvals Manager](diagrams/ui-tools-approvals-panel.png)
*[Edit in draw.io](diagrams/ui-tools-approvals-panel.drawio)*

> **Note:** Wireframe PNG export requires `draw.io.exe` outside the sandbox (see Section 5 — Rendering Status).

### 2.2 Merged Catalog Data Sources

Rows are merged from three sources into a single, deduplicated list:

1. **Static Local Tool Definitions:** `TOOLS` from `extension/src/pi-agent/extensions/tool-definitions.ts` (e.g., `jira_get_issue`, `mem_search`, `mem_generate`, `mem_ingest`, `code_search`, `get_curated_context`, `find_tools`, `execute_dynamic_tool`).
2. **Live Backend MCP Tool Catalog:** `GET /mcp/tools/list` enriched with optional backend policy metadata (`server_id`, `visibility`, `outputMasking`, `requireApproval`).
3. **Persisted VS Code Memento Grants:** `SANDBOX_ALLOWED_KEYS` (`"sdlcAgents.sandbox.allowedDangerousArgs"`) from both `context.workspaceState` and `context.globalState` via `extension/src/chat-panel/sandbox-approval-store.ts`.

**Deduplication & Scoping Rules:**
- If an MCP tool appears in both `TOOLS` and `GET /mcp/tools/list`, merge into one row preserving live backend policy metadata.
- If the same approval key exists in **both** `workspaceState` and `globalState`, render **two separate rows** (one per scope) so each grant can be revoked independently (`BR-09`, US-5 AC).
- Default sort order: Saved grants first (`workspace` → `global`), then remaining catalog tools alphabetically by `key`.

### 2.3 UI Elements & Controls

| ID | Element | Type | Required | Description & Behavior |
|----|---------|------|----------|------------------------|
| `UI-101` | Panel Title + Counts | Header Label | Yes | `Tools & Approvals (N total · M saved · H hidden)` — updates dynamically on refresh/filter/revoke |
| `UI-102` | Search Input | `<input type="search">` | Yes | Case-insensitive live filter matching `key`, `type`, `approvalStatus`, `serverId`, and backend policy badge text |
| `UI-103` | Filter Pills | Button Group (`role="group"`) | Yes | Options: `All` (default), `Saved only`, `Workspace`, `Global`, `Hidden by server`. Shows count per pill. Active pill uses `var(--vscode-button-background)` |
| `UI-104` | Refresh Button | Secondary Button | Yes | Sends `{ type: 'refresh' }` to re-fetch `GET /mcp/tools/list` and re-read both Memento stores |
| `UI-105` | Clear All Button | Danger Button | Yes | Triggers VS Code modal confirmation (`UI-108`). Disabled (`opacity: 0.45`) when `savedGrantCount === 0` (`BR-10`) |
| `UI-106` | Offline / Degraded Banner | Alert Banner | Conditional | Shown only when `GET /mcp/tools/list` fails/times out. Non-blocking: local `TOOLS` and saved Memento grants remain fully visible and manageable |
| `UI-107` | Merged Catalog Table | Data Table | Yes | 5 columns (detailed in Section 2.4). All dynamic strings HTML-escaped |
| `UI-108` | Clear All Confirmation Modal | VS Code `showWarningMessage` (`{ modal: true }`) | Yes | Confirms deletion of all `M` saved grants in both `workspaceState` and `globalState`. Explicitly states: *"Backend server policies are NOT affected."* |
| `UI-109` | Empty / Loading States | Inline State Panels | Yes | Contextual empty/loading messages (detailed in Section 2.6) |

### 2.4 Table Columns & Badges (`UI-107`)

| # | Column | Content Format | Badges / Variants |
|---|--------|----------------|-------------------|
| 1 | **Tool / Approval Key** | Monospace `<code>` key + muted source caption (`source: local TOOLS + live MCP (code-intel)` or `workspaceState` / `globalState`) | Server-hidden tools use muted red tint on key text |
| 2 | **Type** | Single badge | `MCP Tool` (neutral slate) · `Sandbox` (zinc) |
| 3 | **Approval Status** | Single badge | `Always Allow (workspace)` (`.badge-ws`, blue) · `Always Allow (global)` (`.badge-gl`, amber) · `Ask (default)` (neutral gray) |
| 4 | **Backend Policy** | Stacked/wrapped inline badges (or `Local only (N/A)` for Sandbox grants) | `Visible` (green) · `Hidden` (red) · `Masked: pii-secrets` (blue) · `Masked: strict` (purple) · `Approval: always` (amber). Omitted `Masked: none` shown softly as `Unmasked` or omitted to reduce noise. |
| 5 | **Actions** | Row action | `Remove` button (`data-remove-key`, `data-remove-scope`) shown **only** on rows backed by a saved Memento grant; `—` for unsaved catalog rows |

### 2.5 Sync Status Indicator (Header Right)

| State | Visual | Text |
|-------|--------|------|
| Synced | Green dot pill (`#14532d` / `#86efac`) | `● Backend policy synced · HH:mm:ss` |
| Syncing | Blue pill (`#1e3a5f` / `#93c5fd`) | `↻ Refreshing policies…` |
| Degraded / Offline | Amber pill (`#422006` / `#fde68a`) | `⚠ Offline — local catalog only` |

### 2.6 Empty, Loading & Error States (`UI-109`)

| State | Trigger | UI Behavior |
|-------|---------|-------------|
| **Loading** | Initial open or `Refresh` click | Keep toolbar visible; render subtle inline loading banner / 3 skeleton rows: `"Loading tool catalog and backend policies…"` |
| **Empty Filter Result** | Search/pill combination yields 0 rows | Hide table body, show centered message: `"No tools match the current filter."` + `Reset Filters` button |
| **Zero Saved Grants** | `workspaceState` and `globalState` both empty | Catalog rows (`TOOLS` + live MCP) **still render** with `Ask (default)` status; `Clear All` is disabled; `Saved only` pill shows `"No saved tool approvals yet."` |
| **Backend Offline / 4xx / 5xx** | `GET /mcp/tools/list` fails | Render `UI-106` amber banner with concise reason; continue rendering local `TOOLS` + saved Memento grants without blanking the panel |
| **Remove Success** | User clicks `Remove` | Only the targeted `(key, scope)` is deleted from Memento; table refreshes immediately while any same-named entry in the other scope remains |
| **Clear All Confirmed** | User clicks `Clear All` in modal | Clears both Mementos; reloads view showing catalog tools with `Ask (default)`; `Clear All` becomes disabled |

### 2.7 Accessibility & Security

- **Keyboard:** All filter pills, `Refresh`, `Clear All`, `Remove`, and `Reset Filters` are native `<button>` elements reachable via `Tab` and activatable via `Enter`/`Space`.
- **ARIA:** Filter pill group has `role="group" aria-label="Filter tools by approval or policy state"` and `aria-pressed="true|false"` per pill. Offline/error banner uses `role="status" aria-live="polite"`. Search input has `aria-label="Filter tool, key, type, or policy"`.
- **Contrast:** All badge foreground/background pairs maintain ≥ 4.5:1 contrast on dark VS Code themes; high-contrast themes inherit `--vscode-*` variables where applicable.
- **CSP & XSS:** Strict `script-src 'nonce-${nonce}'`; every interpolated string (`key`, `server_id`, `description`, badge label, error text) is passed through `esc()`.

### 2.8 DEV Implementation Notes (Screen 1)

- **Reuse:** `SANDBOX_ALLOWED_KEYS` from `sandbox-approval-store.ts`, `TOOLS` from `tool-definitions.ts`, existing nonce CSP and `esc()` helper in `tool-approvals-panel.ts`.
- **Message Protocol (Webview ↔ Extension Host):**
  - Webview → Host: `{ type: 'refresh' }`, `{ type: 'remove', key, scope }`, `{ type: 'clearAll' }`.
  - Host → Webview: `{ type: 'catalog', entries, syncStatus: 'synced' | 'offline', syncedAt?, error? }`.
- **Responsive:** Toolbar wraps cleanly (`flex-wrap: wrap`) inside narrow VS Code split panes (`≥ 640px` optimal; `< 640px` table scrolls horizontally inside `.table-wrap`).

---

## 3. Screen 2: Admin Portal — MCP Management Tool Policy Table

**User Story:** US-4  
**Target Files (DEV):** `backend/src/viewer/admin/index.html` (`MCPServersPage`), `backend/src/server/routes/admin/mcp-admin-view.ts`, `backend/src/server/routes/admin/mcp-admin-handlers.ts`  
**Route:** `/admin` → Sidebar → **MCP Servers** → Expand server row (`▼ code-intel`)

### 3.1 Wireframe

![Wireframe — Admin Portal MCP Management Tool Policy Table](diagrams/ui-admin-mcp-policy.png)
*[Edit in draw.io](diagrams/ui-admin-mcp-policy.drawio)*

> **Note:** Wireframe PNG export requires `draw.io.exe` outside the sandbox (see Section 5 — Rendering Status).

### 3.2 Layout & Integration with Existing `MCPServersPage`

The new per-`(server_id, tool_name)` policy table replaces the single `Enabled` checkbox inside the existing expanded server `.sub-table` in `MCPServersPage`:
- Preserves existing `.sidebar` (`240px`), `.header` (`+ Add Server`), server filter input, server row actions (`Restart`, `Edit`, `Logs`, `Remove`), and log viewer drawer.
- Adds a persistent DB policy banner note (`UI-202`) reminding admins that changes persist in DB (replacing RAM-only `ctx.toolToggles`) and are audited via `recordAudit`.
- Expands the sub-table header from `[#, Tool Name, Description, Enabled]` to `[Tool Name (server_id / tool_name), Show / Hide, Masking, Approval, Save / Audit]`.

### 3.3 UI Elements & Controls

| ID | Element | Type | Required | Options / Format | Behavior |
|----|---------|------|----------|------------------|----------|
| `UI-201` | Page Header | Title + Badge | Yes | `MCP Servers — Tool Policy Management` | Matches existing `.header` with `+ Add Server` CTA |
| `UI-202` | Persistence Notice | Inline Info Bar | Yes | `"Persisted in DB (not RAM toolToggles) · Every change audited via recordAudit"` | Sets governance expectation |
| `UI-203` | Tool Filter + Summary | Input + Text | Yes | Filter tools within expanded server; right-aligned summary counts (`visible / hidden / masked / approval: always`) | Client-side instant filter |
| `UI-204` | Show / Hide Control | Toggle Pill / Switch | Yes | `visible` (green `● Visible`) · `hidden` (red `○ Hidden`) | Calls policy PUT immediately; disabled during in-flight save |
| `UI-205` | Masking Selector | `<select>` | Yes | `none` · `pii-secrets` (default for read-data tools) · `strict` (purple accent) | Updates `outputMasking` on `POST /mcp/tools/call` |
| `UI-206` | Approval Selector | `<select>` | Yes | `default` · `always` (amber accent) | Updates `requireApproval` metadata surfaced to extension |
| `UI-207` | Save / Audit Indicator | Inline Status Cell | Yes | Shows `✓ Saved · <actor>` + UTC timestamp + `audited`, OR `↻ Saving…`, OR `— Default policy` | Gives row-level confirmation and audit traceability |
| `UI-208` | Success Toast | Fixed Bottom-Right Toast | Conditional | Green `#f0fdf4`/`#86efac`: `Policy saved & audited: <server> / <tool> (...)` | Auto-dismisses after 4s; dismissible via `✕` |
| `UI-209` | Error Toast + Revert | Fixed Bottom-Right Toast | Conditional | Red `#fef2f2`/`#fca5a5`: error reason + `"Reverted control to previous persisted value."` | Reverts inline control to last persisted DB state |
| `UI-210` | Audit Record Schema | Reference / Audit Log Link | Reference | `action: "mcp.tool_policy.update"`, `target: "<server>/<tool>"`, `actor`, `before`, `after` | Written server-side via `recordAudit` on every mutation |

### 3.4 Inline Row Visual States

| State | Row Background | Save / Audit Cell (`UI-207`) | Controls State |
|-------|----------------|------------------------------|----------------|
| **Persisted (override exists)** | `#ffffff` (or `#f8fafc` alt) | `✓ Saved · <updated_by>` + `YYYY-MM-DD HH:mm UTC · audited` | Enabled |
| **Default (no DB override row)** | `#f8fafc` | `— Default policy` / `No override row yet` | Enabled (shows effective default, e.g., `pii-secrets` for read-data tools) |
| **Saving (in-flight PUT)** | `#fefce8` (subtle yellow) | `↻ Saving…` + target endpoint caption | Temporarily disabled to prevent race conditions |
| **Hidden (`visibility: 'hidden'`)** | `#ffffff` with red tool name `#991b1b` | `✓ Saved · <actor>` + `audited` | Enabled (`○ Hidden` red pill) |
| **Save Failed (403 / 5xx / network)** | Reverts to prior state | Keeps previous timestamp + error toast (`UI-209`) | Reverted to last persisted DB value |

### 3.5 Accessibility & Responsive Notes

- **Keyboard:** Every `Show / Hide` toggle button and `<select>` dropdown (`Masking`, `Approval`) supports `Tab` navigation, `Space`/`Enter` toggle, and native arrow-key selection.
- **ARIA:** Controls carry descriptive `aria-label` attributes including tool identity (e.g., `aria-label="Visibility for code-intel mem_search"`, `aria-label="Output masking for code-intel mem_search"`). Toasts use `role="status"` (success) and `role="alert"` (error).
- **Responsive:** At `≥ 1200px`, sidebar (`240px`) + full 5-column sub-table fit without scrolling. Below `1024px`, `.sub-table` wraps in `overflow-x: auto` to preserve control usability.

### 3.6 DEV Implementation Notes (Screen 2)

- **Reuse:** Existing `.card`, `.sub-table`, `.badge-*`, `.filter-input`, `.toggle-switch`, and toast styling in `backend/src/viewer/admin/index.html`.
- **Expected API Contract (for TA/SA confirmation in FSD/TDD):**
  - Read: `GET /api/admin/mcp/servers` returns each tool enriched with `{ visibility, outputMasking, requireApproval, updatedBy?, updatedAt?, isDefault? }`.
  - Update: `PUT /api/admin/mcp/servers/:serverId/tools/:toolName/policy` with body `{ visibility, outputMasking, requireApproval }`.
  - On success: returns updated persisted policy + audit metadata; `recordAudit` records `before` and `after` snapshots (`BR-08`).
  - On `403` / `400` / `5xx`: returns `{ error }` without mutating DB or emitting a false audit entry; UI reverts the changed control (`UI-209`).

---

## 4. Diagram Index

| # | Diagram | Image (relative path) | Source (editable) |
|---|---------|-----------------------|-------------------|
| 1 | Screen 1 — VS Code Tools & Approvals Manager | ![ui-tools-approvals-panel.png](diagrams/ui-tools-approvals-panel.png) | [ui-tools-approvals-panel.drawio](diagrams/ui-tools-approvals-panel.drawio) |
| 2 | Screen 2 — Admin Portal MCP Tool Policy Table | ![ui-admin-mcp-policy.png](diagrams/ui-admin-mcp-policy.png) | [ui-admin-mcp-policy.drawio](diagrams/ui-admin-mcp-policy.drawio) |

---

## 5. Rendering Status & Visual Verification Note

- Both `.drawio` wireframe sources (`ui-tools-approvals-panel.drawio`, `ui-admin-mcp-policy.drawio`) are authored as bare `<mxGraphModel>` XML (no `<mxfile>` wrapper, zero self-closing edges, zero XML comments) and passed PowerShell XML validation.
- PNG export via `draw.io.exe` exited with `-2147483645` inside the Windows sandbox (Electron sandbox restriction), the unsandboxed export permission prompt timed out waiting for user response, and the `drawio_export_png` MCP tool returned `content_base64 is required`.
- **Action needed (outside sandbox):** Run the following commands and inspect the generated PNGs:
  ```powershell
  & "C:\Program Files\draw.io\draw.io.exe" -x -f png -b 10 --width 2000 -o "documents/SA4E-483/diagrams/ui-tools-approvals-panel.png" "documents/SA4E-483/diagrams/ui-tools-approvals-panel.drawio"
  & "C:\Program Files\draw.io\draw.io.exe" -x -f png -b 10 --width 2000 -o "documents/SA4E-483/diagrams/ui-admin-mcp-policy.png" "documents/SA4E-483/diagrams/ui-admin-mcp-policy.drawio"
  ```
