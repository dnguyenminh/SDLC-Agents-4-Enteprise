# Software Test Plan (STP)

## SDLC-Agents-4-Enterprise — SA4E-482: Chat Panel Mid-Turn Steer and Message Queue

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-482 |
| Title | Chat Panel: Bổ sung thông tin cho turn đang chạy và thêm yêu cầu mới vào hàng đợi (Mid-Turn Steer & Message Queue) |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-26 |
| Status | Draft — Pending BA Review |
| Related BRD | `documents/SA4E-482/BRD.md` (v1.0) |
| Related FSD | `documents/SA4E-482/FSD.md` (v1.1 TA Enriched) |
| Related UI Spec | `documents/SA4E-482/UI-SPEC.md` |
| Related TDD | `documents/SA4E-482/TDD.md` (v1.0) |
| Related STC | `documents/SA4E-482/STC.md` (v1.0) |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Agent – Senior QA Engineer | Author STP, STC, test data CSVs, and test diagrams |
| Business Reviewer | BA Agent – Business Analyst | Verify 100% BRD/FSD business coverage and RTM |
| Technical Reviewer | DEV / SA Agent | Validate test harness feasibility and mock boundaries |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-26 | QA Agent | Initial STP created from BRD v1.0, FSD v1.1, UI-SPEC.md, and TDD v1.0 |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| BA Agent (Business Coverage Gate) | ☐ I agree and confirm the test plan and RTM cover all BRD/FSD requirements |
| Engineering Lead (Extension) | ☐ I agree and confirm the test strategy and environments are executable |

---

## 1. Introduction

### 1.1 Purpose

This Software Test Plan (STP) defines the testing strategy, scope, levels, environments, risks, entry/exit criteria, and metrics for **SA4E-482** — adding **Mid-Turn Steer / Inject** and a **Managed Per-Tab FIFO Message Queue** to the VS Code Extension Chat Panel (`extension/src/chat-panel/`, `extension/webview-assets/chat/`, and `extension/src/pi-workflow/pi-workflow-adapter/`).

### 1.2 Test Objectives

1. Verify all 7 user stories (`US-01..US-07`), 7 use cases (`UC-01..UC-07`), and 8 business rules (`BR-01..BR-08`) are implemented accurately against FSD v1.1 and TDD v1.0.
2. Confirm safe-boundary steer injection, zero silent message loss (`moved_to_queue` fallback), and atomic FIFO queue operations under race conditions (double-click `Send Next`, cancel vs drain, edit/delete vs dequeue).
3. Confirm safe **Stop / Cancel** semantics (`pause` before `cancelCurrentOnly(tabId)` — queued items never auto-run after Stop).
4. Confirm attachment forwarding fixes (`OI-03`, `OI-05`), scoped `chat:workingStatus` with `tabId` (`OI-02`), canonical protocol naming (`OI-01`), and subagent read-only lock (`SA4E-411`).
5. Validate UI/UX quality, accessibility, responsive layout (`>400px`, `≤400px`, `≤320px`), and **Design Quality Gate** (`design_gate_run`, score `≥ 0.80`, zero `HIGH`/`MEDIUM` findings).
6. Ensure zero regressions to existing idle `chat:userMessage` flow and KSA-240 rules steering (`chat-steering.js` untouched).

### 1.3 References

| Document | Location |
|----------|----------|
| BRD v1.0 | `documents/SA4E-482/BRD.md` |
| FSD v1.1 (TA Enriched) | `documents/SA4E-482/FSD.md` |
| UI Specification | `documents/SA4E-482/UI-SPEC.md` |
| TDD v1.0 | `documents/SA4E-482/TDD.md` |
| STC v1.0 | `documents/SA4E-482/STC.md` |
| Test Data CSVs | `documents/SA4E-482/testdata/` |
| Extension Package Manifest | `extension/package.json` |

---

## 2. Test Strategy

### 2.1 Test Levels (6-Level Strategy)

