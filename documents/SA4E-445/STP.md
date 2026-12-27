# Software Test Plan (STP)

## SDLC-Agents-4-Enterprise — SA4E-445: Platform Hardening, Durable Background Jobs, MCP Governance, Admin Migrations Console & Quality Gates

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-445 |
| Title | Platform Hardening, Durable Background Jobs, MCP Governance, Admin Migrations Console & Quality Gates |
| Author | QA Agent |
| Version | 1.56.1 |
| Date | 2026-12-27 |
| Status | Draft (Pending BA Review Gate) |
| Target Commit (`HEAD`) | `b7e0dffd02bc0b454caa610c4e58f766529ba00a` (commit range `664aafe4..6e558084` + `b7e0dffd`) |
| Related BRD | [BRD.md](BRD.md) (`v1.56.0`, 6 Stories) |
| Related FSD | [FSD.md](FSD.md) (`v1.56.1`, 9 UCs, 18 BRs, 15 API endpoints, 4 MCP tools) |
| Related TDD | [TDD.md](TDD.md) (`v1.56.1`) |
| Related UI-SPEC | [UI-SPEC.md](UI-SPEC.md) |
| Related Security Report | [SECURITY-REPORT.md](SECURITY-REPORT.md) (`SA4E-481/SEC-11`, `DELTA-01`..`DELTA-10`) |
| Related Test Cases | [STC.md](STC.md) (`v1.56.1`, 51 test cases) |
| Cross-References | SA4E-454, SA4E-459, SA4E-479, SA4E-481 ([../SA4E-481/BRD.md](../SA4E-481/BRD.md)) |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Agent – Senior QA Engineer | Author STP, STC, CSV test data, and draw.io test diagrams |
| Peer Reviewer | BA Agent – Business Analyst | Mandatory Review Gate: verify 100% business/AC/BR coverage |
| Technical Reviewer | SA / DEV Lead | Review technical accuracy against `HEAD = b7e0dffd` and known defects |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.56.1 | 2026-12-27 | QA Agent | Initial STP aligned to BRD `v1.56.0`, FSD `v1.56.1`, TDD `v1.56.1`, UI-SPEC, SECURITY-REPORT (`DELTA-01`..`DELTA-10`, `SA4E-481/SEC-11`), and commit `b7e0dffd` (`chat-jobs-ui.js`). |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the test plan in this STP |
| | ☐ I agree and confirm the test plan in this STP |

---

## 1. Introduction

### 1.1 Purpose

This Software Test Plan (STP) defines the test strategy, 6-level automation taxonomy, scope, environments, test data, schedule, risks, defect management, and exit metrics for ticket **SA4E-445** (release `1.56.0`, verified up to commit **`b7e0dffd`**). It covers all six capability clusters spanning the VS Code extension (`extension/`) and the Code-Intel backend (`backend/`), including explicit verification of known defects and delta security findings prior to release.

### 1.2 Test Objectives

- Verify **100% functional coverage** of all 6 BRD User Stories, 9 FSD Use Cases (`UC-01`..`UC-09`), 18 Business Rules (`BR-01`..`BR-18`), 15 `/api/admin/migrations` endpoints, and 4 governed MCP tools.
- Verify commit **`b7e0dffd`** behavior in `extension/webview-assets/chat/chat-jobs-ui.js`: `displayStatus(j)`, `renderErrorGroups(j)` (`N× reason`), popup **always** displaying `recentErrors` alongside `errorGroups`, and banner progress bar color `#ef4444` when `succeeded === 0 && failed > 0`.
- Verify all critical fixes and behaviors: durable job lifecycle/resume/cancel-paused-orphaned (`6e558084`), `McpBridge.listTools()` `Accept` header + SSE parsing, `mem_ingest_file` inline bypass / 20 MB base64 cap / SHA-256 skip, `kb_batch_index` soft-denial unwrapping, Admin Migrations Console & live `pg_dump`, V10 PG FK indexes, `mcp_servers` decoupling, `MemoryEngineScopeTools`, canonical `010-add-knowledge-chunk-ddl.ts` checksum + `ensureRefIsolationSchema`, and CI gates (`test:boundaries` & `test:replay`).
- Explicitly validate security delta findings (`SA4E-481/SEC-11`, `DELTA-01`..`DELTA-10`) and known API defect (`ConsoleError.ts` missing `NOT_FOUND → 404`, currently returning `403`).
- Maximize automated coverage (**92.2% automated** across PBT/UT/IT/E2E-API/E2E-UI), reserving manual SIT strictly for visual contrast, interactive UX timing, Docker `pg_dump` streaming, and multi-branch worktree checks.

