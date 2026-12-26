# UI Specification — SA4E-481: Admin UI Manual Fallback ("Promote & Clean")

| Field | Value |
|-------|-------|
| Ticket | SA4E-481 — Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`) |
| Phase | Phase 2.5 — UI Design Spec & Wireframe |
| Author | UI/UX Designer Agent |
| Date | 2026-12-27 |
| Source Specs | `documents/SA4E-481/FSD.md` (§6 API Contracts, §7 UI Specifications), BRD STORY 10 |
| Existing UI Stack | **Admin Portal SPA** (`backend/src/viewer/admin/`): Plain JS + `React.createElement` (no JSX build step), following the `migrations-page.js` / `migrations-dialogs.js` convention |
| Wireframe | ![Promote & Clean Wireframe](diagrams/ui-promote-clean.png) |
| Editable Source | [ui-promote-clean.drawio](diagrams/ui-promote-clean.drawio) |

> **Scope Note:** The Admin Portal manual fallback lives in `backend/src/viewer/admin/`, **not** in `extension/svelte/` (the extension is only a thin `ref_name` pass-through per FSD §2.1 & UC-11, and `extension/package.json` stays `1.56.0`). All URLs use the existing relative `api()` / `window.__MCP_BASE` helper — never hardcoded absolute paths.

---

## 1. Wireframe

![Promote & Clean Wireframe](diagrams/ui-promote-clean.png)

*[Edit in draw.io](diagrams/ui-promote-clean.drawio)*

### Diagram Index

| # | Diagram | Image | Source (editable) |
|---|---------|-------|-------------------|
| 1 | Admin UI — Active Refs List & Mandatory Confirm Dialog ("Promote & Clean") | [ui-promote-clean.png](diagrams/ui-promote-clean.png) | [ui-promote-clean.drawio](diagrams/ui-promote-clean.drawio) |

---

## 2. Design System & Tokens (from Existing Admin Portal)

Extracted directly from `backend/src/viewer/admin/index.html` and `migrations-dialogs.js` so new screens match the existing Admin Portal seamlessly.

| Token / Element | Value | Existing CSS Class / Usage |
|-----------------|-------|----------------------------|
| Font Family | `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif` | `body` |
| Monospace Font | `'Courier New', ui-monospace, monospace` | `ref_name`, SHAs, evidence details, API codes |
| Sidebar Background | `#1e293b` (width `240px`, fixed) | `.sidebar` |
| Sidebar Text / Active | `#e2e8f0` / `#3b82f6` (`#fff` text) | `.nav-item`, `.nav-item.active` |
| Page Surface / Card | `#f8fafc` / `#ffffff` (`border-radius: 8px`, `padding: 20px`, `box-shadow: 0 1px 3px rgba(0,0,0,.1)`) | `body`, `.card` |
| Primary Text / Muted | `#1e293b` / `#64748b` | `body`, `.card h3`, `MUTED` |
| Table Header / Border | `#f1f5f9` (text `#475569`) / `#e2e8f0` | `th`, `td` |
| Primary Action | `#3b82f6` (text `#fff`, `border-radius: 6px`) | `.btn.btn-primary` |
| Destructive / Override | `#ef4444` (text `#fff`) | `.btn.btn-danger` |
| Secondary / Cancel | Transparent, `1px solid #cbd5e1`, text `#475569` | `.btn.btn-outline` |
| Verified Badge (Tier 1) | `#dcfce7` bg / `#166534` text | `.badge.badge-green` (`✔ git-remote`) |
| Client Evidence Badge (Tier 2) | `#fef3c7` bg / `#92400e` text | `.badge.badge-yellow` (`◐ client-git`) |
| Unverified / Override Badge (Tier 3) | `#fee2e2` bg / `#991b1b` text | `.badge.badge-red` (`⚠ manual-override`) |
| Info / Count Badge | `#dbeafe` bg / `#1e40af` text | `.badge.badge-blue` |
| Preview / Meta Badge | `#f3e8ff` bg / `#6b21a8` text | `.badge.badge-purple` |
| Error / Alert Box | `#fef2f2` bg / `#dc2626` text / `1px solid #fecaca` | `.modal-error` (`role="alert"`) |
| Modal Overlay / Surface | `rgba(0,0,0,.5)` / `#fff` (`width: 520px`, `max-width: 92vw`, `max-height: 85vh`) | `.modal-overlay`, `.modal-content` |