> Note: SA4E-482 lives entirely inside the **VS Code Extension** (TypeScript + Vanilla Webview JS). There is no REST HTTP server endpoint in scope; `E2E-API` therefore exercises the typed **IPC / Adapter Turn Loop** end-to-end inside Vitest, while `E2E-UI` runs the real webview scripts inside the existing `jsdom` DOM harness (`chat-webview-harness.ts`). Only visual/responsive, live Extension Host UX, keyboard/focus inspection, and `design_gate_run` checks remain manual/gated `SIT`.

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness & security properties (random queues, multi-tab isolation, steer fallback order, XSS payloads) | Automated | `fast-check` + `vitest` (`extension/src/`) |
| UT | Unit & boundary tests (`TurnQueueManager`, `TurnSteerBuffer`, `attachment-adapter`, protocol tokens) | Automated | `vitest` (`npm test`) |
| IT | In-process IPC integration (`MessageHandler` + real `TurnSteerBuffer` + real `TurnQueueManager` + real `TurnAbortRegistry`) | Automated | `vitest` (only LLM stream mocked) |
| E2E-API | Full turn-runner / stream-loop lifecycle (normal auto-dequeue, safe-boundary drain, fallback promotion, Stop-pauses-queue, Resume) | Automated | `vitest` (`adapter-turn-runner` + `session-turn-stream-loop`) |
| E2E-UI | Webview DOM E2E (composer modes, shortcuts, steer badges, `#queue-panel` CRUD, subagent lock, tab switch, KSA-240 regression) | Automated | `vitest` + `jsdom` (`chat-webview-harness.ts`) |
| SIT | Manual exploratory / visual / responsive / keyboard focus in VS Code Extension Host (`F5`) + `design_gate_run` | Manual | VS Code Extension Development Host + `design_gate_run` |

### 2.2 Test Cases Summary

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 4 | 4 | 0 |
| UT | 10 | 10 | 0 |
| IT | 9 | 9 | 0 |
| E2E-API | 5 | 5 | 0 |
| E2E-UI | 6 | 6 | 0 |
| SIT | 4 | 0 | 4 |
| **Total** | **38** | **34 (89.5%)** | **4 (10.5%)** |

### 2.3 Test Execution Flow

![Test Execution Flow](diagrams/test-execution-flow.png)
*[Edit in draw.io](diagrams/test-execution-flow.drawio)*

> **Note:** Draw.io XML source is validated at `documents/SA4E-482/diagrams/test-execution-flow.drawio`. Export PNG outside sandbox if `draw.io.exe` is restricted.

### 2.4 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional Testing | Verify happy paths, alternative flows, and exception flows per `UC-01..UC-07` | Yes |
| Business Rule Testing | Enforce `BR-01..BR-08` across host and webview | Yes |
| Concurrency / Race Testing | Double-click `Send Next`, cancel vs drain, edit/delete vs dequeue | Yes |
| Regression Testing | Ensure idle `chat:userMessage` and KSA-240 `chat-steering.js` are unaffected | Yes |
| UI/UX & Accessibility | Composer controls, steer badges, `#queue-panel`, keyboard & responsive `≤400px`/`≤320px` | Yes |
| Security Testing | XSS-safe DOM rendering (`textContent`), `TAB_READONLY` host guard, attachment MIME filtering | Yes |
| Design Quality Gate | Automated `design_gate_run` on `chat-queue.css` and `index.html` (`≥ 0.80`, 0 HIGH/MEDIUM) | Yes |
| Performance / Load (HTTP) | Multi-user backend load testing | No (in-memory single-user extension host) |

### 2.5 Test Approach & Mock Policy

- **Shift-left automation:** 34 of 38 test cases (89.5%) execute automatically in Vitest (`npm test` inside `extension/`).
- **Real dependencies in IT:** Integration tests MUST instantiate the real `MessageHandler`, `TurnSteerBuffer`, `TurnQueueManager`, and `TurnAbortRegistry` — **never** mock them with `vi.fn()`. Only the upstream LLM stream / `PiWorkflowAdapter` network response is stubbed.
- **No production edits during testing:** During Phase 6, QA verifies actual test source code matches this strategy and flags mock-only IT tests as **Major** defects.
- **Phase 4 constraint:** No test source code is written during Phase 4; this STP/STC serves as the contract for `dev-agent` (Phase 5) and QA verification (Phase 6).

### 2.6 Entry & Exit Criteria

| Level | Entry Criteria | Exit Criteria |
|-------|---------------|---------------|
| PBT / UT | New/modified TS modules compile cleanly (`npm run compile` exits 0) | 100% PBT/UT tests pass; 0 failures; bounds (`20` queue, `10` steer) verified |
| IT / E2E-API | `MessageHandler`, `TurnSteerBuffer`, `TurnQueueManager`, `TurnAbortRegistry`, `session-turn-stream-loop` wired | 100% IT & E2E-API tests pass; real store instances used; zero cross-tab leaks |
| E2E-UI | Webview modules (`chat-turn-steer.js`, `chat-queue.js`, `chat-queue.css`) integrated with `chat-input.js`, `chat-send.js`, `chat-inbox.js`, `ChatHtmlBuilder.ts` | 100% E2E-UI tests pass; `chat-steering.js` unchanged; zero XSS findings |
| SIT (Manual) | All automated suites green (`34/34`); Extension Host launches cleanly via `F5` | 100% SIT cases executed; `design_gate_run` PASS (`≥ 0.80`, 0 HIGH/MEDIUM); 0 Critical/Major open defects |