### 1.3 References

| Document | Location |
|----------|----------|
| BRD (`v1.56.0`) | [BRD.md](BRD.md) |
| FSD (`v1.56.1`, TA Enriched) | [FSD.md](FSD.md) |
| TDD (`v1.56.1`) | [TDD.md](TDD.md) |
| UI Specification | [UI-SPEC.md](UI-SPEC.md) |
| Security Delta Report | [SECURITY-REPORT.md](SECURITY-REPORT.md) |
| Test Cases (`v1.56.1`) | [STC.md](STC.md) |
| Commit `b7e0dffd` | `fix(jobs-ui): always show failed file names alongside grouped error counts` |

---

## 2. Test Strategy

### 2.1 Test Levels (6-Level Mandatory Taxonomy)

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness properties (random inputs: job IDs, target names, param lengths, XSS/status invariants) | Automated | fast-check |
| UT | Unit/edge case tests (job state machine, `chat-jobs-ui.js`, SSE parser, policy, inline ingest, vector drain, scope tools, CI gates) | Automated | vitest |
| IT | API/DB/lifecycle integration (Hono app in-process, real SQLite/PG, real filesystem checkpoints, V10 indexes, retention, audit verify) | Automated | vitest + Hono `app.request()` |
| E2E-API | REST endpoint E2E (real server: all 15 `/api/admin/migrations` endpoints, auth/CSRF/Origin/rate-limit, global `/api/mcp-servers`) | Automated | vitest + fetch |
| E2E-UI | Browser/Webview UI E2E (Playwright: Chat Jobs banner/popup `b7e0dffd`, Admin Migrations dropdown/inline error/missing backup/SHA-256/JobPanel) | Automated | Playwright |
| SIT | Manual exploratory / visual / Docker streaming / multi-branch edge cases only | Manual | Browser / VS Code Extension Host |

### 2.2 Test Cases Summary

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 4 | 4 | 0 |
| UT | 20 | 20 | 0 |
| IT | 9 | 9 | 0 |
| E2E-API | 8 | 8 | 0 |
| E2E-UI | 6 | 6 | 0 |
| SIT | 4 | 0 | 4 |
| **Total** | **51** | **47 (92.2%)** | **4 (7.8%)** |

### 2.3 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional Testing | Verify UC-01..UC-09, BR-01..BR-18, and commit `b7e0dffd` behaviors | Yes |
| Regression Testing | Verify CI gates (`test:replay` 5 `.jsonl` fixtures, `test:boundaries` 5 rules) & canonical `m010` checksum | Yes |
| Security Testing | Verify `SA4E-481/SEC-11`, `DELTA-01`..`DELTA-10`, fail-closed approval, RBAC/CSRF/Origin/impersonation guards | Yes |
| Performance / Boundary Testing | Verify `MAX_BASE64_PARAM_LENGTH = 20 MB`, 4,000-char cap, 10 V10 FK indexes, 30/min rate limit, 10s/60s timeouts | Yes |
| UI/UX & Accessibility Testing | Verify `chat-jobs-ui.js` (`b7e0dffd`), `ConfirmDialog`/`BackupDialog`, `#f87171`/`#ef4444` contrast & narrow wrapping | Yes |

### 2.4 Test Approach & Execution Flow

Tests execute bottom-up across the 6 levels so fast deterministic checks catch regressions before browser or manual passes:

