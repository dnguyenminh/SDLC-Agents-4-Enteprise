# Software Test Plan (STP)

## SDLC-Agents-4-Enterprise — SA4E-483: [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-483 |
| Epic | SA4E-411 — `[EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX` |
| Title | [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-27 |
| Status | Draft (Pending BA Review Gate) |
| Related BRD | [BRD.md](BRD.md) (v1.0) |
| Related FSD | [FSD.md](FSD.md) (v1.1) |
| Related UI-SPEC | [UI-SPEC.md](UI-SPEC.md) (v1.0) |
| Related TDD | [TDD.md](TDD.md) (v1.0) |
| Branch / Base HEAD | `SA4E-445` / `82414c2a` (extension `1.56.0`) |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Agent – Senior QA Engineer | Author STP, STC, RTM, and draw.io test diagrams |
| Peer Reviewer | BA Agent – Business Analyst | Mandatory Phase 4 business-coverage review gate |
| Approver | SM Agent – Scrum Master | Quality gate verification and phase transition |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-27 | QA Agent | Initial Software Test Plan generated from BRD v1.0, FSD v1.1, UI-SPEC v1.0, and TDD v1.0 |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the test plan in this STP |
| | ☐ I agree and confirm the test plan in this STP |

---

## 1. Introduction

### 1.1 Purpose

This Software Test Plan (STP) defines the comprehensive testing strategy, scope, levels, environment, entry/exit criteria, schedule, risks, and traceability for **SA4E-483**:

1. Persistent per-`(server_id, tool_name)` backend tool policies (`visibility`, `outputMasking`, `requireApproval`) stored in `mcp_tool_policies` via idempotent DDL bootstrap.
2. Consistent RBAC (`MCP_ACCESS.roleData.toolAccess`) and `visibility` enforcement across `GET /mcp/tools/list`, `find_tools`, and `POST /mcp/tools/call` (plus `?includeHidden=true` gated by `MCP_MANAGE`).
3. Centralized, fail-closed output masking (`none`, `pii-secrets`, `strict`) reusing `GovernedMasker`, `PiiDetector`, and `CredentialDetector` (including fenced markdown code blocks in `'strict'` mode and `500 MASKING_ERROR` fail-closed guards).
4. Admin Portal → MCP Management inline policy controls, legacy `POST .../toggle` DB compatibility, and `recordAudit` logging.
5. VS Code Extension upgrade from Saved Tool Approvals to the unified **Tools & Approvals Manager** (`TOOLS` + live `GET /mcp/tools/list` + Memento grants with `'tool:'` prefix handling, filters, search, `Refresh`, single `Remove`, and modal-confirmed `Clear All`).

### 1.2 Test Objectives

- Verify **100%** of `US-1`..`US-6` Acceptance Criteria and `BR-01`..`BR-10` Business Rules.
- Verify fail-closed security posture: hidden/unauthorized tools return `403 FORBIDDEN` without invoking `router.route()`; masking failures return `500 MASKING_ERROR` without leaking raw data.
- Verify persistence durability across cache clear and simulated restart **without** modifying any checksummed migration files in `sa4e_db.kb_schema_ledger`.
- Maximize automated test coverage (**93.2% automated** across PBT, UT, IT, E2E-API, E2E-UI), reserving manual SIT strictly for visual/theme/UX/a11y checks.

### 1.3 References

| Document / Artifact | Location |
|---------------------|----------|
| Business Requirements Document | [BRD.md](BRD.md) |
| Functional Specification Document | [FSD.md](FSD.md) |
| UI Specification | [UI-SPEC.md](UI-SPEC.md) |
| Technical Design Document | [TDD.md](TDD.md) |
| Software Test Cases | [STC.md](STC.md) |
| Backend Package Scripts | `backend/package.json` |
| Extension Package Scripts | `extension/package.json` |

---

## 2. Test Strategy

### 2.1 Test Levels (6 Levels — Mandatory Classification)

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness properties (random inputs) | Automated | fast-check |
| UT | Unit/edge case tests | Automated | vitest |
| IT | API integration (Hono app in-process) | Automated | vitest + Hono `app.request()` |
| E2E-API | REST endpoint E2E (real server) | Automated | vitest + fetch |
| E2E-UI | Browser UI E2E (Playwright) | Automated | Playwright |
| SIT | Manual exploratory / edge cases only | Manual | Browser / VS Code Host |

### 2.2 Test Cases Summary Table

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 4 | 4 | 0 |
| UT | 22 | 22 | 0 |
| IT | 16 | 16 | 0 |
| E2E-API | 7 | 7 | 0 |
| E2E-UI | 6 | 6 | 0 |
| SIT | 4 | 0 | 4 |
| **Total** | **59** | **55 (93.2%)** | **4 (6.8%)** |

### 2.3 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional Testing | Verify discovery filtering, execution blocking, masking modes, DB persistence, Admin UI controls, and Extension catalog merge | Yes |
| Security Testing | Verify RBAC parity (`toolAccess`), `?includeHidden=true` `MCP_MANAGE` gate, API-key hidden block, strict code-block masking, fail-closed `500 MASKING_ERROR`, and webview CSP/XSS escaping | Yes |
| Integration Testing | Verify real Hono routing (`app.request()`), DB persistence (`mcp_tool_policies`), `recordAudit` invocation, and legacy `toggle` compatibility | Yes |
| Regression Testing | Verify existing `tool-definitions.ts` catalog, `sandbox-approval-store.ts` scoping, `SEC-02`/`SEC-03` project binding, and `sa4e_db.kb_schema_ledger` integrity remain intact | Yes |
| Performance Testing | Verify policy cache hit (`< 2 ms` p95), uncached lookup (`< 10 ms` p95), and masking overhead (`< 15 ms` p95 for `<= 64 KB`, `< 50 ms` p95 for `<= 256 KB`) | Yes |
| Usability / Accessibility | Verify dark/light/high-contrast VS Code themes, offline banner clarity, modal focus trap, keyboard navigation, and Admin toast readability | Yes |

### 2.4 Test Execution Flow

![Test Execution Flow](diagrams/test-execution-flow.png)
*[Edit in draw.io](diagrams/test-execution-flow.drawio)*

Execution proceeds sequentially through six gated stages (`PBT → UT → IT → E2E-API → E2E-UI → SIT`). Any failure enters the defect triage and DEV fix loop, after which testing re-runs starting from the failed level (and affected downstream levels).

### 2.5 Test Approach & Helper Reuse

- **Deterministic Backend Suites:** Use `vitest` (`npm run test:unit`, `npm run test:e2e-api`) with real Hono routing (`app.request()`) for IT tests — never mock the HTTP router or database layer when validating persistence/policy enforcement (only mock unavailable external services such as Jira API).
- **Property-Based Tests:** Use `fast-check` with ≥ 100 random runs per property to prove invariants across arbitrary tool names, nested JSON structures, fenced code blocks, and duplicate/prefixed Memento keys.
- **Playwright E2E-UI:** Reuse existing helpers in `backend/tests/e2e/setup/` where available; add generic helpers only when needed (e.g., admin login & MCP row expansion).
- **UI Design Gate (Rule 8):** Run `design_gate_run` against modified `backend/src/viewer/admin/index.html` and `extension/src/sidebar/tool-approvals-html.ts` before marking Phase 5/6 complete.

### 2.6 Entry & Exit Criteria per Level

| Level | Entry Criteria | Exit Criteria |
|-------|---------------|---------------|
| PBT | Core modules compile (`tsc` clean) | 4/4 properties pass (100 runs/property), 0 counterexamples |
| UT | Backend & extension TypeScript build succeeds | 22/22 tests pass; `<= 200` lines/file & `<= 20` lines/function verified |
| IT | Backend Hono app & test DB adapter initialized | 16/16 pass using real Hono `app.request()` & real policy store |
| E2E-API | Test backend server running (`GET /health` ok) | 7/7 pass; 0 Critical/Major defects open |
| E2E-UI | Admin SPA & test harness accessible; Playwright configured | 6/6 pass; `design_gate_run` evidence PASS (or justified) |
| SIT | All automated levels green; VS Code extension compiled | 4/4 manual checks passed with screenshots; `TEST-REPORT.md` signed |

---

## 3. Test Scope

### 3.1 Test Coverage Overview

![Test Coverage Matrix](diagrams/test-coverage.png)
*[Edit in draw.io](diagrams/test-coverage.drawio)*

### 3.2 Features In Scope

| # | Feature / Story | Priority | FSD / BRD Reference | Business Rules | Test Levels |
|---|----------------|----------|---------------------|----------------|-------------|
| 1 | Consistent Backend Visibility & RBAC Enforcement | High | US-1, UC-01 | BR-04, BR-05 | PBT, UT, IT, E2E-API |
| 2 | Centralized Fail-Closed Output Masking | High | US-2, UC-02 | BR-06, BR-07 | PBT, UT, IT, E2E-API |
| 3 | Persistent DB Policy Storage (Idempotent DDL) | High | US-3, UC-03 | BR-01, BR-02, BR-03 | UT, IT, E2E-API |
| 4 | Admin Portal Policy Controls, Legacy Toggle & Audit | High | US-4, UC-04 | BR-03, BR-08 | UT, IT, E2E-API, E2E-UI, SIT |
| 5 | Extension Merged Full Tool Catalog & Offline Fallback | High | US-5, UC-05 | BR-09 | PBT, UT, E2E-UI, SIT |
| 6 | Extension Filters, Search, Refresh, Remove & Clear All | Medium | US-6, UC-06 | BR-09, BR-10 | UT, E2E-UI, SIT |

### 3.3 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| 1 | Modifying canonical migration files in `sa4e_db.kb_schema_ledger` | Prohibited by `BR-02` (checksum integrity) |
| 2 | Rewriting `PiiDetector`, `CredentialDetector`, or `ContentMasker` internals | Reused as-is per BRD §1.2 |
| 3 | Unrelated `SEC-12` auth flows or `SEC-02`/`SEC-03` project binding changes | Out of scope for SA4E-483 |
| 4 | Per-user masking overrides or custom regex rule builder in Admin Portal | Deferred to future ticket |
| 5 | Bumping VS Code extension version beyond `1.56.0` | Explicit ticket constraint |

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL / Location | Database / Storage | Purpose |
|-------------|----------------|--------------------|---------|
| Unit / Integration (Local CI) | In-process Hono app + Vitest | SQLite / Test DB adapter (`getDbAdapter()`) | PBT, UT, IT execution |
| E2E-API (Local Server) | `http://127.0.0.1:9181` (or `CODE_INTEL_PORT`) | Persistent test DB with `mcp_tool_policies` | Real HTTP E2E & persistence tests |
| E2E-UI (Playwright) | `http://127.0.0.1:9181/admin` + Webview harness | Same as E2E-API | Admin Portal & Extension UI tests |
| SIT (Manual) | Browser (Chrome/Edge) + VS Code Extension Host (`1.85+`) | Workspace/Global Memento + live backend | Visual, theme, offline UX, modal focus |

### 4.2 Browser / Device Requirements

| Browser / Host | Version | OS | Required |
|----------------|---------|-----|----------|
| Chromium (Playwright) | Latest | Windows / Linux | Yes |
| VS Code Extension Host | `^1.85.0` | Windows 11 | Yes |

### 4.3 Test Data Requirements

| Data Category | Concrete Fixtures | Source / Preparation |
|---------------|-------------------|----------------------|
| Callers / Auth | Admin (`MCP_MANAGE`, `MCP_ACCESS`), Standard user (`MCP_ACCESS`, `toolAccess.code-intel.tools.mem_get = false`), No-perm user (no `MCP_ACCESS`), API key caller | Seeded test JWT/session tokens & test API key |
| Tool Policies | `(code-intel, mem_search)` default read-data (`pii-secrets`); `(code-intel, mem_get)` override `hidden`/`strict`/`always`; `(atlassian, jira_get_issue)` override `none` | Seeded via `PUT .../policy` or `ToolPolicyStore.upsertPolicy()` |
| Sensitive Payloads | Email (`alice.doe@example.com`), phone (`+84-901-234-567`), Bearer/API key (`sk-live-1234567890abcdef1234567890`), fenced markdown block containing secret, nested MCP `content[0].text`, cyclic object, 35-level nested object, 2.5 MB string | Inline fixtures in STC & test files |
| Extension Memento | `workspaceState`: `['tool:mem_search', 'sandbox_exec:rm -rf']`; `globalState`: `['tool:mem_search', 'sandbox_exec:curl']` | Seeded mock/live `ExtensionContext.workspaceState` & `globalState` |

### 4.4 External Dependencies

| System | Dependency | Mock / Stub Strategy |
|--------|------------|----------------------|
| PostgreSQL / SQLite | `getDbAdapter()` for `mcp_tool_policies` & `audit_log` | Real DB in IT/E2E-API; injected in-memory `DbAdapter` in UT only |
| `jira_get_issue` / child MCP | Proxied external server responses | Stubbed handler returning deterministic JSON with synthetic PII/secret |
| VS Code Host API | `window.showWarningMessage`, `workspaceState`, `globalState` | Mocked in UT; real VS Code Extension Host in SIT |

---

## 5. Test Schedule

| Phase | Estimated Duration | Milestone / Deliverable |
|-------|--------------------|-------------------------|
| Phase 4: Test Planning | 0.5 day | `STP.md`, `STC.md`, draw.io diagrams approved by BA Review Gate |
| Phase 5: Unit & PBT Authoring | During DEV | PBT (4) + UT (22) passing alongside implementation |
| Phase 6a: IT & E2E-API Execution | 0.5 day | 16 IT + 7 E2E-API tests executed & passing |
| Phase 6b: E2E-UI & Design Gate | 0.5 day | 6 E2E-UI tests passing + `design_gate_run` PASS |
| Phase 6c: Manual SIT & Report | 0.5 day | 4 SIT checks verified with screenshots; `TEST-REPORT.md` finalized |
| Defect Fix & Retest Buffer | 0.5 day | All Critical/Major defects resolved and retested |

---

## 6. Resources & Responsibilities

| Role | Owner | Responsibility |
|------|-------|----------------|
| Test Lead / QA | QA Agent | Author STP/STC, review IT test implementations (no fake DB/router mocks), execute E2E/SIT, produce `TEST-REPORT.md` |
| Business Analyst | BA Agent | Review STP/STC RTM for 100% business coverage & semantic accuracy |
| Developer | DEV Agent | Implement feature & unit/integration tests; fix defects raised in Phase 6 |
| Security Reviewer | Security Agent | Verify RBAC parity, fail-closed masking, and audit trail integrity |
| Scrum Master | SM Agent | Coordinate review gates, Jira transitions, and RUN-LOG updates |

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| 1 | `ContentMasker` skips fenced markdown code blocks, leaking secrets in `mem_get` / `code_search` | Critical | High | Explicitly test `'strict'` mode with fenced ` ``` ` blocks containing API keys/emails (`UT-09`, `PBT-03`, `IT-08`). |
| 2 | IT tests mock `ToolPolicyStore` or `router` instead of real Hono `app.request()` + DB | Major | Medium | Phase 6 QA test-code review gate rejects mock-only IT tests. |
| 3 | Editing a checksummed migration breaks `sa4e_db.kb_schema_ledger` | Critical | Low | Verify `git diff` touches zero existing migration files; run `ensureSchema()` twice (`UT-14`, `IT-12`). |
| 4 | Extension `tool-approvals-panel.ts` breaks revocation when stripping `'tool:'` prefix | High | Medium | Test lookup stripping vs raw-key `removeOne(context, rawKey, scope)` (`UT-19`, `E2E-UI-05`). |
| 5 | `draw.io.exe` PNG export blocked inside Windows sandbox | Low | High | Validated bare `<mxGraphModel>` XML committed; export commands documented in §10.2. |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example in SA4E-483 |
|----------|------------|---------------------|
| Critical | Security bypass, secret leak, crash, or migration checksum breakage | Hidden tool executes via `POST /mcp/tools/call`; unmasked payload returned on masker error; `kb_schema_ledger` modified |
| Major | Feature broken or spec mismatch with workaround | `recordAudit` missing before/after JSON; `?includeHidden=true` leaks hidden tools to non-`MCP_MANAGE` caller; IT test mocks DB instead of real adapter |
| Minor | Non-blocking UI/UX discrepancy | Badge alignment glitch or misleading empty-state text |
| Trivial | Typo or minor cosmetic polish | Minor capitalization mismatch in tooltip |

### 8.2 Priority Levels & SLA

| Priority | Definition | Target Fix SLA |
|----------|------------|----------------|
| P1 | Blocks security/release gate | 4 hours |
| P2 | Must fix before Phase 7 deployment | 1 business day |
| P3 | Fix if time permits | 3 business days |
| P4 | Defer to follow-up ticket | Next sprint |

### 8.3 Defect Lifecycle

`New → Open → In Progress → Fixed → Ready for Retest → Verified → Closed` *(or `Reopened → In Progress` on retest failure)*.

---

## 9. Test Metrics & Reporting

| Metric | Formula | Target |
|--------|---------|--------|
| Requirements Coverage (RTM) | Covered Req / Total Req × 100% | **100%** (US-1..US-6, BR-01..BR-10) |
| Test Automation Rate | Automated TCs / Total TCs × 100% | **93.2%** (55 / 59) |
| Test Execution Rate | Executed / Total × 100% | 100% |
| Pass Rate | Passed / Executed × 100% | ≥ 95% (100% for High/Security TCs) |
| Critical / Major Open Defects | Count of open Critical/Major | **0** |

---

## 10. Appendix

### 10.1 Diagram Index

| # | Diagram | Image (embedded) | Editable Source |
|---|---------|------------------|-----------------|
| 1 | Test Execution Flow | ![test-execution-flow.png](diagrams/test-execution-flow.png) | [test-execution-flow.drawio](diagrams/test-execution-flow.drawio) |
| 2 | Test Coverage Matrix | ![test-coverage.png](diagrams/test-coverage.png) | [test-coverage.drawio](diagrams/test-coverage.drawio) |

### 10.2 Diagram Rendering Status Note

Both `.drawio` files (`test-coverage.drawio`, `test-execution-flow.drawio`) are validated bare `<mxGraphModel>` XML (`0` `<mxfile>` wrappers, `0` self-closing edges). Because `draw.io.exe` exits with `-2147483645` inside the Windows sandbox (Electron restriction), run outside the sandbox to generate PNGs:

```powershell
& "C:\Program Files\draw.io\draw.io.exe" -x -f png -b 10 --width 2000 -o "documents/SA4E-483/diagrams/test-coverage.png" "documents/SA4E-483/diagrams/test-coverage.drawio"
& "C:\Program Files\draw.io\draw.io.exe" -x -f png -b 10 --width 2000 -o "documents/SA4E-483/diagrams/test-execution-flow.png" "documents/SA4E-483/diagrams/test-execution-flow.drawio"
```
