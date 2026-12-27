# UI Specification — SA4E-445

**Ticket:** SA4E-445  
**Scope:** Durable Background Jobs UI (VS Code Chat Panel Webview) & Migrations Console (Backend Admin Web UI)  
**Source of Truth:**
- `extension/webview-assets/chat/chat-jobs-ui.js` (commits `c529fab3`, `6e558084`, `b7e0dffd`, `78288a53`, `b88081fe`)
- `extension/webview-assets/chat/chat-tabs.js` (commit `78288a53` — `S.renderJobsBanner()` on tab switch)
- `extension/webview-assets/chat/chat-history-clear.js`
- `extension/src/sidebar/tree-view-provider.ts` & `extension/src/extension/registration/workspace-commands.ts` (commits `38df7cf6`, `01088258` — **`Clear Saved Tool Approvals`** Quick Action + command)
- `backend/src/viewer/admin/migrations-page.js` (commits `a523cb0f`, `fcac64db`)
- `backend/src/viewer/admin/migrations-dialogs.js` (commits `66b89d5f`, `3acd2db1`)

> **Note:** Wireframes are FSD/design artifacts only and must NOT be used as UG screenshots.

---

## 1. Design System & Implementation Constraints

This feature spans **two existing plain-JS UI surfaces** (no bundler step for either):

| Surface | Tech Stack | Styling / Theme Tokens | Storage Keys |
|---|---|---|---|
| **VS Code Chat Panel Webview** | Plain ES5/ES6 IIFE (`window.ChatState`), zero bundler | VS Code CSS custom properties (`--vscode-panel-border`, `--vscode-editorWidget-background`, `--vscode-progressBar-background`), semantic hex colors (`#2563eb`, `#22c55e`, `#f59e0b`, `#ef4444`, `#f87171`) | `localStorage["oc_dismissed_jobs_v1"]` |
| **Backend Admin Web UI** | Plain JS using `React.createElement` (`window.MigrationsPage`, `window.MigrationsDialogs`), reuses SPA `api()` helper | Admin SPA CSS classes (`card`, `btn`, `btn-sm`, `btn-primary`, `btn-outline`, `btn-danger`, `badge`, `badge-green`, `badge-blue`, `badge-yellow`, `badge-red`, `input`, `modal-overlay`, `modal-content`, `modal-header`, `modal-body`, `modal-footer`, `modal-error`, `form-field full`) | Reuses SPA `localStorage["admin_token"]` |

### Key Shared Color Semantics
- **Active / In-Progress:** `var(--vscode-progressBar-background, #2563eb)` (blue)
- **Success / Applied:** `#22c55e` (Chat Jobs) / `#16a34a` (Admin JobPanel)
- **Warning / Partial Errors / Running Badge:** `#f59e0b` (bar), `#92400e` (risk text), `badge-yellow`
- **Error / Failed / Drift / Production Badge:** `#ef4444` (Chat banner bar), `#f87171` (Chat error text), `#dc2626` (Admin failed bar / `hashErr`), `#b91c1c` (Admin failed step text), `badge-red`
- **Code / Log Terminal Block:** `#0f172a` background, `#e2e8f0` text, `fontSize: 11px`, `maxHeight: 220px`, `overflow: auto`, `whiteSpace: pre-wrap`

---

## 2. Screen 1: VS Code Chat Panel — Durable Background Jobs

![Wireframe - Chat Panel Durable Background Jobs](diagrams/ui-chat-jobs.png)

*Draw.io source:* [ui-chat-jobs.drawio](diagrams/ui-chat-jobs.drawio)

### 2.1 Layout Structure & Components
All elements are rendered by `extension/webview-assets/chat/chat-jobs-ui.js` (integrated with `extension/webview-assets/chat/chat-history-clear.js`).