---

## 3. Layout Structure & Component Tree

Mounted as a new **Active Refs** tab inside `KBManagementPage` (`backend/src/viewer/admin/index.html`), following the exact script-load pattern of `migrations-dialogs.js` + `migrations-page.js`.

```text
AdminPortal Shell (.app)
├── Sidebar (.sidebar, 240px fixed)
│   └── Nav Item: "KB Management" (.nav-item.active)
└── Main Content (.main, margin-left: 240px)
    └── KBManagementPage
        ├── Header (.header): "KB Management" + Project Selector + Refresh button
        ├── TabBar (.tab-bar): Entries | Promotions (N) | Import | Active Refs (M) [NEW]
        └── ActiveRefsPanel (window.ActiveRefsPage)
            ├── Toolbar (.toolbar):
            │   ├── FilterInput (.filter-input): client-side filter by ref_name / owner
            │   └── Checkbox: "Include archived" (`includeArchived=true|false`)
            ├── SafetyBanner (info): "Personal notes (ref_name IS NULL) are excluded and never touched."
            ├── ErrorBanner (.modal-error, conditional): API error + Retry button
            ├── ActiveRefsTable (.card > table):
            │   ├── LoadingSkeleton (when loading)
            │   ├── EmptyState (when refs.length === 0)
            │   └── ActiveRefRow[]
            │       ├── RefNameCell (`<code>ref_name</code>` + owner subtitle)
            │       ├── WorkspaceCountCell (number)
            │       ├── ProjectCountCell (number, + archived muted pill if > 0)
            │       ├── LastUpdatedCell (localized timestamp)
            │       ├── MergeVerifyBadge (3-tier badge)
            │       └── ActionCell: "Promote & Clean" button (disabled for non-owner/non-admin)
            ├── SummaryBar (.card): Total Active Refs | WORKSPACE | PROJECT | Grace period (7 days)
            └── PromoteCleanDialog (window.ActiveRefsDialogs, mounted in .modal-overlay)
                ├── ModalHeader: "Promote & Clean — {refName} → {mergedInto}" + Close (✕)
                ├── ModalBody:
                │   ├── ErrorBox (.modal-error, conditional — 403 / 409 / 500)
                │   ├── DryRunPreviewPanel:
                │   │   ├── X = promoteCount (`WORKSPACE → PROJECT`)
                │   │   ├── Y = supersedeCount (prior `PROJECT` archived)
                │   │   ├── Z = archiveCount (leftover `WORKSPACE` archived)
                │   │   └── N = obsoleteSnapshotsCount (queued for `runSnapshotRetention()`)
                │   ├── MergeVerificationSection:
                │   │   ├── TierBadge (`git-remote` green | `client-git` yellow | `manual-override` red)
                │   │   ├── TierWarningBanner (red/danger, shown ONLY for `manual-override` / unverified)
                │   │   └── EvidenceDetails (`verificationSource`, `mergeCommitSha`, `mergedAt`, `prUrl`, `checkedBy`)
                │   ├── SafetyCallout: "Personal notes (`ref_name IS NULL`) are never touched."
                │   ├── ConfirmCheckbox (required in ALL tiers)
                │   └── ExactRefNameInput (conditional: shown & required ONLY when unverified / `manual-override`)
                └── ModalFooter:
                    ├── CancelButton (.btn.btn-outline — always enabled except mid-flight abort guard)
                    └── ConfirmButton ("Promote & Clean" — `.btn-primary` for verified, `.btn-danger` for override)
```

---

## 4. Screen 1: Active Refs List ("Promote & Clean")

### 4.1 Elements & Behavior (maps to FSD §7.1)

