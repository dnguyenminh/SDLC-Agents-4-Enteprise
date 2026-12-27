# Software Test Plan (STP)

## SDLC-Agents-4-Enterprise — SA4E-467 / SA4E-468: KB Vector Store v2 + Backlog Drain — Wave 0'

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Tickets | SA4E-467 (Vector Store v2); SA4E-468 (Enrichment Backlog Drain) |
| Wave | 0' |
| Title | Governed vector migration, provable ANN path, failure classification and bounded backlog drain |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-18 |
| Status | Approved — BA business-coverage verdict **APPROVED** (2026-12-18, round 2/2); SM test-planning gate pending |
| Related BRD | `documents/SA4E-467/BRD.md` (commit `04e20d51`) |
| Related FSD | `documents/SA4E-467/FSD.md` (commit `e9e3056d`) |
| Related TDD | `documents/SA4E-467/TDD.md` v3.3 (`940dc61d`); `documents/SA4E-468/TDD.md` v1.4 (`5e5024a4`) |
| Test verdict | `documents/SA4E-467/TEST-REPORT.md` — APPROVED (`747c3222`) |

---

## Author Tracking

| Role | Name / Position | Responsibility |
|------|------------------|----------------|
| Author | QA Agent — QA Engineer | Test strategy, test cases, evidence traceability |
| Business reviewer | BA Agent — Business Analyst | Business coverage, rule semantics and scope review |
| Technical reviewer | SM Agent — Scrum Master | Entry/exit gates, deviation acceptance and wave coordination |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-18 | QA Agent | Initial Wave 0' test plan from BRD/FSD/TDD and the APPROVED TEST-REPORT; BA review round 1 findings D1–D6 applied; BA verdict APPROVED (2026-12-18) |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| QA Agent | ☑ Test plan prepared (2026-12-18) |
| BA Agent | ☑ Business coverage reviewed — **APPROVED** (2026-12-18, round 2/2) |
| SM Agent | ☐ Test-planning gate approved |

---

## 1. Introduction

### 1.1 Purpose

This STP defines the verification strategy for Wave 0' of the KB Vector Store v2 and Enrichment Backlog Drain initiatives. It covers the governed migration of the legacy vector corpus into one searchable model space, the proof that the pgvector HNSW path is actually read, graceful degradation and SQLite logical parity, backlog error classification/backoff/dead-letter/drain, explicit WORKER_FINDING visibility, schema-enforced dedupe, and the read-only backlog metrics CLI.

This plan is a retrospective test-planning artefact for an already executed and independently re-verified wave. It does not convert historical observations into new execution claims: each case records whether it was PASS, NOT EXECUTED, DEFERRED, or CARRIED TO a later wave, and every measured value is tied to a committed artefact or a read-only probe.

### 1.2 Test Objectives

- Verify `scanned = migrated + skipped + mismatch` and provenance completeness for the `2,591` legacy vectors: `2,010` migrated, `581` quarantined, `0` mismatch.
- Verify the final one-space corpus: `2,835` searchable rows, `0` stale, `0` hash rows in the ONNX column and `1` distinct model.
- Verify the benchmark admissibility and targets on the `14,835`-row corpus: `ratio_net=9,98` (CI lower `8,57`), `ratio_server=19,14`, `recall@10=0,988` at `ef_search=80`.
- Verify drift is measured over the pinned `2,010` population and reported as `839/2,010 = 0,4174` without blocking migration.
- Verify backlog failures receive an actionable class, terminal rows are retained, transient rows use the persisted backoff gate, and the runner performs `0 LLM call`.
- Verify the canonical no-silent-skip gate remains `28 suites / 254 executed / 254 passed / 0 failed / 0 skipped` and the vector module remains `36 files / 314 tests passed`.
- Verify `24/24` in-scope acceptance criteria have at least one test case and canonical evidence; document the three intentionally unsigned criteria without overstating coverage.

### 1.3 References

| Document | Location / authority |
|----------|---------------------|
| BRD Wave 0' | `documents/SA4E-467/BRD.md` — US-1…US-5, AC-A/AC-B, BR-01…BR-35 |
| FSD Wave 0' | `documents/SA4E-467/FSD.md` — UC-01…UC-06, I-01…I-25, HTTP/CLI contracts |
| TDD 467 | `documents/SA4E-467/TDD.md` v3.3 — implementation and gate protocol |
| TDD 468 | `documents/SA4E-468/TDD.md` v1.4 — classifier, R7 and AC-B status |
| TEST-REPORT | `documents/SA4E-467/TEST-REPORT.md` — APPROVED, 8 gates + G-0 |
| Security review | `documents/SA4E-467/SECURITY-REVIEW.md` and `SECURITY-ASSESSMENT.md` — CONDITIONAL PASS |
| Canonical evidence | `documents/SA4E-467/evidence/**` — read-only; C-2 chain at `ac3b0db8` |
| Deployment context | `documents/SA4E-459/DPG.md` and `RLN.md` — runtime profile and O-1 |
| Detailed cases | `documents/SA4E-467/STC.md` |
| AC traceability | `documents/SA4E-467/RTM.md` |
| File-backed data | `documents/SA4E-467/test-data/*.csv` |