| ID | Element / Component | DOM Selector | Purpose |
|---|---|---|---|
| **CJ-01** | Sidebar Row | `#oc-sb-jobs` / `#oc-jobs-val` | Shows compact live summary text; clicking opens the Background Jobs popup. |
| **CJ-02** | Main Chat Jobs Banner | `#oc-jobs-banner` (inside `#chat-main`, anchored before `#context-notice` or `#chat-input-area`) | Displays the first visible job (`running`, `queued`, `paused`, or non-dismissed finished job) with progress bar, counts, actions, and error summary. |
| **CJ-03** | Background Jobs Popup | `#oc-sidebar-popup` (`#oc-popup-title` = `"Background Jobs"`, `#oc-popup-content`) | Lists all durable jobs as individual cards with `Clear finished` header button when any finished job exists. Re-renders live while open. |
| **CJ-04** | Clear All History Hook | `S.clearAllHistory()` (`chat-history-clear.js`) | Resets tabs/history/runtime maps and invokes `S.dismissFinishedJobs()` to dismiss & clear finished jobs. |
| **CJ-05** | Manage Saved Tool Approvals | Sidebar `Quick Actions → Manage Saved Tool Approvals` (`sdlcAgents.clearToolApprovals`, icon `shield`) | Opens Webview table (`tool-approvals-panel.ts`) listing every saved key (`MCP Tool` / `Sandbox`) and scope (`workspace` / `global`) with filter, per-row `Remove`, and modal-confirmed `Clear All`. |

### 2.2 Status Display & Color Rules (`commit b7e0dffd`)

Helper `displayStatus(j)` translates raw backend status for **all three views** (Sidebar summary, Banner header, Popup job card):

```js
function displayStatus(j) {
  if (j.status === "completed" && j.failed > 0) {
    return j.succeeded === 0 ? "failed" : "completed with errors";
  }
  return j.status;
}
```

| Raw `status` | `failed` | `succeeded` | `displayStatus(j)` | Banner Progress Bar Color |
|---|---|---|---|---|
| `running` / `queued` | any | any | `running` / `queued` | `var(--vscode-progressBar-background, #2563eb)` |
| `paused` | any | any | `paused` | `var(--vscode-progressBar-background, #2563eb)` |
| `completed` | `0` | any | `completed` | `#22c55e` (green) |
| `completed` | `> 0` | `> 0` | `completed with errors` | `#f59e0b` (amber) |
| `completed` | `> 0` | `0` | **`failed`** | **`#ef4444` (red)** *(commit `b7e0dffd`)* |
| `failed` | any | any | `failed` | `#ef4444` (red) |
| `cancelled` | any | any | `cancelled` | `var(--vscode-progressBar-background, #2563eb)` |

### 2.3 Error Display Rules (`commits c529fab3, b7e0dffd`)

- **`renderErrorGroups(j)`**: renders each entry of `j.errorGroups` as `<strong>{count}×</strong> {reason}` inside `<div class="oc-harness-hint" style="color:#f87171;margin-top:4px;">`. Returns `""` if `errorGroups` is empty or missing.
- **Main Chat Banner (`#oc-jobs-banner`)**:
  - Scoped to the owning chat tab (`!j.ownerTabId || j.ownerTabId === S.activeTabId`; re-renders on `S.switchTab`, commit `78288a53`).
  - Displays `{id} — ok: {succeeded}, skip: {skipped}, fail: {failed}`.
  - Always appends `renderErrorGroups(j) + renderRecentErrors(j)` below the meta line (commit `b88081fe`).
  - Falls back to inline `· Failed: <strong>{lastErrorItem}</strong> — {lastError}` only when both `errorGroups` and `recentErrors` are empty.
- **Background Jobs Popup (`#oc-sidebar-popup`)**:
  - **ALWAYS** renders `renderErrorGroups(j)` first (`N× reason`).
  - **ALWAYS** appends `recentErrors` alongside `errorGroups` (commit `b7e0dffd`) inside a scrollable container (`max-height:110px;overflow:auto;color:#f87171;margin-top:4px;`), each item formatted as `<strong>{label}</strong>: {reason}`.
  - Falls back to `lastError` (`<strong>{lastErrorItem}</strong>: {lastError}` or `Last error: {lastError}`) **only when** both `renderErrorGroups(j)` and `recentErrors` are empty.

### 2.4 State Matrix & User Interactions

