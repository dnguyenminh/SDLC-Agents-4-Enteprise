# Software Test Plan (STP)
## SDLC-Agents-4-Enterprise — SA4E-472: [P2] Self-RAG Gate — Retrieval Grader Node ("Do I need to retrieve at all?") Before the Tool Loop

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-472 |
| Title | [P2] Self-RAG Gate: Retrieval Grader Node (cần retrieve không?) trước tool loop |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related BRD | `documents/SA4E-472/BRD.md` (v1.0) |
| Related FSD | `documents/SA4E-472/FSD.md` (v1.1) |
| Related TDD | `documents/SA4E-472/TDD.md` (v1.0) |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Agent – QA Engineer | Create document |
| Peer Reviewer | BA Agent – Business Analyst | Review document |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initiate document — auto-generated from BRD, FSD, and TDD |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the test plan in this STP |
| | ☐ I agree and confirm the test plan in this STP |

---

## 1. Introduction

### 1.1 Purpose

This Test Plan defines the testing strategy, scope, and approach for the **Self-RAG Gate** feature (SA4E-472) — a retrieval grader node that sits before the tool loop in the LangGraph chat subgraph. The gate evaluates whether a user query requires knowledge base (KB) retrieval and, if retrieval occurs, scores every returned context segment for relevance using the existing faithfulness/token-coverage mechanism. The gate produces one of three decisions: `RETRIEVE`, `SKIP_RETRIEVE`, or `RETRIEVE_THEN_RETRY` (with bounded re-retrieval and query rewrite).

### 1.2 Test Objectives

- **O1**: Verify the grader node exists at the correct location (`extension/src/chat/engine/rag-grader-nodes.ts`) with the correct name per existing design (F7 TDD:106) — no parallel concept created (AC-F.1, BR-472-01)
- **O2**: Validate the gate makes correct decisions: SKIP_RETRIEVE for KB-unneeded queries, RETRIEVE for KB-needed queries, RETRIEVE_THEN_RETRY for low-score retrievals (AC-F.2, BR-472-02)
- **O3**: Verify per-segment relevance scoring works using the existing faithfulness/token-coverage mechanism; irrelevant segments are excluded from final context (AC-F.3, BR-472-03)
- **O4**: Validate bounded re-retrieval with query rewrite: round limit (maxRetryRounds=2) and token budget (retryTokenBudget=2000) are enforced; exceeding limits stops retry with log (AC-F.4, BR-472-04)
- **O5**: Ensure zero regression: all existing verification-loop, loop-guard, AntiLoopGuards, CircuitBreaker tests stay green (AC-F.5, BR-472-07, BR-472-08)
- **O6**: Verify complete decision logging (skip/retrieve/retry) + false-block-rate metric exposed; no sensitive content in logs (AC-F.6, BR-472-05, BR-472-06)
- **O7**: Validate Langgraph-Module-Reference.md updated to match actual code (AC-F.7, BR-472-09)
- **O8**: Confirm fail-open behavior: grader error/timeout falls back to RETRIEVE + log (BR-472-10)

### 1.3 References

| Document | Location |
|----------|----------|
| BRD | `documents/SA4E-472/BRD.md` (v1.0) |
| FSD | `documents/SA4E-472/FSD.md` (v1.1) |
| TDD | `documents/SA4E-472/TDD.md` (v1.0) |
| Epic BRD | `documents/SA4E-459/BRD.md` (STORY 10, §8.1 AC-F row) |
| Implementation Plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §3.5.8 |
| F7 TDD (node design) | `documents/F7-langgraph-pipeline/TDD.md:106-107` |
| Langgraph Module Reference | `documents/SA4E-125/Langgraph-Module-Reference.md:225` |

---

## 2. Test Strategy