---
## 2. Test Strategy

### 2.1 Test Levels

| Level | Scope | Automation | Tools / engine |
|-------|-------|------------|-----------------|
| Unit | Pure classifiers, guards, backoff curve, filters, percentile/V-6′ helpers | Automated | Vitest 4.1.12; fast-check available where property coverage is appropriate |
| Integration — real engine | Migration, schema, dedupe, ANN, HTTP and SQLite integration | Automated | Vitest + real PostgreSQL 16.13/pgvector 0.8.2 fixture; real SQLite + Hono for parity; DB is not mocked |
| E2E API | `GET /api/v1/kb/vector/stats` and `/health` against the running route stack | Automated where a fresh instance exists; otherwise evidence gap | Vitest + fetch/Hono route stack; JWT + `X-Project-Id` |
| CLI | PLAN/read-only, refusal matrix, bounded runner and metrics snapshot | Automated unit/e2e guards plus manual read-only invocation | Node 24.23.0 host, npm 11.12.0; shipped npm aliases |
| Performance benchmark | p95 ratio, recall sweep, corpus size and diagnostics latency | Automated; write benchmark is canonical evidence only | `benchmark-ann.mjs` + pgvector HNSW |
| Security regression | Boot-path migration, masking, scope, route guard, actor, redaction | Planned for Wave 1/2; current wave is code-read only | Security suites and real-engine integration when shipped |

The six levels are the chartered Wave 0' levels in the QA brief. There is no browser UI in this wave, so Playwright/E2E-UI and manual visual SIT are not applicable. CLI behaviour is tested through the real shipped aliases and refusal transcripts rather than simulated UI.

### 2.2 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional | Verify UC-01…UC-06 and BR-01…BR-35 against the real engine/artefacts | Yes |
| Negative | Invalid mode, target, guards, scope, prefix, model/dimension and malformed payload | Yes |
| Performance | p95 ratio, recall, corpus size, diagnostics and metrics duration | Yes |
| Security | Six open conditions: C2, B-19, B-20, B-21, B-22, B-16 | Yes — planned Wave 1/2 |
| Regression | No-silent-skip suite, vector module, classifier, dedupe, guard and build/lint gates | Yes |
| Usability / browser | No user interface is shipped in Wave 0' | No |

### 2.3 Test Approach

1. **Artefact-first:** accept a canonical artefact only when it exists at the cited commit, has an admissible measurement timestamp and satisfies its own gate fields.
2. **Real engine, no mocked DB:** integration evidence uses PostgreSQL/pgvector or real SQLite/Hono; mocked database clients are not admissible for IT.
3. **PLAN first:** every mutating CLI has a read-only PLAN or refusal transcript; the PLAN is reviewed before any APPLY.
4. **Risk-based depth:** highest depth for migration accounting, model-space guards, queue retention, session isolation and prod refusal.
5. **Honest status:** a source inspection is not an execution; write-gated, deferred and carried cases remain open.
6. **One source of truth:** STC holds detailed cases; RTM holds the AC mapping; CSV files hold concrete fixtures. These are linked rather than duplicated.

#### 2.3.1 Mandatory rules for this QA round

- **C-1 rule:** if the defect is in the producer, fix the producer; do not modify the QA test to make it green.
- **No write re-execution:** no `migrate:apply`, `drain:apply`, `requeue:apply`, `hash:apply`, `benchmark:apply` or `rollback:apply`.
- **No attribution by adjacency:** B-11 repo-suite flakes and B-12 indexer stalls are not attributed to Wave 0' without a failing test in the 467/468 diff.
### 2.4 Entry Criteria

| Level | Entry criteria |
|-------|-----------------|
| Unit | Source at candidate commit is buildable; test framework available; no production data required |
| Integration — real engine | PostgreSQL 16.13 + pgvector 0.8.2 or real SQLite available; fixture schema isolated; canonical target is `sa4e_db_uat` |
| E2E API | Fresh running build contains the new route/fields; valid JWT and project identity available; evidence directory redirected to TEMP |
| CLI | Shipped alias exists in `backend/package.json`; environment is explicit; PLAN/refusal transcript can be produced without writes |
| Performance benchmark | Corpus gates pass: stale=0, one model, no hash rows in ONNX column; target and backup gates satisfied for the canonical write run |
| Security regression | The open condition has an implemented patch and a deterministic real-engine fixture |