| Component | State | Visible Actions | Trigger / Behavior |
|---|---|---|---|
| **Sidebar (`#oc-jobs-val`)** | No jobs | — | `"Idle"` |
| | ≥1 `running`/`queued` | Click row → open popup | `"{N} running · {pct}%"` |
| | ≥1 `paused` (no active) | Click row → open popup | `"{N} paused · {pct}%"` |
| | Only finished jobs | Click row → open popup | `"{displayStatus(latest)} · {cursor}/{total}"` |
| **Banner (`#oc-jobs-banner`)** | `running` / `queued` | `Pause`, `Cancel` | Sends `chat:jobAction` |
| | `paused` & `cursor < total` | `Resume` (primary), `Cancel` | Sends `chat:jobAction` (cancel works on paused/orphaned persisted jobs, commit `6e558084`) |
| | Finished (`completed`/`failed`/`cancelled`) or `paused` at end | `×` (Dismiss, `title="Dismiss"`) | Persists `dismissedIds[job.id] = true` in `localStorage["oc_dismissed_jobs_v1"]` (local only, no host message) and hides banner |
| | All jobs dismissed / empty | Hidden | `display: none; innerHTML = ""` |
| **Popup (`#oc-sidebar-popup`)** | Empty `jobs[]` | — | `"No durable background jobs yet."` |
| | Has ≥1 finished job | `Clear finished` (`jobId="__all__"`) | Sends `chat:jobAction { action: "clearFinished", jobId: "__all__" }` |
| | Card `running`/`queued` | `Pause`, `Cancel` | Sends `chat:jobAction` |
| | Card `paused`/`failed`/`cancelled` & `cursor < total` | `Resume` (primary) | Sends `chat:jobAction { action: "resume", jobId }` |
| **Clear History** | User clears all chat history | `S.clearAllHistory()` | Resets `tabs`, `messageHistory`, `tabCounter`, `tabRunning`, `tabLabel`; calls `S.dismissFinishedJobs()` (marks finished dismissed locally + sends `clearFinished`); creates 1 fresh `"Chat 1"` tab; calls `saveStateToDisk()`. |

### 2.5 Message Protocol Events (Webview ↔ Extension Host)

| Direction | Event Type | Payload | Purpose |
|---|---|---|---|
| Webview → Host | `chat:jobsRefresh` | `{ type: "chat:jobsRefresh" }` | Sent on `init()` and whenever the Background Jobs popup opens. |
| Webview → Host | `chat:jobAction` | `{ type: "chat:jobAction", action: "pause" \| "resume" \| "cancel" \| "clearFinished", jobId: string }` | Triggers job control action on `DurableJobRegistry`. `clearFinished` uses `"__all__"` (popup button) or `""` (`dismissFinishedJobs()`). |
| Host → Webview | `chat:jobsState` | `{ type: "chat:jobsState", jobs: DurableJobSummary[] }` | Live push via `S.updateJobsState(nextJobs)`. Updates sidebar row, banner, and open popup simultaneously. |
| Host → Webview | `chat:error` | `{ code: "JOB_ACTION_FAILED", ... }` | Displayed on host-side action failure. |

**`DurableJobSummary` fields consumed by UI:**  
`id`, `kind`, `status`, `total`, `cursor`, `succeeded`, `skipped`, `failed`, `errorCount`, `lastError?`, `lastErrorItem?`, `recentErrors[]` (`{ label?, reason }`), `errorGroups[]` (`{ count, reason }`), `createdAt`, `updatedAt`.

### 2.6 Security & Accessibility Notes (Screen 1)
- **XSS prevention:** All dynamic strings (`id`, `kind`, `status`, `reason`, `label`, `lastError`, `lastErrorItem`) pass through `esc()` (`&`, `<`, `>`, `"`).
- **Accessibility recommendations (gaps in current implementation to track):**
  - Add `role="region"` and `aria-label="Background Jobs"` / `aria-live="polite"` on `#oc-jobs-banner` so status updates are announced to screen readers.
  - Add `role="progressbar"`, `aria-valuenow={pct}`, `aria-valuemin="0"`, `aria-valuemax="100"` on progress bars in banner and popup cards.
  - Add `aria-label="Dismiss job notification"` on the `×` button (currently `title="Dismiss"` only).
  - Ensure `#oc-sb-jobs` is keyboard-activatable (`role="button"`, `tabindex="0"`, `Enter`/`Space`).
  - Maintain contrast ratio ≥ 4.5:1 for `#f87171` error text on dark editor widget backgrounds.

---

## 3. Screen 2: Backend Admin Web UI — Migrations Console

![Wireframe - Admin Migrations Console](diagrams/ui-admin-migrations.png)

*Draw.io source:* [ui-admin-migrations.drawio](diagrams/ui-admin-migrations.drawio)

### 3.1 Layout Structure & Components
Rendered by `backend/src/viewer/admin/migrations-page.js` and `backend/src/viewer/admin/migrations-dialogs.js`.