1. **PBT & UT** (`extension/` + `backend/`): Run `fast-check` properties and `vitest` unit suites, including mandatory CI gates `npm run test:boundaries` and `npm run test:replay` (`npm run test:gates`).
2. **IT**: Run in-process Hono `app.request()` and real SQLite/PostgreSQL tests (no `vi.fn()` mocks for local DB or HTTP routing — only external paid APIs may be mocked).
3. **E2E-API**: Spin up the real Hono backend on `127.0.0.1:48721` and verify all 15 `/api/admin/migrations` endpoints plus global `/api/mcp-servers` via `fetch` with real JWT tokens.
4. **E2E-UI**: Execute Playwright specs against the Admin Migrations Console and a Webview test harness for `chat-jobs-ui.js` (`b7e0dffd`). Reuses existing helpers under `backend/tests/e2e/setup/`.
5. **SIT (Manual)**: Perform focused manual checks on real VS Code dark/light themes, interactive approval card UX, live Docker `pg_dump` progress streaming, and `SA4E-481` branch/worktree switching.

![Test Execution Flow](diagrams/test-execution-flow.png)
*[Edit in draw.io](diagrams/test-execution-flow.drawio)*

> **Diagram Export Status:** `diagrams/test-execution-flow.drawio` is authored and XML-validated (bare `<mxGraphModel>`, no `<mxfile>`, no self-closing edges). PNG CLI export (`draw.io.exe`) is pending due to sandbox/approval constraints — see Section 10 Diagram Index.

### 2.5 Entry Criteria

| Level | Entry Criteria |
|-------|----------------|
| PBT / UT | Code checked out at target commit (`b7e0dffd`); `npm install` complete in `extension/` and `backend/`; TypeScript compiles cleanly. |
| IT | PBT/UT pass 100%; local SQLite/PG test DB available; `testdata/*.csv` seeded. |
| E2E-API | IT pass 100%; backend running on `127.0.0.1:48721` with JWT secret, `MIGRATION_BACKUP_DIR`, and `RBAC_MANAGE` admin user seeded. |
| E2E-UI | E2E-API pass 100%; Playwright browsers installed; Admin SPA & `chat-jobs-ui.js` fixture served. |
| SIT | All automated levels pass (or known defects documented); VS Code Extension Host launched; Docker image built with `postgresql-client`. |

### 2.6 Exit Criteria

| Level | Exit Criteria |
|-------|--------------|
| PBT / UT | 100% pass rate; `npm run test:gates` (`test:replay` + `test:boundaries`) exits 0 with 0 boundary violations (empty baseline). |
| IT | 100% functional pass; any intentionally tracked defect tests (`DELTA-03`, `DELTA-05`, `DELTA-06`, `SA4E-481/SEC-11`) explicitly tagged as defect-reproduction. |
| E2E-API | 100% pass on auth/CSRF/Origin/impersonation/rate-limit; `NOT_FOUND → 403` defect logged or fixed to `404`. |
| E2E-UI | 100% pass across Chat Jobs UI (`b7e0dffd`) and Admin Migrations Console dialogs. |
| SIT | 100% executed with screenshot/transcript evidence; 0 open Critical defects; all High security items (`SA4E-481/SEC-11`) resolved or waived by Security/PO. |

---

## 3. Test Scope

### 3.1 Features In Scope

| # | Feature / Story | Priority | BRD / FSD Reference | Levels Covered |
|---|----------------|----------|---------------------|----------------|
| 1 | Durable Background Jobs & `chat-jobs-ui.js` (`b7e0dffd`, `6e558084`) | High (MUST) | Story 1; UC-01, UC-02; BR-01..BR-05 | PBT, UT, IT, E2E-UI, SIT |
| 2 | MCP Bridge SSE/Accept, `find_tools` Merge & Fail-Closed Approval | High (MUST) | Story 2; UC-03; BR-06..BR-08 | PBT, UT, SIT |
| 3 | KB Ingest Inline Bypass, 20 MB Cap, SHA-256 Skip & Soft-Denial Unwrap | High (MUST) | Story 3; UC-04; BR-09..BR-12 | PBT, UT, IT |
| 4 | Admin Migrations Console (15 routes), Async `pg_dump`, Retention, Hash & Audit Verify | High (MUST) | Story 4; UC-05..UC-07; BR-13..BR-16 | UT, IT, E2E-API, E2E-UI, SIT |
| 5 | V10 PG FK Indexes, Global `mcp_servers`, Scope Transitions & `SA4E-481` `ref_name` | High (MUST) | Story 5; UC-08; BR-17..BR-18 | UT, IT, E2E-API, SIT |
| 6 | Automated CI Quality Gates (`test:boundaries` 5 rules + `test:replay` 5 fixtures) | High (MUST) | Story 6; UC-09 | UT |