### 2.5 Exit Criteria

| Level | Exit criteria |
|-------|-----------------|
| Wave 0' overall | `24/24` in-scope AC signed; 0 BLOCKER; 0 MAJOR attributable to the wave; RTM signed-AC coverage 100%; canonical evidence is fresher than C-1; every executed TC cites evidence; all write-gated cases are explicitly open |
| Unit | 0 failed and 0 skipped for the ticket-owned suite; the repo-wide suite is not used as the wave gate |
| Integration — real engine | Real DB/route stack exercised; no DB mock; row-count and no-silent-skip invariants pass |
| E2E API | Correct status/envelope/auth/project scope; endpoint freshness verified; raw-error redaction checked when B-16 is closed |
| CLI | Refusal matrix complete; every refusal leaves the DB untouched; PLAN output is self-proving |
| Performance benchmark | `ratio_net >= 5` with CI lower >= 4, `ratio_server >= 5`, `recall@10 >= 0,95`, corpus >= 10,000; `failed=[]` and `notMeasured=[]` |
| Security regression | Six carried conditions have executable tests, evidence and owners; none is marked signed before execution |

### 2.6 Gate Re-execution Record — QA, 2026-12-18

All commands ran from `backend/`. The evidence directory was redirected to `C:\Users\ASUS\AppData\Local\Temp\opencode`; canonical evidence was not overwritten.

| Gate | Actual command | Result | Exit |
|------|-----------------|--------|------|
| G-1 | `$env:KB_VECTOR_EVIDENCE_DIR='C:\Users\ASUS\AppData\Local\Temp\opencode'; node scripts/kb-vector-store/check-suite-467.mjs` | 28 suites; 254 executed; 254 passed; 0 failed; 0 skipped; `passed=true` | 0 |
| G-2 | `npx vitest run src/modules/memory/vector` | 36 files passed; 314 tests passed | 0 |
| G-3 | `npx vitest run src/modules/memory/vector/__tests__/verify-artefact-stale-notice.test.ts` | 1 file passed; 14 tests passed | 0 |
| G-4 | `npm run build` | TypeScript + asset copy completed | 0 |
| G-5 | `npm run lint:lines` | Changed-set line-count gate passed | 0 |
| G-6 | `npm run lint` | 0 errors; warnings are pre-existing `max-lines` warnings outside the wave diff | 0 |
| G-7 | `node --check scripts/kb-vector-store/lib/verify/verify-drift-measure.mjs; node --check scripts/kb-vector-store/lib/verify/verify-embedding.mjs; node --check scripts/kb-vector-store/lib/verify/verify-v6prime-run.mjs` | 3/3 syntax checks passed | 0 |
| G-8 | `git merge-base --is-ancestor <c> HEAD` for `159a1f66`, `ac3b0db8`, `5e5024a4` | 3/3 commits are ancestors of HEAD | 0 |
| G-0 | `docker exec sa4e-postgres psql -v ON_ERROR_STOP=1 -U sa4e_user -d sa4e_db -c "BEGIN READ ONLY; … COMMIT;"` | `knowledge_vectors` = 0 rows / 6 legacy columns / 0 HNSW; `pending_tasks` = 109,088 rows / 20 columns | 0 |

G-1 was re-run because its command contains no `apply` operation; the suite uses isolated temporary SQLite fixtures and the real-UAT suite is read-only. The repo-wide `npm run test:unit` was deliberately not used as a wave gate.

---
## 3. Test Scope

### 3.1 Features In Scope

| # | Feature / story | Priority | FSD reference | Acceptance coverage | Test type |
|---|-----------------|----------|---------------|---------------------|-----------|
| 1 | Governed vector migration and one-space corpus — US-1 | High | UC-01; BR-01…BR-09 | AC-A.1, A.1b, A.1c, A.7, A.8 | Functional, integration, negative |
| 2 | Vector backlog drain — US-1 | High | UC-01; BR-07 | AC-A.2 | Functional, integration |
| 3 | Provable ANN path, benchmark and graceful degradation — US-2 | High | UC-02; BR-10…BR-17 | AC-A.3…A.6, A.9, A.10 | Functional, performance, regression |
| 4 | Failure classification, backoff, dead-letter and bounded drain — US-3 | High | UC-03; BR-18…BR-25 | AC-B.1…B.3, B.5…B.8 | Functional, integration, negative |
| 5 | Explicit WORKER_FINDING visibility and session isolation — US-4 | High | UC-04; BR-26…BR-29 | AC-B.10, B.11 | Functional, security |
| 6 | Schema-enforced dedupe and real-data resolution — US-5 | High | UC-05; BR-31…BR-35 | AC-B.4, B.13 | Functional, integration |
| 7 | Backlog metrics CLI and deferred HTTP half — US-4 | High / deferred | UC-06; BR-30 | AC-B.12 CLI; HTTP half unsigned | Functional, performance |
| 8 | Security carry-over | High for Wave 1/2 | FSD §7.3, §9.5, §10.2 | C2, B-19, B-20, B-21, B-22, B-16 attached to affected AC | Security regression |