| ID | Component | File | Purpose |
|---|---|---|---|
| **MC-01** | Header | `migrations-page.js` | Title `"Migrations"` + `"Working…"` muted indicator while `busy === true`. |
| **MC-02** | `ErrorBox` | `migrations-dialogs.js` | Inline alert banner (`role="alert"`) displaying `<strong>{error.error \|\| "ERROR"}</strong> — {error.message}`. |
| **MC-03** | `TargetBanner` | `migrations-page.js` | Displays `database · engine · pgvector: {ver \| "not applicable"} · [PRODUCTION (badge-red) \| dev/UAT (badge-green)] · UI prod migrations: allowed\|blocked`. |
| **MC-04** | `BackupPanel` | `migrations-page.js` | Shows `pg_dump` availability, backup folder path, latest backup metadata, `Create backup` / `Record backup` buttons, and backup history table with missing-file badge & stale-record removal (`commit a523cb0f`). |
| **MC-05** | `JobPanel` | `migrations-dialogs.js` | Live job tracker polling `GET /migrations/jobs/:id` every `1500 ms` while state ∈ `["queued", "running"]`. Displays progress bar, `Step:` latest log line, optional error alert, dark `<pre>` `logTail`, and `Request cancel` / `Close`. |
| **MC-06** | `MigrationTable` | `migrations-page.js` | Lists migrations with `ID`/description, `Story`, `StatusBadge`, `Applied`, `Engines`, `Risk`, and action buttons (`Plan`, `Rollback`, `Apply`, `Verify`). |
| **MC-07** | `PlanPanel` | `migrations-dialogs.js` | Shown after `Plan` / `Rollback`. Displays `planHash`, live `MM:SS` expiry countdown (1 s tick via `useNowTick(1000)`), effects list, warning badge (including bounded `v467-vector-drain` remaining tasks warning), SQL `<pre>`, row counts, `Apply…`, and `Close`. |
| **MC-08** | `VerifyBox` | `migrations-page.js` | Displays `✔ Verify {id} — passed ({status})` or `✖ ... failed`, `<pre>` check lines, and `Close`. |
| **MC-09** | `ConfirmDialog` | `migrations-dialogs.js` | Modal confirming apply/rollback using a **database dropdown selector** (`commit 66b89d5f`). **Stays open with inline `ErrorBox`** if apply fails (`commit 3acd2db1`). |
| **MC-10** | `BackupDialog` | `migrations-dialogs.js` | Modal to record a verified backup file already present in the server backup folder, with dropdown picker, `Compute SHA-256` server button, inline `hashErr`, size, timestamp, and optional note. |

### 3.2 Detailed Component Behaviors & Recent Changes

#### A. `BackupPanel` — Missing Backup Badge & Delete Stale Record (`commit a523cb0f`)
- Builds `diskNames = new Set(backup.availableFiles.map(f => f.fileName))`.
- Renders history table (`File | Size | Mode | Taken at | SHA-256 | Action`).
- Any recorded row whose `fileName` is **not** in `diskNames` displays `<span class="badge badge-yellow">missing</span>` next to the filename.
- Each row provides a **`Remove`** button (disabled when `busy`). Clicking prompts `window.confirm('Remove backup record "{fileName}" from history?')`, then sends `DELETE /migrations/backup/{encodeURIComponent(backupId)}` with `X-SA4E-Admin-Action: migrations`. On success reloads `/migrations`; on failure shows `ErrorBox` (`DELETE_FAILED`).
- `Create backup` button is disabled when `!backup.canTrigger || busy`. `Record backup` is disabled when `busy`.
- Sizes formatted via `fmtBytes(n)` (`B`, `KB`, `MB`, `GB`, or `—`).

#### B. `JobPanel` — Live `pg_dump` Progress & Remaining Vector Tasks (`commit fcac64db`)
- Border-left accent (`4px solid`) reflects state: `#dc2626` (`failed`), `#16a34a` (`succeeded`), `#2563eb` (active/other).
- Progress calculation:
  - When `job.progress.total > 0`: `pct = Math.min(100, Math.round(100 * done / total))`. Label shows `{pct}%` (if `total === 100`) or `{done} / {total} ({pct}%)`.
  - When no `total`: `100%` if `succeeded`/terminal, `35%` (opacity `0.75`) if active (`Queued…` / `Running…`).
- **Live `pg_dump` progress**: displays the most recent `logTail` entry as `Step: {lastStep}` (e.g., Step 1/3 PG version/table count/DB size, Step 2/3 table count + MB written + elapsed seconds) inside a dark `<pre>` log viewer.
- **Bounded `v467-vector-drain` remaining tasks (`commit fcac64db`)**:
  - In `PlanPanel`, `plan.warnings` renders as a yellow badge warning operators how many pending vector tasks the bounded batch processes and how many remain for the next run.
  - In `JobPanel`, `logTail` outputs the remaining pending vector task count after batch completion (prompting another `Plan → Apply` run if remaining > 0).