![Test Coverage Overview](diagrams/test-coverage.png)
*[Edit in draw.io](diagrams/test-coverage.drawio)*

> **Diagram Export Status:** `diagrams/test-coverage.drawio` is authored and XML-validated (bare `<mxGraphModel>`, no `<mxfile>`, no self-closing edges). PNG CLI export is pending — see Section 10 Diagram Index.

### 3.2 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| 1 | Changing `extension/package.json` version | Explicitly pinned at `1.56.0` for this release cycle |
| 2 | Serving raw `.dump` backup files over HTTP | Explicitly prohibited by security design |
| 3 | Full `SA4E-481` UI/API surface | Tracked & tested separately under `documents/SA4E-481/` |
| 4 | Unrelated Admin UI tabs outside Migrations/Backups/MCP | No functional changes in `SA4E-445` |
| 5 | Prior baseline FastAPI/CORS/crash-guard findings (`MED-01`, `MED-02`, `LOW-01`, `INFO-01`) | Out of `SA4E-445` delta scope (tracked under `SA4E-320`) |

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL / Location | Database | Purpose |
|-------------|----------------|----------|---------|
| Local Unit / Gate | `extension/` & `backend/` workspace | In-memory / temp SQLite | PBT, UT, `test:gates` |
| IT / E2E-API | `http://127.0.0.1:48721` | PostgreSQL (`pgvector`) + SQLite WASM | Integration & REST E2E |
| E2E-UI | `http://127.0.0.1:48721` (Admin SPA) + Webview fixture | Seeded PG/SQLite | Playwright automation |
| SIT | VS Code Extension Host + Docker container (`postgresql-client`) | PostgreSQL (`pgvector`) | Manual visual/UX/streaming checks |

### 4.2 Browser / Device / Runtime Requirements

| Browser / Runtime | Version | OS | Required |
|-------------------|---------|----|----------|
| Chromium (Playwright) | Latest bundled | Windows 11 / Linux CI | Yes |
| VS Code Extension Host | `^1.85.0` | Windows 11 (primary win32 case tests) | Yes |
| Node.js | `22.23.4` | Windows / Linux | Yes |
| PostgreSQL Client (`pg_dump`) | Container-packaged (`backend/Dockerfile`) | Linux container | Yes (SIT-03 / E2E-API-03) |

### 4.3 Test Data Requirements

All structured test data lives under `documents/SA4E-445/testdata/`:

| File | Description | Covers |
|------|-------------|--------|
| [testdata/pre-seeded-data.csv](testdata/pre-seeded-data.csv) | Baseline admin/reader users, pre-seeded jobs, backups, migrations, MCP servers, knowledge entries | Shared precondition dataset |
| [testdata/durable-jobs-and-ui-testdata.csv](testdata/durable-jobs-and-ui-testdata.csv) | Durable job IDs, lifecycle states, error groups, `recentErrors`, `b7e0dffd` UI assertions | PBT-01, PBT-04, UT-01..UT-07, IT-01, E2E-UI-01..02, SIT-01 |
| [testdata/mcp-and-kb-ingest-testdata.csv](testdata/mcp-and-kb-ingest-testdata.csv) | Bridge target names, SSE payloads, base64 sizes, soft-denial envelopes, scope transitions, CI gate fixtures | PBT-02..03, UT-08..16, UT-18..20, IT-02..05, E2E-API-08, SIT-02, SIT-04 |
| [testdata/admin-migrations-backup-testdata.csv](testdata/admin-migrations-backup-testdata.csv) | 15 API routes, RBAC/CSRF/Origin cases, backup hashes, stale records, vector drain counts, `NOT_FOUND` defect | UT-17, IT-06..09, E2E-API-01..07, E2E-UI-03..06, SIT-03 |