---

## 3. Test Scope

![Test Coverage Matrix](diagrams/test-coverage.png)
*[Edit in draw.io](diagrams/test-coverage.drawio)*

> **Note:** Draw.io XML source is validated at `documents/SA4E-482/diagrams/test-coverage.drawio`.

### 3.1 Features In Scope

| # | Feature / Story | Priority | FSD / TDD Reference | Primary Test Levels |
|---|----------------|----------|---------------------|---------------------|
| 1 | Active input & explicit Steer vs Queue controls (`US-01`) | High (MUST) | `UC-01`, `BR-06`, `BR-07`, `OI-02` | E2E-UI, IT, UT, SIT |
| 2 | Mid-turn steer with context & attachments (`US-02`) | High (MUST) | `UC-02`, `BR-01`, `BR-02`, `BR-03`, `OI-03`, `OI-05` | E2E-API, IT, UT, PBT, SIT |
| 3 | Steer delivery status badges & cancel pending (`US-03`) | High (MUST) | `UC-03`, `BR-01`, `BR-03`, `OI-01` | E2E-UI, IT, UT |
| 4 | Add requests to visible FIFO Queue Panel (`US-04`) | High (MUST) | `UC-04`, `BR-02`, `BR-06`, `BR-07` | E2E-UI, UT, PBT, SIT |
| 5 | Queue CRUD: Edit, Delete, Reorder, Send Next (`US-05`) | High (MUST) | `UC-05`, `BR-02`, `BR-06`, `BR-08` | IT, UT, E2E-UI, PBT |
| 6 | Auto-dequeue on normal exit & safe pause on Stop/Error (`US-06`) | High (MUST) | `UC-06`, `BR-03`, `BR-04`, `BR-05`, `OI-04` | E2E-API, IT, PBT, SIT |
| 7 | Pause, Resume, Clear queue & tab lifecycle cleanup (`US-07`) | Medium (SHOULD) | `UC-07`, `BR-04`, `BR-06`, `BR-07` | E2E-API, IT, E2E-UI, PBT |
| 8 | Attachment forwarding fix on `chat:userMessage` | High (MUST) | TDD §6.4, `OI-03`, `OI-05` | IT, UT |
| 9 | Scoped `chat:workingStatus` with `tabId` | High (MUST) | TDD §2, `OI-02` | IT, E2E-UI |
| 10 | Design Quality Gate & XSS-safe DOM | High (MUST) | UI-SPEC §6, TDD §8 | SIT (`design_gate_run`), PBT |
| 11 | Regression: idle `chat:userMessage` & KSA-240 `chat-steering.js` | Medium | BRD §1.2, §1.3 | E2E-UI |

### 3.2 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| 1 | Enabling input/steer/queue on subagent worker tabs | Prohibited by SA4E-411 (`BR-07`); only read-only lock rejection is tested |
| 2 | Modifying KSA-240 steering rules (`chat-steering.js`, `AGENTS.md`, `GEMINI.md`) | Separate feature; only regression check confirming untouched |
| 3 | Cross-tab global queue merging | Queues and steer buffers are strictly isolated per `tabId` |
| 4 | Interrupting an active OS/shell tool call mid-I/O | Injection happens only at safe boundaries (`BR-01`) |
| 5 | Persisting queue/steer items across full VS Code restarts | In-memory v1.0 (`OI-06`); follow-up ticket candidate |
| 6 | Python FastAPI orchestration server changes | Out of scope for SA4E-482 |

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | Runtime | Purpose | Notes |
|-------------|---------|---------|-------|
| Automated Unit / IT / PBT | Node.js ≥ 22, Vitest `4.1.12`, `fast-check` `^4.9.0` | Execute PBT, UT, IT, E2E-API | Run `npm test` inside `extension/` |
| Automated Webview DOM | Vitest + `jsdom` `^29.1.1` + `chat-webview-harness.ts` | Execute E2E-UI tests | No external browser binary needed |
| Manual SIT | VS Code Extension Development Host (`F5`, VS Code `^1.85.0`) | Visual, responsive, keyboard, live tool-call UX | Test both Dark and Light themes |
| Design Gate | MCP `design_gate_run` tool | Static/rendered quality audit | Target `chat-queue.css` and `index.html` |