| ID | Element | Type | Required | Behavior & Data Binding |
|----|---------|------|----------|-------------------------|
| `AR-01` | Project selector | `<select>` | Yes | Uses existing `__projectId` / `admin_projectId`; triggers `GET /api/kb/refs/active?projectId={id}&includeArchived={bool}&limit=100` |
| `AR-02` | Refresh button | Button | Yes | Re-fetches active refs list; disabled while loading |
| `AR-03` | Filter input | Text input | No | Filters loaded rows client-side by `refName` or `owner` |
| `AR-04` | Include archived toggle | Checkbox | No | Toggles `includeArchived` query param (`false` default) |
| `AR-05` | Safety banner | Alert (info) | Always | Displays: *"Personal notes (`ref_name IS NULL`) are excluded from this list and are never touched by Promote & Clean."* |
| `AR-06` | Active Refs table | Table | Auto | Columns: `ref_name` (Branch + owner), `WORKSPACE`, `PROJECT` (with archived count if > 0), `Last updated`, `Merge Verify`, `Action`. Excludes `ref_name IS NULL`. |
| `AR-07` | Merge verification badge | Badge | Auto | Shows last known tier: `✔ git-remote` (`.badge-green`), `◐ client-git` (`.badge-yellow`), or `⚠ unverified` / `manual-override` (`.badge-red`). Defaults to `Pending check` if not yet verified in list response. |
| `AR-08` | "Promote & Clean" button | Button | Per row | Opens `PromoteCleanDialog` for the row's `refName` (auto-triggers `dryRun: true`). Enabled **only** when current user is branch owner or holds `KB_MANAGE` / `RBAC_MANAGE`; otherwise disabled with tooltip `"Requires branch owner or KB_MANAGE permission"`. |
| `AR-09` | Empty state | Text | Auto | Displays `"No active feature-branch refs for this project."` when `refs.length === 0`. |

> **Backend Field Alignment Note (for SA/DEV):** `FSD.md` §6.2 currently defines `workspaceEntryCount`, `archivedCount`, `owner`, `lastUpdatedAt`, `activeSnapshotId`. To render the requested `PROJECT` count and merge verification badge directly in the table, SA/TDD should include optional `projectEntryCount?: number` and `mergeVerificationStatus?: 'git-remote' | 'client-git' | 'unverified'` on each item of `GET /api/kb/refs/active` (gracefully showing `—` / `Check on open` if omitted).

---

## 5. Modal 2: Mandatory Confirm Dialog

### 5.1 Elements & Behavior (maps to FSD §7.2 & BR-11)

| ID | Element | Type | Required | Behavior & Validation |
|----|---------|------|----------|-----------------------|
| `CD-01` | Modal header | Header | Auto | Title: `Promote & Clean — {refName} → {mergedInto}` + Close `✕` button |
| `CD-02` | Dry-run preview panel | Read-only grid (4 KPI tiles) | Auto | Auto-calls `POST /api/kb/refs/finalize` with `{ dryRun: true }` immediately on open. Renders:<br>• **`X`** Promote (`promoteCount`: `WORKSPACE → PROJECT`)<br>• **`Y`** Supersede (`supersedeCount`: prior `PROJECT` → `archived = 1`)<br>• **`Z`** Archive (`archiveCount`: leftover `WORKSPACE` → `archived = 1`)<br>• **`N`** Obsolete snapshots queued (`obsoleteSnapshotCount ?? '—'`, handed to `runSnapshotRetention()` post-commit).<br>Shows inline shimmer while fetching; blocks Confirm until preview succeeds. |
| `CD-03` | 3-Tier Merge Verification Badge | Badge | Auto | Derived strictly from server response (`verificationSource` & `mergeStatus`):<br>• **`git-remote`** (`mergeStatus: 'merged'`) → Green `.badge-green` (`✔ git-remote · Verified`)<br>• **`client-git`** (`mergeStatus: 'merged'`) → Yellow `.badge-yellow` (`◐ client-git · Client Evidence`)<br>• **`manual-override`** (`mergeStatus: 'unverified'`) → Red `.badge-red` (`⚠ manual-override · Unverified`) |
| `CD-04` | Tier Warning Banner | Alert (danger) | Conditional | Rendered **only** when `mergeStatus === 'unverified'` (`manual-override`). Clearly states that neither Tier-1 (`git-remote`) nor Tier-2 (`client-git`) verified the merge, and proceeding sends `override: true` and writes `manual-override` to the immutable audit log. |
| `CD-05` | Evidence details | Read-only box | Auto | Monospace metadata row: `verificationSource`, `mergeCommitSha` (short 12 chars with full `title`), `mergedAt`, `prUrl` (rendered as safe link only if `https://`), `checkedBy`. Missing fields display `—`. |
| `CD-06` | Safety note | Callout (info) | Always | Exact text: **`"Personal notes (ref_name IS NULL) are never touched."`** |
| `CD-07` | Confirmation checkbox | Checkbox | **Yes (all tiers)** | Label: `"I confirm this branch has been merged into {mergedInto}."` Must be checked to enable Confirm. |
| `CD-08` | Typed `ref_name` input | Text input | **Conditional** | Shown and required **only** when `mergeStatus === 'unverified'` (`manual-override`). Must equal `refName` **exactly** (case-sensitive, **no trim** — trailing space or case mismatch keeps Confirm disabled). |
| `CD-09` | Cancel button | `.btn.btn-outline` | Always | Closes dialog without any DB write; resets local modal state (`checkbox`, `typedRef`, `error`). |
| `CD-10` | Confirm ("Promote & Clean") | `.btn-primary` / `.btn-danger` | Yes | Disabled unless: `!previewLoading && !previewError && checked && (!isUnverified || typedRef === refName) && !executing`. Sends `POST /api/kb/refs/finalize` with `dryRun: false`, `override: isUnverified`, `triggerSource: 'admin-ui'`, and unique `Idempotency-Key` header. Shows spinner & `"Promoting…"` while in flight. |