### 4.4 External Dependencies

| System | Dependency | Mock/Stub Available |
|--------|------------|---------------------|
| Code-Intel `/mcp` Server | Streamable HTTP JSON & SSE responses | Mock HTTP server in UT; real server in E2E-API |
| `pg_dump` CLI | `postgresql-client` installed in container | Stubbed exit/stream in UT; real binary in SIT-03 |
| Git Worktree Metadata | `ref_name` resolution (`SA4E-481`) | Temp git repos in IT; real worktree in SIT-04 |

---

## 5. Test Schedule

| Phase | Start Date | End Date | Duration | Milestone |
|-------|-----------|----------|----------|-----------|
| Test Planning | 2026-12-27 | 2026-12-27 | 1 day | STP + STC + CSVs + diagrams ready; BA Review Gate |
| Automated PBT / UT / Gates | Day 1 | Day 1 | 0.5 day | `test:gates`, PBT-01..04, UT-01..20 green |
| IT & E2E-API Execution | Day 2 | Day 2 | 1 day | IT-01..09 & E2E-API-01..08 executed; defects triaged |
| E2E-UI Execution | Day 3 | Day 3 | 0.5 day | Playwright E2E-UI-01..06 green |
| SIT Manual Execution | Day 3 | Day 4 | 0.5 day | SIT-01..04 screenshots & transcripts captured |
| Defect Fix & Retest | Day 4 | Day 5 | 1 day | `SA4E-481/SEC-11`, `DELTA-01`..`05`, `NOT_FOUND→404` verified |
| Release Sign-Off | Day 5 | Day 5 | 0.5 day | TEST-REPORT approved; ready for release `1.56.0` |

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility |
|------|------|----------------|
| QA Engineer | QA Agent | Design STP/STC/CSV, execute automated & SIT verification, report defects |
| BA Reviewer | BA Agent | Approve STP/STC coverage against BRD & FSD (mandatory Review Gate) |
| Developer | DEV Agent | Fix defects (`DELTA-01`..`10`, `SA4E-481/SEC-11`, `ConsoleError.ts`), maintain UT/IT |
| Security Reviewer | Security Agent | Re-verify `SA4E-481/SEC-11` and `DELTA-01`..`DELTA-05` after remediation |
| DevOps | DevOps Agent | Ensure `postgresql-client` in image, CI/publish `test:gates` green |

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| 1 | `SA4E-481/SEC-11` secret leak on `WORKSPACE → PROJECT` promotion | High | High | Explicit negative test `UT-18`; block release until scan/mask gate added |
| 2 | `DELTA-03` audit-after-delete drops `BACKUP_DELETE` trail if audit fails | Medium | Medium | Explicit defect test `IT-07`; reorder audit write before `backupRepo.delete` |
| 3 | `ConsoleError.ts` missing `NOT_FOUND` returns HTTP `403` instead of `404` | Medium | High | Explicit check in `E2E-API-06`; track fix `NOT_FOUND: 404` |
| 4 | Windows file-lock (`EPERM`/`EBUSY`) flakes durable job atomic rename tests | Medium | Medium | Run `UT-01` on win32 with simulated retry verification (up to 4 retries) |
| 5 | `20 MB` `content_base64` memory amplification causes OOM on parallel runs | Medium | Medium | Run `UT-14` sequentially; track concurrency cap (`DELTA-02`) |
| 6 | Legacy DBs with duplicate `mcp_servers.name` fail boot at `UNIQUE INDEX` | Medium | Low | Dedicated migration test `IT-04` (`DELTA-08`) |
| 7 | `draw.io.exe` crashes inside sandbox blocking CLI PNG export | Low | High | Report honestly; validate bare `<mxGraphModel>` XML & export outside sandbox |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example (`SA4E-445`) |
|----------|-----------|----------------------|
| Critical | System crash, data loss, auth bypass, secret breach in prod | Corrupt `.pi/jobs` crashing host silently |
| Major | Feature broken, security/audit invariant violated, wrong core status | `SA4E-481/SEC-11`, `DELTA-03`, `DELTA-01`, `DELTA-05`, `NOT_FOUND → 403` |
| Minor | Edge-case UX defect, non-critical fallback inconsistency | `DELTA-06` (`"===="` b64), `DELTA-07`, `DELTA-09`, `chat-jobs-ui.js` narrow wrap |
| Trivial | Stale docstring/comment, cosmetic typo | `DELTA-10` stale comments in `BackupRepository.ts` & `migrations.ts` |