### 2.1 Test Levels

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness properties (random inputs) | Automated | fast-check |
| UT | Unit/edge case tests for scoring, filtering, retry logic | Automated | vitest |
| IT | Integration: RetrievalGraderNode + ContextRetriever + Faithfulness (in-process) | Automated | vitest + Hono `app.request()` pattern |
| E2E-API | REST endpoint E2E (real server, chat subgraph invocation) | Automated | vitest + fetch |
| E2E-UI | Browser UI E2E (Playwright, VS Code extension chat webview) | Automated | Playwright |
| SIT | Manual exploratory / edge cases only | Manual | Browser |

### 2.2 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional Testing | Verify features work per FSD use cases (UC-472-01) | Yes |
| Regression Testing | Ensure existing verification-loop, loop-guard, AntiLoopGuards, CircuitBreaker tests still pass | Yes |
| Performance Testing | Verify gate latency ≤ 2000ms (graderTimeoutMs); bounded retry doesn't exceed budget | Yes |
| Security Testing | Verify no secrets/PII in decision logs; query masking per SA4E-463 | Yes |
| Usability Testing | N/A — engine-side node, no UI changes | No |
| Compatibility Testing | VS Code Extension Host (Node.js v20+), LangGraph in-process | Yes |

### 2.3 Test Approach

![Test Execution Flow](diagrams/test-execution-flow.png)

**Risk-based prioritization:**
- **Critical path (must pass):** Gate decision logic (SKIP/RETRIEVE/RETRY), per-segment scoring, fail-open, audit logging
- **High priority:** Bounded retry with round/token limits, false-block metric, configuration defaults
- **Medium priority:** Integration with ContextRetriever, CRAG query rewrite coordination, documentation sync

**Automation-first strategy:**
- All unit, integration, and E2E-API tests are automated (vitest)
- E2E-UI tests automated via Playwright for critical user flows
- SIT is manual-only for exploratory testing, visual validation, and edge cases not easily automated
- Property-based tests (fast-check) for retrieval necessity scoring edge cases

**Test Data Strategy:**
- Synthetic test queries covering all feature types (greetings, code tasks, doc queries, fact-seeking)
- Mock ContextRetriever responses with controlled segment relevance scores
- Mock Faithfulness module outputs for deterministic segment scoring
- Mock CRAG query rewrite function for retry testing

### 2.4 Entry Criteria

| Level | Entry Criteria |
|-------|---------------|
| UT | Code compiles; `npm run build` passes; dependencies installed |
| IT | UT passes; ContextRetriever and Faithfulness modules available (or mocked); test fixtures ready |
| E2E-API | Extension build runs; chat subgraph loads; test server starts on localhost |
| E2E-UI | VS Code extension development host launches; chat webview accessible |
| SIT | E2E tests pass; feature deployed to test environment; test data seeded |

### 2.5 Exit Criteria

| Level | Exit Criteria |
|-------|--------------|
| UT | 100% test cases executed; 0 Critical/Major defects; code coverage ≥ 80% for new code |
| IT | All integration scenarios pass; ContextRetriever + Faithfulness integration verified |
| E2E-API | All E2E-API scenarios pass; chat subgraph invocation verified end-to-end |
| E2E-UI | All E2E-UI scenarios pass; chat webview interaction verified |
| SIT | 0 Critical defects; ≤ 2 Major defects; all exploratory sessions documented |

### 2.6 E2E Automation Coverage Classification

| Scenario Type | Classify As | Rationale |
|--------------|-------------|-----------|
| Gate decision logic (SKIP/RETRIEVE/RETRY via API) | **E2E-API** | Deterministic, no browser needed |
| Per-segment scoring and filtering | **E2E-API** | Verifiable via state inspection |
| Bounded retry rounds + token budget enforcement | **E2E-API** | State-based assertions |
| Decision logging + false-block metric exposure | **E2E-API** | Log/telemetry endpoint checks |
| Fail-open on grader error/timeout | **E2E-API** | Error injection via test harness |
| Chat webview user flow (submit query → see answer) | **E2E-UI** | Requires browser for UX validation |
| Visual verification of chat UI elements | **SIT** (manual) | Human judgment needed |
| Complex timing/overlay behavior | **SIT** (manual) | Hard to automate reliably |

