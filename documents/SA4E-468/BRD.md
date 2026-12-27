# Business Requirements Document (BRD)
## SDLC-Agents-4-Enterprise — SA4E-468: [P0] KB Enrichment Backlog Drain + Corpus Visibility Audit (WORKER_FINDING 83%)

> **Retro-fit note (2026-12-22).** This ticket-level BRD is produced by SM dispatch **after** the Wave 0' delivery closed (Jira `SA4E-468` = **Done**, 2026-12-18). It records, as a v1.0 baseline, the business requirements **exactly as specified in Jira and accepted at close**, so that the per-story dossier (`documents/SA4E-468/`) satisfies the D44 gate. The canonical **wave-level** documents remain authoritative: Wave BRD `documents/SA4E-467/BRD.md` (D44 — one document set per wave, covering SA4E-467 + SA4E-468), Epic BRD `documents/SA4E-459/BRD.md`, and TDD `documents/SA4E-468/TDD.md` v1.4. Where this document and the wave dossier disagree, the wave dossier wins; every known discrepancy is logged in §7.1.

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-468 — "[P0] KB Enrichment Backlog Drain + Corpus Visibility Audit (WORKER_FINDING 83%)" |
| Epic | SA4E-459 — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Wave | 0' (Vector Store v2 + Enrichment Backlog) |
| Issue type / Priority | Story / **Highest (P0)** |
| Labels | `backend`, `backlog`, `corpus`, `enrichment`, `kb`, `p0`, `rag` |
| Component | backend |
| Reporter / Creator | Duc Nguyen Minh |
| Jira status | **Done** (transition 41, 2026-12-18) |
| Author | BA Agent |
| Version | 1.0 (retro-fit baseline) |
| Date | 2026-12-22 |
| Status | Retro-fit baseline — records the requirements as accepted at wave close |
| Document-set unit | **D44** (User decision, 2026-12-18): 1 wave = 1 dossier (BRD + FSD + TDD + STP + STC + TEST-REPORT + UG + DPG + RLN + SECURITY + STATUS.json + RUN-LOG.md, with the AC → doc → test → evidence traceability matrix). This ticket-level BRD is a per-story view dispatched by SM on 2026-12-22; the wave dossier remains the D44 gate artifact. |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Business Analyst | Ticket-level BRD (retro-fit), AC verbatim capture, reconciliation register |
| Peer Reviewer | SM Agent – Scrum Master | Gate decisions, threshold approval, CLI standard, close-out reconciliation |
| Independent verifier | QA Agent | TEST-REPORT (commit `747c3222`, verdict APPROVED), AC sign-off |
| Security reviewer | Security Agent | SECURITY-REVIEW / SECURITY-ASSESSMENT (commit `c15ef45f`, CONDITIONAL PASS, conditions C1–C6) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent | Retro-fit ticket-level BRD. Sources: Jira SA4E-468 (description + comments 12418 / 12422 / 12424 / 12430), TDD v1.4 §19 (commit `5e5024a4`), Wave BRD `04e20d51`, Epic BRD `01ba0538`, QA TEST-REPORT `747c3222`, Security `c15ef45f`, SM close-out comment 12430, `documents/KB-RAG-PIPELINE/RUN-LOG.md` + `STATUS.json`. No requirement invented; every figure carries its measurement source. |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| QA Agent (wave TEST-REPORT, 2026-12-18) | ☑ **APPROVED** at wave level — 12/13 AC-B signed (mechanism level for AC-B.2); open: AC-B.9 threshold + HTTP half of AC-B.12 |
| Security Agent (2026-12-18) | ☑ **CONDITIONAL PASS** — 0 BLOCKER / 1 MAJOR (SEC-467-01/O-1) / 6 MINOR / 5 LOW; conditions C1–C6 |
| SM / Release Owner | ☐ Ticket-level dossier sign-off (this document) — pending |
| User | ☐ Prod deploy approval — **not granted**; prod stays ZERO-WRITE về dữ liệu vector/KB until Wave 6 Go-Live |

---

## 1. Executive Summary

### 1.1 Problem statement (measured)

The knowledge base (KB) of SDLC-Agents-4-Enterprise had **four measured problems** at ticket creation (Jira, 2026-12-15) that were re-measured by the SA on prod `sa4e_db` (read-only, 2026-12-16) before any design was written:

| # | Problem | Measured evidence (TDD v1.4 §2, prod snapshot 2026-12-16) |
|---|---------|-----------------------------------------------------------|
| P1 | **15,372 FAILED enrichment tasks** sitting unread — 100 % `CODE_ENRICHMENT`, covering only **369 distinct symbols** (~41.7 failed rows per symbol). **96.9 % (14,886)** share one root cause: an OpenAI `400 context_overflow`. 98.1 % (15,080) already had `retry_count >= max_retries`. | TDD §2.4 / §2.5 |
| P2 | **9,377 PENDING tasks** the worker could not clear, because the dominant failure mode kept re-creating work (`scanForUnenrichedSymbols` re-creates tasks whenever the queue is idle). Of these, **9,133** are in SA4E-468 scope (`TAG_ENRICHMENT` 5,222 + `CODE_ENRICHMENT` 3,911); **244 `VECTOR_EMBEDDING` are owned by SA4E-467**. | TDD §2.4, E-3 |
| P3 | **No backoff and no dead-letter usage**: a transient provider failure was retried immediately on every 2 s poll cycle; the `dead_lettered_at` column existed (migration 003) but had **never been used** (0 rows); `error_message` was NULL on all 15,372 rows — the raw `error` text was the only diagnostic. | TDD §2.4, E-5 |
| P4 | **82.5 % of the corpus is invisible**: 28,590 of 34,631 `knowledge_entries` are `WORKER_FINDING`, excluded from every default search by design, with **no supported way** to retrieve them deliberately. Only 15.7 % (5,439 rows) were searchable; 2,591 (7.5 %) had a vector. | TDD §2.1 / §2.3 |

**Baseline drift — the backlog is a moving target.** The Jira figures (2026-12-15) and the TDD re-measure (2026-12-16) differ because the corpus and the queue are live:

| Metric | Jira (2026-12-15) | TDD re-measure (2026-12-16) | Note |
|--------|-------------------|------------------------------|------|
| `pending_tasks` PENDING | 9,405 | **9,377** (live counter: 9,378 → 9,376 → 9,377 over ~40 min) | Backlog self-generates with the ingest rate |
| — `TAG_ENRICHMENT` | 5,158 | 5,222 (5,220 distinct `entry_id` ⇒ 2 duplicate rows) | |
| — `CODE_ENRICHMENT` | 4,003 | 3,911 | |
| — `VECTOR_EMBEDDING` | 244 | 244 | **Owned by SA4E-467** — never drained by 468 |
| FAILED `CODE_ENRICHMENT` | 15,372 | 15,372 (unchanged) | |
| `knowledge_entries` | 34,564 | 34,631 (snapshot B) | +67 in one day |
| — `WORKER_FINDING` | 28,562 (82.7 %) | 28,590 (**82.5 %**) | |

> **Consequence for acceptance (recorded by SM, comment 12418):** "AC-B.3 (*pending về 0*) không thể là tiêu chí tuyệt đối" — the threshold must be a **steady-state target approved by SM**, evaluated on **one point-in-time snapshot** with its timestamp recorded.

### 1.2 What this ticket delivers

Eight business capabilities, traced to the Jira scope and the TDD scope items S-1…S-10:

1. **Error classification** — a complete, ordered classification of the 15,372 FAILED rows by their raw `error` text, each class carrying a verdict (`retryable` / `terminal` / `recoverable_after_fix`) and an action, delivered **as a report before any bulk operation** (Jira scope 1 / AC-B.1; TDD §4).
2. **Root-cause fix for the context overflow** — the fix belongs to the token **estimator + routing** in `backend/src/engine/enrichment/` (conservative ratio 3.0 chars/token + 15 % safety margin + measured prompt overhead + corrected map-reduce routing + exactly one runtime re-budget), **not** to truncation and **not** to `code-summary.ts` (which is the legacy path and already caps at 4,000 chars — TDD E-1/E-2).
3. **No row deletion** — failures become **dead-letters** (the existing `dead_lettered_at` column), never tombstones; the `error` text and the per-symbol failure multiplicity are preserved as diagnostic evidence (Jira AC-B.2; TDD §6, principle P-1).
4. **Real dedupe** — on `(entry_id, task_type, content_hash)`, enforced by a partial unique index **and applied to real data** by the R7 batch (hash the live rows, resolve duplicate-live groups) so the index is not inert (TDD §7.1, §7.4).
5. **Real backoff + dead-letter + metrics** — exponential delay with jitter (5 s → 15 min, double-clamped) gated by `next_attempt_at`; every future failure carries a class, a reason and a retry count; per-class metric counts (Jira scope 4 / AC-B.5; TDD §7.2, §7.3).
6. **Bounded drain** — the 9,133 in-scope tasks drained in bounded batches by a runner that **manages the queue** (re-queues + dead-letters; task execution stays with the existing `TaskWorker`); the 244 `VECTOR_EMBEDDING` tasks stay with SA4E-467 (Jira scope 2; TDD §8, AC-B.7/B.8).
7. **Corpus visibility** — an explicit, default-off, **fail-closed** `include_worker_findings` opt-in flag on `mem_search` with a mandatory session-shaped source prefix, so 82.5 % of the corpus becomes deliberately reachable **without relaxing session isolation** and **without changing the old behavior for existing clients** (Jira scope 5 / AC-B.10, AC-B.11; R9 decision constraints).
8. **Metrics CLI** — `npm run kb:backlog:metrics` reporting pending/failed by task type, corpus composition, searchable ratio and vector counts on the real DB; the HTTP endpoint half is **deferred by design** (Jira scope 6 / AC-B.7; TDD §11).