### 3.2 Features Out of Scope

| # | Feature / item | Reason |
|---|----------------|--------|
| 1 | AC-B.9 numeric backlog threshold | `Designed` in TDD 468 §8.5; it is an SM proposal, not a signed wave criterion |
| 2 | HTTP half of AC-B.12 | `DEFERRED` until B-21/C5 guard and B-16 redaction are closed |
| 3 | AC-A.1.8 / AC1.8 web ingest | Conditional AC of SA4E-460; carried to Wave 1 |
| 4 | Migrate/drain/requeue/hash/benchmark/rollback APPLY | Mutating operations; forbidden in this QA round |
| 5 | Re-execution of AC-B.13.2/13.3 | Requires write/R7 or the real failing `23505` INSERT |
| 6 | Worker UAT for `14,886` `context_overflow` rows | Explicitly outside the wave; AC-B.2 remains mechanism-level |
| 7 | Full repo-wide unit suite as a gate | Three known out-of-diff failures/flakes are tracked in B-11 and must not be attributed to this wave |
| 8 | Browser/UI compatibility | Wave 0' has no browser UI |

### 3.3 Coverage Boundary

The authoritative 27-row mapping is in `documents/SA4E-467/RTM.md`. The signed acceptance coverage is `24/24 (100 %)`; the three unsigned rows are explicit. The six security conditions are carried with executable planned cases and do not block the historical technical sign-off, but they remain open work.

---
## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL / target | Database | Purpose |
|-------------|--------------|----------|---------|
| Integration UAT | Local test fixtures / `sa4e_db_uat` | PostgreSQL 16.13 + pgvector 0.8.2 | Real migration, ANN, schema, queue and HTTP validation |
| SQLite parity | In-process | SQLite via the real adapter and Hono route factory | Logical parity and exact-scan fallback |
| Prod observation | `sa4e_db` | Same PostgreSQL instance | Read-only zero-write probe only; no vector/KB write |
| CLI | Local process | Target selected by environment | PLAN, metrics and refusal verification |

Runtime facts measured for this round:

| Item | Value |
|------|-------|
| Host Node / npm | Node `v24.23.0` / npm `11.12.0` |
| Package engine declaration | Node `22.23.4` in `backend/package.json` |
| PostgreSQL | `16.13` |
| pgvector | `0.8.2` |
| Evidence override | `KB_VECTOR_EVIDENCE_DIR=C:\Users\ASUS\AppData\Local\Temp\opencode` and `KB_BACKLOG_EVIDENCE_DIR=C:\Users\ASUS\AppData\Local\Temp\opencode` |

The Node runtime deviation is recorded in §10.3; the production runtime profile remains authoritative from the DPG.

### 4.2 Browser / Device Requirements

None. Wave 0' exposes CLI, HTTP and internal MCP behaviour but no new browser surface. The live MCP/UI evidence freshness issue is tracked as B-5/UG-1 and is not converted into a browser test case.

### 4.3 Test Data Requirements

| File | Domain | Minimum content | Authority |
|------|--------|-----------------|-----------|
| `test-data/vector-migration-cases.csv` | Legacy populations, quarantine, drain and benchmark corpus | Real counts from canonical artefacts and M-2…M-7 | Migrate/verify/benchmark artefacts |
| `test-data/backlog-error-classes.csv` | Error taxonomy and UAT counts | Persisted canonical and current read-only histogram clearly distinguished | Dead-letter code + metrics CLI |
| `test-data/backlog-task-ownership.csv` | Queue/knowledge-type ownership | TAG/CODE/VECTOR plus legacy alias and worker visibility boundaries | Task model and source code |
| `test-data/cli-safety-matrix.csv` | Alias, guard, expected refusal and read-only verification | Shipped aliases only | package.json + CLI contracts |
| `test-data/drift-percentile-fixtures.csv` | V-6′ sample/population fixtures | Measured, wrong-space, collapsed, empty and band-outside cases | verify-v6prime.test.ts + canonical artefacts |