---

## 3. Test Scope

![Test Coverage Matrix](diagrams/test-coverage.png)

### 3.1 Features In Scope

| # | Feature / Story | Priority | FSD Reference | Test Type |
|---|----------------|----------|---------------|-----------|
| 1 | Retrieval Grader Node — SKIP_RETRIEVE decision | High | UC-472-01 Main Flow step 5, AC-F.2 | UT, IT, E2E-API |
| 2 | Retrieval Grader Node — RETRIEVE decision | High | UC-472-01 Main Flow step 5a, AC-F.2 | UT, IT, E2E-API |
| 3 | Retrieval Grader Node — RETRIEVE_THEN_RETRY decision | High | UC-472-01 Main Flow step 5b, AC-F.4 | UT, IT, E2E-API |
| 4 | Per-segment relevance scoring (faithfulness reuse) | High | UC-472-01 Step 4, FSD §3.2, AC-F.3 | UT, IT, E2E-API |
| 5 | Segment filtering (include/exclude by threshold) | High | FSD §3.2.2, AC-F.3 | UT, IT, E2E-API |
| 6 | Bounded re-retrieval with query rewrite | High | FSD §3.3, AC-F.4 | UT, IT, E2E-API |
| 7 | Retry round limit enforcement (maxRetryRounds=2) | High | FSD §3.3.2, BR-472-04 | UT, IT, E2E-API |
| 8 | Retry token budget enforcement (retryTokenBudget=2000) | High | FSD §3.3.2, BR-472-04, C3 | UT, IT, E2E-API |
| 9 | Decision logging (skip/retrieve/retry) | High | FSD §3.4, AC-F.6 | UT, IT, E2E-API |
| 10 | False-block-rate metric exposure | High | FSD §3.4.3, BR-472-06 | IT, E2E-API |
| 11 | Fail-open on grader error/timeout | High | FSD §3.1.2 AF-1, BR-472-10 | UT, IT, E2E-API |
| 12 | Fail-open on invalid decision enum | High | FSD §3.1.2 EF-1, BR-472-10 | UT, IT |
| 13 | Query masking (no secrets/PII in logs) | High | FSD §3.4.2, BR-472-05, SA4E-463 | IT, E2E-API, Security |
| 14 | Configuration defaults and overrides | Medium | FSD §3.1.4 RetrievalGateConfig | UT, IT |
| 15 | Retrieval necessity scoring heuristic | Medium | FSD §6.1.2 | UT, PBT |
| 16 | CRAG query rewrite coordination (SA4E-470) | Medium | FSD §5.3, AF-3 | IT, E2E-API |
| 17 | ContextRetriever integration (hybrid search + source labels) | High | FSD §5.1 | IT, E2E-API |
| 18 | Faithfulness module integration (computeFaithfulness) | High | FSD §5.2 | UT, IT |
| 19 | Answer verification unchanged (regression) | High | FSD §5.4, BR-472-08 | Regression |
| 20 | Loop guards unchanged (regression) | High | FSD §5.5, BR-472-07 | Regression |
| 21 | Langgraph-Module-Reference.md sync | Medium | AC-F.7, BR-472-09 | Doc Review |
| 22 | Node location verification (rag-grader-nodes.ts) | High | AC-F.1, BR-472-01 | Code Review |