### 5.2 3-Tier Merge Verification Matrix

| Tier | `verificationSource` | `mergeStatus` | Badge Color | Warning Banner | Exact `ref_name` Input | `override` Sent | Confirm Button Style |
|------|----------------------|---------------|-------------|----------------|------------------------|-----------------|----------------------|
| **Tier 1** | `git-remote` | `merged` | Green (`.badge-green`) | Hidden | Hidden | `false` | `.btn-primary` (blue) |
| **Tier 2** | `client-git` | `merged` | Yellow (`.badge-yellow`) | Hidden (shows `checkedBy` note) | Hidden | `false` | `.btn-primary` (blue) |
| **Tier 3** | `manual-override` | `unverified` | Red (`.badge-red`) | **Shown** (explicit danger warning) | **Required** (exact case-sensitive match) | `true` | `.btn-danger` (red) |

> **Backend Alignment Note (for SA/TDD):** FSD §6.1 returns `snapshotRetention` as `null` in `dryRun: true`. To show the exact **`N` obsolete snapshots queued** preview count in `CD-02`, SA/TDD should add an optional `obsoleteSnapshotCount?: number` field on the dry-run response (defaulting to `—` in UI if absent).

---

## 6. State Transitions

| State | Trigger | UI Rendering | Allowed Actions |
|-------|---------|--------------|-----------------|
| `LIST_LOADING` | Page mount / project change / Refresh | Skeleton rows (3 placeholder rows), disabled Refresh & toggles | Wait |
| `LIST_EMPTY` | `GET /api/kb/refs/active` returns `refs: []` | Empty state message inside table card | Change project / toggle `Include archived` / Refresh |
| `LIST_LOADED` | `GET /api/kb/refs/active` returns `refs.length > 0` | Table rows with badges; non-owner buttons disabled | Filter / Open Confirm Dialog |
| `LIST_ERROR` | `GET` returns `400/404/500` or network error | `.modal-error` banner with error code + message + Retry button | Retry |
| `DIALOG_DRY_RUN_LOADING` | User clicks "Promote & Clean" | Modal opens; KPI tiles show `…` shimmer; Confirm **disabled** | Cancel / Close |
| `DIALOG_DRY_RUN_READY` | `dryRun: true` returns `200 OK` (`mergeStatus: 'merged'`) | KPI tiles show `X / Y / Z / N`; Green (`git-remote`) or Yellow (`client-git`) badge; checkbox required | Toggle checkbox / Cancel / Confirm |
| `DIALOG_TIER_WARNING` | `dryRun: true` returns `200 OK` (`mergeStatus: 'unverified'`) | KPI tiles show `X / Y / Z / N`; Red (`manual-override`) badge + danger warning banner + checkbox + exact `ref_name` input | Check box + type exact `ref_name` / Cancel / Confirm |
| `DIALOG_FORBIDDEN` | `dryRun: true` or `dryRun: false` returns `403 KB_FINALIZE_FORBIDDEN` | Red `.modal-error`: `"You do not have permission to finalize this branch."`; Confirm **permanently locked** | Cancel / Close |
| `DIALOG_EXECUTING` | User clicks Confirm | Spinner on Confirm (`"Promoting…"`), inputs & Close locked to prevent double-submit | Wait (request uses `Idempotency-Key`) |
| `DIALOG_SUCCESS` | `dryRun: false` returns `200 OK` | Green confirmation view showing `auditId`, executed `X / Y / Z`, `snapshotRetention.status` (`ok` or amber `warning` if cleanup deferred), and `idempotentReplay` badge if replayed; auto-refreshes Active Refs list | Close |
| `DIALOG_ERROR` | `dryRun: false` returns `400/401/404/409/422/500` | `.modal-error` inside modal showing `error.error` + `error.message`; `401` redirects via existing `__onAuthExpired()`; `409 KB_MERGE_NOT_VERIFIED` switches dialog to `DIALOG_TIER_WARNING` | Fix / Retry / Cancel |