### 1.3 Outcome at close (2026-12-18)

| Aspect | Result | Source |
|--------|--------|--------|
| Jira status | **Done** (transition 41) | SM comment 12430 |
| QA verdict | **APPROVED** — wave TEST-REPORT; **12/13 AC-B signed**; AC-B.2 signed **at mechanism level only** | `747c3222` |
| Security verdict | **CONDITIONAL PASS** — 0 BLOCKER / 1 MAJOR (SEC-467-01 / O-1) / 6 MINOR / 5 LOW; conditions C1–C6 | `c15ef45f` |
| Open AC items | AC-B.9 (threshold — Designed, awaiting SM approval); HTTP half of AC-B.12 (DEFERRED — route has no caller) | SM comment 12430 §9 |
| Prod re-queue | **NOT performed** — the 14,886 `context_overflow` rows are **not** re-queued / re-enriched (knob OFF ⇒ 0 LLM calls; user decided the worker UAT is not run) | TDD v1.4 sign-off conditions |
| Prod writes | **ZERO-WRITE về dữ liệu vector/KB**. Transparency item **O-1**: migration 009 (3 additive columns + 3 indexes on `pending_tasks`) was applied to prod by the **startup-ensure** boot path, not by an approved deploy command ⇒ corrective action **C2** is a Wave 1 entry condition | SM comment 12430 §5; RUN-LOG entry 11 |
| Dedupe effectiveness | R7 batch applied on UAT `sa4e_db_uat`: **8,666** live rows hashed, **scope residual 0**, **0 duplicate-live groups**, deliberate duplicate INSERT fails with the real **23505**; global residual **712** explained by per-project / per-task-type breakdowns; row count invariant 110,590 → 110,590 | TDD §7.4.5, v1.3 |
| Visibility flag | Shipped in DEV `09b1c7a7` (7 files, +323/−12); protecting tests **17/17 PASS** (re-run by SA 2026-12-18): E-6…E-9 + leak test IM-3 | TDD v1.4 §19 |

---

## 2. Business Objectives

### 2.1 Objectives (quantified)

The wave-level objectives W-O7 / W-O8 / W-O9 (Epic BRD §8.2 — definitions frozen so every wave measures the same way) decompose into the following SA4E-468 objectives:

| # | Objective | Quantified target | Measured result at close |
|---|-----------|-------------------|--------------------------|
| O-468-1 | Every failure **classified before any action** | 100 % of the 15,372 FAILED rows carry an actionable verdict (class + retryable/terminal + action); a classification report exists **before** processing | ✅ Shipped — 6 error groups covering 15,372 rows (14,886 + 292 + 91 + 53 + 49 + 1); pure ordered classifier; `error_class` column materialised on write; on-read histogram in metrics (TDD §4) |
| O-468-2 | **Root-cause fix** of the context overflow — no blind retry, no truncation-as-fix | The observed 31,969-token prompt against a 32,768 window must be **routed to map-reduce**, not sent whole; the estimator must never under-estimate | ✅ Shipped (DEV `3176df3e`, `299110e1`) — estimator + guard + routing. ⚠️ **Outcome evidence limited to the re-queue mechanism**: the worker UAT has NOT been run ⇒ QA signs the mechanism only, never "the 14,886 entries were re-enriched" (TDD §5.5, v1.2 note) |
| O-468-3 | **Zero data destruction** | 0 `DELETE` statements against `pending_tasks` introduced by 468; every failed row retained with its diagnostic | ✅ Shipped — the re-queue path issues no DELETE; terminal rows are dead-lettered, never deleted; the 2 duplicate PENDING rows are neutralised by the index, not deleted (TDD §6) |
| O-468-4 | The dedupe is **real, not just indexed** | `duplicateLiveTasks = 0` on the hashed live population; the partial unique index **actually blocks** a duplicate (real `23505`, not `pg_indexes`) | ✅ Shipped + applied on UAT + independently verified **13/13 PASS** (2026-12-17): 8,666 rows hashed, scope residual 0, `23505` proven via rolled-back probe on `idx_pending_tasks_dedupe`; global residual 712 **explained** (D28-b) (TDD §7.4) |
| O-468-5 | A **real backoff** + dead-letter semantics + per-class metrics | Transient failures rescheduled with exponential delay + jitter (5 s → 15 min), gated by `next_attempt_at`; dead-letter carries reason + retry count; metrics count per error class | ✅ Shipped — curve + double clamp + claim gate; `markDeadLettered` keeps status FAILED and the row; ⚠️ some §15.2 metric **names** are Designed (TDD §7.2, §7.3, §19) |
| O-468-6 | The corpus is visible **without breaking isolation** | Explicit opt-in flag, default = old behaviour, fail-closed validation, session isolation **unchanged**; backward compatible for clients that don't pass the flag | ✅ Shipped (`09b1c7a7`), **17/17 protecting tests PASS** (E-6…E-9, IM-3); prefixless request rejected **before any SQL**; session-A query never returns a session-B row (TDD §9, v1.4) |
| O-468-7 | The backlog state is **measurable on the real DB** | A CLI (or endpoint) returns pending/failed by task_type and entries by type | ✅ CLI shipped (`npm run kb:backlog:metrics`, read-only fixed mode); ⚠️ the HTTP endpoint `GET /api/v1/enrichment/backlog-metrics` is **DEFERRED by design** — the CLI is the only shipped surface of this wave (TDD §11, §19 AC-B.12) |
| O-468-8 | Evidence is **real and retained** | Drain logs + before/after metric snapshots stored under the evidence directory; every claim backed by a file, never by assertion | ✅ Wave evidence committed (canonical artefacts `ac3b0db8`; UAT provisioning `56ee1645`; safety audit logs under `documents/KB-RAG-PIPELINE/evidence/uat-db/`). ⚠️ The Jira-specified path `evidence/phase-0-backlog/` was never created — the actual evidence lives at `documents/KB-RAG-PIPELINE/evidence/` (see §7.1 deviation D-2) |

### 2.2 User stories

Canonical stories (Wave BRD §2.2, US-3 / US-4 / US-5) plus two supplementary stories derived from Jira scope items 4 and 6–7:

| # | User story | Priority | Source |
|---|------------|----------|--------|
| US-468-1 | As a platform operator, I want every failed enrichment task **classified and observable** so that no work is silently lost | MUST HAVE | Wave BRD US-3; Jira scope 1 / AC-B.1, AC-B.5 |
| US-468-2 | As a KB consumer, I want an **explicit opt-in** to reach the `WORKER_FINDING` corpus so that 82.5 % of the knowledge becomes reachable | SHOULD HAVE | Wave BRD US-4; Jira scope 5 / AC-B.10, AC-B.11 |
| US-468-3 | As a platform operator, I want the duplicate protection **applied to real data** and enforced by the schema so that the same task is not executed twice | MUST HAVE | Wave BRD US-5; Jira scope 3 / AC-B.4 |
| US-468-4 | As a platform operator, I want a metrics surface that reports **pending / failed by task type and corpus composition on the real DB** so that the backlog state is measurable without ad-hoc SQL | MUST HAVE | Jira scope 6 / AC-B.7 |
| US-468-5 | As an operator, I want a **safe, bounded, replayable drain procedure** (PLAN → SM gate → APPLY, backoff, dead-letter) so that draining the backlog can never damage production data | MUST HAVE | Jira scope 2 + 7 / AC-B.3, AC-B.9 |

### 2.3 Success metrics (measured at close)