### 3.2 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| 1 | Answer-level verification mechanism (verification-loop.ts, hallucination-grader.ts) | Explicitly out of scope per BRD §3.2, BR-472-08 |
| 2 | Server-side HyDE / multi-query re-ranking | Owned by SA4E-470 (CRAG) |
| 3 | Chat UX changes | Engine-side node only; no UI change |
| 4 | Hybrid retrieval / RRF fusion implementation | Owned by SA4E-461 (Wave 2) |
| 5 | Query-rewrite algorithm implementation | Coordinated with SA4E-470; share rewrite function |
| 6 | Agentic RAG loop changes (19 MCP tools, loop-guard internals) | Explicitly out of epic scope |
| 7 | VS Code extension packaging / VSIX publishing | No release actions (C8) |
| 8 | Version bump / git tag / merge | Version stays 1.56.0 (C8) |

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL | Database | Purpose |
|-------------|-----|----------|---------|
| Local Dev | VS Code Extension Host (in-process) | SQLite (in-memory test DB) | UT, IT, E2E-API |
| E2E-UI | VS Code Extension Development Host | SQLite (test fixture) | E2E-UI |
| SIT | VS Code Extension Host (test workspace) | UAT DB (sa4e_db_uat per SA4E-459) | SIT, Manual Exploratory |

### 4.2 Browser / Device Requirements

| Browser | Version | OS | Required |
|---------|---------|-----|----------|
| Chromium (Playwright) | Latest stable | Windows / Linux / macOS | Yes (E2E-UI) |
| VS Code | Latest stable | Windows / Linux / macOS | Yes (Extension Host) |

### 4.3 Test Data Requirements

| Data Type | Description | Source | Preparation |
|-----------|-------------|--------|-------------|
| Test Queries | Synthetic queries covering: greetings, code tasks, doc queries, fact-seeking, local file ops, mixed intent | Test fixtures (JSON) | Pre-defined in test files |
| Mock Retrieval Results | ContextRetriever responses with controlled segment relevance (high/low/mixed) | Test fixtures | Per test case |
| Mock Faithfulness Scores | Deterministic GradeResult outputs for segment scoring | Test fixtures | Per test case |
| Mock CRAG Rewrite | QueryRewriteFn returning predictable rewritten queries | Test fixtures | Per test case |
| Session IDs | Valid UUIDs for audit trail correlation | Generated | `crypto.randomUUID()` |
| Configuration Objects | RetrievalGateConfig with various threshold combinations | Test fixtures | Per test case |

### 4.4 External Dependencies

| System | Dependency | Mock/Stub Available |
|--------|------------|---------------------|
| ContextRetriever (SA4E-461) | Hybrid search with source labels | Yes — mock in `extension/src/pi-agent/__tests__/fixtures/` |
| Faithfulness Module | computeFaithfulness() function | Yes — mock in test fixtures |
| CRAG Query Rewrite (SA4E-470) | QueryRewriteFn | Yes — mock function in test fixtures |
| SessionOrchestrator | Session creation | Yes — existing test utilities |
| KB Memory Module (Backend) | Vector/BM25/Graph search | N/A — tested via ContextRetriever mock |

---

## 5. Test Schedule