---

## 7. Exact API Bindings

All requests go through the Admin Portal relative helper (respecting `window.__MCP_BASE` and `Authorization: Bearer <admin_token>`):

| Action | Method & Relative Path | Headers | Request Body / Query | Response Handling |
|--------|------------------------|---------|----------------------|-------------------|
| Load active refs | `GET {basePath}/api/kb/refs/active` | `Authorization: Bearer <token>`, `X-Project-Id: <projectId>` | `?projectId={id}&includeArchived={bool}&limit=100` | Populates `ActiveRefsTable`; excludes `ref_name IS NULL`. |
| Preview finalize | `POST {basePath}/api/kb/refs/finalize` | `Authorization: Bearer <token>`, `Content-Type: application/json` | `{ projectId, refName, mergedInto, dryRun: true, triggerSource: "admin-ui" }` | Populates `X/Y/Z/N`, `mergeStatus`, `verificationSource`, `evidence`. Zero DB writes. |
| Execute finalize | `POST {basePath}/api/kb/refs/finalize` | `Authorization: Bearer <token>`, `Content-Type: application/json`, `Idempotency-Key: <uuid>` | `{ projectId, refName, mergedInto, dryRun: false, override: <bool>, triggerSource: "admin-ui" }` | On `200`: shows `auditId`, counts, `snapshotRetention`; refreshes table. On `403`: locks dialog. On `409 KB_MERGE_NOT_VERIFIED`: activates `manual-override` gate. |

> **URL Safety:** Follow `ui-relative-paths` skill — never hardcode `fetch('/api/...')` without `basePath` / `window.__MCP_BASE`. Note that `index.html`'s existing `api()` helper prefixes `/api/admin`; the new page should call `basePath + '/api/kb/refs/...'` with the same `admin_token` header (or SA may expose thin `/api/admin/kb/refs/*` proxy routes — confirm in Phase 3 TDD).

---

## 8. Accessibility (WCAG 2.1 AA)

- **Dialog Semantics:** `.modal-content` carries `role="dialog"`, `aria-modal="true"`, `aria-labelledby="promote-clean-title"`, `aria-describedby="promote-clean-safety"`.
- **Focus Management:** On open, focus moves to the Close button (or first interactive control); keyboard `Tab`/`Shift+Tab` stays trapped inside the modal; `Escape` closes the modal (same as Cancel, unless `DIALOG_EXECUTING`). On close, focus returns to the triggering row's `"Promote & Clean"` button.
- **Error & Status Announcements:** `.modal-error` uses `role="alert"`; dry-run loading & success summary use `aria-live="polite"`.
- **Color + Icon + Text:** Every tier badge pairs color with a distinct icon **and** label (`✔ git-remote`, `◐ client-git`, `⚠ manual-override`) — never color alone.
- **Contrast:** All badges and buttons reuse existing Admin Portal contrast ratios (`#166534` on `#dcfce7`, `#92400e` on `#fef3c7`, `#991b1b` on `#fee2e2`, `#fff` on `#1e293b` / `#3b82f6` / `#ef4444` — all ≥ 4.5:1 for normal text).
- **Exact Input Label:** `ExactRefNameInput` uses explicit `<label for="...">`, `autocomplete="off"`, `spellcheck="false"`, and `aria-invalid` when non-empty and mismatched.
- **XSS Safety:** All dynamic strings (`refName`, `owner`, `evidence`, `error.message`) render strictly as React text nodes via `React.createElement` — **never** `dangerouslySetInnerHTML`.