| Metric | Baseline (2026-12-16) | Measured at close | Source |
|--------|-----------------------|-------------------|--------|
| FAILED rows classified | 0 / 15,372 | **15,372 / 15,372** — 70 persisted `error_class` + 15,302 classified on read | Wave BRD W-O7; TEST-REPORT |
| Rows deleted by 468 | — | **0** (no `DELETE FROM` in any 468 script) | Wave BRD W-O7 |
| Dead-lettered rows retained | 0 (column unused) | **70** rows retained with class + reason | Wave BRD W-O7 |
| Duplicate-live tasks (scope) | 51 (UAT, 2026-12-17) | **0** duplicate-live groups; 8,666 rows hashed; scope residual **0** | TDD §7.4.5 |
| Duplicate-live tasks (global) | — | **712** rows without hash — **explained** by breakdowns (per project: `168fda0c9e4c` 404 · `22b039993db3` 244 · `default` 1 · `(null)` 63; per task type: `CODE_ENRICHMENT` 373 · `TAG_ENRICHMENT` 95 · `VECTOR_EMBEDDING` 244) | TDD v1.3 D28 / D28-b |
| `pending_tasks` row count invariance | 110,590 | **110,590 → 110,590** after R7 (duplicates moved, never deleted; 49 rows carried the correct dead-letter shape) | TDD §7.4.5 AC-B.13.5 |
| Protecting tests (visibility flag) | — | **17/17 PASS** (12 unit + 5 integration), re-run by SA 2026-12-18 | TDD v1.4 §19 |
| Wave test gate | — | **254 executed / 254 passed / 0 failed / 0 skipped** (28 suites, measuredAt 2026-12-17T18:52:09Z) + G-2 36 files / 314 tests | Wave BRD W-O6 |
| Prod vector/KB data writes | — | **0** (`knowledge_vectors` 0 rows / 6 legacy cols / 0 HNSW on prod) — but see **O-1** (schema-only, migration 009, additive + idempotent) | SM comment 12430 §5 |

---

## 3. Scope & Constraints

### 3.1 In scope

Jira scope items 1–7 mapped to TDD scope items S-1…S-10:

| Jira scope item | TDD item | Description | AC |
|-----------------|----------|-------------|-----|
| 1. Phân loại nguyên nhân 15,372 failed CODE_ENRICHMENT theo error signature, báo cáo trước khi xử lý; sửa root cause, không retry mù | S-1, S-2 | Error classification (ordered rules, verdicts, actions) + root-cause fix in `backend/src/engine/enrichment/` (estimator + routing + one runtime re-budget); `code-summary.ts` explicitly **not** modified | AC-B.1, AC-B.2 |
| 2. Drain 9,405 pending task theo lô, kiểm soát concurrency; ưu tiên VECTOR_EMBEDDING vì đang chặn Hybrid RAG | S-6 | **Corrected by measurement (E-3):** 468 drains only TAG_ENRICHMENT (5,222) + CODE_ENRICHMENT (3,911) = **9,133**; the 244 `VECTOR_EMBEDDING` stay with SA4E-467 (C-7). Bounded batches; the shipped runner manages the QUEUE (re-queue + dead-letter), execution stays with `TaskWorker` (F-M2) | AC-B.3, AC-B.7 |
| 3. Dedupe task trùng theo (entry_id, task_type, content_hash) | S-3 | `content_hash` column + partial unique index + create-path dedupe + R7 batch (resolve duplicate-live → backfill hash → index becomes effective) | AC-B.4 (+ AC-B.13 extension) |
| 4. Backoff + dead-letter + metric cho task fail; mọi task fail sau này phải có lý do và số lần retry | S-4, S-5 | `next_attempt_at` exponential curve with jitter + claim gate; dead-letter via the existing `dead_lettered_at` column (no new TaskStatus); `error_class` + reason + retry count; per-class metrics | AC-B.5 |
| 5. Audit corpus visibility: xác minh WORKER_FINDING ẩn mặc định là chủ ý (session-scoped), bảo đảm đường truy cập có chủ đích (type filter + source prefix), tài liệu hóa trong mô tả tool, không rò rỉ session khác | S-8 | `include_worker_findings` flag: default `false` = old behaviour; mandatory session-shaped prefix; fail-closed validation; flag advertised in the `mem_search` tool schema | AC-B.6, AC-B.10, AC-B.11 |
| 6. Metric CLI hoặc endpoint: pending / failed theo task_type, tổng entry theo type, tỷ lệ corpus searchable, số entry có vector | S-9 | `npm run kb:backlog:metrics` (shipped CLI, read-only fixed mode) + drain/requeue PLAN/APPLY aliases; the HTTP endpoint half is DEFERRED | AC-B.7 |
| 7. Chạy drain thử trên test stack sa4e-test; nếu đụng DB prod thì npm run db:backup trước | S-10 + §16 | **Superseded by USER decision (2026-12-16 ~11:10, E-8):** the docker test stack is NOT used (compose interpolation broken; `postgres:15-alpine` without pgvector). UAT = dedicated database `sa4e_db_uat` inside the **prod Postgres instance** (PG 16.13 + pgvector 0.8.2 ⇒ true parity), seeded with a full `pg_restore` of the prod dump. Hard target guard; prod needs `KB_BACKLOG_ALLOW_PROD=1` + `KB_BACKLOG_BACKUP_VERIFIED=1` + `KB_BACKLOG_ALLOW_WRITE=1`. Deployment order: UAT → QA sign-off → prod | AC-B.9 |

Plus **S-10**: the file-ownership matrix that lets SA4E-467 and SA4E-468 land in parallel (parallel ticket, no file conflicts).

### 3.2 Out of scope

| Excluded item | Owner / reason |
|---------------|----------------|
| Enabling `WORKER_FINDING` **by default** globally | Only audit + documentation + explicit flag is in this ticket; default-on requires impact measurement + separate SM approval (Jira Out of scope; R9 constraint 3) |
| The 244 `VECTOR_EMBEDDING` tasks | **SA4E-467** (C-7; IMPLEMENTATION_PLAN.md:905) |
| Search ranking / RRF | SA4E-461 (Wave 2) |
| Reranker, CRAG, chunking | SA4E-469 / SA4E-470 / SA4E-460 (separate tickets — Jira Out of scope) |
| Any change to `extension/src/pi-workflow/**` (the worker-findings **writer**) | 468 only changes the **read** side (C-6) |
| Removal of the legacy `knowledge_entries.vector` column | SA4E-467 / a follow-up |
| The `code-summary.ts` 4,000-char cap | Not the overflow source (E-1); the file is not modified by 468 |
| The HTTP half of AC-B.12 (`GET /api/v1/enrichment/backlog-metrics`) | **DEFERRED by design** — route has no caller; security condition C5 (`/api/v1/enrich` auth-exempt narrowing) moves to the wave that implements it (B-21) |
| The "claim + process" drain runner (the runner claims tasks and dispatches to an LLM) | **NOT IMPLEMENTED and not planned** — the shipped runner re-queues + dead-letters only; deviation recorded in TDD §19 (backlog item F-M2, closed in v1.4) |
| Release engineering | No version bump (stays `1.56.0`), no tag, no merge, no push, no VSIX publish (Jira DoD / C-4) |

### 3.3 Constraints