| Phase | Start Date | End Date | Duration | Milestone |
|-------|-----------|----------|----------|-----------|
| Test Planning | 2026-12-22 | 2026-12-22 | 1 day | STP + STC approved |
| Test Development | 2026-12-23 | 2026-12-24 | 2 days | UT/IT/E2E test code written |
| Test Execution (Automated) | 2026-12-25 | 2026-12-26 | 2 days | All automated tests pass |
| SIT Execution (Manual) | 2026-12-27 | 2026-12-27 | 1 day | SIT sign-off |
| Defect Fix & Retest | 2026-12-28 | 2026-12-29 | 2 days | All Critical/Major fixed |
| Go-Live Readiness | 2026-12-30 | 2026-12-30 | 1 day | Production deployment ready |

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility |
|------|------|---------------|
| Test Lead | QA Agent | Test planning, coordination, reporting, sign-off |
| QA Engineer | QA Agent | Test case design, automation, execution, defect reporting |
| BA | BA Agent | UAT support, acceptance criteria clarification, RTM review |
| Developer | DEV Agent | Bug fixing, unit test coverage, code review |
| DevOps | DevOps Agent | Environment setup, CI/CD pipeline for test execution |
| Security | Security Agent | Security review of decision logs, PII masking verification |

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| 1 | Gate blocks a needed retrieval (false skip) → wrong/hallucinated answer | High | Medium | False-block-rate metric (AC-F.6); fail-open default; threshold tuning on Vietnamese paraphrase set |
| 2 | Node location ambiguity (R12) — two candidate paths could both be created | Medium | Medium | AC-F.1 test asserts exactly one node at `extension/src/chat/engine/rag-grader-nodes.ts` |
| 3 | Dependency slip — SA4E-461/SA4E-462 not done ⇒ no source-labelled context to score | High | Medium | Test with mock ContextRetriever; gate integration tests use fixtures |
| 4 | Regression on loop-guard / CircuitBreaker tests | Medium | Medium | AC-F.5 requires all existing tests green; run full regression suite before sign-off |
| 5 | Latency added before tool loop → slower chat responses | Medium | Medium | Bounded scoring timeout (2000ms); measure p95 before/after |
| 6 | Query-rewrite duplication — building second rewrite instead of sharing SA4E-470 | Medium | Medium | Coordination rule: share rewrite function; no-workaround rule |
| 7 | Documentation drift recurs — Langgraph-Module-Reference updated but drifts again | Low | Medium | AC-F.7 + epic's "tool description must match code 100%" rule |
| 8 | Secrets in decision logs (query/segment content logged) | High | Low | AC-F.6 forbids sensitive content; SA4E-463 masking applies; security review |
| 9 | Test environment instability (VS Code Extension Host) | Medium | Medium | Dedicated test workspace; isolated extension host per test run |
| 10 | Flaky E2E-UI tests due to async chat webview loading | Medium | Medium | Robust Playwright waits; retry logic; stable selectors |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example |
|----------|-----------|---------|
| Critical | System crash, data loss, security breach, gate fails to block retrieval when it should (false skip causing hallucination) | Grader timeout doesn't fail-open; secrets leaked in logs |
| Major | Feature not working per AC, workaround exists | SKIP_RETRIEVE not working; retry round limit not enforced; false-block metric not exposed |
| Minor | UI issue, cosmetic defect, non-critical log format issue | Decision log missing timestamp; config default not applied |
| Trivial | Typo, minor alignment issue, documentation typo | Comment typo in code; whitespace in log |

### 8.2 Priority Levels

| Priority | Definition | SLA (Fix Time) |
|----------|-----------|----------------|
| P1 | Must fix immediately — blocks testing or production | 4 hours |
| P2 | Must fix before release — feature incomplete | 1 business day |
| P3 | Should fix if time permits — minor gap | 3 business days |
| P4 | Nice to fix, can defer to next release | Next release |

### 8.3 Defect Lifecycle

```
New → Open → In Progress → Fixed → Ready for Retest → Verified → Closed
                                                      → Reopened → In Progress
```

---

## 9. Test Metrics & Reporting

### 9.1 Metrics

| Metric | Formula | Target |
|--------|---------|--------|
| Test Execution Rate | Executed / Total × 100% | 100% |
| Pass Rate | Passed / Executed × 100% | ≥ 95% |
| Defect Density | Defects / Test Cases | ≤ 0.1 |
| Critical Defect Count | Count of Critical severity | 0 |
| Defect Fix Rate | Fixed / Total Defects × 100% | ≥ 90% |
| Gate Decision Accuracy | Correct decisions / Total test queries | ≥ 90% |
| False Block Rate | False skips / Total skip decisions | < 5% (measured post-release) |

### 9.2 Reporting Schedule

| Report | Frequency | Audience |
|--------|-----------|----------|
| Daily Test Status | Daily during execution | Project team |
| Defect Summary | Daily | Dev team + PM |
| Test Completion Report | End of execution | All stakeholders |

---

## 10. Appendix

### Glossary