### 8.2 Priority Levels

| Priority | Definition | SLA (Fix Time) |
|----------|-----------|----------------|
| P1 | Must fix immediately (blocks release/security) | 4 hours |
| P2 | Must fix before release | 1 business day |
| P3 | Should fix if time permits | 3 business days |
| P4 | Nice to fix, can defer | Next release |

### 8.3 Defect Lifecycle

```text
New → Open → In Progress → Fixed → Ready for Retest → Verified → Closed
                                                     → Reopened → In Progress
```

---

## 9. Test Metrics & Reporting

| Metric | Formula | Target |
|--------|---------|--------|
| Test Execution Rate | Executed / Total × 100% | 100% |
| Automation Rate | Automated / Total × 100% | 92.2% (47/51) |
| Pass Rate (Functional) | Passed / Executed × 100% | ≥ 95% |
| RTM Coverage | Mapped Requirements / Total × 100% | 100% |
| Critical Defect Count | Open Critical defects at release | 0 |
| CI Gate Health | `test:replay` + `test:boundaries` exit status | Exit 0 (0 violations) |

---

## 10. Appendix

### 10.1 Requirements Traceability Summary (100% BRD + FSD Map)

| BRD Story | FSD Use Case(s) | Business Rules | Covered Test Cases | Status |
|-----------|-----------------|----------------|--------------------|--------|
| Story 1: Durable Jobs & UI (`b7e0dffd`) | UC-01, UC-02 | BR-01..BR-05 | PBT-01, PBT-04, UT-01..UT-07, IT-01, E2E-UI-01..02, SIT-01 | ✅ Covered |
| Story 2: MCP Bridge & Approval | UC-03 | BR-06..BR-08 | PBT-02, UT-08..UT-11, SIT-02 | ✅ Covered |
| Story 3: KB Ingest & SHA-256 Skip | UC-04 | BR-09..BR-12 | PBT-03, UT-12..UT-16, IT-02 | ✅ Covered |
| Story 4: Admin Migrations & Backups | UC-05..UC-07 | BR-13..BR-16 | UT-17, IT-06..IT-09, E2E-API-01..07, E2E-UI-03..06, SIT-03 | ✅ Covered |
| Story 5: DB Indexes, Global MCP & Isolation | UC-08 | BR-17..BR-18 | UT-18, IT-03..IT-05, E2E-API-08, SIT-04 | ✅ Covered |
| Story 6: Automated CI Quality Gates | UC-09 | — | UT-19, UT-20 | ✅ Covered |

*(Full granular UC/BR/AC/Security-Delta traceability matrix is located in [STC.md](STC.md) §8.)*

### 10.2 Diagram Index

| # | Diagram | Editable Source | PNG Status | Section |
|---|---------|-----------------|------------|---------|
| 1 | Test Coverage Overview Matrix | [diagrams/test-coverage.drawio](diagrams/test-coverage.drawio) | Pending CLI export (check report) | §3.1 |
| 2 | Test Execution Flow Swimlane | [diagrams/test-execution-flow.drawio](diagrams/test-execution-flow.drawio) | Pending CLI export (check report) | §2.4 |

### 10.3 Glossary

| Term | Definition |
|------|------------|
| PBT | Property-Based Testing (`fast-check`) |
| UT / IT | Unit Testing / Integration Testing (`vitest` / Hono `app.request()`) |
| E2E-API / E2E-UI | Automated REST E2E (`fetch`) / Browser UI E2E (`Playwright`) |
| SIT | Manual System Integration & exploratory visual/UX testing |
| Soft Denial | Error text returned inside an HTTP 200 / MCP success envelope, unwrapped by `extractToolFailure()` |
| Circuit Breaker | Auto-pause in `DurableJobRunner` after `5` consecutive item failures |