No placeholder, synthetic customer identifier or invented metric is permitted. Every detailed case references a file and row identifier.

### 4.4 External Dependencies

| System | Dependency | Mock/stub policy |
|---------|------------|------------------|
| PostgreSQL/pgvector | Vector, schema, dedupe and ANN tests | Real engine required; no DB mock in IT |
| ONNX runtime | Corpus seed/recall benchmark | Real ONNX; cached deterministic seed is allowed |
| Provider/LLM | Only in worker enrichment paths | Never called by the control-plane drain; tests assert 0 calls |
| Running backend | Fresh HTTP evidence | Must be feature-verified; stale instances are B-5 evidence gaps, not functional results |
| Claude/Anthropic | Outside Wave 0' tests | No dependency |

---
## 5. Test Schedule

| Wave / phase | Start | End | Duration | Milestone / deliverables |
|--------------|-------|-----|----------|--------------------------|
| Wave 0' planning | 2026-12-18 | 2026-12-18 | 1 day | STP, STC, RTM and five CSV fixtures |
| Wave 0' independent gates | 2026-12-18 | 2026-12-18 | 1 day | G-0 and G-1…G-8 re-executed read-only/build-only |
| Wave 0' BA/SM review | After QA artefacts | SM-scheduled | Review gate | BA verdict APPROVED and SM test-planning gate |
| Wave 1 (SA4E-460 + SA4E-463) | SM-scheduled | SM-scheduled | Per wave plan | C2, B-19, B-22, B-16; AC1.8/web ingest; worker UAT |
| Wave 1' | SM-scheduled | SM-scheduled | Per wave plan | Re-embed/drift remediation if chartered |
| Wave 2 | SM-scheduled | SM-scheduled | Per wave plan | B-20 project predicate, B-21 route guard, HTTP AC-B.12 |
| Wave 3 | SM-scheduled | SM-scheduled | Per wave plan | Remaining retrieval/quality hardening |
| Wave 4 | SM-scheduled | SM-scheduled | Per wave plan | Operational hardening and observability |
| Wave 5 | SM-scheduled | SM-scheduled | Per wave plan | Capacity/rollout validation |
| Wave 6 | SM-scheduled | SM-scheduled | Per wave plan | Final production acceptance and closure |

Dates beyond Wave 0' remain SM-controlled; no calendar date is invented in this plan.

### 5.1 Milestones

| Milestone | Acceptance |
|-----------|------------|
| M1 — Test plan baseline | STP/STC/RTM/CSV exist; 60 test cases; 27 AC rows |
| M2 — Technical gates | G-0 + G-1…G-8 pass with recorded exit codes |
| M3 — Business review | BA verdict APPROVED |
| M4 — D44 dossier | STP/STC/RTM linked from the wave record and committed without unrelated files |

---
## 6. Resources & Responsibilities

| Role | Name / team | Responsibility |
|------|-------------|----------------|
| Test Lead | QA Agent | Test strategy, execution, evidence quality, coverage and reporting |
| Test Reviewer | BA Agent | Validate business coverage, rule semantics and scope discipline |
| Coordinator | SM Agent | Gate orchestration, deviation acceptance, Jira/D44 dossier ownership |
| Developer | Backend DEV owner | Production/test fixes; root-cause repair; never changes QA evidence to force green |
| DevOps | DevOps owner | Runtime profile, prod rollout, backup/maintenance window, observability |
| Security | Security Agent | C2/B-19…B-22/B-16 re-test and security verdict |
| Technical Architect | SA/TA owner | Resolve Q-D-3 and specification ambiguity; TDD amendments |
| Business users | BA-led UAT group | Worker UAT and AC-B.9 threshold decision in a later wave |

### 6.1 Tools

| Purpose | Tool |
|---------|------|
| Unit/integration | Vitest 4.1.12, TypeScript, Hono, PostgreSQL, pgvector, SQLite |
| Property testing | fast-check 4.9.0 (available; use only for deterministic invariants) |
| CLI | Node/npm aliases in `backend/package.json` |
| Performance | Shipped benchmark protocol and HNSW/EXPLAIN evidence |
| Traceability | This STC + `RTM.md` + test-data CSV files |
| Defects | Jira; QA findings F-1…F-7 and deviations Q-D-1…Q-D-8 |