| Term | Definition |
|------|------------|
| Self-RAG | A RAG variant where the model reflects on whether to retrieve and whether retrieved content is useful (Asai et al., 2023) |
| Retrieval Grader Node | The node that scores retrieval necessity + per-segment relevance before context assembly |
| RETRIEVE / SKIP_RETRIEVE / RETRIEVE_THEN_RETRY | The three gate decisions |
| False-block | A gate decision that skips a retrieval the agent actually needed |
| Fail-open | On grader failure, fall back to the previous behaviour (retrieve) instead of blocking |
| CRAG | Corrective RAG — detects weak retrieval and corrects it (query rewrite / fallback); owned by SA4E-470 |
| Source label | The per-segment provenance label (file + page/heading + chunk id) from SA4E-461 |
| RRF | Reciprocal Rank Fusion (k=60, weights .5/.3/.2) — used in hybrid retrieval |
| Token Budget | The maximum tokens allocated for context assembly, managed by `TokenBudgetManager` |
| Loop Guard | Existing protection against infinite tool loops (AntiLoopGuards, CircuitBreaker) |
| PBT | Property-Based Testing |
| UT | Unit Testing |
| IT | Integration Testing |
| E2E-API | End-to-End API Testing |
| E2E-UI | End-to-End UI Testing |
| SIT | System Integration Testing (manual) |

### Assumptions

- SA4E-461 (Hybrid Retrieval with source labels) delivers the contract per AC2.5 before Wave 5
- SA4E-470 (CRAG Query Rewrite) provides a shareable `QueryRewriteFn` function
- SA4E-463 (Anti-Hack Hardening) provides query masking utilities (PiiDetector, CredentialDetector)
- The existing faithfulness/token-coverage mechanism (`faithfulness.ts`) is a sound basis for per-segment scoring
- Wave 5 runs after Waves 2–4; SM controls the wave gate
- Embedding/retrieval contract (ONNX MiniLM 384-dim, RRF fusion) unchanged by this ticket

---

## Test Cases Summary Table (MANDATORY in STP)

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 8 | 8 | 0 |
| UT | 32 | 32 | 0 |
| IT | 18 | 18 | 0 |
| E2E-API | 12 | 12 | 0 |
| E2E-UI | 6 | 6 | 0 |
| SIT | 8 | 0 | 8 |
| **Total** | **84** | **76 (90%)** | **8 (10%)** |

---

## Test Levels Table (MANDATORY in STP)

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness properties (random inputs for retrieval necessity scoring) | Automated | fast-check |
| UT | Unit/edge case tests for scoring, filtering, retry logic, metrics | Automated | vitest |
| IT | Integration: RetrievalGraderNode + ContextRetriever + Faithfulness + CRAG (in-process) | Automated | vitest + Hono `app.request()` pattern |
| E2E-API | Chat subgraph invocation via REST; verify gate decisions end-to-end | Automated | vitest + fetch |
| E2E-UI | Browser UI E2E (Playwright, VS Code extension chat webview) | Automated | Playwright |
| SIT | Manual exploratory / edge cases only | Manual | Browser |

## Addendum 2026-12-24 — phạm vi và môi trường test đã chạy (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Môi trường: SQLite (in-memory) + PostgreSQL `sa4e_db_uat` trong schema tách biệt (`sa4e_pg_rt_*` / `sa4e_459_gate_*`), xóa CASCADE sau mỗi lần chạy; production `sa4e_db` không bị chạm.
- Lần chạy cuối (2026-12-24 23:27, HEAD `d4ea1cef`): extension: 4 file gate Self-RAG, 30 test đạt, 0 lỗi, 0 skip.
- Bộ test chính: extension: chat/engine/__tests__/rag-grader-nodes.test.ts; rag-grader.e2e.test.ts; pi-agent/__tests__/retrieval-gate.integration.test.ts; pi-workflow/session-host/__tests__/turn-executor-retrieval-gate.composition.test.ts; backend admin.config-kbrag-b2.test.ts.