### 4.2 Test Data Requirements

| Data File | Description | Covered Domains |
|-----------|-------------|-----------------|
| `documents/SA4E-482/testdata/pre-seeded-data.csv` | Baseline normal tabs (`tab-a`, `tab-b`), subagent worker tab (`tab-sub-1`), sample attachments & context chips | All levels |
| `documents/SA4E-482/testdata/steer-testdata.csv` | Mid-turn steer submissions, safe-boundary drain, fallback promotion, cancel race, capacity limit (`10/11`), XSS payloads | `TC-002..TC-005`, `TC-202..TC-204`, `TC-304..TC-306`, `TC-402..TC-404`, `TC-603..TC-604`, `TC-701` |
| `documents/SA4E-482/testdata/queue-testdata.csv` | Queue CRUD, reorder, idempotent `Send Next`, atomic dequeue race, pause/stop/resume/clear, capacity limit (`20/21`), multi-tab isolation | `TC-001`, `TC-101..TC-102`, `TC-201`, `TC-301..TC-303`, `TC-401`, `TC-501..TC-506`, `TC-601..TC-602`, `TC-605`, `TC-702..TC-705`, `TC-801` |

### 4.3 External Dependencies & Stubs

| System | Dependency | Mock/Stub Strategy |
|--------|------------|--------------------|
| LLM Stream Provider | Produces tokens & tool calls for `runStreamLoopTurn` | Stubbed with deterministic async generator in IT / E2E-API so safe boundaries are repeatable |
| `TurnSteerBuffer` / `TurnQueueManager` / `TurnAbortRegistry` | Core SA4E-482 state & abort logic | **REAL instances** in all UT, IT, E2E-API tests (no mocking) |
| VS Code `webview.postMessage` | IPC transport | Captured in-memory array inside IT tests and `chat-webview-harness.ts` |

---

## 5. Test Schedule

| Phase | Duration (Est.) | Milestone |
|-------|-----------------|-----------|
| Phase 4: Test Planning | Completed (2026-12-26) | `STP.md`, `STC.md`, CSV test data, draw.io diagrams approved by BA |
| Phase 5: Implementation + Unit/IT/DOM Tests | 1–2 days | `dev-agent` implements modules + 34 automated tests green (`npm run compile && npm test`) |
| Phase 6: Automated Verification & Test Audit | 0.5 day | QA runs suite, audits IT tests use real stores, verifies `design_gate_run` |
| Phase 6: Manual SIT in VS Code (`F5`) | 0.5 day | `TC-504..TC-506`, `TC-605` executed with evidence screenshots |
| Defect Fix & Retest (if any) | 0.5 day | 0 Critical / 0 Major open defects; `TEST-REPORT.md` finalized |

---

## 6. Resources & Responsibilities

| Role | Owner | Responsibility |
|------|-------|----------------|
| Test Lead / QA | QA Agent | Author STP/STC/CSV/diagrams, audit IT implementations, execute Phase 6 verification & SIT report |
| Business Analyst | BA Agent | Review STP/STC RTM for 100% business coverage (mandatory gate) |
| Developer | DEV Agent | Implement SA4E-482 production code + automated Vitest suites + run `design_gate_run` |
| Scrum Master | SM Agent | Orchestrate BA gate, Phase 5/6 transitions, attach exports to Jira |

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| 1 | **Cancel vs safe-boundary drain race** causes double delivery or inconsistent badge | High | Medium | Cover explicitly via deterministic sync `splice()` unit/IT test (`TC-203`) |
| 2 | **Unscoped `chat:workingStatus` flicker** flips Tab B's composer when Tab A finishes | High | High | Verify `tabId` present on every emission (`TC-702`) and test concurrent tabs (`TC-503`) |
| 3 | **Attachment dropped** on `chat:userMessage` or inline `chat:queueUpdate` | High | Medium | Dedicated IT (`TC-701`), UT (`TC-301`, `TC-404`) checking omitted vs explicit `[]` |
| 4 | **Double-click `Send Next`** or **edit/delete during dequeue** corrupts FIFO order | Medium | Medium | Verify idempotency (`TC-705`), `startingIds` lock (`TC-704`), and `fast-check` PBT (`TC-601`) |
| 5 | **Protocol naming drift** (`chat:steerCancel` vs `chat:cancelSteer`, `fallback_queued` vs `moved_to_queue`) | Medium | Medium | Enforce canonical protocol token test (`TC-306`) aligned with TDD `OI-01` |
| 6 | **Context overflow during steer injection** aborts active turn | High | Medium | Verify `STEER_INJECT_FAILED` keeps active turn alive with one-click Queue action (`TC-204`) |
| 7 | **Draw.io PNG export blocked in sandbox** (`draw.io.exe` crash `-2147483645`) | Low | High | Author and validate bare `<mxGraphModel>` XMLs; note external export command for SM |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | SA4E-482 Example |
|----------|-----------|------------------|
| Critical | Crash, data loss, silent message drop, Stop auto-runs queued items, XSS execution | Queued turn executes after clicking Stop (`BR-04` violated) |
| Major | Core feature broken, cross-tab leak, attachment dropped, mock-only IT test, `design_gate_run` FAIL | `chat:workingStatus` missing `tabId` causing Tab B flicker |
| Minor | UI alignment, non-critical tooltip/copy mismatch, responsive wrap glitch at `≤320px` | Badge truncation slightly off at narrow width |
| Trivial | Typo, minor spacing polish | Extra whitespace in placeholder text |