- Terminal states: `['succeeded', 'failed', 'cancelled', 'interrupted']`. Reaching a terminal state stops polling and triggers `load()` to refresh migration statuses and backup history.
- Action button: `Request cancel` while `queued`/`running`; `Close` once terminal.

#### C. `MigrationTable` & `StatusBadge`
- `StatusBadge` states:
  - `applied` → `badge-green`, `✔ Applied`
  - `not-applied` → `badge-blue`, `○ Not applied`
  - `partially-applied` → `badge-yellow`, `◐ Partially applied`
  - `drift` → `badge-red`, `⚠ Drift`
  - `failed` → `badge-red`, `✖ Failed`
- Row action gating:
  - If `m.actions.length === 0`: shows `"PostgreSQL only"` instead of buttons.
  - `Rollback` disabled when `!m.rollback` (tooltip: `"no tested rollback"`).
  - `Apply` disabled when `planFor !== m.id` (tooltip: `"Plan this migration first"`).

#### D. `ConfirmDialog` — Database Dropdown Selector & Inline Error (`commits 66b89d5f, 3acd2db1`)
- Replaces free-text database confirmation with `<select class="input">` (`commit 66b89d5f`):
  - Default placeholder option: `""` → `"— Select database —"`
  - Target option: `target.database` → `"{target.database} ({target.engine})"`
- `Confirm apply` (`btn-danger`) remains disabled unless `selected === target.database && !busy` (tooltip: `"Select the database name to enable"`).
- **Backup warning:** If no backup is recorded, displays `"Backup: none recorded — a production apply will be refused (412 BACKUP_REQUIRED)"`.
- **Inline error retention (`commit 3acd2db1`):**
  - On apply failure, the dialog **stays open** and renders `ErrorBox` (`role="alert"`) inside `.modal-body` with the server error code/message (or `REQUEST_FAILED` fallback).
  - On missing plan (`!plan || !planFor`), sets `PLAN_MISSING` error and closes dialog so user can re-plan.
  - On success: closes dialog, initializes queued `job`, clears `error`, reloads `/migrations`, and smoothly scrolls to top so `JobPanel` is visible.

#### E. `BackupDialog` — Record Verified Backup
- If `backup.availableFiles.length > 0`, displays dropdown `"Select existing file in backup folder"`. Picking a file auto-fills `fileName`, `sizeBytes`, and `takenAt` (local `datetime-local`), clears `sha256` and `hashErr`.
- **`Compute SHA-256`** button calls `POST /migrations/backup/hash` with `{ fileName }`. Disabled when `!fileName || hashing || busy`. Shows `"Computing…"` while in flight; inline `#dc2626` `hashErr` text on failure.
- Submitting calls `POST /migrations/backup/record` with `{ fileName, sha256, sizeBytes, takenAt (ISO), note? }`. Server independently re-computes SHA-256 and rejects mismatch.

### 3.3 API Endpoints & Mutating Header
All mutating calls include header: `X-SA4E-Admin-Action: migrations`.

| Method | Endpoint | Trigger | Notes |
|---|---|---|---|
| `GET` | `/migrations` | Page load, post-job terminal, post-backup mutation, post-verify | Returns `{ target, setting, backup, migrations, activeJob }`. |
| `GET` | `/migrations/jobs/:id` | Polling every `1500 ms` while job active | Stops on terminal state, refreshes `/migrations`. |
| `POST` | `/migrations/:id/plan` | `Plan` button | Populates `PlanPanel` (`planId`, `planHash`, `expiresAt`, `effects`, `warnings`, `sql`, `rowCounts`). |
| `POST` | `/migrations/:id/rollback/plan` | `Rollback` button | Same as above for rollback. |
| `POST` | `/migrations/:id/apply` | `Confirm apply` | Body: `{ planId, planHash, confirmDatabase, backupId? }`. Returns `{ jobId }` or error (`412 BACKUP_REQUIRED`, etc.). |
| `POST` | `/migrations/:id/rollback/apply` | `Confirm apply` (rollback plan) | Same as above for rollback. |
| `POST` | `/migrations/:id/verify` | `Verify` button | Populates `VerifyBox` and reloads `/migrations`. |
| `POST` | `/migrations/jobs/:id/cancel` | `Request cancel` | Cancels active job. |
| `POST` | `/migrations/backup/trigger` | `Create backup` | Starts `pg_dump` backup job (`jobId`). |
| `POST` | `/migrations/backup/hash` | `Compute SHA-256` | Body: `{ fileName }`. Returns `{ sha256, sizeBytes, takenAt }`. |
| `POST` | `/migrations/backup/record` | `Record backup` modal submit | Server validates file existence and SHA-256. |
| `DELETE` | `/migrations/backup/:backupId` | `Remove` button in backup table | Removes stale/history backup record after `window.confirm`. |