---
## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation / owner |
|---|------|--------|------------|--------------------|
| R1 | B-11 — repo-wide suite has three out-of-diff failures/flakes | Noisy global CI signal | Medium | Use wave-owned G-1/G-2 as the gate; track F-5/F-6/F-7 in B-11; never attribute them to this wave |
| R2 | B-12/B-14 — code indexer stalls with no watchdog | Stale code corpus | Medium | Pre-existing backlog item; do not use it to explain 467/468 results |
| R3 | B-5 / UG-1 — running HTTP/MCP instance may be stale | False evidence or false failure | High | Verify route/field freshness first; stale 404 is recorded as freshness evidence, not a functional verdict; recapture in Wave 1 |
| R4 | O-1 — migration 009 already landed on prod through the boot path | Schema change bypassed deploy gate | High | No schema rollback; C2 removes boot migrations; DPG reconciles the observed state |
| R5 | C2 / SEC-467-01 — boot path can write migrations | Uncontrolled prod schema change | High | Wave 1 patch + boot twice against fresh schema (TC-603) |
| R6 | B-19 — PII/credentials are not masked before embedding | Sensitive data may reach vector text | Medium | Wave 1 detector integration test (TC-604) |
| R7 | B-20 — vector read path lacks a project predicate | Dormant BOLA | Medium | Wave 2 project-A/project-B isolation test (TC-605) |
| R8 | B-21 — `/api/v1/enrich` is auth-exempt | Unauthorised metrics exposure | Medium | Wave 2 guard + 401/403 tests (TC-606) |
| R9 | B-22 — audit rows have no actor | Audit trail is not trustworthy | Medium | Wave 1 actor assertion on every write (TC-607) |
| R10 | B-15 — shared `KB_VECTOR_LIMIT` defaults to unbounded for migrate | Accidental oversized write | Medium | Always declare an explicit reviewed budget; open boundary case TC-403 (write-gated) |
| R11 | Provider 429 / 5xx / network / timeout | Retry storm or silent loss | Medium | Persisted backoff gate; 30 s rate-limit floor; runner performs no LLM call |
| R12 | `14,886` `context_overflow` rows remain queued | Backlog remains large | High | Keep knob OFF by default; worker UAT carried to Wave 1; AC-B.2 remains mechanism-level |
| R13 | Evidence freshness | A green artefact may describe an old commit | Medium | Cite commit + `measuredAt`; re-issue when producer/reader changes |
| R14 | UAT and prod share one PostgreSQL instance | A UAT mistake can affect prod | Low | Triple write guard; this round executed zero UAT/prod writes |

---
## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example | SLA |
|----------|-----------|---------|-----|
| Critical | Data loss, unauthorised prod write, deployment blocker | Migration deletes corpus or writes prod without gate | 1 business day / immediate stop |
| Major | Gate red, traceability broken, or core security condition exploitable | No-silent-skip suite fails; missing project scope | 2 business days |
| Minor | Documentation, environment or non-core behaviour gap | Q-D-3 alias mismatch; stale instance | 5 business days |
| Trivial | Cosmetic/no behavioural impact | Typo in an error message | 10 business days |

### 8.2 Priority Levels

| Priority | Definition | Target |
|----------|-----------|--------|
| P1 | Blocks wave sign-off or release | Immediate fix/retest |
| P2 | Blocks a downstream wave | Fix in the next chartered batch |
| P3 | Scheduled after release | Backlog after `1.56.0` |
| P4 | Improvement/backlog | No wave commitment |

### 8.3 Defect Lifecycle

`New → Open → In Progress → Fixed → Ready for Retest → Verified → Closed`; a failed retest reopens the defect. QA owns reporting and verification, not production-code repair.

### 8.4 Existing Findings and Precedent

| ID | Severity | Priority | State | Relevant test / action |
|----|----------|----------|-------|----------------------|
| F-1 | Major | P1 | Closed | C-1 producer repair; G-1 remains 254/254 |
| F-2 | Major | P1 | Closed | C-2 evidence re-issue at `ac3b0db8` |
| F-3 | Major | P1 | Closed | TDD 468 v1.4 marks AC-B.10/B.11 shipped |
| F-4 | Minor | P3 | Open | B-5/Q-D-7 stale MCP instance; freshness check |
| F-5 | Minor | P3 | Open | B-11 repo-map wall-clock test outside diff |
| F-6 | Minor | P3 | Open | B-11 draw.io export load-sensitive flake outside diff |
| F-7 | Minor | P3 | Open | B-11 repo-wide suite has three out-of-diff failures |

---
## 9. Test Metrics & Reporting

### 9.1 Metrics