### 8.2 Priority Levels

| Priority | Definition | SLA (Fix Time) |
|----------|-----------|----------------|
| P1 | Must fix immediately (blocks release) | 4 hours |
| P2 | Must fix before release | 1 business day |
| P3 | Should fix if time permits | 3 business days |
| P4 | Defer to follow-up ticket | Next release |

### 8.3 Defect Lifecycle

```
New → Open → In Progress → Fixed → Ready for Retest → Verified → Closed
                                                     → Reopened → In Progress
```

---

## 9. Test Metrics & RTM Summary

### 9.1 Metrics

| Metric | Formula | Target |
|--------|---------|--------|
| Test Execution Rate | Executed / Total × 100% | 100% (`38/38`) |
| Automation Coverage | Automated / Total × 100% | 89.5% (`34/38`) |
| Pass Rate | Passed / Executed × 100% | ≥ 95% (100% for High/MUST) |
| Requirements Coverage (RTM) | Mapped Requirements / Total × 100% | 100% |
| Critical / Major Open Defects | Count at exit | 0 Critical, 0 Major |

### 9.2 RTM Summary (Full Matrix in `STC.md` §10)

| Requirement Category | Total | Covered | Coverage % |
|----------------------|-------|---------|------------|
| User Stories (`US-01..US-07`) | 7 | 7 | 100% |
| Use Cases (`UC-01..UC-07`) | 7 | 7 | 100% |
| Business Rules (`BR-01..BR-08`) | 8 | 8 | 100% |
| Open Issues / Fixes (`OI-01..OI-05`) | 5 | 5 | 100% |
| Error Codes (`STEER`/`QUEUE` protocol) | 9 | 9 | 100% |
| **Overall** | **36** | **36** | **100%** |

---

## 10. Appendix

### 10.1 Glossary

| Term | Definition |
|------|------------|
| PBT | Property-Based Testing (`fast-check`) |
| UT | Unit Testing (`vitest`) |
| IT | Integration Testing (in-process real `MessageHandler` + stores) |
| E2E-API | Automated IPC + adapter turn-loop end-to-end tests |
| E2E-UI | Automated Webview DOM harness tests (`jsdom`) |
| SIT | Manual System Integration Testing in VS Code Extension Host (`F5`) |
| RTM | Requirements Traceability Matrix |

### 10.2 Diagram Index

| Diagram | Type | Draw.io Source | PNG Export Path |
|---------|------|----------------|-----------------|
| Test Coverage Overview | Matrix Grid (Requirements × 6 Levels) | `documents/SA4E-482/diagrams/test-coverage.drawio` | `documents/SA4E-482/diagrams/test-coverage.png` |
| Test Execution Flow | Swimlane Pipeline | `documents/SA4E-482/diagrams/test-execution-flow.drawio` | `documents/SA4E-482/diagrams/test-execution-flow.png` |

### 10.3 Assumptions

- Test suites execute inside `extension/` using existing `devDependencies` (`vitest`, `fast-check`, `jsdom`) with zero new packages required.
- All draw.io diagrams use bare `<mxGraphModel>` XML format with zero self-closing edges.
- `OI-06` (persistence across VS Code restart) is explicitly out of scope for v1.0.