| # | Constraint | Source |
|---|-----------|--------|
| C-1 | **No writes to prod `sa4e_db` by the SA agent.** Backup taken by SM before measurement: `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` | SM instruction |
| C-2 | Git / worktree / docker guardrails (no `stash`, `reset`, `checkout --`, `restore`, `clean`, `rebase`, `merge`, `git add -A`, `commit -a`; no destructive docker volume commands) | `.opencode/rules/sdlc/guardrails.md` |
| C-3 | The drain must be proven on the **UAT database `sa4e_db_uat`** first; prod only after QA sign-off. The docker test stack is **not** used | Jira Scope; USER decision 2026-12-16; TDD §16.2a |
| C-4 | No version bump, no push/tag/merge/publish | Jira DoD |
| C-5 | Repo standards: files ≤ 200 lines, functions ≤ 20 lines, separate models | `AGENTS.md` |
| C-6 | Do not touch `extension/src/pi-workflow/**` or `McpClientManager.connect-timeout.test.ts` | SM instruction |
| C-7 | **SA4E-467 owns the 244 `VECTOR_EMBEDDING` tasks** — disjoint `task_type` filters between the two runners | IMPLEMENTATION_PLAN.md:905 |
| C-8 | The DDL must be idempotent and must work on **both** PostgreSQL and SQLite (the memory module supports both engines) | TDD §1.5 |
| C-9 | **R9 decision constraints** (SM/User, 2026-12-16 — the change of the WORKER_FINDING display policy is APPROVED, but bounded): (1) default behaviour unchanged until impact is measured — any change goes through an explicit flag, never a mass switch; (2) **session isolation is not relaxed** — opened WORKER_FINDING stays session-scoped; (3) impact (recall / noise ratio / latency) must be measured before proposing default-on, results recorded in the evidence report; (4) **backward compatible** — old clients calling `mem_search` without the flag get unchanged behaviour | Jira description, "Quyết định đã chốt" |
| C-10 | **CLI standard** (SM chốt 2026-12-16, after INCIDENT #2 — npm 11.12.0 swallowing every `--xxx` flag after a single `--`, which wiped the UAT): aliases in `package.json` are the PRIMARY channel (`kb:backlog:drain:plan` / `kb:backlog:drain:apply`, `kb:backlog:requeue:plan` / `kb:backlog:requeue:apply`, `kb:backlog:metrics`, `kb:backlog:hash:plan` / `kb:backlog:hash:apply`); env vars `KB_BACKLOG_*`; **SAFE BY DEFAULT** (default = PLAN, no DB write); APPLY mode requires **three simultaneous conditions** (target allow-list + `KB_BACKLOG_ALLOW_WRITE` + `KB_BACKLOG_BACKUP_VERIFIED`); every script prints an argv/env/mode header proving its mode | SM comments 12422, 12424 |

### 3.4 Business rules

| ID | Rule | Rationale / source |
|----|------|--------------------|
| BR-468-01 | **Never destroy evidence** — no new `DELETE` against `pending_tasks`; failures become dead-letters, not tombstones | TDD P-1; Jira AC-B.2 ("không xử lý bằng cách xóa dòng failed để làm xanh số liệu") |
| BR-468-02 | **Classify before you act** — every failure is mapped to a class with a verdict (`retryable` / `terminal` / `recoverable_after_fix`) before any bulk operation; the classification report precedes processing | TDD P-3; Jira scope 1 / AC-B.1 |
| BR-468-03 | **Fix the root cause, not the symptom** — the overflow is fixed in the estimator + routing, not by truncating more text; editing `code-summary.ts` would be a false fix | TDD P-2, E-1, §5.2 |
| BR-468-04 | **Backward compatible by default** — `include_worker_findings` defaults to `false`; the current behaviour is bit-for-bit unchanged for clients that don't pass the flag | TDD P-4; R9 constraint 1 + 4 |
| BR-468-05 | **Fail closed on isolation** — a worker-findings search without a session-shaped prefix is **rejected before any SQL**, never silently widened; `WORKER_TASK` type stays excluded always | TDD P-5; R9 constraint 2; AC-B.11 |
| BR-468-06 | **Bounded everything** — every bulk operation is bounded by `--limit` / `--batch-size`; every retry is bounded by `max_retries` + a delay; the re-budget recovery happens exactly once per task | TDD P-6; §5.4, §8 |
| BR-468-07 | **Measure, then set the threshold** — the target threshold is derived from the measured arrival rate and worker capacity, not a round number; evaluated on one point-in-time snapshot with timestamp | TDD P-7, §8.5; SM comment 12418 |
| BR-468-08 | **Safe-by-default CLI** — default mode is PLAN (read-only); APPLY requires the three simultaneous conditions; the prod database is refused by the target allow-list unless the explicit `KB_BACKLOG_ALLOW_PROD` chain is set | C-10; INCIDENT #2 lesson |
| BR-468-09 | **UAT-first** — every drain / re-queue / batch operation is proven on `sa4e_db_uat` (true prod parity) before any prod execution; prod only after QA sign-off | C-3 |
| BR-468-10 | **Queue ownership discipline** — 468 drains only `TAG_ENRICHMENT` + `CODE_ENRICHMENT`; `VECTOR_EMBEDDING` belongs to 467; the two runners filter by disjoint `task_type` sets | C-7; E-3; AC-B.8 (TDD numbering) |

### 3.5 Decisions register

| Decision | Date | Decision-maker | Content |
|----------|------|----------------|---------|
| **R9** | 2026-12-16 | SM / User | ĐỒNG Ý cho thay đổi chính sách hiển thị `WORKER_FINDING` trong KB search — với 4 ràng buộc C-9. Rủi ro R9 trong plan được đóng |
| **UAT trên prod Postgres instance** | 2026-12-16 ~11:10 | User | UAT chạy trên database riêng `sa4e_db_uat` nằm TRONG prod Postgres (cùng server ⇒ PG 16.13 + pgvector 0.8.2, true parity) — docker test stack bị loại (E-8). Dataset prod được `pg_restore` sang UAT (EXITCODE=0) |
| **CLI standard** | 2026-12-16 | SM | Sau INCIDENT #2 (npm nuốt flag ⇒ `db:uat:reset` chạy APPLY ⇒ UAT bị xoá, khôi phục 100 %, prod không bị đụng): alias-first, PLAN default, APPLY 3 điều kiện, header tự chứng minh chế độ |
| **AC-B.3 không thể là "về 0" tuyệt đối** | 2026-12-16 ~11:25 | SM | Baseline là mục tiêu di động (backlog tự sinh theo ingest rate) ⇒ chốt ngưỡng theo hướng tốc độ / steady-state khi có đề xuất từ TDD |
| **Worker UAT không chạy** | 2026-12-17 | User | ⇒ AC-B.2 chỉ được ký ở **mức cơ chế**; 14,886 `context_overflow` rows KHÔNG re-queue / re-enrich |
| **Threshold proposal (Q-1)** | Designed | SM (pending) | `PENDING <= 100 AND 0 non-terminal FAILED AND 0 context_overflow AND 0 duplicates`, trên một point-in-time snapshot — **chờ SM duyệt** (AC-B.9 trạng thái Designed) |
| **D44 — đơn vị hồ sơ** | 2026-12-18 | User | 1 wave = 1 bộ hồ sơ; wave chỉ Done khi đủ bộ + ma trận traceability AC → doc → test → evidence |

---

## 4. Acceptance Criteria (AC)

### 4.1 Jira AC — verbatim (source of truth) with close status

The 12 acceptance criteria below are quoted **verbatim from the Jira description** (Vietnamese original kept; English gloss added). The status column reflects the wave close-out (QA `747c3222`, SM comment 12430, TDD v1.4 §19).

| AC | Verbatim (Jira, 2026-12-15) | Close status (2026-12-18) |
|----|------------------------------|---------------------------|
| **AC-B.1** | "Có báo cáo phân loại lỗi của 15.372 failed CODE_ENRICHMENT trước khi xử lý: nhóm lỗi, số lượng, ví dụ đại diện." *(A classification report of the 15,372 failed CODE_ENRICHMENT tasks exists before processing: error groups, counts, representative examples.)* | ✅ **Signed** — 6 error groups covering all 15,372 rows (context_overflow 14,886 · symbol_not_found 292 · network 91 · provider_5xx 53 · timeout 49 · invalid_utf8 1); pure ordered classifier; `error_class` column. ⚠️ Recorded deviation: the `GET /api/v1/enrichment/failures` payload does **not** expose `errorClass` / `deadLettered` fields (the route returns the `listFailedDetailed` subset) — TDD §19 AC-B.1 |
| **AC-B.2** | "failed CODE_ENRICHMENT về 0 sau khi sửa root cause; _không_ xử lý bằng cách xóa dòng failed để làm xanh số liệu." *(Failed CODE_ENRICHMENT reaches 0 after the root-cause fix; NOT by deleting failed rows to green the numbers.)* | ⚠️ **Signed at mechanism level ONLY** — root-cause fix shipped (DEV `3176df3e`, `299110e1`: conservative estimator + margin + corrected routing + one re-budget). The worker UAT has **NOT been run** (User, 2026-12-17) ⇒ the 14,886 `context_overflow` rows are **not re-queued / re-enriched** (knob OFF ⇒ 0 LLM calls). QA must NOT sign "the 14,886 entries were re-enriched". No row deletion (BR-468-01 satisfied) |
| **AC-B.3** | "pending task về 0 hoặc dưới ngưỡng thống nhất với SM, kèm log drain." *(Pending tasks reach 0 or below the threshold agreed with SM, with drain logs.)* | ⚠️ **Threshold = Designed, awaiting SM approval** (Q-1: `PENDING <= 100 AND 0 non-terminal FAILED AND 0 context_overflow AND 0 duplicates`, point-in-time snapshot). The drain runner is shipped; the UAT drain run is gated (§16.5). SM comment 12418: absolute zero is not an acceptable criterion (moving baseline) |
| **AC-B.4** | "Drain idempotent: chạy lại không tạo task trùng, không sinh enrichment trùng lặp." *(Drain is idempotent: re-running creates no duplicate tasks and no duplicate enrichment.)* | ✅ **Signed** — dedupe on `(entry_id, task_type, content_hash)`: `content_hash` column + partial unique index `idx_pending_tasks_dedupe` + create-path dedupe (second create returns the first id); integration tests I-2…I-4; R7 batch applied on UAT (8,666 rows hashed, scope residual 0) |
| **AC-B.5** | "Task lỗi đi vào dead-letter có lý do + số lần retry, và có metric đếm theo nhóm lỗi." *(Failed tasks go to dead-letter with reason + retry count, and metrics count by error group.)* | ✅ **Signed** — `markDeadLettered` (status stays FAILED, row retained, `dead_lettered_at` marker, raw `error` kept, `error_class` stored, `next_attempt_at` cleared); fail-closed if the marker column is missing; 70 dead-lettered rows retained. ⚠️ Some §15.2 metric **names** are Designed (TDD §19 AC-B.5) |
| **AC-B.6** | "Audit corpus visibility: báo cáo tỷ lệ entry searchable theo type; test chứng minh yêu cầu type filter trả đúng WORKER_FINDING và không lẫn session khác." *(Corpus visibility audit: searchable-entry ratio report by type; tests proving the type-filter request returns the correct WORKER_FINDING and no other session.)* | ✅ **Signed** — audit report (TDD §2.1–§2.3: searchable 15.7 %, WORKER_FINDING 82.5 %, source-root breakdown 27,958 temp-kb / 488 worker-findings / 143 worker-verdicts); protecting tests E-6…E-9 + IM-3 leak test — **17/17 PASS** |
| **AC-B.7** | "Metric CLI hoặc endpoint chạy được trên DB thật, trả pending / failed theo task_type và entries theo type." *(Metrics CLI or endpoint runs on the real DB and returns pending / failed by task_type and entries by type.)* | ✅ **CLI signed; HTTP endpoint DEFERRED by design** — `npm run kb:backlog:metrics` (shipped, read-only fixed mode; MODE=apply ⇒ exit 2) + drain/requeue/hash PLAN-APPLY aliases. `GET /api/v1/enrichment/backlog-metrics` has no route caller ⇒ not a wave-0' deliverable (TDD §19 AC-B.12, F-m12). Security condition **C5** (route guard + narrowing the auth-exempt `/api/v1/enrich`) → the wave that implements it (B-21) |
| **AC-B.8** | "Có test cho dedupe, backoff / dead-letter và visibility filter." *(Tests exist for dedupe, backoff / dead-letter and the visibility filter.)* | ✅ **Signed** — dedupe I-2…I-4; backoff I-5…I-7; dead-letter I-8…I-10; drain I-11…I-12; visibility E-6…E-9 + IM-3; dead-letter contract 16/16 unit tests (SM re-run, commit `a605290d`) |
| **AC-B.9** | "Bằng chứng: log drain + ảnh chụp metric trước / sau, lưu tại {code}documents/KB-RAG-PIPELINE/evidence/phase-0-backlog/{code}" *(Evidence: drain logs + before/after metric snapshots, stored at documents/KB-RAG-PIPELINE/evidence/phase-0-backlog/)* | ⚠️ **Partially met — path deviation (D-2)** — the specified `evidence/phase-0-backlog/` directory was never created; the actual evidence lives at `documents/KB-RAG-PIPELINE/evidence/` (`uat-db-provisioning.md` commit `56ee1645`, `wave0-test-baseline-2026-12-16.md`, `uat-db/` safety-audit logs) + wave canonical artefacts (`ac3b0db8`, 7 files). Drain logs + before/after snapshots exist for the UAT runs; the prod drain has not run (gated) |
| **AC-B.10** | "Có tùy chọn tường minh để bật WORKER_FINDING trong {code}mem_search{code} (ví dụ cờ {code}include_worker_findings{code}); mặc định giữ nguyên hành vi hiện tại; client cũ không truyền cờ → kết quả không đổi (tương thích ngược)." *(An explicit opt-in flag to enable WORKER_FINDING in mem_search; default keeps current behaviour; old clients not passing the flag get unchanged results — backward compatible.)* | ✅ **Signed** — shipped DEV `09b1c7a7` (2026-12-17, 7 files +323/−12): flag parsed (`search-filters.ts:80,150-165`), validated fail-closed, enforced in the dispatcher **before any query** (`dispatchers/search.ts:26-28`), advertised in the tool schema (`definitions/search.ts:17-22`). Test E-6 proves backward compatibility. SA re-run 17/17 PASS (2026-12-18) |
| **AC-B.11** | "Khi bật cờ: trả đúng WORKER_FINDING và _không_ rò rỉ entry của session khác (giữ session isolation hiện có); có test chứng minh bằng dữ liệu nhiều session." *(With the flag on: returns the correct WORKER_FINDING and does NOT leak other sessions' entries; tests prove it with multi-session data.)* | ✅ **Signed** — session-shaped prefix **mandatory** (prefixless request rejected before any SQL); `source LIKE` clause ANDed with the type clause, prefix escaped (`search-filter-sql.ts:113-129`); `WORKER_TASK` always excluded; leak test **IM-3** proves session-A never returns session-B rows. 17/17 PASS. ⚠️ One shipped deviation recorded: the audit-payload distinguishability of TDD §9.5 is **NOT IMPLEMENTED** (the only one of the 4 deviations) |
| **AC-B.12** | "Có số đo impact trước / sau khi bật cờ (recall, noise ratio, latency p95) trên tập truy vấn thật; báo cáo kèm khuyến nghị có/không nên bật mặc định — lưu tại {code}documents/KB-RAG-PIPELINE/evidence/phase-0-backlog/{code}" *(Before/after impact measurements with the flag on — recall, noise ratio, latency p95 — on a real query set; a report with a recommend-on/off-default conclusion, stored at the evidence path.)* | ⚠️ **NOT MEASURED — deferred** — the impact measurement requires the worker run + a live MCP transcript; the worker UAT was not run and the IDE-hosted MCP server on the QA machine still advertised the pre-468 schema (Q-D-7 / O-3). The flag itself is code-verified + covered by 17/17 tests, but no recall / noise / p95 numbers exist ⇒ **the default-on recommendation cannot be issued**; R9 constraint 3 (measure before default-on) keeps default-on closed |

### 4.2 AC-B.13 — extension added by the TDD (not in the original Jira list)

| AC | Content (TDD v1.1+, §7.4.5) | Close status |
|----|------------------------------|--------------|
| **AC-B.13** | **The dedupe is real, not just indexed** — live duplicates resolved, live rows carry a hash, and the partial unique index **actually blocks** a duplicate. Sub-criteria: B.13.1 `duplicateLiveTasks = 0`; B.13.2 scope residual 0 (or explained); B.13.3 a deliberate duplicate INSERT fails with the real **23505** (proof from a real INSERT on UAT, never from `pg_indexes`); B.13.4 evidence is real UAT data; B.13.5 row count invariant | ✅ **Shipped + applied on UAT + independently verified 13/13 PASS** (2026-12-17) — DEV `49718655` + `9d9d9725` (R7) + `bace2b23` (R7.1, fix D33: the probe now rolls back unconditionally, measures `rolledBack` / `collisionObserved`, fail-closed `KB_BACKLOG_PROBE_WRITE_LEAK`). SM approved the PLAN **and** the APPLY (Q-7 both gates closed). Evidence: `errorCode 23505`, constraint `idx_pending_tasks_dedupe`, detail `Key (entry_id, task_type, content_hash)=(410806, CODE_ENRICHMENT, aaeed3d2…) already exists`; after ROLLBACK both rows still carry `content_hash = ''` ⇒ 0 write. ⚠️ Limitations: B.13.2/B.13.3 are **write-gated** (TC-109/TC-307) and were NOT re-executed at close; the 23505 proof comes from the probe, never from `pg_indexes` |

### 4.3 Numbering reconciliation — Jira AC ↔ TDD §19 (open item U-1)

**Warning for downstream agents (QA / DEV):** the TDD §19 status table uses a **re-numbered, paraphrased** AC mapping that does **not** align 1:1 with the Jira AC list (TDD open item **U-1**: "the Jira AC list was retrieved earlier … the verbatim text is not retained … the DEV/QA agent re-reads the Jira issue and checks the §19 mapping cell by cell"). The QA sign-off ("12/13 AC ký") uses the **TDD numbering**. This BRD uses the **Jira numbering as the business source of truth**. Mapping:

| Jira AC (business) | TDD §19 row(s) carrying the status | Note |
|--------------------|-------------------------------------|------|
| AC-B.1 (classification report) | AC-B.1 | Aligned in intent |
| AC-B.2 (failed → 0, no deletion) | AC-B.2 (root-cause fix) + AC-B.3 (no row deletion) | TDD splits one Jira AC into two rows |
| AC-B.3 (pending → threshold + drain log) | AC-B.7 (drain) + AC-B.9 (threshold) | TDD splits; the threshold row is the Designed one |
| AC-B.4 (idempotent drain) | AC-B.4 (dedupe) + AC-B.13 (dedupe real) | |
| AC-B.5 (dead-letter + reason + retry + metrics) | AC-B.5 (backoff) + AC-B.6 (dead-letter) | TDD splits |
| AC-B.6 (visibility audit + tests) | AC-B.10 + AC-B.11 | |
| AC-B.7 (metrics CLI / endpoint) | AC-B.12 | ⚠️ TDD AC-B.12 = metrics CLI/endpoint = **Jira AC-B.7**, NOT Jira AC-B.12 |
| AC-B.8 (tests for dedupe/backoff/dead-letter/visibility) | covered across AC-B.4/B.5/B.6/B.10/B.11 + integration tests I-1…I-12 | No single TDD row |
| AC-B.9 (evidence at phase-0-backlog/) | *(no dedicated TDD row)* — evidence requirement carried by the wave dossier | Path deviation D-2 |
| AC-B.10 (explicit flag, backward compat) | AC-B.10 | Aligned |
| AC-B.11 (no session leak) | AC-B.11 | Aligned |
| AC-B.12 (impact measurement + recommendation) | *(no TDD row — the TDD §5.5 F-1…F-4 measurement plan is NOT executed)* | The Jira AC-B.12 has **no shipped evidence**; deferred |
| *(not in Jira)* | AC-B.8 (TDD: do not drain 467's tasks) | TDD-only row, derived from C-7 |
| *(not in Jira)* | AC-B.13 (dedupe real, 23505 proof) | TDD extension, v1.1+ |

### 4.4 Sign-off conditions and open items (recorded at close)

1. **AC-B.2 mechanism-level scope** — the knob `context_overflow` OFF ⇒ **0 LLM calls**; the 14,886 overflow rows are **NOT** re-queued / re-enriched; the worker UAT has not been run. **D18**: the new build must be **restarted** before any prod re-queue.
2. **AC-B.9 threshold** — a SM proposal (Q-1: "accept as proposed"), not a wave deliverable; pending SM approval.
3. **HTTP half of AC-B.12** — DEFERRED by design; the CLI is the only shipped surface; security condition **C5** attaches to the wave that implements the endpoint.
4. **Impact measurement (Jira AC-B.12)** — deferred; default-on of `include_worker_findings` stays closed until recall / noise / p95 are measured (R9 constraint 3).
5. **O-1 / C2** — migration 009 ran in the **boot path** (`memory-db-bootstrap.ts:16,94-96`) and applied schema to prod without an approved deploy command ⇒ corrective action **C2** (move 009 out of the boot path + ledger + fail health check when schema ≠ ledger; do NOT roll back the schema) is a **Wave 1 entry condition** (DEV + DevOps). Reason it cannot wait: migration 010 of SA4E-460 goes through the same boot path.
6. **AC-B.13.2 / B.13.3** — write-gated (TC-109 / TC-307), not re-executed at close; the 23505 proof is the rolled-back probe.

---

## 5. Stakeholders

| Role | Name / Team | Responsibility | Source |
|------|-------------|----------------|--------|
| Reporter / Creator / User | Duc Nguyen Minh | Raised the ticket; final approval gates (prod deploy, worker-UAT decision, D44, R9) | Jira creator/reporter field |
| Scrum Master (SM Agent) | SM | Orchestrator: UAT provisioning, CLI standard, gate decisions (PLAN → APPLY), threshold approval (Q-1), wave close-out, Jira transitions + DOCX attachments | Jira comments 12418 / 12422 / 12424 / 12430 |
| Business Analyst (BA Agent) | BA | Wave BRD (`04e20d51`) + epic BRD (`3aa29727` + amends) + this ticket-level BRD (retro-fit) | D44 retro-fit dispatch |
| Solution Architect (SA Agent) | SA | TDD v1.0 → v1.4 (`5e5024a4`): error classification, overflow root-cause spec, R7 batch spec, probe contract; independent re-verification of shipped code (17/17 tests re-run) | TDD author tracking |
| Developer (DEV Agent) | DEV | Implementation: overflow fix (`3176df3e`, `299110e1`), R7 dedupe batch (`49718655`, `9d9d9725`, `bace2b23`), drain runner + migration 009 + CLI (`c4c8dbe3`, `6c8a98e4`, `644ac945`), `include_worker_findings` (`09b1c7a7`), dead-letter contract (`a605290d`) | RUN-LOG entries 4, 13; TDD §19 |
| QA Engineer (QA Agent) | QA | TEST-REPORT verdict **APPROVED** (`747c3222`): 24 wave AC signed; 60 TC; gates G-1…G-3 re-run | Wave dossier |
| Security (Security Agent) | Security | SECURITY-REVIEW + ASSESSMENT (`c15ef45f`): CONDITIONAL PASS; conditions C1–C6; O-1 governance finding (MAJOR SEC-467-01) | Wave dossier |
| DevOps (DevOps Agent) | DevOps | UAT provisioning (`sa4e_db_uat` + restore), `db:uat:*` contract, DPG / RLN (O-1 amend `78ad4aaf`) | RUN-LOG entries 15, SM comment 12424 |
| Technical Architect (TA Agent) | TA | FSD review round 1 (APPROVED scoped, 0 BLOCKER / 2 MAJOR / 13 MINOR — all closed in TDD v1.2) | TDD amendment v1.2 |
| KB consumers (agent platform) | — | End beneficiaries: agents calling `mem_search` / `mem_ingest`; session isolation protects them; the opt-in flag makes 82.5 % of the corpus reachable | R9 decision |
| Parallel ticket SA4E-467 | DEV 467 + SA 467 | Vector store v2 — owns the 244 `VECTOR_EMBEDDING` tasks; file-ownership matrix prevents conflicts; shares the dead-letter contract (`markDeadLettered` 4 params, H-3) | TDD §1.5 C-7, §7.3 |

---

## 6. Risks & Mitigations

### 6.1 Risks

| ID | Risk | Impact | Likelihood | Mitigation (as executed / recorded) |
|----|------|--------|------------|--------------------------------------|
| R-468-1 | **Moving baseline** — the backlog self-generates with the ingest rate (`scanForUnenrichedSymbols` re-creates tasks when the queue is idle); "pending = 0" is unachievable as an absolute criterion | High | High | Threshold approach (BR-468-07): steady-state target derived from arrival rate + worker capacity, evaluated on one point-in-time snapshot with timestamp; SM chốt hướng (comment 12418); Q-1 proposal awaiting approval |
| R-468-2 | **Prod re-queue of the 14,886 overflow rows is unproven** — the worker UAT was never run; a blind prod re-queue would reproduce the failures (or worse) | High | Medium | Knob `context_overflow` default OFF ⇒ 0 LLM calls; D18 — restart the new build before any prod re-queue; UAT-first (BR-468-09); QA signs mechanism level only; AC-B.2 explicitly NOT signed as "re-enriched" |
| R-468-3 | **Session isolation leak** — opening WORKER_FINDING could expose one session's findings to another | High | Low | Fail-closed validation (prefixless request rejected **before any SQL**); mandatory session-shaped prefix ANDed + escaped; `WORKER_TASK` always excluded; leak test IM-3 with multi-session data; R9 constraint 2 |
| R-468-4 | **Pressure to "green the numbers" by deleting failed rows** (the original Jira text anticipated this temptation) | High | Medium | BR-468-01 — no DELETE introduced; dead-letter retains every row + its `error` diagnostic; row-count invariance is an acceptance sub-criterion (AC-B.13.5: 110,590 → 110,590) |
| R-468-5 | **npm flag-swallowing (INCIDENT #2)** — npm 11.12.0 swallows every `--xxx` flag after a single `--`; `db:uat:reset` (default APPLY) ran as APPLY and wiped the UAT (restored 100 %; prod untouched) | High | Realised (2026-12-16) | CLI standard (C-10): aliases as the primary channel, PLAN default, APPLY requires 3 simultaneous conditions, mode header self-proof; `db:uat:reset` rewritten atomic (staging → verify → swap, no empty window); reproduction of destructive commands only on scratch DBs (INCIDENT #2b lesson) |
| R-468-6 | **UAT and prod share the same Postgres instance** — a mis-targeted write could hit prod | High | Medium | Hard target guard: default target = UAT; prod refused by the allow-list (`assertManagedName` + `assertNotLiveDatabase`) unless `KB_BACKLOG_ALLOW_PROD=1` + `KB_BACKLOG_BACKUP_VERIFIED=1` + `KB_BACKLOG_ALLOW_WRITE=1`; every script prints its mode header |
| R-468-7 | **Default-on of WORKER_FINDING without impact measurement** — recall / noise / latency unmeasured | Medium | Medium | R9 constraint 3: default-on stays CLOSED until impact is measured + SM approves; the flag is opt-in only; AC-B.12 recommendation deferred (no fabricated numbers) |
| R-468-8 | **Spec-to-code drift** — TDD §19 said AC-B.10/B.11 NOT IMPLEMENTED after the feature had shipped (`09b1c7a7`), blocking the QA sign-off (finding C-3) | Medium | Realised (closed) | SA re-verification protocol: read the shipped source + re-run the protecting tests independently (17/17 PASS, 2026-12-18); superseded statements kept and marked, never deleted; §19 status legend Shipped / Designed / NOT IMPLEMENTED |
| R-468-9 | **Migration in the boot path (O-1 / SEC-467-01 MAJOR)** — startup-ensure applied migration 009 to prod schema, bypassing the deploy gate, with no ledger; the same path would repeat the issue for SA4E-460's migration 010 | High | Realised (tracked) | Corrective action **C2** = Wave 1 entry condition: move 009 out of the boot path + ledger + fail health check when schema ≠ ledger; do NOT roll back the schema (additive + idempotent, no data loss); DevOps declared the prod schema state in DPG/RLN (`78ad4aaf`) |
| R-468-10 | **Enrichment quality regression from over-truncation** — a conservative estimator could silently degrade outputs by truncating everything | Medium | Low | F-4 measurement plan (50-symbol sample, no regression vs baseline); large symbols routed to map-reduce instead of truncated; the body is NOT capped to 4,000 chars (E-1) |

### 6.2 Assumptions

| # | Assumption | Status |
|---|-----------|--------|
| A-1 | The char-based conservative estimator (3.0 chars/token + 15 % margin) **reduces but cannot eliminate** overflow — defence in depth (estimator + routing + one re-budget) is required; an exact tokenizer can be injected when one exists for the active model | Design assumption (TDD §5.3) — F-2 measurement plan not executed |
| A-2 | `sa4e_db_uat` inside the prod Postgres instance gives **true engine parity** (PG 16.13 + pgvector 0.8.2) — the docker test stack (`postgres:15-alpine`, no pgvector) does not | USER decision 2026-12-16 (E-8) |
| A-3 | The queue is **live** — every pending/failed count is a snapshot, not an invariant (measured drift: TAG PENDING 5,223 → 5,258 within ~40 min; `knowledge_entries` 34,628 → 34,631 in one day) | Confirmed by SM (comment 12418) + DPG/RLN amend |
| A-4 | Worker capacity and the arrival rate measured on UAT are representative for the threshold proposal | To be confirmed when SM approves Q-1 |
| A-5 | The `error` text column (not `error_message`) is the source of truth for classification — `error_message` is NULL on 100 % of the 15,372 rows | Measured (TDD §2.4); SM instruction: group-by `error_message` would return one empty group ⇒ wrong conclusion |
| A-6 | No new runtime dependency is introduced (Node built-ins: `node:crypto` sha256, `node:os` jitter + the existing `DatabaseAdapter`) | TDD §1.3 |

---

## 7. Traceability & Appendix

### 7.1 AC → requirement → test → evidence matrix

| AC (Jira) | Requirement source | Shipped in | Protecting tests | Evidence | Status |
|-----------|--------------------|------------|------------------|----------|--------|
| AC-B.1 | Jira scope 1; TDD §4 | Classifier + `error_class` column + metrics histogram | `decideDeadLetter` rules; 16/16 dead-letter unit tests (`a605290d`) | TDD §4.2 classification table (6 groups / 15,372 rows) | ✅ Signed (deviation: /failures payload fields not implemented) |
| AC-B.2 | Jira scope 1; TDD §5 | `3176df3e`, `299110e1` | Regression R-1…R-5 (TDD §17.7) | TDD §5.5 F-1…F-4 = **planned, NOT executed** | ⚠️ Mechanism level only |
| AC-B.3 | Jira scope 2; TDD §8 | Drain runner (`backlog-drain.ts`, `drain-backlog.mjs`) | I-11, I-12; E-16/E-17/E-18 (§17.4); R-3 (§18.1) | UAT drain gated (§16.5); threshold proposal §8.5 | ⚠️ Threshold Designed (Q-1 pending) |
| AC-B.4 | Jira scope 3; TDD §7.1, §7.4 | Migration 009 + `content-hash.ts` + R7 (`49718655`, `9d9d9725`, `bace2b23`) | I-2…I-4; R7 AC 13/13 PASS | §7.4.5 tables; 23505 probe transcript on `sa4e_db_uat` | ✅ Signed |
| AC-B.5 | Jira scope 4; TDD §7.2, §7.3 | `backoff.ts` + `next_attempt_at` gate + `markDeadLettered` | I-5…I-10 | 70 dead-lettered rows retained; `dead_lettered_at` real (migration 003:51) | ✅ Signed (metric names partly Designed) |
| AC-B.6 | Jira scope 5; TDD §2.1–§2.3, §9 | Audit report + flag | E-6…I-9, IM-3 (17/17) | TDD §2.3 source-root tables (765 session segments) | ✅ Signed |
| AC-B.7 | Jira scope 6; TDD §11 | `npm run kb:backlog:metrics` + PLAN/APPLY aliases | CLI mode header tests; C-3 contract (MODE=apply ⇒ exit 2) | UAT metrics snapshots | ✅ CLI signed; HTTP half DEFERRED |
| AC-B.8 | Jira (test requirement) | Across the batches | I-1…I-12, E-6…I-9, IM-3, 16/16 unit | Wave gate 254/254/0/0 + G-2 314 tests | ✅ Signed |
| AC-B.9 | Jira (evidence requirement) | — | — | `documents/KB-RAG-PIPELINE/evidence/` (actual) — ⚠️ specified path `evidence/phase-0-backlog/` never created (**deviation D-2**) | ⚠️ Path deviation |
| AC-B.10 | Jira R9; TDD §9.2–§9.6 | `09b1c7a7` | E-6 (backward compat), E-7, E-8 | 17/17 PASS re-run by SA 2026-12-18 | ✅ Signed |
| AC-B.11 | Jira R9; TDD §9.1, §9.3–§9.4, §9.8 | `09b1c7a7` | IM-3 leak test (multi-session) | `search-filter-sql.ts:113-129` (ANDed + escaped prefix) | ✅ Signed (deviation: §9.5 audit-payload distinguishability NOT IMPLEMENTED) |
| AC-B.12 | Jira R9 constraint 3 | — | — | **None — not measured** (worker UAT not run; live MCP transcript stale, Q-D-7/O-3) | ⚠️ Deferred — no recommendation issued |
| AC-B.13 (TDD ext.) | TDD §7.4 | R7 batch + R7.1 probe | 13/13 PASS independent verification | 23505 transcript; invariance 110,590 → 110,590 | ✅ Shipped + applied on UAT (B.13.2/B.13.3 write-gated, not re-executed) |

**Deviations register (this BRD):**

| ID | Deviation | Disposition |
|----|-----------|-------------|
| D-1 | TDD §19 AC numbering ≠ Jira AC numbering (paraphrased mapping; TDD open item U-1) | Reconciled in §4.3 above; QA/DEV must re-read the Jira issue cell by cell when consuming TDD §19 |
| D-2 | Jira AC-B.9/AC-B.12 specify evidence at `documents/KB-RAG-PIPELINE/evidence/phase-0-backlog/` — the directory was never created; evidence lives at `documents/KB-RAG-PIPELINE/evidence/` (+ wave canonical artefacts `ac3b0db8`) | Recorded; no evidence was lost, only the path differs from the Jira text |
| D-3 | Jira scope 2 says "ưu tiên VECTOR_EMBEDDING" — superseded by measurement E-3 + C-7: the 244 VECTOR_EMBEDDING tasks are owned by SA4E-467 | Recorded in §3.1 |
| D-4 | Jira dependency "nên chạy sau khi SA4E-460 bỏ giới hạn cắt 4000 ký tự" — TDD E-1 proved the 4,000-char cap (`code-summary.ts:35`) is the **legacy** path and not the overflow source; the fix landed in the estimator/routing instead | Recorded in §3.1 item 1 |

### 7.2 D44 dossier status

**Wave 0' dossier (D44 gate artifact — canonical, lives in `documents/SA4E-467/`):**

| Artefact | Path | Commit / verdict |
|----------|------|------------------|
| BRD (wave) | `documents/SA4E-467/BRD.md` | `04e20d51` (657 dòng, 25 AC, ma trận traceability) |
| Epic BRD | `documents/SA4E-459/BRD.md` | `3aa29727` + amends `5011799a`, `bdd4e004`, `01ba0538` |
| FSD (wave) | `documents/SA4E-467/FSD.md` | `e9e3056d` (999 dòng, 25 interface contract I-01…I-25) |
| TDD 467 / TDD 468 | `documents/SA4E-467/TDD.md` / `documents/SA4E-468/TDD.md` | `940dc61d` (v3.3) / `5e5024a4` (v1.4) |
| STP + STC + RTM + 5 CSV | `documents/SA4E-467/` | `887354ed` (2,503 dòng · 60 TC · 27 dòng AC · 72 dòng test data) |
| TEST-REPORT | `documents/SA4E-467/TEST-REPORT.md` | `747c3222` — **APPROVED** |
| UG | `documents/SA4E-467/UG.md` | `ee2923c1` (UG-1 closed; re-capture 2026-12-18T07:41:44Z) |
| SECURITY-REVIEW + ASSESSMENT | `documents/SA4E-467/` | `c15ef45f` — **CONDITIONAL PASS** (C1–C6) |
| DPG / RLN | `documents/SA4E-459/` | `69711731` + `89dae3c9` (O-1 amend `78ad4aaf`) |
| Diagrams | `documents/SA4E-459/diagrams/` | `0c8dc320` (business-flow + use-case, draw.io + PNG) |
| STATUS.json + RUN-LOG.md | `documents/SA4E-467/` | SM duy trì |
| Jira attachments | SA4E-467 / SA4E-468 | 14 DOCX mỗi issue (11951–11964 / 11965–11978) + 6 file epic trên SA4E-459 (11979–11984) |

**This ticket-level dossier (`documents/SA4E-468/`, dispatched 2026-12-22):**

| Artefact | Status |
|----------|--------|
| BRD.md (this document) | ✅ v1.0 retro-fit baseline — 2026-12-22 |
| STATUS.json | ✅ Created 2026-12-22 |
| RUN-LOG.md | ✅ Created 2026-12-22 |
| TDD.md | ✅ Already exists — v1.4 (`5e5024a4`) |
| UG.md | ✅ Already exists (wave UG-1 evidence re-captured) |
| FSD / STP / STC / RTM | ➡️ To be produced by subsequent agents per SM dispatch (wave-level artefacts exist in `documents/SA4E-467/`) |

### 7.3 Related tickets

| Ticket | Summary | Status | Relationship |
|--------|---------|--------|--------------|
| SA4E-459 | [Epic] KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening | In Progress | Parent epic |
| SA4E-467 | KB Vector Store v2 (pgvector + HNSW ANN) | Done | Parallel story, same wave — owns the 244 `VECTOR_EMBEDDING` tasks; shares the dead-letter contract; file-ownership matrix |
| SA4E-107 | Code enrichment path origin | — | The `enrichSymbol` path where the overflow root cause lives |
| SA4E-460 | Chunking + per-chunk embedding (Wave 1) | Open | Out-of-scope owner; its migration 010 inherits the O-1 boot-path risk ⇒ C2 gate |
| SA4E-461 | Hybrid retrieval / RRF (Wave 2) | Open | Out-of-scope owner (search ranking); security condition C4 (B-20) |
| SA4E-463 | Anti-hack hardening (Wave 1') | Open | Out-of-scope owner |
| SA4E-469 / SA4E-470 | Reranker / CRAG | Open | Out-of-scope owners (Jira Out of scope) |

### 7.4 Diagrams

The canonical Wave 0' diagram pair is owned by the epic (`documents/SA4E-459/diagrams/`, committed with PNG exports — D44 lean principle: no per-story duplicates). Per project standard (`AGENTS.md`: draw.io only, never Mermaid), they are referenced below:

![Business Flow](../SA4E-459/diagrams/business-flow.png)
*[Edit in draw.io](../SA4E-459/diagrams/business-flow.drawio)*

![Use Case Diagram](../SA4E-459/diagrams/use-case.png)
*[Edit in draw.io](../SA4E-459/diagrams/use-case.drawio)*

**SA4E-468 flow in one line per step** (TDD §3.2):

- **Flow A — context-overflow fix (code, no data change):** resolve model + context window → conservative estimator + measured overhead → `BudgetGuard.check` routes oversized symbols to map-reduce → `capTotalPrompt` enforces the total cap → on a residual 400, re-budget once (half body budget) → second overflow = terminal ⇒ dead-letter.
- **Flow B — drain (operations):** `kb:backlog:drain:plan` (read-only report) → SM gate → `kb:backlog:drain:apply` (bounded batches, TAG + CODE only, backoff active, 3-condition guard) → classify each outcome → drain report + metric snapshot.
- **Flow C — corpus visibility:** caller passes `include_worker_findings: true` + session-shaped `source_prefix` → `parseSearchFilters` validates both (fail-closed) → `buildFilterSql` lifts the WORKER_FINDING exclusion only in that case → audited like a normal search.

### 7.5 Glossary

| Term | Definition |
|------|------------|
| `WORKER_FINDING` | KB entry type written by the extension's pi-workflow workers (`temp-kb`, `worker-findings`, `worker-verdicts` roots); hidden from default search by design (session-scoped) |
| `context_overflow` | OpenAI 400 error: the prompt (+ reserved output tokens) exceeds the model's context window (32,768 tokens observed) |
| Dead-letter | A FAILED task marked with `dead_lettered_at` (terminal); the row is retained for inspection, never deleted |
| `content_hash` | sha256 of the canonically re-serialized task payload (recipe A); the dedupe key component; empty string = outside the partial index |
| Map-reduce | The chunking strategy used when a symbol's prompt exceeds the input budget |
| R7 batch | The batch that resolves duplicate-live rows, backfills `content_hash`, and makes the partial unique index effective |
| PLAN / APPLY | Safe-by-default CLI modes: PLAN = read-only report; APPLY = writes, requires the 3 simultaneous conditions |
| UAT (`sa4e_db_uat`) | Dedicated database inside the prod Postgres instance, seeded with a full pg_restore of prod — true engine parity, used for all mutating proofs |
| D44 | User decision (2026-12-18): one SDLC dossier per wave (not per story), with the AC → doc → test → evidence traceability matrix as the Done gate |
| O-1 | SM-found governance incident: migration 009 applied to prod schema by the startup-ensure boot path (additive + idempotent); corrective action C2 |
| R9 | SM/User decision (2026-12-16): approving the WORKER_FINDING display-policy change with 4 binding constraints |
| Knob (context_overflow) | The `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` env switch (default OFF ⇒ 0 LLM calls during drain) |

### 7.6 Reference documents

| Document | Location |
|----------|----------|
| Jira ticket SA4E-468 | https://jiraassist.atlassian.net/browse/SA4E-468 (description + comments 12418, 12422, 12424, 12430) |
| TDD (v1.4) | `documents/SA4E-468/TDD.md` (commit `5e5024a4`) |
| Wave BRD | `documents/SA4E-467/BRD.md` (commit `04e20d51`) |
| Epic BRD | `documents/SA4E-459/BRD.md` (commit `01ba0538`) |
| Parent implementation plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` (§3.5.4, §6, §8) |
| Wave STATUS / RUN-LOG | `documents/KB-RAG-PIPELINE/STATUS.json` + `RUN-LOG.md`; `documents/SA4E-467/STATUS.json` + `RUN-LOG.md` |
| QA TEST-REPORT | `documents/SA4E-467/TEST-REPORT.md` (commit `747c3222`) |
| Security review / assessment | `documents/SA4E-467/SECURITY-REVIEW.md` + `SECURITY-ASSESSMENT.md` (commit `c15ef45f`) |
| Evidence | `documents/KB-RAG-PIPELINE/evidence/` (`uat-db-provisioning.md` `56ee1645`; `wave0-test-baseline-2026-12-16.md`; `uat-db/` logs) + wave canonical artefacts `ac3b0db8` |
| Minor backlog (open conditions) | `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` (B-1…B-22; B-21 = the wave implementing AC-B.12 HTTP) |
| UG (wave) | `documents/SA4E-467/UG.md` + `documents/SA4E-468/UG.md` |

---

*End of BRD — SA4E-468 v1.0 (retro-fit baseline, 2026-12-22). Sources: Jira SA4E-468, TDD v1.4, Wave BRD `04e20d51`, Epic BRD `01ba0538`, QA `747c3222`, Security `c15ef45f`, SM close-out comment 12430.*


## Addendum 2026-12-24 — trạng thái as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Verdict AC: **8 PASS, 5 PARTIAL (apply UAT/production, bộ câu hỏi có nhãn, migration 009)** (chi tiết: `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4).
- Cấu hình: Cờ theo lời gọi include_worker_findings (mặc định không đổi).
- Thay đổi: Wave C: bằng chứng "trước" trên UAT (drain plan read-only). Wave D: không đổi code.
- Việc production (không tự thực hiện): U-C3 drain apply trên UAT; P-8..P-11 (ngưỡng Q-1, requeue 15.372 dòng, xử lý trùng + backfill content_hash trước migration 009, đo impact cờ).
- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở `.agents/tasks/sa4e-459-complete/user-actions.md`.