| Metric | Definition | Target / current |
|--------|------------|-----------------|
| Requirement coverage | Signed AC rows with at least one TC and one evidence file | 24/24 = 100 % |
| RTM completeness | 27 AC/scope rows, including unsigned rows | 27/27 = 100 % documented |
| Test-case coverage | 60 TCs across happy/alternative/exception/non-functional | 60/60 documented |
| Execution status | PASS / NOT EXECUTED / DEFERRED / BLOCKED / CARRIED | 48 PASS; 3 NOT EXECUTED (write-gated); 2 DEFERRED; 1 BLOCKED (B-5); 6 CARRIED TO WAVE 1-2 |
| Gate pass rate | G-0…G-8 | 9/9 PASS |
| No-silent-skip | Failed/skipped/executed/passed | 0 / 0 / 254 / 254 |
| Defect density | attributable defects per executed TC | 0 attributable to Wave 0' at close |
| Test-data coverage | TCs with a concrete CSV file + row reference | 60/60 = 100 % |
| Evidence freshness | Canonical evidence `measuredAt` after C-1 | Yes for the C-2 chain |

### 9.2 Reporting Cadence

| Report | Trigger | Content |
|--------|---------|---------|
| Gate run record | Each gate | Command, exit code, test/file count, evidence path, write/no-write statement |
| STC execution update | After each execution batch | Actual result, evidence path, status, defect ID, executor/date |
| RTM update | After evidence change | AC mapping, measured value and sign state |
| Wave test report | At wave exit | Coverage, deviations, defects, carry-over and release recommendation |

### 9.3 Status Definitions

| Status | Meaning |
|--------|---------|
| PASS | Executed against the stated evidence and expected result matched |
| NOT EXECUTED (write-gated) | Test is defined but execution would mutate DB; canonical prior evidence may still be cited |
| BLOCKED (stale instance — B-5) | Test requires a fresh running instance; current instance lacks the feature |
| DEFERRED | Contract deliberately deferred and not in the signed wave scope |
| CARRIED TO WAVE 1/2 | Future-wave requirement with owner and target wave |

---
## 10. Appendix

### 10.1 Glossary

| Term | Meaning |
|------|---------|
| ANN / HNSW | Approximate nearest-neighbour search using pgvector's HNSW index |
| Drift | Cosine disagreement between legacy vector and current embedding text; threshold 0,95 |
| One space | Corpus with one model/dimension space, no stale rows and no hash rows in the ONNX column |
| Dead-letter | Terminal FAILED state retaining the row and setting `dead_lettered_at` |
| Backoff gate | Persisted `next_attempt_at` that excludes a row from the claim window until eligible |
| Overflow knob | `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW`, default OFF |
| PLAN / APPLY | Read-only review mode / explicit mutation mode |
| C-1/C-2/C-3 | Producer repair / canonical evidence re-issue / TDD 468 status correction |
| O-1 | Disclosed prod schema write caused by migration 009 in the application boot path |

### 10.2 Assumptions

1. The approved TEST-REPORT at `747c3222` is the historical sign-off authority for the 24 signed AC.
2. Canonical artefacts at `ac3b0db8` remain valid unless a later producer/reader commit invalidates their `measuredAt`.
3. The DPG/RLN runtime profile remains authoritative for production Node 22.23.4 even though this QA host ran Node 24.23.0.
4. The current UAT metrics snapshot is observational; it does not supersede the signed canonical sign-off values.
5. A source-level inspection can establish the existence of an open condition but cannot change its security sign state.

### 10.3 Deviations and Open Items