### 3.4 Security & Accessibility Notes (Screen 2)
- **XSS prevention:** Strict React text nodes only; **no** `dangerouslySetInnerHTML`. SQL and logs render inside `<pre>` as plain text.
- **Accessibility already present:** `role="alert"` on `ErrorBox` and job `errorCode` alert; semantic `<label>` elements on modal fields; descriptive `title` tooltips on disabled `Apply` / `Rollback` / `Confirm apply` buttons.
- **Accessibility recommendations (gaps to track):**
  - Add `role="dialog"`, `aria-modal="true"`, `aria-labelledby` on `ConfirmDialog` and `BackupDialog`, plus `Escape` key handler and focus trap.
  - Add `htmlFor` / `id` pairings for form labels in `ConfirmDialog` and `BackupDialog`.
  - Add `aria-label="Close dialog"` on modal close (`✕`) buttons.
  - Add `role="progressbar"` and `aria-valuenow={pct}` on `JobPanel` progress bar.
  - Replace `window.confirm` in `onDeleteBackup` with an in-app confirmation modal in future polish for consistent screen-reader & theme support.

---

## 4. Responsive Breakpoints

| Breakpoint | Screen 1 (Chat Panel Webview) | Screen 2 (Admin Migrations Console) |
|---|---|---|
| **≥ 1200 px** | Standard VS Code side panel / editor width; banner spans `#chat-main` minus 24 px horizontal margin; popup stacks job cards vertically. | Full-width cards and tables; inline action buttons in `MigrationTable`. |
| **768 – 1199 px** | Narrow sidebar summary truncates naturally; button rows wrap via flex if constrained. | Tables should remain horizontally scrollable within `.card` wrapper; modals centered with responsive max-width. |
| **< 768 px** | Flex row wrapping keeps job label and action buttons accessible; `recentErrors` scrolls vertically (`max-height: 110px`). | Modals fit viewport with scrollable `.modal-body`; stacked button groups recommended. |

---

## 5. Diagram Index

| Diagram | Draw.io Source | Exported PNG | Status |
|---|---|---|---|
| Wireframe — Chat Panel Durable Background Jobs | [ui-chat-jobs.drawio](diagrams/ui-chat-jobs.drawio) | `diagrams/ui-chat-jobs.png` | XML updated for `b7e0dffd`; **PNG export pending** (draw.io CLI crashed in sandbox; unsandboxed permission prompt timed out; MCP `drawio_export_png` returned `content_base64 is required`). |
| Wireframe — Admin Migrations Console | [ui-admin-migrations.drawio](diagrams/ui-admin-migrations.drawio) | `diagrams/ui-admin-migrations.png` | XML validated; **PNG export pending** (same export block as above). |

---

## 6. Revision Notes (Git Grounding)

| Commit | Summary | Reflected In |
|---|---|---|
| `66b89d5f` | Database dropdown selector in migration apply confirmation dialog | Section 3.2.D, `ui-admin-migrations.drawio` |
| `3acd2db1` | Keep confirm dialog open and show inline error on failed migration apply | Section 3.2.D, `ui-admin-migrations.drawio` |
| `a523cb0f` | Mark missing backup files and allow removing stale backup records | Section 3.2.A, `ui-admin-migrations.drawio` |
| `fcac64db` | Show remaining pending vector tasks after bounded `v467-vector-drain` plan and apply | Section 3.2.B, `ui-admin-migrations.drawio` |
| `c529fab3` | Show failed file names and recent errors in chat banner and jobs popup | Section 2.3, `ui-chat-jobs.drawio` |
| `6e558084` | Allow cancelling paused or orphaned jobs from UI | Section 2.4, `ui-chat-jobs.drawio` |
| `b7e0dffd` | Always show failed file names alongside grouped error counts, `displayStatus(j)`, `#ef4444` bar when `succeeded === 0 && failed > 0` | Sections 2.2, 2.3, `ui-chat-jobs.drawio` |