---

## 9. Responsive Breakpoints

| Breakpoint | Layout Adjustment |
|------------|-------------------|
| `≥ 1200px` | Full `240px` sidebar + full Active Refs table + centered `520px` modal with 4-column KPI tile grid |
| `768px – 1199px` | Table wrapped in `overflow-x: auto`; KPI tiles stay 4-column or wrap to 2×2 |
| `< 768px` | Modal expands to `max-width: 95vw`; KPI tiles stack 2×2; modal footer buttons full-width stacked |

---

## 10. Implementation Handoff (for Phase 5 DEV)

| Artifact | Action | Notes |
|----------|--------|-------|
| `backend/src/viewer/admin/active-refs-dialogs.js` | **Create** | Plain JS + `React.createElement` (≤ 200 lines); exports `window.ActiveRefsDialogs` (`TierBadge`, `DryRunPreview`, `PromoteCleanDialog`, `ErrorBox`). Mirrors `migrations-dialogs.js`. |
| `backend/src/viewer/admin/active-refs-page.js` | **Create** | Plain JS + `React.createElement` (≤ 200 lines); exports `window.ActiveRefsPage`. Mirrors `migrations-page.js`. |
| `backend/src/viewer/admin/index.html` | **Edit (minimal)** | Load `active-refs-dialogs.js` + `active-refs-page.js` before inline Babel script; add `Active Refs` tab inside `KBManagementPage`. |
| `extension/svelte/*` | **No change** | Admin UI is served by backend viewer, not VS Code webview. Keep `extension/package.json` at `1.56.0`. |
| `documents/SA4E-481/FSD.md` | **No change** | This spec supplements FSD §7 without altering BA/TA text. |

### DEV Checklist
1. Reuse existing `.card`, `.btn`, `.badge-*`, `.modal-*`, `.tab-bar`, `.filter-input` classes — no duplicate CSS framework.
2. Always include `Idempotency-Key` (`crypto.randomUUID()` with fallback) on `dryRun: false`.
3. Enforce client-side case-sensitive exact match (`typedRef === refName`, no `.trim()`) for `manual-override`; server remains authoritative.
4. Never mutate or display `ref_name IS NULL` rows in Active Refs.
5. After editing `.js`/`.html` in Phase 5, run `design_gate_run` before completion per `AGENTS.md` Key Rule 8.

---

## 11. Traceability (`UI-SPEC → FSD → BRD`)

| UI Element / Spec | FSD Reference | BRD Story |
|-------------------|---------------|-----------|
| Active Refs table & project filter (`AR-01..AR-09`) | §6.2 `GET /api/kb/refs/active`, §7.1, UC-07(d) | STORY 7(d), STORY 10 |
| Auto dry-run preview counts `X/Y/Z/N` (`CD-02`) | §6.1 `dryRun: true`, §7.2, UC-10 | STORY 10 |
| 3-tier merge verification badges & `manual-override` gate (`CD-03..CD-05`, `CD-08`) | §6.5.3, UC-09, BR-10, BR-11 | STORY 9, STORY 10 |
| Personal notes safety callout (`AR-05`, `CD-06`) | BR-12, UC-06 | STORY 6, STORY 10 |
| Non-owner disabled action & `403` dialog lock (`AR-08`, `DIALOG_FORBIDDEN`) | UC-08, BR-09 | STORY 8 |
| Immutable audit summary on success (`DIALOG_SUCCESS`) | §5.5 `kb_ref_finalize_audit`, UC-10 | STORY 10 |