| ID | Deviation / open item | Impact | Treatment / owner |
|----|----------------------|--------|-------------------|
| D1 | AC-B.2 is signed at mechanism level only: `14,886` `context_overflow` rows were not re-queued/enriched; 0 LLM calls were made. | The business outcome is not proven. | Worker UAT in Wave 1; TC-014/TC-105/TC-106 expose the boundary |
| D2 | AC-B.13.2/13.3 were not re-executed because the global residual and real `23505` proof require writes. | Two sub-items rely on the quoted TDD transcript. | TC-109/TC-307 preserve the distinction; do not re-run without approval |
| D3 | O-1: prod migration 009 is already present through the boot path. | Prod schema write bypassed the deploy gate. | C2 and DPG reconciliation; no schema rollback |
| D4 | B-5: the running HTTP/MCP instance is stale; its 404s are freshness evidence, not feature results. | No fresh live HTTP transcript in this round. | TC-602 is BLOCKED; recapture in Wave 1 |
| D5 | UG-1: UG §5 evidence predates C-1. | UG screenshot/API evidence is stale. | DEV/BA re-capture; outside QA document scope |
| D6 | B-12/B-14: code indexer stall is pre-existing. | No wave attribution. | Backlog item; monitor separately |
| D7 | B-15: migrate's shared limit fallback is unbounded. | Accidental large migration risk. | Explicit reviewed budget; open boundary case TC-403 (write-gated) |
| D8 | Q-D-3: TDD 467 names `npm run kb:vector:check-suite`, which does not exist. | Runbook command is misleading. | Real command: `node scripts/kb-vector-store/check-suite-467.mjs`; SA owns the amendment |
| D9 | Host runtime is Node 24.23.0 while `package.json` declares 22.23.4. | Gate portability risk. | Record only; rerun in the production runtime profile before release if required |
| D10 | Live G-0 counted `pending_tasks=109,088` versus the canonical `109,052`; `knowledge_vectors` remains 0/6/0-HNSW. | Live queue drift is not a 467 write. | Cite both with timestamps; do not rewrite canonical evidence |
| D11 | Current read-only metrics show `symbol_not_found=292` on-read and one empty-hash duplicate group, while the canonical persisted split is `20` symbol rows and zero duplicate groups on the hashed population. | The two scopes/measurement bases differ. | CSV labels the basis; canonical sign-off remains unchanged |
| D12 | Six security conditions remain open: C2, B-19, B-20, B-21, B-22, B-16. | Security verdict remains CONDITIONAL PASS. | TC-207 and TC-603…TC-607 are CARRIED TO WAVE 1-2 and are not signed |
| D13 | B-11 repo-suite failures/flakes (F-5…F-7) are outside the 467/468 diff. | Global CI noise; no wave attribution. | G-1/G-2 are the wave gates; no failing test exists in the wave diff |
| D14 | 14 FSD §9.1 guard/error codes have no dedicated test case in this STC (backlog side: MODE_CONFLICT, PROD_NOT_ALLOWED, WRITE_NOT_ALLOWED, BACKUP_NOT_VERIFIED, FIX_NOT_DEPLOYED, MIGRATION_MISSING, PROJECT_REQUIRED, DUPLICATE_RESOLUTION_PENDING, PROBE_WRITE_LEAK, generic REFUSED; vector side: BENCH_STALE_CORPUS, V7_PROOF_INVALID, CONTENT_HASH_COLUMN_MISSING, EXTENSION_MISSING). | The refusal-code matrix is not 100 % case-covered in Wave 0'. | Implemented and exercised by automated guard tests (STC §11.4); dedicated cases carried to Wave 1/2 and unsigned — no signed AC depends on them |
| D15 | TDD 467 §8.3 words `KB_VECTOR_LIMIT` as a "positive integer"; the shipped drain resolver accepts an integer `>= 0` and refuses `0` only for `scope=stale` (asserted in G-1). | Spec-vs-implementation wording drift on the drain budget. | TC-205/TC-402 follow the shipped implementation + unit test and state the `scope=all`+0 acceptance; TDD amendment tracked with Q-D-3 |

### 10.4 Companion Artefacts

| Artefact | Purpose |
|----------|---------|
| `documents/SA4E-467/STC.md` | 60 detailed test cases and honest status |
| `documents/SA4E-467/RTM.md` | Independent 27-row AC traceability matrix |
| `documents/SA4E-467/test-data/vector-migration-cases.csv` | Migration/quarantine/drain/benchmark populations |
| `documents/SA4E-467/test-data/backlog-error-classes.csv` | Classifier taxonomy and UAT counts |
| `documents/SA4E-467/test-data/backlog-task-ownership.csv` | Queue/knowledge-type ownership boundary |
| `documents/SA4E-467/test-data/cli-safety-matrix.csv` | CLI guards and refusal expectations |
| `documents/SA4E-467/test-data/drift-percentile-fixtures.csv` | V-6′ measured and negative fixtures |

---

**Prepared by:** QA Agent · 2026-12-18 · QA gate re-run baseline HEAD `35c7f7b4` (artefacts committed on top of `b6e9d389`) · package version `1.56.0` unchanged · BA verdict APPROVED.


## Addendum 2026-12-24 — phạm vi và môi trường test đã chạy (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Môi trường: SQLite (in-memory) + PostgreSQL `sa4e_db_uat` trong schema tách biệt (`sa4e_pg_rt_*` / `sa4e_459_gate_*`), xóa CASCADE sau mỗi lần chạy; production `sa4e_db` không bị chạm.
- Lần chạy cuối (2026-12-24 23:27, HEAD `d4ea1cef`): 38 file, 319 test đạt, 0 lỗi, 0 skip.
- Bộ test chính: M/vector/__tests__/* (40 file PG, thực thi); tests/integration/sa4e-467-kb-vector.it.test.ts.

