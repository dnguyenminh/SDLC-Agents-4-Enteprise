# Technical Design Document (TDD)

## Backlog Drain + Corpus Visibility — SA4E-468: Error Classification, Context-Overflow Root-Cause Fix, Dedupe, Backoff, Drain 9,133 Tasks, include_worker_findings

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-468 |
| Title | [P0] Backlog Drain + Corpus Visibility: drain 9.378 pending tasks, fix context overflow, expose worker findings |
| Author | SA Agent (Solution Architect) |
| Version | **1.4 (delta) — amended v1.4 (SA4E-459 wave 0' — post-`09b1c7a7` — AC-B.10/B.11 SHIPPED + the backlog item F-M2 closed)** |
| Date | **2026-12-18** (the v1.0 baseline is 2026-12-16; v1.1 – v1.3 were 2026‑12‑17) |
| Status | **Amended** — v1.4 closes the **QA wave‑0' finding C‑3** (the §19 status of **AC‑B.10 / AC‑B.11** was stale: the feature had **shipped** in DEV **`09b1c7a7`** and the SA re‑ran the protecting tests **17/17 PASS** ⇒ the two rows move from *"Designed — NOT IMPLEMENTED"* to **Shipped**, with the evidence and the **4 shipped deviations** of §9 recorded), and closes the backlog item **F‑M2** (the drain runner is **queue‑management only** — the *"claim+process"* runner of §10.2 / §8.2 step 4‑5 / §8.4 is **NOT IMPLEMENTED** and stays that way; the deviation is now written in §19). The **sign‑off conditions** of the AC‑B block are made explicit (the mechanism‑level scope, the knob OFF ⇒ **0 LLM call**, the **14,886** `context_overflow` rows **NOT** re‑queued / re‑enriched, and **D18** — the new build must be restarted before a prod re‑queue). **Text‑only**: **no code changed**, **no requirement dropped**, **no row deleted**. Every replaced statement is **kept and marked `SUPERSEDED (v1.3)`** |
| Epic | SA4E-459 (KB RAG Production) — Wave 0' |
| Parent plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §3.5.4, §6, §8 |
| Parallel ticket | SA4E-467 (KB Vector Store v2) — file ownership matrix §10.7 |
| Baseline source | Read-only measurement on prod PostgreSQL `sa4e_db` — see §2 |
| Diagrams | **None by SM instruction** (no draw.io, no Mermaid) — tables/text only |
| Amendment v1.1 | **amended v1.1 (SA4E-459 wave 0' — post-pilot)** — A1…A4 synchronise §6.5 / §7.1.3 / §8.5 / §10.2 / §11.2 / §11.4 / §16.1 with the **shipped** code; §7.4 specifies the **R7 batch** (resolve duplicate-live → backfill `content_hash` → the index becomes effective) — **R7 has no code yet** |
| Amendment v1.2 | **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1)** — closes the **2 MAJOR + 13 MINOR** findings of the **TA review round 1**. **F‑M1** the R7 aliases MUST use **`tsx`**, not `node` (the shipped convention, `backend/package.json:61-67` — `node` fails with `ERR_MODULE_NOT_FOUND`); **F‑M2** §10.2 is re-aligned to the **shipped** `BacklogDrainReport` — the runner manages the **QUEUE**; it does **not** claim or process. **F‑m1…F‑m13** — the `duplicate_live` unification, the canonical-hash grouping key, the scope-corrected expectations, the exit codes, the `content_hash <> ''` index form, the `duplicateLiveTasks` freshness, the warn precondition, *"the guard **remains** after R7"*, the `duplicate_live` error class, the field-name alignment, the backoff clamp, the **Shipped / Designed / NOT IMPLEMENTED** legend of §19, and the *">2 live rows = HARD STOP"* remedy. **No code, no test, no other document changed** |
| Amendment v1.3 | **amended v1.3 (SA4E-459 wave 0' — post-R7 / post-R7.1)** — the **R7 batch has SHIPPED** (DEV commits `49718655` + `9d9d9725`) and the **SM has APPROVED the PLAN and the APPLY on the UAT** (`sa4e_db_uat`, 2026‑12‑17) with an **independent 13/13 PASS** verification; **R7.1** (`bace2b23`) fixed **D33** (the probe used to COMMIT on the "no violation" path). v1.3 therefore: **(D28)** corrects the **global** residual figure (**244 → 712** — D28) and separates the **scope = 0** (proven) from the **global = 712** (context) + **requires** the per-project / per-task-type breakdown in the report (**D28‑b**); records the **3 shipped deviations** of R7 (the limit is bounded by **duplicate GROUP**, the project scope is **required for the PLAN too**, the report carries the **global view**); updates the **probe contract** to the R7.1 behaviour (**unconditional ROLLBACK**, a **measured** `rolledBack`, a **measured** `collisionObserved`, the fail-closed `KB_BACKLOG_PROBE_WRITE_LEAK`); moves **AC‑B.13** to *implemented + run on the UAT + a real `23505` proof*; closes **Q‑7** (both gates) and **D14** (in scope); and specifies **D34** (the column feature-detect must be **schema-aware**). **No code, no test, no other document changed** |
| Amendment v1.4 | **amended v1.4 (SA4E-459 wave 0' — post-`09b1c7a7` — the QA wave‑0' finding C‑3 + the backlog item F‑M2)** — closes the **spec‑to‑code drift** on **AC‑B.10 / AC‑B.11**: the feature **shipped** in DEV **`09b1c7a7`** (2026‑12‑17) and the SA **re‑verified it independently** (the shipped source was read + the protecting tests were re‑run ⇒ **17/17 PASS** on 2026‑12‑18) ⇒ the two §19 rows move from *"Designed — NOT IMPLEMENTED"* to **Shipped**, with the **file:line** evidence and the **4 shipped deviations** of §9 recorded (the **audit‑payload distinguishability** of §9.5 is the only one that is **NOT IMPLEMENTED**). The same pass **closes the backlog item F‑M2**: the shipped drain runner **manages the QUEUE only** (it re‑queues + dead‑letters; it **never** claims and **never** dispatches to an LLM) ⇒ the *"claim+process"* runner of §10.2 / §8.2 step 4‑5 / §8.4 is **NOT IMPLEMENTED**, and the deviation is now recorded in the **§19** row of **AC‑B.7**. The **AC‑B sign‑off conditions** are made explicit (the **mechanism‑level** scope; the knob `context_overflow` **OFF ⇒ 0 LLM call**; the **14,886** `context_overflow` rows **NOT** re‑queued / re‑enriched — the **worker UAT has not been run**; **D18** — the new build must be **restarted** before a prod re‑queue; **AC‑B.9** and the **HTTP half of AC‑B.12** stay **DEFERRED by design**). **No code, no test, no other document changed** |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | SA Agent – Solution Architect | Create document |
| Peer Reviewer | SM Agent – Scrum Master | Review, approve the threshold + the `include_worker_findings` contract |
| Peer Reviewer | DEV Agent | Implementation feasibility review of §5 – §9 |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-16 | SA Agent | Initial delta TDD. Replaces the assumptions in IMPLEMENTATION_PLAN.md §3.5.4 with read-only measured reality (prod `sa4e_db`, 2026-12-16). |
| 1.1 | 2026-12-17 | SA Agent | **amended v1.1 (SA4E-459 wave 0' — post-pilot)** — (A1) the §6.5 re-queue UPDATE rewritten to the **shipped** SET clause + the app-level live-duplicate guard + the `context_overflow` no-backoff rule (§6.5.1); (A2) the `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` knob (default **OFF**) + the transcript header line (§11.4); (A3) the three report fields `skippedDuplicateLive` / `skippedUnhashable` / `contextOverflowPolicy` (§10.2); (A4) the `liveRowsWithoutHash` metric (§8.5, §11.2); (B1–B5) **§7.4** — the **R7 batch** spec (the CLI contract, the machine-readable error codes, the acceptance criteria). **No architecture change**, no existing content deleted, **+≤ 250 lines**. |
| 1.2 | 2026-12-17 | SA Agent | **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1)** — closes the **2 MAJOR + 13 MINOR** findings of the **TA review round 1** (verdict *APPROVED scoped*, **0 BLOCKER**). **MAJOR**: **F‑M1** the R7 aliases use **`tsx`** (not `node`) everywhere they are stated (§7.4.3, §11.4.3, §8.3) + the reason; **F‑M2** §10.2 re-aligned to the **shipped** `BacklogDrainReport` (the old shape is **kept and marked SUPERSEDED**, with a field-mapping table) + **TA Notes** at §8.2 step 4/5 and §8.4 (the task EXECUTION stays with the existing `TaskWorker`; the runner manages the QUEUE; `concurrency` is REPORTED, not used) + the verification points at §17 / §19. **MINOR**: **F‑m1** `duplicate_live` unified (BL‑2 + R7‑2); **F‑m2** the resolve-phase grouping key = the **canonical hash computed by Node** (recipe A) + the 51-vs-49 note; **F‑m3** the R7 default scope = the **2 types of 468** + the scope-corrected expectations; **F‑m4** the exit codes (`2` + `KB_BACKLOG_REFUSED`) + the `23505` → `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING` mapping; **F‑m5** `content_hash <> ''` in R‑5; **F‑m6** `duplicateLiveTasks` = 2 (prod, 2026‑12‑16) / 51 (UAT, 2026‑12‑17); **F‑m7** the warn precondition `duplicateLiveTasks > 0`; **F‑m8** the guard **remains** after R7; **F‑m9** `duplicate_live` added to the §4.1 union + the `decideDeadLetter` RULES (**IMPLEMENTED IN BATCH R7 — NOT YET SHIPPED**); **F‑m10** the report field names aligned to the real payload; **F‑m11** the backoff clamp (§7.2.2); **F‑m12** the **Shipped / Designed / NOT IMPLEMENTED** legend of §19 + **AC‑B.12 = "CLI shipped; the HTTP endpoint is DEFERRED"**; **F‑m13** a group with **>2 live rows = HARD STOP**. Plus the **D16/Q‑7** status change (USER‑APPROVED 2026‑12‑17), the **worker-UAT** limitation note, and the **D18** build-level estimator note. **No code changed**, no existing content deleted, **+≤ 250 lines**. |
| 1.3 | 2026-12-17 | SA Agent | **amended v1.3 (SA4E-459 wave 0' — post-R7 / post-R7.1)** — the **R7 batch has SHIPPED** (DEV `49718655` + `9d9d9725`) and the **SM has APPROVED the PLAN and the APPLY on the UAT** (`sa4e_db_uat`, 2026‑12‑17) ⇒ the **independent verification is 13/13 PASS**; **R7.1** (`bace2b23`) fixed **D33** (the probe used to COMMIT on the "no violation" path ⇒ false evidence). **D28** — the **global** `liveRowsWithoutHash` of v1.2 was **WRONG**: the measured global value after the R7 APPLY is **712**, not the v1.2 figure ⇒ §7.4.1 / §7.4.2 / §7.4.4 / §8.5 / §11.2 / Appendix A.1 corrected (**SUPERSEDED (v1.2)** markers kept), with the **scope = 0** (proven) vs **global = 712** (context) separation and the two **measured** breakdown tables (per project: `168fda0c9e4c` 404 · `22b039993db3` 244 · `default` 1 · `(null)` 63; per task type: `CODE_ENRICHMENT` 373 · `TAG_ENRICHMENT` 95 · `VECTOR_EMBEDDING` 244). **D28‑b** — the report MUST carry `globalLiveRowsWithoutHash` · `globalLiveRowsWithoutHashByProject` · `globalLiveRowsWithoutHashByTaskType` · `globalScope` (the **shipped** field names). **3 shipped deviations of R7** recorded (§7.4.3 / §7.4.4): the `KB_BACKLOG_LIMIT` bound is by **duplicate GROUP** (`limitUnit: 'duplicate groups resolved per pass'`, 1 group ⇒ 1 row → `FAILED`); `KB_BACKLOG_PROJECT` is **required for the PLAN too** (`KB_BACKLOG_PROJECT_REQUIRED`, exit 2); the report carries the **global view** + the breakdowns. **§7.4.6 (new)** — the **R7.1 probe contract**: **unconditional ROLLBACK** (no "no violation ⇒ commit" path), a **measured** `rolledBack` and `collisionObserved`, the fail-closed `KB_BACKLOG_PROBE_WRITE_LEAK` (3 invariants — the 3rd is **hardening that shipped**), the two states distinguished by `reason`, and the 2 small DEV deviations (the SQLite `constraint` is a **column list**; the INSERT experiment only runs when the group is **still collidable** ⇒ the `23505` proof of AC‑B.13.3 comes from the **PLAN** / an independent rolled-back probe). **§7.3.4 (new)** — **D34**: the column feature-detect MUST be **schema-aware** (`table_schema = current_schema()`; unknown ⇒ **missing** ⇒ fail-closed). **Status updates** — **AC‑B.13** ⇒ *implemented + run on the UAT + a real `23505` proof* (limitation: the proof comes from the **probe**, never from `pg_indexes`; the HTTP endpoint stays **DEFERRED** = AC‑B.12); **AC‑B.4** ⇒ the dedupe is now **effective in scope**; **Q‑7** ⇒ **both gates closed**; **D14** ⇒ **lifted in scope** (global residual = 712). **D15 / D16 / D17 / D18 stay in force unchanged.** **No code changed**, no existing content deleted, **+≤ 250 lines**. |
| 1.4 | 2026-12-18 | SA Agent | **amended v1.4 (SA4E-459 wave 0' — post-`09b1c7a7` — the QA wave‑0' C‑3 finding + the backlog F‑M2)** — the **spec‑to‑code drift** on **AC‑B.10 / AC‑B.11** is closed: the feature **shipped** in DEV **`09b1c7a7`** (7 files, +323/−12) and the SA **re‑verified it independently** (the shipped source of the 7 changed files was read; the protecting tests were **re‑run** ⇒ **17/17 PASS** on 2026‑12‑18 — `backend/src/modules/memory/__tests__/IncludeWorkerFindings.unit.test.ts` = 12 tests + `IncludeWorkerFindings.it.test.ts` = 5 tests = **E‑6 / E‑7 / E‑8 / E‑9 + the IM‑3 leak test**) ⇒ the two §19 rows move from *"Designed — NOT IMPLEMENTED"* to **Shipped** with the **file:line** evidence. The **4 shipped deviations** of §9 are recorded (the **audit‑payload distinguishability** of §9.5 is the only **NOT IMPLEMENTED** one; the shipped regex is **looser** than the §9.3 UUID; the flag is **mirrored** into both filter objects; the fail‑closed gate is **doubled** — the dispatcher + a `buildFilterSql` throw). The **backlog item F‑M2** is **CLOSED**: the shipped drain runner **manages the QUEUE only** ⇒ the *"claim+process"* runner of §10.2 / §8.2 step 4‑5 / §8.4 is **NOT IMPLEMENTED**, and the deviation is written in the **§19** row of **AC‑B.7**. The **AC‑B sign‑off conditions** are made explicit (the mechanism‑level scope; the knob OFF ⇒ **0 LLM call**; the **14,886** `context_overflow` rows **NOT** re‑queued / re‑enriched — the worker UAT has **not** been run; **D18** — restart the new build before a prod re‑queue; **AC‑B.9** + the HTTP half of **AC‑B.12** stay **DEFERRED by design**). **No code changed**, no test changed, no existing content deleted, **+≤ 250 lines**. |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the technical design in this TDD |
| | ☐ I agree and confirm the technical design in this TDD |

---

## 0. Delta Summary — corrections against the IMPLEMENTATION_PLAN assumptions

The parent plan (§3.5.4) and the Jira description embed six assumptions that direct measurement on prod `sa4e_db` (read-only SELECT, 2026-12-16) proves false or incomplete. This TDD is the **delta**.

| # | Assumption in plan / Jira | Measured reality (2026-12-16) | TDD decision | Section |
|---|---------------------------|-------------------------------|--------------|---------|
| E-1 | *"`task-queue/code-summary.ts` cắt body 4.000 chars → nên context overflow do body quá lớn"* — the assumed fix location | **FALSE.** `code-summary.ts:35` already caps the body at 4,000 chars, and it is the **legacy** path. When the CodeEnrichmentHandler is present the task goes to `enrichSymbol` (`task-dispatch.ts:12-17`); the legacy `processCodeSummary` is only the fallback (`task-dispatch.ts:19-24`). The SA4E-107 path loads the **full** symbol body. | The fix belongs to `backend/src/engine/enrichment/`: `CodeEnrichmentHandler.ts:93-162`, `CodeEnrichmentPromptBuilder.ts:33-40`, `CodeEnrichmentPromptBuilder/token-budget.ts:15,33-47,60-74`, `budget-guard.ts:22-43`. `code-summary.ts` is **not** the root cause and is **not** modified. | §5 |
| E-2 | *"Context overflow = the prompt is simply too big"* (implying: truncate more) | **INCOMPLETE.** The budget is computed with a **char/4 estimator** (`token-budget.ts:33-35`; the same formula in `token-budget-manager.ts:21`). The observed failure: a 32,768-token window, 800 reserved output tokens, and a prompt of **"at least 31,969 input tokens"** — i.e. the estimator said the prompt fit a 29,968-token budget while the real prompt exceeded it by >= 2,001 tokens (~6.7 %). The same wrong number also flips `withinBudget` in `BudgetGuard.check` (`budget-guard.ts:22-39`), so the **map-reduce branch is skipped** and the oversized single-shot prompt is sent. | Fix the **estimator + the routing**, not the truncation amount: a conservative estimator with a safety margin, a measured overhead instead of the hard-coded 2,000, and a runtime re-budget fallback when the provider still answers 400. | §5.3 – §5.5 |
| E-3 | *"Drain 9.378 pending tasks"* | **Correct in total, wrong in ownership.** The snapshot is **9,377** (a live counter: 9,378 → 9,376 → 9,377). Of those, **244 are `VECTOR_EMBEDDING`**, which is owned by **SA4E-467** (IMPLEMENTATION_PLAN.md:905). | 468 drains **TAG_ENRICHMENT 5,222 + CODE_ENRICHMENT 3,911 = 9,133** rows. 467 drains the 244. The two runners filter by disjoint `task_type` sets. | §8 |
| E-4 | *"Xoá các task lỗi để sạch backlog"* (delete the failing rows) | **Rejected.** The failure evidence is the only diagnostic for the 15,372 FAILED rows; `error` is the only populated error column (`error_message` has **0** non-null values). | **No row deletion is introduced by 468.** The overflow class is **re-queued** after the fix; the irrecoverable rows are **dead-lettered** (`dead_lettered_at`) and stay visible in `GET /api/v1/enrichment/failures`. The pre-existing `reconcileOrphans` deletion path is untouched. | §6.5, §7.3 |
| E-5 | *"Retry với backoff"* (assumed to exist) | **FALSE.** `handleTaskError` (`task-lifecycle.ts:74-85`) marks the task FAILED and immediately calls `resetForRetry` — the task returns to PENDING with **no delay**, so a transient provider failure is retried on the very next poll cycle (2 s, `TaskWorkerConfig.ts:46`). | Add a **real backoff** (`next_attempt_at`) with exponential delay + jitter, driven by the error class (§4). | §7.2 |
| E-6 | *"Dedup theo (entry_id, task_type)"* (the current behaviour is sufficient) | **INCOMPLETE.** `create` dedupes on `(entry_id, task_type)` for PENDING/PROCESSING only (`PendingTaskRepositoryWrites.ts:19-35`), so it neither distinguishes a changed payload nor prevents a duplicate once a row leaves PENDING/PROCESSING. Measured: **2 duplicate PENDING `TAG_ENRICHMENT` rows** (5,222 rows / 5,220 distinct `entry_id`) and **no unique constraint at all** on `pending_tasks` besides the PK. | Dedupe on **`(entry_id, task_type, content_hash)`** with a `content_hash` column + a partial unique index, enforced at the DB level as a safety net. | §7.1 |
| E-7 | Baseline 34,564 entries / 9,405 pending / 15,372 failed | **Re-measured**: 34,628 entries · 9,377 pending · 15,372 failed (unchanged). | Every baseline in this TDD is the **2026-12-16 single-snapshot** value in §2. | §2 |
| E-8 | *"Prove the drain on the docker test stack `sa4e-test`"* | **FALSE (SM report, re-verified by the SA on 2026-12-16).** (a) `npm run db:test:config` **fails** with 6 compose interpolation errors — `backend/scripts/db/test-compose.mjs:30-35` spawns `docker compose` **without passing env**, while `backend/docker-compose.yml:4-5,45-46,68-70,105-107` uses `${VAR:?…}`; `backend/secrets/` holds only `.example` files. (b) The test stack **inherits `postgres:15-alpine`** (`docker-compose.yml:65`; `docker-compose.test.yml:19-28` overrides the name / env / ports but **not the image**) ⇒ **no pgvector** and a **different engine** from prod (`pgvector/pgvector:pg16`, PG 16.13). | **USER decision 2026-12-16 ~11:10 (chốt): the UAT does NOT run on the docker test stack.** The UAT is a dedicated database **`sa4e_db_uat`** inside the **prod Postgres instance** ⇒ **the same server as prod** ⇒ PG **16.13** + pgvector **0.8.2** ⇒ **true parity with prod**, seeded with a full `pg_restore` of the prod dump (the real corpus: 15,372 FAILED + 9,378 PENDING). Consequences: every test / drain / drill step targets **`sa4e_db_uat`**; the write path gains a **hard target guard** (the default target is the UAT; prod needs `KB_BACKLOG_ALLOW_PROD=1` + `KB_BACKLOG_BACKUP_VERIFIED=1` + `KB_BACKLOG_ALLOW_WRITE=1`) because the UAT and prod **share the same server**; the deployment order becomes **UAT → QA sign-off → prod**. | §8.3, §16.2a, §16.5, §16.5a |

> **Amendment v1.1 (SA4E-459 wave 0' — post-pilot) — what changed and why.** This TDD was written **before** the code. DEV shipped the fix batch in **`3176df3e`** (lát C) and **`299110e1`** (the pilot fix batch) and the SM verified it **independently** (read the code + measured the DB ⇒ **PASS 7/7**, R1…R7). v1.1 does **two** things and **nothing else**: **(A1…A4) synchronise** the contract with the **shipped** code (§6.5.1, §7.1.3, §8.5, §10.2, §11.2, §11.4, §16.1) — the v1.0 text described the *intent*, but four behaviours shipped with a **different, stricter** shape (the row-level UPDATE, the live-duplicate guard, the `completed_at` clear, the content hash), so a TA review against v1.0 would flag correct code as a "deviation"; **(B1…B5) specify the R7 batch** (§7.4) — resolve the duplicate-live rows → backfill `content_hash` → the partial unique index becomes **effective** (today it is **inert**: every live row has `content_hash = ''` ⇒ "an index exists" ≠ "a dedupe exists"). R7 has **no code yet** — this is the spec DEV implements next. The architecture, the module split, the error hierarchy and every pre-existing section are **unchanged**; every correction carries the marker *"amended v1.1 (SA4E-459 wave 0' — post-pilot)"*. **No existing content was deleted**; superseded statements are **kept and marked**, never removed.

> **Amendment v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — what changed and why.** The **TA review round 1** returned **APPROVED scoped** with **0 BLOCKER**, **2 MAJOR** and **13 MINOR** findings. **None** of them required a change to the shipped code — they are **spec defects** (a wrong runtime, a wrong report shape, a contradictory identifier, a stale number, an ambiguous status). v1.2 therefore changes **text only**: **no code, no test, no other document is touched**, and **nothing that v1.1 stated is deleted** — every replaced statement is **kept and marked `SUPERSEDED (v1.1)`** so the audit trail stays intact. The two MAJOR findings are the two that would have **broken a DEV implementation**:
>
> | Finding | The defect in v1.1 | The v1.2 correction |
> |---------|-------------------|--------------------|
> | **F‑M1** | the R7 aliases were specified with `node scripts/kb-backlog/hash-backlog.mjs …` — but the `.mjs` scripts import `.ts` modules, so **`node` fails with `ERR_MODULE_NOT_FOUND`** (reproduced by the SA on 2026-12-17: `Cannot find module '…/backlog-cli-modes.js' imported from '…/backlog-cli-contract.ts'`) | the alias MUST use **`tsx`** — the **shipped** convention (`backend/package.json:61-67`); the reason is stated **next to the alias** so DEV can not reintroduce `node` |
> | **F‑M2** | §10.2 described `BacklogDrainReport` as the report of a runner that **claims and processes** tasks; the shipped runner **manages the QUEUE** (it re-queues + dead-letters) and the **task EXECUTION stays with the existing `TaskWorker`** (`backlog-drain.ts:20-23`) | §10.2 now carries the **shipped** shape (the old one is **kept and marked SUPERSEDED**, with a field-mapping table); **TA Notes** at §8.2 step 4/5 and §8.4; verification points at §17 / §19 |
>
> The 13 MINOR findings are closed in the same pass (§4.1, §4.3, §6.5.1, §7.2.2, §7.4.1–§7.4.4, §8.3, §8.5, §10.2, §11.2, §11.3, §11.4, §13.4, §17, §18.1, §18.3, §19). The **decisions D14 / D15 / D16 / D17 / D18 stay in force unchanged** — v1.2 only records their current status (D16/Q‑7 is now **USER‑APPROVED 2026‑12‑17**, with the **SM's approval of the concrete PLAN output** still required before the APPLY). The **worker UAT has NOT been run** (USER, 2026‑12‑17) ⇒ the `context_overflow` AC may be signed **only at the re-queue mechanism level** — never as *"the 14,886 entries were re-enriched"*.

> **Amendment v1.3 (SA4E-459 wave 0' — post-R7 / post-R7.1) — what changed and why.** The **R7 batch has SHIPPED** (DEV commits `49718655` + `9d9d9725`) and the **SM has APPROVED the concrete PLAN and the APPLY on the UAT** (`sa4e_db_uat`, 2026‑12‑17) ⇒ the **independent verification is 13/13 PASS** (the row count, the status deltas, the canonical duplicate count, the scope/global hash residual, the `VECTOR_EMBEDDING` isolation, the shape of the 49 dead-lettered rows). **R7.1** (`bace2b23`) fixed **D33**: the probe used to **COMMIT** on the *"no violation"* path and still reported `rolledBack: true` ⇒ false evidence + one unwanted write. v1.3 is therefore a **spec-to-shipped-behaviour** amendment: it **corrects one wrong number** (D28), it **records 3 shipped deviations**, it **re-specifies the probe contract**, it **moves the milestones to their real state** and it **adds one new defect** (D34).
>
> | Item | The defect in v1.2 | The v1.3 correction |
> |------|-------------------|--------------------|
> | **D28** | §7.4.1 / §7.4.2 / §7.4.4 / Appendix A.1 asserted — **SUPERSEDED (v1.2)** — that the **global** residual *"stays at the count of the 467 rows"* (§7.4.1). That **silently assumed** that every live row of 468's two task types sits in the pilot's project. The mutation is **project-scoped** (D‑SEC‑02 — `KB_BACKLOG_PROJECT` is mandatory) ⇒ the **468** rows of 468's two types that live in **other** projects **cannot** be hashed by R7 ⇒ the measured global value after the APPLY is **712**, not 244 | the **scope** number (**0** in the R7 project + scope) and the **global** number (**712**, context only) are **separated everywhere**; the two **measured** breakdown tables (per project / per task type) are inlined as **evidence**; **D28‑b** makes the breakdown a **REQUIREMENT** of the report (`globalLiveRowsWithoutHash` · `globalLiveRowsWithoutHashByProject` · `globalLiveRowsWithoutHashByTaskType` · `globalScope` — the **shipped** field names) |
> | **Deviation 1** | §7.4.3 / §11.4.3 said — **SUPERSEDED (v1.2)** — `KB_BACKLOG_LIMIT` *"bounds the number of **rows touched** per pass"* | the shipped bound is the number of **duplicate GROUPS resolved** per pass (`limitUnit: 'duplicate groups resolved per pass'`) ⇒ **1 group ⇒ exactly 1 row** moves to `FAILED` ⇒ `deadLettered` = the number of resolved groups. The default **10** is **kept** (the measured volume needs several passes) |
> | **Deviation 2** | §7.4.3 / §11.4.3 called — **SUPERSEDED (v1.2)** — `KB_BACKLOG_PROJECT` *"optional for the PLAN"* | it is **required for BOTH modes** — a plan without a scope cannot answer *"how many groups will be resolved in the scope"* ⇒ refuse `KB_BACKLOG_PROJECT_REQUIRED`, **exit 2** |
> | **Deviation 3** | §7.4.4 listed a partial report schema | the report also carries the **global view** + the breakdowns + `candidates{…}` · `nextAttemptRequired` · `groupsResolved` · `hardStopGroups` (all **shipped**) |
> | **D33 / R7.1** | §7.4.5 assumed the probe *rolled back* | the probe now rolls back **unconditionally**, **measures** `rolledBack` and `collisionObserved`, and **fails closed** (`KB_BACKLOG_PROBE_WRITE_LEAK`) before a report is published (§7.4.6) |
> | **D34** | *(not in v1.2)* | the column feature-detect of the dead-letter path is **schema-blind** ⇒ the **fail-closed** contract of 468 is unreliable in a multi-schema environment ⇒ the detect MUST be **schema-aware** (§7.3.4) |
>
> **The decisions D15 / D16 / D17 / D18 stay in force unchanged.** **D14** (the dedupe index is inert on the real data) is **LIFTED in scope** — the R7 APPLY hashed **8,666** rows of the project + scope and the scope residual is **0**; the **global** residual is **712** (D28) and is **explained**, not hidden. **No code, no test and no other document changed**; every replaced statement is **kept and marked `SUPERSEDED (v1.2)`**.

> **Amendment v1.4 (SA4E-459 wave 0' — post-`09b1c7a7` — the QA wave‑0' C‑3 finding + the backlog F‑M2) — what changed and why.** The QA sign‑off report of wave 0' (`documents/SA4E-467/TEST‑REPORT.md`, QA commit `6be8ad3a`) opened the blocking condition **C‑3**: *"TDD §19 still says AC‑B.10 / AC‑B.11 = NOT IMPLEMENTED — but the feature **has shipped** (DEV `09b1c7a7`) and QA re‑ran the tests **17/17 green** ⇒ the spec must be amended, otherwise the two ACs cannot be signed."* The SA **did not take the QA statement on trust**: the shipped source of `09b1c7a7` was read (7 files, +323/−12) and the protecting tests were **re‑run on 2026‑12‑18 ⇒ 17/17 PASS** (`IncludeWorkerFindings.unit.test.ts` = 12 tests · `IncludeWorkerFindings.it.test.ts` = 5 tests — **E‑6 / E‑7 / E‑8 / E‑9 + the IM‑3 leak test**). The finding is **CONFIRMED** ⇒ v1.4 moves the two rows to **Shipped** with the evidence, and records the **4 shipped deviations** of §9 (the audit‑payload distinguishability is the only one that is **NOT IMPLEMENTED**). The same pass closes the backlog item **F‑M2**: the shipped drain runner **manages the QUEUE only** — the *"claim+process"* runner of §10.2 / §8.2 step 4‑5 / §8.4 is **NOT IMPLEMENTED** — and the deviation is now written in the **§19** row of AC‑B.7 (it was already documented in §8.2 / §8.4 / §10.2 / §17.4 / §18.1). v1.4 also makes the **AC‑B sign‑off conditions** explicit (the mechanism‑level scope, the knob OFF ⇒ **0 LLM call**, the **14,886** `context_overflow` rows **NOT** re‑queued / re‑enriched, **D18** — restart the new build before a prod re‑queue, and the two **by‑design DEFERRED** items: **AC‑B.9** + the HTTP half of **AC‑B.12**). **Text‑only**: **no code changed**, **no test changed**, **no requirement dropped**, **no row deleted**; every replaced statement is **kept and marked `SUPERSEDED (v1.3)`**.
>
> | Item | The defect in v1.3 | The v1.4 correction |
> |------|-------------------|--------------------|
> | **C‑3** | the §19 rows of **AC‑B.10 / AC‑B.11** read *"Designed — NOT IMPLEMENTED (no `include_worker_findings` occurrence in `backend/src` today)"* — but the feature **had already shipped** in DEV **`09b1c7a7`** (2026‑12‑17) ⇒ a **spec‑to‑code drift** that blocked the QA sign‑off | both rows are **Shipped**, with the **file:line** evidence + the names of the protecting tests + the **SA's own re‑run (17/17 PASS, 2026‑12‑18)**; the stale wording is **kept and marked `SUPERSEDED (v1.3)`** (§19) |
> | **F‑M2** (the backlog item) | the deviation *"the shipped runner manages the QUEUE, it does **not** claim and **not** process"* was documented in §8.2 / §8.4 / §10.2 / §17.4 / §18.1 but **not** in the **§19** row of **AC‑B.7** ⇒ the backlog item stayed open | the **§19** row of **AC‑B.7** now states the deviation explicitly: the *"claim+process"* runner of §10.2 / §8.2 step 4‑5 / §8.4 is **NOT IMPLEMENTED** (and is not planned) — the shipped runner re‑queues + dead‑letters only (`backlog-drain.ts:113-145`, `:118`) and never calls `claimBatch` and never dispatches to an LLM (`backlog-drain.ts:20-23`; `drain-backlog.mjs:101`) |
> | **The 4 shipped deviations of §9** | *(not in v1.3)* | the shipped code differs from the §9 design in 4 points — the **looser** prefix regex, the **mirrored** flag, the **doubled** fail‑closed gate and the **audit‑payload distinguishability that is NOT IMPLEMENTED** — they are now recorded in §9 and referenced from the §19 rows |
>
> **Two formatting fixes in v1.4 (no content change, no requirement change):** (i) the §9.2 row *"the mandatory companion"* carried the raw `|` characters of the regex inside a table cell ⇒ the row lost its trailing cell in the rendered table ⇒ the two pipes are now **markdown‑escaped** (`\|`); (ii) the §8.3 npm‑alias block was fenced as `json` although it is a **fragment** of `package.json` (not a standalone JSON document) ⇒ the fence is now `jsonc`. Both fixes only restore the **rendering**; the **text** is unchanged.

---

## 1. Introduction

### 1.1 Purpose

Make the KB backlog **drainable** and make the corpus **visible and measurable**, without deleting a single failure record and without relaxing session isolation.

Today the KB has four measured problems:

1. **15,372 FAILED enrichment tasks** (all `CODE_ENRICHMENT`, covering only 369 distinct symbols) — **96.9 %** of them with one identical root cause: a 400 context overflow.
2. **9,377 PENDING tasks** that the worker cannot clear because the dominant failure mode keeps re-creating work.
3. **No backoff** — a transient provider error is retried immediately, on every poll cycle.
4. **82.5 % of the corpus (28,589 rows) is `WORKER_FINDING`** — hidden from every normal search by design, with **no supported way** to retrieve it deliberately.

This TDD specifies the error classification, the root-cause fix for the overflow, the dedupe contract, the backoff + metric, the bounded drain with a proposed target threshold, and the `include_worker_findings` flag with its fail-closed session-isolation rule.

### 1.2 Scope

**In scope**

| # | Item | Traces to |
|---|------|-----------|
| S-1 | A complete error classification of the 15,372 FAILED rows, by the `error` text, with the retryable / terminal verdict and the action for each class | AC-B.1 |
| S-2 | The **root-cause fix** for the context overflow in the SA4E-107 enrichment path — **no row deletion** | AC-B.2, AC-B.3 |
| S-3 | Dedupe on `(entry_id, task_type, content_hash)` enforced by the schema | AC-B.4 |
| S-4 | A real backoff (delay + jitter) for transient failures, plus a backoff metric | AC-B.5 |
| S-5 | Dead-letter semantics via the existing `dead_lettered_at` column (no new `TaskStatus`) | AC-B.6 |
| S-6 | The bounded drain of **TAG_ENRICHMENT 5,222 + CODE_ENRICHMENT 3,911** (the 244 `VECTOR_EMBEDDING` stay with 467) | AC-B.7, AC-B.8 |
| S-7 | A proposed target threshold for the backlog, measured on a single point-in-time snapshot | AC-B.9 |
| S-8 | `include_worker_findings`: an explicit opt-in flag, default = the old behaviour, session isolation **not** relaxed | AC-B.10, AC-B.11 |
| S-9 | A metric CLI + an admin-gated metric endpoint | AC-B.12 |
| S-10 | The file-ownership matrix that lets 467 and 468 land in parallel | — |

**Out of scope**

- The **244** `VECTOR_EMBEDDING` tasks — owned by **SA4E-467** (C-7).
- Any change to the **search ranking / RRF** — SA4E-461.
- The **reranker** (SA4E-469), the **CRAG** (SA4E-470), the **chunking** (SA4E-460).
- Any change to `extension/src/pi-workflow/**` — the worker-findings **writer** stays untouched; 468 only changes the **read** side (C-6).
- The removal of the legacy `knowledge_entries.vector` column — SA4E-467 / a follow-up.
- The `code-summary.ts` 4,000-char cap — it is **not** the overflow source (E-1); the file is not modified by 468.

### 1.3 Technology stack

| Layer | Technology | Version / evidence |
|-------|-----------|-------------------|
| Language | TypeScript (ESM) | `backend/package.json:9` |
| HTTP | Hono | `backend/package.json:63` (`hono ^4.13.14`) |
| DB (prod) | PostgreSQL + `pgvector` 0.8.2 | measured 2026-12-16 |
| DB (alt) | SQLite | `backend/package.json:79-80` |
| DB driver | `pg` ^8.23.0 + a `DatabaseAdapter` abstraction | `backend/package.json:77`, `backend/src/database/adapters/DatabaseAdapter.ts` |
| Embedding | `@huggingface/transformers` ONNX, q8, CPU, 384 dims | `backend/package.json:61`, `EmbeddingBackend.ts:13` |
| Logging | pino | `backend/package.json:80` |
| Tests | vitest 4 + Playwright | `backend/package.json:97,102` |
| Build | `tsc` | `backend/package.json:12` |

**No new runtime dependency is introduced.** The backoff, the dedupe hash, the error classification and the metrics are implemented with the Node built-ins (`node:crypto` for sha256, `node:os` for jitter) and the existing adapter.

### 1.4 Design principles

| # | Principle | Application |
|---|-----------|-------------|
| P-1 | **Never destroy evidence** | No new `DELETE` against `pending_tasks`. Failures become dead-letters, not tombstones. |
| P-2 | **Fix the root cause, not the symptom** | The overflow is fixed in the estimator + the routing (§5), not by truncating more text. |
| P-3 | **Classify before you act** | Every failure is mapped to a class with a verdict (`retryable` / `terminal` / `recoverable_after_fix`) before any bulk operation (§4). |
| P-4 | **Backward compatible by default** | `include_worker_findings` defaults to `false` ⇒ the current behaviour is bit-for-bit unchanged. |
| P-5 | **Fail closed on isolation** | A worker-findings search without a session-shaped prefix is **rejected**, not silently widened. |
| P-6 | **Bounded everything** | Every bulk operation is bounded by `--limit` / `--batch-size`; every retry is bounded by `max_retries` + a delay. |
| P-7 | **Measure, then set the threshold** | The target threshold (§8.5) is derived from the measured arrival rate and the worker capacity, not from a round number. |

### 1.5 Constraints

| # | Constraint | Source |
|---|-----------|--------|
| C-1 | **No writes to prod `sa4e_db` by the SA agent.** Backup already taken by the SM: `backend/backups/sa4e_db_2026-12-16-10-40-49.dump`. | SM instruction |
| C-2 | Guardrails on git / worktree / docker (no `git stash`, `reset`, `checkout --`, `restore`, `clean`, `worktree remove/add`, `rebase`, `merge`, `git add -A`, `commit -a`; no junction/symlink in the repo; no destructive docker volume commands). | `.opencode/rules/sdlc/guardrails.md` |
| C-3 | The drain must be proven on the **UAT database `sa4e_db_uat`** first (a dedicated database inside the **prod Postgres instance** ⇒ the same PG 16.13 engine ⇒ true parity), and prod only after QA signs off. The docker test stack is **not** used. | Jira Scope; USER decision 2026-12-16 ~11:10; §16.2a |
| C-4 | No version bump, no push/tag/merge/publish. | Jira DoD |
| C-5 | Repo standards: files <= 200 lines, functions <= 20 lines, separate models. | `AGENTS.md` |
| C-6 | Do not touch `extension/src/pi-workflow/**` or `backend/src/modules/orchestration/__tests__/McpClientManager.connect-timeout.test.ts`. | SM instruction |
| C-7 | **SA4E-467 owns the 244 `VECTOR_EMBEDDING` tasks.** | IMPLEMENTATION_PLAN.md:905 |
| C-8 | The DDL must be idempotent and must work on **both** PostgreSQL and SQLite. | The memory module supports both engines (`DialectHelper.ts:17-24`) |

### 1.6 References

| Document / source | Location |
|-------------------|----------|
| Parent implementation plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` (§3.5.4, §6, §8) |
| Parallel TDD | `documents/SA4E-467/TDD.md` |
| The overflow root cause | `backend/src/engine/enrichment/CodeEnrichmentHandler.ts:93-162`, `CodeEnrichmentPromptBuilder.ts:33-40`, `CodeEnrichmentPromptBuilder/token-budget.ts:15,33-47,60-74`, `budget-guard.ts:22-43` |
| The context window | `backend/src/modules/memory/llm/context-window.ts:45-72` |
| The task queue | `backend/src/modules/memory/task-queue/` (`models.ts`, `PendingTaskRepositoryWrites.ts`, `PendingTaskRepositoryReads.ts`, `task-lifecycle.ts`, `task-dispatch.ts`, `TaskWorkerConfig.ts`) |
| The search filter pipeline | `backend/src/modules/memory/search-filters.ts`, `engine/search-filter-sql.ts`, `dispatchers/search.ts`, `definitions/search.ts` |
| The worker-findings writers (read-only) | `extension/src/pi-workflow/peer/worker-findings-kb-store-entry.ts:66`, `extension/src/pi-workflow/session-host/temp-kb-kb-mirror.ts:40-43`, `extension/src/pi-workflow/session-host/worker-findings-types.ts:14` |
| The enrichment routes | `backend/src/server/routes/enrichment-status-routes.ts` |

---

## 2. Baseline — corrected measurements (đã đo lại 2026-12-16)

All values are a **single read-only snapshot** of prod PostgreSQL `sa4e_db` taken on 2026-12-16 via `docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -t -A -F "|" -c "<SELECT>"`. **No DML, no DDL and no ANALYZE was issued.**

### 2.1 Corpus

| Metric | Value (đã đo lại 2026-12-16) | Jira (2026-12-15) | Delta |
|--------|------------------------------|-------------------|-------|
| `knowledge_entries` total | **34,631** (snapshot B — SM re-measure; snapshot A was 34,628) | 34,564 | +67 (the corpus is live) |
| `WORKER_FINDING` rows | **28,590 (82.5 %)** (snapshot B; snapshot A was 28,589) | 28,562 | +28 |
| Searchable rows (excluding `WORKER_FINDING` + `WORKER_TASK`) | **5,439 (15.7 %)** (snapshot A) | 16.2 % | ≈ |
| `knowledge_entries.vector IS NOT NULL` | **2,591 (7.5 %)** | 2,591 | = |
| `knowledge_vectors` rows | **0** | 0 | = |
| `knowledge_entries` rows with a NULL / empty `source` | **0** | — | — (every row has a source path) |
| `code_embedding` (the code path, **out of scope**) | **1,462,086** rows, bytea | — | — |

> **Snapshot drift (đã đo lai 2026-12-16).** The corpus is live: the SM re-measured `knowledge_entries` = **34,631** and `WORKER_FINDING` = **28,590** after this TDD's snapshot A (34,628 / 28,589). `knowledge_entries.vector` stays at **2,591**. Every threshold in §8.5 is evaluated against **one** point-in-time snapshot with its timestamp recorded.

### 2.2 Corpus scope / tier mix (measured, đã đo lại 2026-12-16)

| Tier / scope | Rows | Note |
|--------------|------|------|
| WORKING / PROJECT | 31,870 | the bulk of the corpus |
| WORKING / SHARED | 3 | |
| EPISODIC / PROJECT | 262 | |
| SEMANTIC / PROJECT | 2,478 | |
| EPISODIC / SHARED | 2 | |
| SEMANTIC / SHARED | 11 | |
| WORKING / USER | 1 | |
| EPISODIC / GLOBAL | 1 | |
| EPISODIC / SA4E-445 | 1 | |
| **Total** | **34,628** | |

### 2.3 Worker-findings source roots (measured, đã đo lại 2026-12-16)

This is the evidence base for the `include_worker_findings` design (§9).

| Source root | Rows | Distinct session segments |
|-------------|------|---------------------------|
| `temp-kb` | **27,958** | 751 |
| `worker-findings` | **488** | 74 |
| `worker-verdicts` | **143** | 54 |
| **Total (rows with a non-null `source`)** | **28,589** | **765 distinct session segments** |

| Property | Measured value | Consequence |
|----------|----------------|-------------|
| Rows with a NULL/empty `source` among `WORKER_FINDING` | **0** | every worker finding is addressable by a source prefix |
| Rows whose 2nd path segment is a UUID | **28,589 / 28,589 (100 %)** | a session-shaped prefix is well-defined for every row |
| `scope` of the worker findings | **28,589 / 28,589 = `PROJECT`** | the type exclusion (§9.2) is the *only* thing hiding them — not the scope |
| `WORKER_TASK` rows | 0 in the `WORKER_FINDING` type | `WORKER_TASK` is a separate type and is excluded **always** (`search-filters.ts:9-12`) |

**The source formats** (read-only, not modified by 468):

| Root | Format | Built at |
|------|--------|----------|
| `worker-findings` | `worker-findings/<sessionId>/r<round>/<role>/<scopePart>` | `extension/src/pi-workflow/peer/worker-findings-kb-store-entry.ts:66` (the root constant `WORKER_FINDINGS_SOURCE = 'worker-findings'` is at `extension/src/pi-workflow/session-host/worker-findings-types.ts:14`) |
| `temp-kb` | `temp-kb/<sessionId>/<kind>/<id>` | `extension/src/pi-workflow/session-host/temp-kb-kb-mirror.ts:42` (`type = WORKER_FINDING`, `scope = 'PROJECT'`, `tags = 'temp-kb,compaction,<kind>'` at lines 40-43) |
| `worker-verdicts` | `worker-verdicts/<sessionId>/…` | measured; the writer lives in the extension (not modified) |

### 2.4 Task queue (measured, đã đo lại 2026-12-16)

| Metric | Value |
|--------|-------|
| `pending_tasks` PENDING | **9,377** (a live counter: 9,378 → 9,376 → 9,377 over a ~40-minute window) |
| · `TAG_ENRICHMENT` PENDING | **5,222** rows / **5,220** distinct `entry_id` → **2 duplicate rows** |
| · `CODE_ENRICHMENT` PENDING | **3,911** rows / 3,911 distinct `entry_id` |
| · `VECTOR_EMBEDDING` PENDING | **244** rows / 244 distinct `entry_id` → **owned by SA4E-467** |
| **468's drain scope** | **5,222 + 3,911 = 9,133 rows** |
| `pending_tasks` FAILED | **15,372** — **100 % `CODE_ENRICHMENT`**, covering only **369 distinct symbols** (~41.7 rows/symbol) |
| `dead_lettered_at IS NOT NULL` | **0** — the column exists (`migrations/003-pending-tasks.ts:51`) and has never been used |
| `error_message IS NOT NULL` | **0** — the real text lives in `error` |
| FAILED with `retry_count >= max_retries` | **15,080 (98.1 %)** |
| `pending_tasks` unique indexes | **only `pending_tasks_pkey` (id)** — no unique constraint on `(entry_id, task_type)` |

> **Reading note.** The PENDING counter moves while the background worker runs: `scanForUnenrichedSymbols` (`task-dispatch.ts:48-73`) re-creates `CODE_ENRICHMENT` tasks for every symbol whose `enrichment_status` is still empty, and it runs **when the queue is idle**. Any threshold in §8.5 must therefore be evaluated against **one** point-in-time snapshot with its timestamp recorded.

### 2.5 Failure inventory (measured, đã đo lại 2026-12-16)

| Error group | Rows | Share of FAILED | Distinct symbols |
|-------------|------|-----------------|------------------|
| `openai_400_context_overflow` | **14,886** | **96.9 %** | — |
| `symbol_not_found` | **292** | 1.9 % | 292 (one row each) |
| `network_fetch_failed` | **91** | 0.6 % | — |
| `openai_5xx` (HTTP 502 / 504 gateway html) | **53** | 0.3 % | — |
| `timeout` / `llm_timeout` | **49** | 0.3 % | — |
| `invalid_utf8` (NUL byte in the body) | **1** | < 0.1 % | 1 |
| **Total** | **15,372** | 100 % | 369 |

(The full classification, the retry verdicts and the actions are in §4.)

---

## 3. System Architecture

> **No diagram by SM instruction.** The architecture is expressed as a component table + an ordered flow.

### 3.1 Component overview

| Component | New/Modified | Responsibility | Anchor |
|-----------|---------------|----------------|--------|
| `ErrorClassifier` | **new** | Map the raw `error` text to a class + a verdict + an action | §4 |
| `CodeEnrichmentHandler.enrichSymbol` | **modified** | Use the corrected budget; on a 400 context overflow, re-budget once and then fail terminally | §5.3 |
| `TokenBudgetManager` / `token-budget.ts` | **modified** | Conservative estimator + a safety margin + a measured overhead | §5.2 |
| `BudgetGuard.check` | **modified** | Use the same conservative estimator so `withinBudget` is correct and map-reduce actually triggers | §5.2 |
| `PendingTaskRepositoryWrites.create` | **modified** | Dedupe on `(entry_id, task_type, content_hash)`; handle the unique-violation race | §7.1 |
| `PendingTaskRepositoryWrites.claimBatch` | **modified** | Honour `next_attempt_at` (the backoff gate) | §7.2 |
| `PendingTaskRepositoryWrites.markFailed` | **modified** | Write the class + set `next_attempt_at` on a transient failure | §7.2 |
| `PendingTaskRepositoryWrites.resetForRetry` | **modified** | Clear `error` + `dead_lettered_at` + set the backoff date | §7.2 |
| `PendingTaskRepositoryWrites.retryAllFailed` | **modified** | Exclude `dead_lettered_at IS NOT NULL` and the terminal classes | §7.3 |
| `dead-letter.ts` | **new** | The single dead-letter contract (shared with 467 — H-3) | §7.3 |
| `backlog-drain.ts` | **new** | The bounded drain runner for 468's two task types | §8 |
| `corpus-metrics.ts` | **new** | The metric aggregation (per status, per task type, per error class, per root) | §11.2 |
| `parseSearchFilters` / `SearchFilterArgsSchema` | **modified** | Add `include_worker_findings` + the session-prefix validation | §9.2 |
| `buildFilterSql` | **modified** | Lift the `WORKER_FINDING` exclusion only when the flag is set | §9.3 |
| `mem_search` tool schema | **modified** | Advertise the new flag | §9.4 |
| `enrichment-status-routes.ts` | **modified** | Mount the metric endpoint | §11.3 |
| `extension/src/pi-workflow/**` | **NOT modified** | The worker-findings writer stays untouched (C-6) | §9.1 |

### 3.2 End-to-end flow (ordered)

**Flow A — the context-overflow fix (code change, no data change)**

1. `enrichSymbol` (`CodeEnrichmentHandler.ts:93`) resolves the active model and the context window (`:111-116`).
2. The budget is computed with the **corrected** estimator: `BudgetGuard.check` (`budget-guard.ts:22-39`) now uses the conservative token count and the **measured** prompt overhead (replacing the hard-coded 2,000 at `CodeEnrichmentHandler.ts:119`).
3. If `withinBudget` is false ⇒ the **map-reduce** branch (`:136-158`) is taken — the oversized symbol is chunked instead of sent whole.
4. `capTotalPrompt` (`token-budget.ts:60-75`) uses the same corrected estimator, so it truncates when it must — and it now guarantees the total cap (§5.2, defect B).
5. If the provider still answers `400 context_overflow`, the handler **re-budgets once** with half the body budget and retries; on a second overflow it throws a terminal error ⇒ dead-letter (§5.4).

**Flow B — the drain (operations)**

6. The operator runs `npm run kb:backlog:drain:plan` ⇒ the report lists the candidates per task type. (The alias, **not** `npm run kb:backlog:drain -- --dry-run` — see the CLI contract of §8.3.)
7. `npm run kb:backlog:drain:apply` ⇒ the runner claims `TAG_ENRICHMENT` + `CODE_ENRICHMENT` only (§8.2), in bounded batches, with the backoff active. The APPLY mode is still subject to the **three simultaneous conditions** of §8.3.
8. Each outcome is classified (§4): a transient failure is rescheduled with a delay; a terminal failure is dead-lettered; a success is completed.
9. The runner writes the drain report + the metric snapshot (§11.4).

**Flow C — the corpus visibility**

10. A caller invokes `mem_search` with `include_worker_findings: true` **and** a session-shaped `source_prefix`.
11. `parseSearchFilters` validates both (`search-filters.ts:86-97` + the new rule).
12. `buildFilterSql` lifts the `WORKER_FINDING` exclusion **only** in that case (`search-filter-sql.ts:89-95`).
13. The result is audited exactly like a normal search (`dispatchers/search.ts:30`).

### 3.3 Deployment shape

| Aspect | Design |
|--------|--------|
| Process | No new process. The code changes ship with the backend; the drain runs as an offline Node script (`backend/scripts/kb-backlog/`). |
| Container | The existing backend image; the scripts run via `npm run kb:backlog:*`. |
| Database | PG `sa4e_db` (prod) and the UAT database **`sa4e_db_uat`** (a dedicated database inside the **same** prod Postgres instance ⇒ identical engine/parity). The docker test stack is **not** used for this ticket (§16.2a). |
| Blast radius | 2 columns added to `pending_tasks` (`content_hash`, `next_attempt_at`) + 1 partial unique index. **No row is deleted.** |
| Ordering | the code fix (Flow A) **must** land before the re-queue (step 4 of §8.3), otherwise the same 14,886 failures are simply reproduced. |

---

## 4. Error Classification (by `error`) — AC-B.1

### 4.1 The classification contract

Every FAILED row is classified from its raw `error` text by a **pure, ordered** function. The first matching rule wins, so the order is part of the contract.

```typescript
// backend/src/modules/memory/task-queue/error-classifier.ts (new)
export type ErrorClass =
  | 'context_overflow'      // 400 — the prompt exceeded the model context window
  | 'invalid_utf8'          // a NUL byte / invalid UTF-8 in the payload
  | 'symbol_not_found'      // the symbol row no longer exists
  | 'entry_not_found'       // the KB entry no longer exists
  | 'invalid_payload'       // the payload does not match the schema
  | 'invalid_json'          // the payload is not valid JSON
  | 'auth'                  // llm_auth:* — the provider credentials are wrong
  | 'budget'                // budget_error:* — the map-reduce pipeline failed
  | 'rate_limit'            // 429
  | 'provider_5xx'          // 5xx (502 / 504 gateway html included)
  | 'network'               // fetch failed / ECONNRESET / socket hang up
  | 'timeout'               // llm_timeout / timeout
  | 'duplicate_live'        // the R7 resolution — a live duplicate moved to FAILED (amended v1.2)
  | 'unknown';

export type ErrorVerdict = 'retryable' | 'terminal' | 'recoverable_after_fix';

export interface ErrorClassification {
  readonly cls: ErrorClass;
  readonly verdict: ErrorVerdict;
  readonly retryable: boolean;
  readonly action: 'retry_with_backoff' | 'dead_letter' | 'requeue_after_fix';
  readonly backoffMs: number | null;   // null = use the default curve
  readonly reason: string;             // a human-readable, concrete reason
}
```

### 4.2 The classification table (measured, đã đo lại 2026-12-16)

| # | Match rule on `error` | Class | Rows | Share | Verdict | Action | Backoff | Concrete reason |
|---|-------------------------|-------|------|-------|---------|--------|---------|-----------------|
| C-1 | `error LIKE 'OpenAI error: 400%'` and the message contains `maximum context length` | `context_overflow` | **14,886** | **96.9 %** | `recoverable_after_fix` | **requeue after the §5 fix**, then dead-letter the remainder | — | The prompt was 31,969+ input tokens against a 32,768-token window with 800 reserved output tokens; the char/4 estimator let it through (§5.1) |
| C-2 | `error LIKE 'symbol_not_found:%'` | `symbol_not_found` | **292** | 1.9 % | `terminal` | **dead_letter** (already non-retryable at `task-lifecycle.ts:78`) | — | The `symbols` row no longer exists for that id (the 292 ids are all distinct) |
| C-3 | `error LIKE 'fetch failed%'` or the error contains `ECONNRESET` / `socket hang up` | `network` | **91** | 0.6 % | `retryable` | retry with backoff | 5 s → 15 min, exponential + jitter | The HTTP client could not reach the provider (transient) |
| C-4 | `error LIKE 'OpenAI error: 5%'` (HTTP 502 / 504 gateway html) | `provider_5xx` | **53** | 0.3 % | `retryable` | retry with backoff | 5 s → 15 min | The provider / its gateway failed (transient, provider-side) |
| C-5 | `error = 'timeout'` or `error = 'llm_timeout'` | `timeout` | **49** | 0.3 % | `retryable` | retry with backoff | 5 s → 15 min | The LLM call exceeded `llmTimeout` (120,000 ms default, `TaskWorkerConfig.ts:54`) |
| C-6 | `error LIKE 'invalid byte sequence%'` or the error contains `0x00` | `invalid_utf8` | **1** | < 0.1 % | `terminal` | **dead_letter** (+ sanitize the body on the next ingest) | — | A NUL byte in the symbol body; PostgreSQL rejects it as invalid UTF-8 |
| C-7 | `error LIKE 'llm_auth:%'` | `auth` | 0 today | — | `terminal` | dead-letter (already excluded by `retryAllFailed`, `PendingTaskRepositoryWrites.ts:141-143`) | — | The provider credentials are invalid — an operator problem, not a data problem |
| C-8 | `error LIKE 'budget_error:%'` | `budget` | 0 today | — | `terminal` | dead-letter (already excluded by `retryAllFailed`) | — | The map-reduce pipeline failed and the truncated single-shot also failed |
| C-9 | `error LIKE 'invalid_payload%'` / `invalid_json%` | `invalid_payload` / `invalid_json` | 0 today | — | `terminal` | dead-letter (already non-retryable at `task-lifecycle.ts:75-76`) | — | The payload does not match the schema / is not JSON |
| C-10 | `error LIKE 'entry_not_found%'` | `entry_not_found` | 0 today | — | `terminal` | dead-letter (already non-retryable at `task-lifecycle.ts:77`) | — | The KB entry no longer exists |
| C-11 | `error LIKE '%429%'` or `error LIKE 'rate_limit%'` | `rate_limit` | 0 today | — | `retryable` | retry with backoff | 30 s → 15 min (a longer floor than the default) | The provider rate-limited us |
| C-12 | anything else | `unknown` | 0 today | — | `retryable` (once) then `terminal` | retry once, then dead-letter | default curve | Unclassified — retried once, then retained for inspection |
| | **Total** | | **15,372** | 100 % | | | | |

### 4.3 The reference implementation

```typescript
// backend/src/modules/memory/task-queue/error-classifier.ts (new)
import type { ErrorClassification, ErrorClass } from './error-classifier.js';

/** Ordered rules — the first match wins. */
const RULES: Array<{ cls: ErrorClass; test: (e: string) => boolean }> = [
  { cls: 'context_overflow', test: (e) => e.includes('maximum context length') || e.includes('context_length_exceeded') },
  { cls: 'invalid_utf8',     test: (e) => e.includes('invalid byte sequence') || e.includes('0x00') },
  { cls: 'symbol_not_found', test: (e) => e.startsWith('symbol_not_found') },
  { cls: 'entry_not_found',  test: (e) => e.startsWith('entry_not_found') },
  { cls: 'invalid_payload',  test: (e) => e.startsWith('invalid_payload') },
  { cls: 'invalid_json',     test: (e) => e.startsWith('invalid_json') },
  { cls: 'auth',             test: (e) => e.startsWith('llm_auth:') },
  { cls: 'budget',           test: (e) => e.startsWith('budget_error:') },
  { cls: 'rate_limit',       test: (e) => e.includes('429') || e.includes('rate_limit') },
  { cls: 'provider_5xx',     test: (e) => /^OpenAI error: 5/.test(e) || e.includes('502 Bad Gateway') || e.includes('504 Gateway') },
  { cls: 'network',          test: (e) => e.startsWith('fetch failed') || e.includes('ECONNRESET') || e.includes('socket hang up') },
  { cls: 'timeout',          test: (e) => e === 'timeout' || e === 'llm_timeout' },
  // amended v1.2 (F-m9) — IMPLEMENTED IN BATCH R7 — NOT YET SHIPPED.
  { cls: 'duplicate_live',   test: (e) => e.startsWith('duplicate_live') },
];

const VERDICTS: Record<ErrorClass, { verdict: ErrorClassification['verdict']; action: ErrorClassification['action'] }> = {
  context_overflow: { verdict: 'recoverable_after_fix', action: 'requeue_after_fix' },
  invalid_utf8:     { verdict: 'terminal',             action: 'dead_letter' },
  symbol_not_found: { verdict: 'terminal',             action: 'dead_letter' },
  entry_not_found:  { verdict: 'terminal',             action: 'dead_letter' },
  invalid_payload:  { verdict: 'terminal',             action: 'dead_letter' },
  invalid_json:     { verdict: 'terminal',             action: 'dead_letter' },
  auth:             { verdict: 'terminal',             action: 'dead_letter' },
  budget:           { verdict: 'terminal',             action: 'dead_letter' },
  rate_limit:       { verdict: 'retryable',            action: 'retry_with_backoff' },
  provider_5xx:     { verdict: 'retryable',            action: 'retry_with_backoff' },
  network:          { verdict: 'retryable',            action: 'retry_with_backoff' },
  timeout:          { verdict: 'retryable',            action: 'retry_with_backoff' },
  // amended v1.2 (F-m9) — IMPLEMENTED IN BATCH R7 — NOT YET SHIPPED.
  duplicate_live:   { verdict: 'terminal',             action: 'dead_letter' },
  unknown:          { verdict: 'retryable',            action: 'retry_with_backoff' },
};

export function classifyError(error: string | null): ErrorClassification {
  const e = error ?? '';
  const rule = RULES.find((r) => r.test(e));
  const cls = rule?.cls ?? 'unknown';
  const v = VERDICTS[cls];
  return {
    cls, verdict: v.verdict, retryable: v.verdict === 'retryable',
    action: v.action,
    backoffMs: cls === 'rate_limit' ? 30_000 : null,
    reason: describe(cls, e),
  };
}
```

`describe()` produces the concrete, human-readable reason stored next to the dead-letter marker; for example `context_overflow` ⇒ *"the prompt exceeded the model context window (budget estimator under-estimated the token count)"*.

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — `duplicate_live` MUST be added to the `decideDeadLetter` RULES (F‑m9).** The shipped `decideDeadLetter` (`backend/src/modules/memory/task-queue/dead-letter.ts:41-54` — the `RULES` table — and `:100-110` — the pure decision) knows **12** classes; **`duplicate_live` is not one of them**. The R7 batch writes `error_class = 'duplicate_live'` **and** the raw `error` text on the 49 resolved rows ⇒ the **on-read classification** (the `error` text is the source of truth, §4.5) would classify those rows as **`unknown`** ⇒ the materialized `error_class` column would be **overwritten** by `unknown` on the next read ⇒ `failedByErrorClass` would **never show `duplicate_live`** ⇒ the R7 evidence (§7.4.5) would be self-contradictory. ⇒ **the R7 implementation MUST add `duplicate_live` to the `RULES` table** (the rule matches the `error` prefix `duplicate_live`, e.g. `duplicate_live: resolved by R7 — the row with the smaller id was kept`) **and to the `ACTIONS` map** (`dead_letter` ⇒ terminal). **The class is `terminal`**: a resolved duplicate is never retried — it is already dead-lettered by R7‑2 (`dead_lettered_at = now()`), and the `retryAllFailed` eligibility of §4.4 excludes it twice over (the `dead_lettered_at IS NULL` predicate **and** the terminal-class list). **STATUS: IMPLEMENTED IN BATCH R7 — NOT YET SHIPPED.** The v1.1 union (12 classes, no `duplicate_live`) is **SUPERSEDED (v1.1)** and kept above for traceability.

### 4.4 How the classification is consumed

| Consumer | Behaviour |
|----------|-----------|
| `handleTaskError` (`task-lifecycle.ts:74-85`) | replaced by the classifier: a `retryable` verdict ⇒ `markFailed` + `next_attempt_at`; a `terminal` verdict ⇒ `markFailed` + `dead_lettered_at`; a `recoverable_after_fix` verdict ⇒ `markFailed` **without** a backoff (it is re-queued explicitly by the operator after the fix, §8.3) |
| `retryAllFailed` (`PendingTaskRepositoryWrites.ts:134-153`) | the eligible set becomes: `status = FAILED AND dead_lettered_at IS NULL AND error_class NOT IN (terminal classes)` — the terminal exclusion becomes **class-driven** instead of the two hard-coded `LIKE` patterns |
| `GET /api/v1/enrichment/failures` | each row gains `errorClass`, `verdict` and `deadLettered` so an operator can triage without reading the raw text |
| The metric endpoint / CLI | the counts per class (§11.2) |

### 4.5 Terminal-class detection: how it is stored

The classification is **computed on read** from the `error` text (the text is the source of truth) and **materialised on write**: when a task is dead-lettered, the class is stored in a new column `error_class TEXT`.

| Column | Type | Why |
|--------|------|-----|
| `error_class` | `TEXT NULL` | the class at the time of the failure. A NULL means "not classified yet" (the pre-existing 15,372 rows) — the backfill script classifies them once (§11.4) |

The column is **denormalised on purpose**: querying "how many `context_overflow` failures are there" must not require a `LIKE` scan over 15 k rows on every dashboard refresh. The migration backfills it from the same pure function, so the value is always reproducible from `error`.

---

## 5. Root-Cause Fix — Context Overflow (AC-B.2, AC-B.3)

### 5.1 The measured failure

The raw error (verbatim, from a `CODE_ENRICHMENT` FAILED row):

```text
OpenAI error: 400 {"error":{"message":"This model's maximum context length is 32768 tokens. However, you requested 800 output tokens and your prompt contains at least 31969 input tokens, for a total of at least 32769 tokens. ..."}}
```

Decomposing the message against the code:

| Number in the message | Where it comes from | Value |
|----------------------|---------------------|-------|
| "maximum context length is 32768 tokens" | the **discovered** provider window (`ContextWindowDiscovery.getContextWindow()`, `context-window.ts:45-72`) | 32,768 |
| "you requested 800 output tokens" | `reservedOutputTokens`, the default of the `ContextWindowDiscovery` constructor | **800** (`context-window.ts:51`) |
| "your prompt contains at least 31969 input tokens" | the real prompt size | **31,969** |
| "for a total of at least 32769 tokens" | 31,969 + 800 | 32,769 > 32,768 → the provider rejects it |

**The arithmetic that must have held.** The input budget is

```text
inputBudget = contextWindow - reservedOutputTokens - promptOverheadTokens
           = 32768    - 800                  - 2000
           = 29968 tokens
```

(`budget-guard.ts:41-43`; `promptOverheadTokens = 2000` is hard-coded at `CodeEnrichmentHandler.ts:119`.)

And the prompt was allowed through because

```text
estimateTokens(prompt) = ceil(prompt.length / 4) <= 29968
```

(`token-budget.ts:33-35`; the identical formula in `token-budget-manager.ts:21`.)

So the estimator said **<= 29,968** tokens while the provider measured **>= 31,969** tokens — an under-estimate of **at least 2,001 tokens (~6.7 %)**. The estimator is a **character heuristic**, and dense Pega content (long identifiers, escaped XML, base64 data-content blobs, JSON with no whitespace) tokenises at **fewer than 4 characters per token**, which is exactly what the estimator assumes.

### 5.2 The two defects and their fixes

| # | Defect | Evidence | Fix |
|---|--------|----------|-----|
| **A** | **The token estimator is a character heuristic that under-estimates dense content**, so the prompt is allowed through. | `token-budget.ts:15` (`CHARS_PER_TOKEN = 4`), `token-budget.ts:33-35`, `token-budget-manager.ts:21`; the measured gap is >= 6.7 % | **A-1** a conservative ratio **3.0** chars/token by default (instead of 4.0) + **A-2** a **15 % safety margin** applied to every budget + **A-3** an optional **exact tokenizer** when one is available for the active model |
| **B** | **The same wrong number decides the routing.** `BudgetGuard.check` uses `TokenBudgetManager.estimateTokens(context.bodyText)` (`budget-guard.ts:24`) ⇒ `withinBudget` is computed with the under-estimating estimator ⇒ the **map-reduce branch is skipped** and the oversized single-shot prompt is sent (`CodeEnrichmentHandler.ts:132-135` vs `:136-158`). | `budget-guard.ts:22-39`, `CodeEnrichmentHandler.ts:120-158` | **B-1** `BudgetGuard` uses the **same corrected estimator** as the prompt builder, so the two can never disagree; **B-2** the overhead is the **measured** system-prompt size instead of the hard-coded 2,000 |
| **C** | `capTotalPrompt` **cannot guarantee the cap**: it truncates only the **user** message and keeps the system prompt intact (`token-budget.ts:69-74`). When the system message alone exceeds the budget, `userBudget` collapses to the 200-token floor and the total still exceeds the cap. | `token-budget.ts:60-75` | **C-1** the cap is enforced over the **total**, and the system message is truncated (or the build fails loudly) when it alone exceeds the budget |
| **D** | **No runtime recovery**: a 400 context overflow is treated as a generic failure ⇒ `handleTaskError` retries the *same* oversized prompt until `max_retries` ⇒ 41.7 failed rows per symbol. | `task-lifecycle.ts:74-85` + the measured 15,372 / 369 ratio | **D-1** on a 400 context overflow the handler **re-budgets once** (half the body budget) and retries; on a second overflow it throws a **terminal** error ⇒ the task is dead-lettered (§7.3) |
| **E** | **The body is not capped in the failing path.** `code-summary.ts:35` caps at 4,000 chars, but that is the **legacy** path — when the handler is present the task goes to `enrichSymbol` (`task-dispatch.ts:12-17`), which loads the **full** symbol body via `loadSymbolContext` (`CodeEnrichmentHandler.ts:99`). | `task-dispatch.ts:12-24`, `CodeEnrichmentHandler.ts:99` | **E-1** the body is **not** truncated to 4,000 chars (that would destroy the enrichment quality); instead the corrected budget routes the large symbols to **map-reduce**, which is the mechanism designed for them |

> **Explicitly NOT the fix:** changing `code-summary.ts:35` (the 4,000-char cap) has **no effect** on this failure — that code path is not the one that failed. Editing it would be a false fix.

### 5.3 The corrected budget pipeline

```typescript
// backend/src/engine/enrichment/token-estimator.ts (new)
export interface TokenEstimator {
  /** Conservative token count for a text. MUST never under-estimate. */
  estimate(text: string): number;
  /** The ratio actually used — surfaced in the logs so the calibration is auditable. */
  readonly charsPerToken: number;
}

/**
 * Conservative estimator.
 * - CHARS_PER_TOKEN = 3.0 (not 4.0): measured against the 2026-12-16 prod
 *   failure, the char/4 heuristic under-estimated a dense Pega prompt by
 *   at least 6.7 % (31,969 real tokens vs. an estimated <= 29,968).
 * - SAFETY_MARGIN = 0.85: an extra 15 % head-room on top of the ratio.
 * - An exact tokenizer can be injected when one exists for the active model
 *   (e.g. via @huggingface/transformers); it always wins over the heuristic.
 */
export const CONSERVATIVE_CHARS_PER_TOKEN = 3.0;
export const SAFETY_MARGIN = 0.85;

export class ConservativeTokenEstimator implements TokenEstimator {
  constructor(private readonly exact?: { encode(text: string): number[] }) {}
  get charsPerToken(): number { return CONSERVATIVE_CHARS_PER_TOKEN; }

  estimate(text: string): number {
    if (this.exact) return this.exact.encode(text).length;   // exact path
    return Math.ceil(text.length / CONSERVATIVE_CHARS_PER_TOKEN);
  }

  /** The budget actually handed to the prompt builder / the guard. */
  applyMargin(tokens: number): number {
    return Math.floor(tokens * SAFETY_MARGIN);
  }
}
```

**The two consumers are now consistent by construction:**

```typescript
// backend/src/engine/enrichment/budget-guard.ts (modified)
static check(input: BudgetInput, estimator: TokenEstimator): BudgetDecision {
  const overhead = input.measuredPromptOverheadTokens ?? input.promptOverheadTokens;
  const rawBudget = BudgetGuard.computeInputBudget(input.window, overhead);
  const inputBudget = estimator.applyMargin(rawBudget);       // <- the margin is applied ONCE, here
  const estimatedTokens = estimator.estimate(input.digest);   // <- the SAME estimator as the builder
  ...
}
```

```typescript
// backend/src/engine/enrichment/CodeEnrichmentHandler.ts (modified)
const estimator = this.estimator;                             // one instance per handler
const promptOverheadTokens = this.measurePromptOverhead();     // B-2: measured, not 2000
const budgetDecision = BudgetGuard.check(
  { digest: context.bodyText || '', window: windowInfo, promptOverheadTokens, measuredPromptOverheadTokens: promptOverheadTokens },
  estimator,
);
const messages = this.promptBuilder.build(strategy, context, budgetDecision.inputBudget, estimator);
```

**Why the margin is applied once, in the guard.** If the margin were applied in both the guard and the builder, the effective budget would be `0.85 x 0.85 = 0.72` — over-conservative and unnecessary. The guard computes the *authoritative* budget and hands it to the builder, so the two can never disagree. This directly fixes defect **B**.

**The reworked arithmetic for the observed failure** (32,768 window, 800 output, 2,000 overhead):

| Step | Old | New |
|------|-----|-----|
| Raw budget | 29,968 tokens | 29,968 tokens |
| After the safety margin | 29,968 | **25,472** (`0.85 x 29,968`) |
| Character budget implied | 119,872 chars (at 4.0) | **76,417 chars** (at 3.0) |
| For the observed 31,969-token prompt | the estimator said 7,992+ tokens ⇒ **allowed through** | the estimator says `>= 10,656` tokens... and the **routing** now sees `estimatedTokens > inputBudget` ⇒ **map-reduce** |

> The estimator still cannot *know* the exact token count of a foreign provider's tokenizer. That is why the design is **defence in depth**: the conservative ratio + the margin **reduce** the probability, the corrected routing **routes** the large symbols to map-reduce, and the runtime re-budget (**D-1**) **recovers** the residual cases. Each layer alone is insufficient; together they close the observed failure.

### 5.4 Runtime recovery (defect D)

```typescript
// backend/src/engine/enrichment/CodeEnrichmentHandler.ts (modified)
private async callWithOverflowRecovery(
  messages: LLMMessage[], strategy: EnrichmentStrategy, context: SymbolContext, inputBudget: number,
): Promise<string> {
  try {
    return await this.callLLMWithTimeout(messages);
  } catch (err) {
    if (!isContextOverflow(err)) throw err;                 // only the overflow is recovered
    // D-1: re-budget once with half the body budget.
    const halfBudget = Math.max(200, Math.floor(inputBudget / 2));
    this.logger?.warn?.({ strategy, inputBudget, halfBudget }, '[CodeEnrichment] Context overflow — re-budgeting once');
    const retryMessages = this.promptBuilder.build(strategy, context, halfBudget, this.estimator);
    try {
      return await this.callLLMWithTimeout(retryMessages);
    } catch (err2) {
      if (!isContextOverflow(err2)) throw err2;
      // A second overflow is terminal: the symbol cannot be enriched with this
      // window. The task is dead-lettered with a concrete reason (no row is deleted).
      throw new Error('context_overflow_after_rebudget: ' + this.describeOverflow(err2));
    }
  }
}
```

| Rule | Value |
|------|-------|
| Recoveries per task | **exactly 1** (a second attempt costs a full LLM round-trip and still fails on the same window) |
| The re-budgeted body | **half** the input budget; the map-reduce path is *not* re-entered (a map-reduce failure is a different failure mode — §4 C-8) |
| Terminal error text | `context_overflow_after_rebudget: <the provider message>` — the classifier (§4) maps it to `context_overflow` / `terminal` ⇒ **dead-letter** |
| Row handling | the row is **kept**: `status = FAILED`, `error` = the terminal text, `dead_lettered_at` = now (§7.3). **No DELETE.** |

### 5.5 The measure that proves the fix

| # | Check | Expected |
|---|-------|----------|
| F-1 | Re-run the 14,886 `context_overflow` tasks on the **UAT database `sa4e_db_uat`** (seeded with the real corpus) | **0** rows with a `context_overflow` error |
| F-2 | The histogram of the **estimated** vs. the **real** token count over a 200-row sample of the failing symbols | the estimate is >= the real count in 200/200 rows (the estimator must never under-estimate) |
| F-3 | The share of symbols routed to map-reduce | the previously failing symbols are routed to map-reduce (the `withinBudget = false` branch) — measured by the new `kb_enrichment_route_total{route}` metric (§11.2) |
| F-4 | The enrichment quality on a 50-symbol sample (the summary + the pseudo-code are non-empty and plausible) | no regression vs. the pre-fix baseline — the fix must not silently degrade the output by truncating everything |

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the worker UAT has NOT been run (USER, 2026‑12‑17).** F‑1 … F‑4 are the **planned** measurement plan; **none of them has been executed**. ⇒ the AC‑B.2 sign-off is limited to the **re-queue MECHANISM** (the row was re-queued / skipped as designed, the report counters are correct) — **QA must NOT sign *"the 14,886 `context_overflow` entries were re-enriched"*, because no worker run has produced that evidence.** The v1.1 wording did not state this limitation ⇒ it is now explicit (the status of AC‑B.2 in §19 was updated accordingly). The **build-level** estimator check (§11.4.1, D18) does **not** substitute for the worker run either: it proves the **build**, not the **running worker**, and not the **outcome**.

---

## 6. No Row Deletion — the data-handling policy (AC-B.3)

### 6.1 The policy

> **468 introduces no `DELETE` against `pending_tasks`.**

| Class | Rows | What happens to the row |
|-------|------|--------------------------|
| `context_overflow` (14,886) | re-queued after the §5 fix (`retryAllFailed`), then either completed or **dead-lettered** |
| `symbol_not_found` (292) | **dead-lettered** (terminal). The row stays; the operator can still see which symbol it referenced |
| `network` / `provider_5xx` / `timeout` (193) | retried with a backoff; on exhaustion, **dead-lettered** |
| `invalid_utf8` (1) | **dead-lettered**; the body is sanitized on the next ingest so a new task can succeed |
| `unknown` (0) | retried once, then dead-lettered |

### 6.2 Why the rows must be kept

| Reason | Detail |
|--------|--------|
| The `error` text is the only diagnostic | `error_message` has **0** non-null values across all 15,372 rows — the text in `error` is the record |
| The 15,372 rows cover only 369 symbols | 41.7 rows/symbol — the per-symbol failure multiplicity is the signal that reveals the bug (E-2). Deleting the rows destroys the evidence |
| The audit trail matters for the DoD | the Jira acceptance criteria are about *classification and drain*, not about hiding failures |
| `GET /api/v1/enrichment/failures` reads them | `PendingTaskRepositoryReads.listFailedDetailed` (`:79-102`) selects `pt.error as error`; dead-lettered rows stay visible with an added `deadLettered` flag |

### 6.3 The two pre-existing deletion paths — untouched

| Path | Behaviour | 468's stance |
|------|-----------|--------------|
| `reconcileOrphans` (`PendingTaskRepositoryWrites.ts:162-180`) | DELETEs tasks whose `entry_id` / symbol no longer exists | **unchanged** — it is admin-gated and project-scoped at the route level (`enrichment-status-routes.ts:132-150`). 468 does **not** call it automatically as part of the drain, and does **not** extend it |
| `purgeSupersededCompleted` (`PendingTaskRepositoryWrites.ts:188-200`) | DELETEs old COMPLETED rows, keeping the newest per `(entry_id, task_type)` | **unchanged** |

### 6.4 The one bounded deletion that 468 *may* perform — and why it is not needed

The 2 duplicate PENDING `TAG_ENRICHMENT` rows (5,222 rows / 5,220 distinct `entry_id`) could be removed. **468 does not delete them.** They are neutralised by the **new partial unique index** (§7.1): a second create for the same `(entry_id, task_type, content_hash)` is rejected by the DB, and the drain claims each `entry_id` once because the claim is per row and the runner reports the duplicates. Removing them is left to the existing `purgeSupersededCompleted` / `reconcileOrphans` paths (which operate on COMPLETED / orphaned rows, not on PENDING rows).

> This is deliberate: **no row deletion** means no row deletion, including the "harmless" duplicates.

### 6.5 The re-queue procedure (after the §5 fix)

> ⚠️ **amended v1.1 (SA4E-459 wave 0' — post-pilot) — the SQL below is the v1.0 INTENT and is SUPERSEDED by §6.5.1.** The shipped implementation is **row-level** (one `UPDATE` per candidate row, built by `buildSetClause`), not a single bulk `UPDATE … WHERE id IN (…)`; its SET clause additionally clears `completed_at`, writes `error_class` and writes `content_hash`; and the candidate selection is **class-filtered in JS** (the shared pure classifier), not by an SQL predicate. §6.5.1 is the **normative** description of the shipped behaviour.

```sql
-- Bounded, project-scoped, class-aware re-queue. The eligible set is:
--   status = FAILED
--   AND dead_lettered_at IS NULL          (a dead-letter is terminal)
--   AND error_class NOT IN ('symbol_not_found','entry_not_found','invalid_payload',
--                           'invalid_json','invalid_utf8','auth','budget')
-- The terminal exclusion moves from the two hard-coded LIKE patterns
-- (PendingTaskRepositoryWrites.ts:141-143) to the class-driven list (§4.4).
UPDATE pending_tasks
   SET status = 'PENDING', started_at = NULL, error = NULL,
       retry_count = 0, next_attempt_at = NULL
 WHERE id IN (
   SELECT id FROM pending_tasks
    WHERE status = 'FAILED' AND dead_lettered_at IS NULL
      AND error_class = 'context_overflow'
      AND project_id = ?
    ORDER BY id LIMIT ?     -- bounded, default 500 per call (RETRY_ALL_MAX_LIMIT)
 );
```

The statement is issued by the **existing** `retryAllFailed` method (modified), which already enforces `projectScope` (required) and the 500-row bound (`PendingTaskRepositoryWrites.ts:134-153`). 468 only changes the eligible predicate and clears `dead_lettered_at` / `next_attempt_at`.

#### 6.5.1 The shipped re-queue UPDATE (amended v1.1 — SA4E-459 wave 0' — post-pilot)

The re-queue is **row-level**, not a bulk statement: each candidate row gets its **own** `UPDATE`, whose SET clause is assembled by `buildSetClause([...])` so it is identical on **both engines** (SQLite + PostgreSQL).

**The SET clause — verbatim, in the shipped order** (`backend/src/modules/memory/task-queue/PendingTaskRepositoryRequeueRows.ts:149-159`):

```sql
UPDATE pending_tasks
   SET status = ?,                 -- 'PENDING'
       started_at = NULL,
       completed_at = NULL,        -- R3: a non-terminal row must never carry a terminal timestamp
       error = NULL,
       retry_count = 0,
       dead_lettered_at = NULL,
       next_attempt_at = ?,        -- NULL for `context_overflow`; computeBackoff(...) otherwise
       error_class = ?,            -- the class of the row
       content_hash = ?            -- R4: recipe A — the hash of the stored payload
 WHERE id = ?
```

Six columns carry the v1.0 intent unchanged (`status='PENDING'`, `started_at=NULL`, `error=NULL`, `retry_count=0`, `dead_lettered_at=NULL`, `error_class=<the class>`). **Three columns are the v1.1 deltas:**

| # | Column | Value | Why |
|---|--------|-------|-----|
| 3 | **`completed_at`** | **`NULL`** | **R3 (amended v1.1)** — a non-terminal row must never carry a terminal timestamp; the v1.0 SQL omitted this column entirely |
| 7 | `next_attempt_at` | **`NULL` iff `error_class = 'context_overflow'`**, else `computeBackoff(retry_count, {}, now).nextAttemptAt` | the `context_overflow` class gets **no backoff** — retrying the same oversized prompt is pointless; it waits for the **explicit re-queue** after the conservative estimator is deployed (§7.2.2, §11.4) |
| 9 | **`content_hash`** | **the recipe-A hash** | **R4 (amended v1.1)** — the re-queued row must be protected by the partial unique index (§7.1.3, §7.4) |

**The hash — recipe A (amended v1.1).** `computeContentHashFromStored(candidate.payload)` (`content-hash.ts:43-50`) — the stored payload is **parsed** and re-serialized canonically (recursively sorted object keys) before the sha256, so it is comparable with the hashes written by the create path (§7.1.2). **An unparsable payload yields the empty hash `''`** ⇒ the row stays **outside** the partial index (the empty hash is excluded by the index predicate) ⇒ it is **still re-queued** and it is counted in `skippedUnhashable`. The empty hash is **not** the duplicate guard — the guard below is.

**The app-level live-duplicate guard (R2 — amended v1.1).** Before the UPDATE, the re-queue asks the database whether another **LIVE** row already covers the same work (`PendingTaskRepositoryRequeueRows.ts:130-137`):

```sql
SELECT id FROM pending_tasks
 WHERE entry_id = ? AND task_type = ? AND id <> ?
   AND status IN ('PENDING', 'PROCESSING')
 LIMIT 1
```

| Aspect | Decision |
|--------|----------|
| **Where it runs** | **application level**, through the `DatabaseAdapter` — **not** a DB constraint and **not** a transaction-level lock |
| **Why not a DB constraint** | the partial unique index cannot express the guard while the legacy rows carry an empty hash (§7.4.1) — the guard is the **interim** protection until the R7 batch makes the index effective — **amended v1.2 (F‑m8): the guard REMAINS after R7 — it protects the WORK, not the payload** |
| **Engines** | the query is plain ANSI ⇒ it runs on **SQLite and PostgreSQL** alike |
| **On a hit** | the row is **SKIPPED** and `skippedDuplicateLive++` — it is a **data condition, not a system error** (the exit code stays `0`; no refusal, no abort) |
| **Key** | `(entry_id, task_type)` — **not** `(entry_id, task_type, content_hash)`: the guard protects the **work**, not the payload, because the worker would otherwise enrich the same entry twice (2 LLM calls, 2 enrichments) |
| **Self-exclusion / ordering** | `id <> ?` — a row never blocks itself. The terminal rows are dead-lettered **first** (a terminal row is never re-queued anyway); the guard runs **before** the UPDATE; the class filter of the window runs **before** both |

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the guard REMAINS after R7 — it protects the WORK, not the payload (F‑m8).** The v1.1 wording (*"the **interim** protection **until** the R7 batch"*) was wrong: after R7 the guard is **still required**, because the partial unique index only blocks an **exactly identical** `(entry_id, task_type, content_hash)` triple — it says **nothing** about two live rows that cover the **same work** with a **different** payload. Three concrete cases keep the guard alive after R7: **(a)** the **2 self-resolving groups** (§7.4.1 row 7) are **deliberately not resolved** (R7‑6) — two live rows for the same `(entry_id, task_type)` with different payloads ⇒ the index accepts both ⇒ **only the guard** prevents the double enrichment; **(b)** a row whose payload does **not** parse keeps the **empty hash** ⇒ it stays **outside** the index ⇒ the guard is its only protection; **(c)** a row created **after** R7 but **before** the next backfill can still carry an empty hash. ⇒ **the guard is a permanent part of the re-queue path, not a temporary scaffold.** The v1.1 *"interim … until R7"* wording is **SUPERSEDED (v1.1)** and kept above for traceability.

**The class-filtered candidate window (amended v1.1).** The window is scanned in chunks of `SCAN_CHUNK = 500` and **filtered by class inside the loop** (`PendingTaskRepositoryRequeueRows.ts:95-116`): the scan bound is `scanCap = max(limit × 50, 10_000)` (a pass never reads the whole table); the **shared pure classifier** `decideDeadLetter(candidate.error)` (§4.3) decides the class **per row** and the `context_overflow` rows are **skipped inside the loop** while the knob is OFF. **The effect:** the `context_overflow` rows no longer occupy the window ⇒ the "the first 500 candidates contain 457 `context_overflow`" pathology is gone and the transient rows behind them are reachable. **The counters:** `skippedContextOverflow` (the rows left out of the window) + `byClass` (the class distribution of the window) + `scanTruncated` (the scan hit its bound) + `scanned` / `actionable`. **The PLAN/APPLY parity:** the PLAN previews the window with the **same** method (`selectRequeueCandidates`) the APPLY uses ⇒ the preview can never disagree with the run.

---

## 7. Dedupe, Backoff and Dead-Letter

### 7.1 Dedupe on `(entry_id, task_type, content_hash)` (AC-B.4)

#### 7.1.1 The current behaviour and its two gaps

```typescript
// backend/src/modules/memory/task-queue/PendingTaskRepositoryWrites.ts:19-35 (current)
async create(input: CreateTaskInput): Promise<number> {
  const existing = await this.db.getAsync<{ id: number }>(
    `SELECT id FROM pending_tasks WHERE entry_id = ? AND task_type = ? AND status IN (?, ?) LIMIT 1`,
    [input.entry_id, input.task_type, TaskStatus.PENDING, TaskStatus.PROCESSING],
  );
  if (existing) return existing.id;
  ...
}
```

| Gap | Consequence (measured) |
|-----|------------------------|
| G-1: the key does not include the **content** | a task whose payload changed (the symbol body was re-indexed) is **not** re-created while the old one is PENDING ⇒ the enrichment runs against stale content |
| G-2: the key only covers **PENDING/PROCESSING** | once a task is COMPLETED or FAILED, a new create for the same `(entry_id, task_type)` is accepted ⇒ duplicates accumulate. Measured: **2 duplicate PENDING `TAG_ENRICHMENT` rows** (5,222 rows / 5,220 distinct `entry_id`) and **no unique constraint at all** on `pending_tasks` besides the PK |

#### 7.1.2 The new key

| Part | Value | Source |
|------|-------|--------|
| `entry_id` | the KB entry id (or the symbol id for `CODE_ENRICHMENT`) | unchanged |
| `task_type` | `TAG_ENRICHMENT` / `CODE_ENRICHMENT` / `VECTOR_EMBEDDING` | unchanged |
| `content_hash` | **sha256 hex of the canonical payload** | **new** |

**Canonical payload serialization.** The payload is stored as `JSON.stringify(input.payload)` (`PendingTaskRepositoryWrites.ts:30`). The hash must be **stable** under key re-ordering, otherwise two logically identical payloads would hash differently and the dedupe would miss.

```typescript
// backend/src/modules/memory/task-queue/content-hash.ts (new)
import { createHash } from 'node:crypto';

/** Deterministically serialize a value with recursively sorted object keys. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return '{' + entries.map(([k, v]) => JSON.stringify(k) + ':' + stableStringify(v)).join(',') + '}';
}

/** sha256 hex of the canonical payload — 64 lowercase hex chars. */
export function computeContentHash(payload: unknown): string {
  return createHash('sha256').update(stableStringify(payload), 'utf8').digest('hex');
}
```

| Property | Why it matters |
|----------|----------------|
| Recursive key sorting | the payload has nested objects (`{ symbolId, symbolName, symbolKind, projectId, filePath, workspaceType }`); a top-level-only sort would not be stable |
| `undefined` values dropped | `JSON.stringify` already drops them; the helper must match so the hash equals the hash of the stored payload |
| Arrays keep their order | the order of an array is semantically meaningful; it must **not** be sorted |
| UTF-8 | the hash is over the UTF-8 bytes, the same bytes that are stored |

#### 7.1.3 The schema change (idempotent, both engines)

**PostgreSQL** (executed by the new `009-pending-task-backlog.ts` migration, invoked from `pg-schema-ensure.ts` — the same idempotent pattern as `ensurePostgresIndexSchema`, `pg-schema-ensure.ts:22-190`, with the `safeExec` / `IDEMPOTENT_SQLSTATES` filter at `:193-207`):

```sql
-- 009-pending-task-backlog (PostgreSQL). Idempotent.

-- 1) The dedupe key component.
ALTER TABLE pending_tasks ADD COLUMN IF NOT EXISTS content_hash TEXT;

-- 2) The backoff gate.
ALTER TABLE pending_tasks ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ;

-- 3) The materialised error class (§4.5).
ALTER TABLE pending_tasks ADD COLUMN IF NOT EXISTS error_class TEXT;

-- 4) The dedupe constraint — a PARTIAL unique index over the live statuses.
--    Partial because a COMPLETED / FAILED row must not block a new task for
--    the same content (the queue must be re-runnable). NULL content_hash rows
--    (the pre-migration rows that have not been backfilled yet) are excluded
--    so the index can be created even while the backfill is pending.
CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_tasks_dedupe
  ON pending_tasks(entry_id, task_type, content_hash)
  WHERE status IN ('PENDING', 'PROCESSING') AND content_hash IS NOT NULL;

-- 5) The backoff gate lookup (the claim query filters on it).
CREATE INDEX IF NOT EXISTS idx_pending_tasks_next_attempt
  ON pending_tasks(next_attempt_at)
  WHERE status = 'PENDING';

-- 6) The error-class dashboard.
CREATE INDEX IF NOT EXISTS idx_pending_tasks_error_class
  ON pending_tasks(error_class, status);
```

**SQLite** (the same logical columns; SQLite supports partial indexes since 3.8.0, and the wasm build used by the memory module is far newer):

```sql
-- 009-pending-task-backlog (SQLite). The runner probes PRAGMA table_info
-- first because SQLite has no ALTER TABLE ... ADD COLUMN IF NOT EXISTS
-- (same pattern as migrations/003-pending-tasks.ts:11-32).
ALTER TABLE pending_tasks ADD COLUMN content_hash TEXT;
ALTER TABLE pending_tasks ADD COLUMN next_attempt_at TEXT;
ALTER TABLE pending_tasks ADD COLUMN error_class TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_tasks_dedupe
  ON pending_tasks(entry_id, task_type, content_hash)
  WHERE status IN ('PENDING', 'PROCESSING') AND content_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pending_tasks_next_attempt
  ON pending_tasks(next_attempt_at)
  WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_pending_tasks_error_class
  ON pending_tasks(error_class, status);
```

> ⚠️ **amended v1.1 (SA4E-459 wave 0' — post-pilot) — the shipped index predicate is `content_hash <> ''`, not `content_hash IS NOT NULL`.** The DDL that actually landed (`backend/src/modules/memory/migrations/009-pending-task-backlog-ddl.ts:55-64`) and the index that actually exists on the UAT are `CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_tasks_dedupe ON pending_tasks(entry_id, task_type, content_hash) WHERE content_hash <> '' AND status IN ('PENDING', 'PROCESSING');`. The two predicates differ in exactly one case — a row whose hash is the **empty string** `''`. `content_hash IS NOT NULL` would let `''` rows into the index and make them collide with each other; `content_hash <> ''` **excludes** them, so an unparsable payload can never block another row (the SM safety rule). The shipped form is the **normative** one. The two SQL blocks above are kept verbatim for traceability and are superseded by this note.

#### 7.1.4 The create path

```typescript
// backend/src/modules/memory/task-queue/PendingTaskRepositoryWrites.ts (modified)
async create(input: CreateTaskInput): Promise<number> {
  const contentHash = computeContentHash(input.payload);
  const existing = await this.db.getAsync<{ id: number }>(
    `SELECT id FROM pending_tasks
      WHERE entry_id = ? AND task_type = ? AND content_hash = ?
        AND status IN (?, ?) LIMIT 1`,
    [input.entry_id, input.task_type, contentHash, TaskStatus.PENDING, TaskStatus.PROCESSING],
  );
  if (existing) return existing.id;

  try {
    const result = await this.db.runAsync(
      `INSERT INTO pending_tasks (task_type, entry_id, status, payload, content_hash, max_retries, project_id, priority, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ${this.dialect.now()})`,
      [input.task_type, input.entry_id, TaskStatus.PENDING,
        JSON.stringify(input.payload), contentHash,
        input.max_retries ?? 3, input.project_id ?? null, input.priority ?? 0],
    );
    return result.lastInsertRowid as number;
  } catch (err) {
    // The partial unique index is the safety net for a concurrent create.
    if (!isUniqueViolation(err)) throw err;
    const race = await this.db.getAsync<{ id: number }>(
      `SELECT id FROM pending_tasks WHERE entry_id = ? AND task_type = ? AND content_hash = ?
        AND status IN (?, ?) LIMIT 1`,
      [input.entry_id, input.task_type, contentHash, TaskStatus.PENDING, TaskStatus.PROCESSING],
    );
    if (!race) throw err;
    return race.id;
  }
}
```

| Aspect | Decision |
|--------|----------|
| The index is created **before** the backfill | the backfill sets `content_hash` on rows that already exist; the index would reject two rows with the same key ⇒ the backfill must **dedupe first, then set the hash**. The order in §11.4 respects this |
| `content_hash` on the pre-existing rows | the backfill computes it from the stored `payload` with the same `computeContentHash` — but the stored payload is the **raw** `JSON.stringify`, so the hash must be computed over the **parsed** payload (re-serialized canonically) to stay comparable with the new rows |
| The unique-violation detection | `isUniqueViolation(err)` inspects the driver error: PG → `code === '23505'`; SQLite → `message` contains `UNIQUE constraint failed` / `code === 'SQLITE_CONSTRAINT_UNIQUE'` |
| `resetForRetry` / `retryAllFailed` | the row keeps its `content_hash` — the content has not changed, so the dedupe key stays valid |

### 7.2 Backoff (AC-B.5)

#### 7.2.1 The defect

```typescript
// backend/src/modules/memory/task-queue/task-lifecycle.ts:74-85 (current)
export async function handleTaskError(repo, task, err): Promise<void> {
  const nonRetryable = err.message.includes('invalid_json') || ... || err.message.includes('symbol_not_found');
  if (nonRetryable || task.retry_count + 1 >= task.max_retries) {
    await repo.markFailed(task.id, err.message);
  } else {
    await repo.markFailed(task.id, err.message);
    await repo.resetForRetry(task.id);      // <- straight back to PENDING, NO DELAY
  }
}
```

A transient provider failure is therefore retried on the **very next poll cycle** — `baseInterval = 2000` ms (`TaskWorkerConfig.ts:46`), with a `concurrency` of 3 (`:35`). Against a provider that is returning 502/504, that is a hot retry loop that burns the budget and inflates the failure count.

#### 7.2.2 The new policy

| Parameter | Value | Rationale |
|-----------|-------|-----------|
| The gate column | `next_attempt_at TIMESTAMPTZ` | the claim query filters on it; the existing `baseInterval` / `maxInterval` poll cadence stays as the *polling* interval |
| The curve | `delay = min(base * 2^(retry_count), max)` | standard exponential backoff |
| `base` | **5,000 ms** | 2.5x the poll interval — the task is not picked up on the very next cycle |
| `max` | **900,000 ms (15 min)** | bounded; beyond this, a provider outage is an operator problem, not a retry problem |
| Jitter | **±20 %** of the delay | prevents a thundering herd when many tasks fail at the same instant (the 91 `network` failures are correlated) |
| `rate_limit` floor | **30,000 ms** | the classifier overrides the base for a 429 (§4) |
| `context_overflow` | **no backoff** — it is `recoverable_after_fix`, so it waits for the explicit re-queue (§6.5) | retrying the same oversized prompt is pointless |
| Terminal classes | **no backoff** — dead-letter immediately | §7.3 |

```typescript
// backend/src/modules/memory/task-queue/backoff.ts (new)
export const BACKOFF_BASE_MS = 5_000;
export const BACKOFF_MAX_MS = 900_000;
export const BACKOFF_JITTER_RATIO = 0.2;
export const BACKOFF_MIN_MS = 1_000;

export function computeBackoffMs(retryCount: number, options: BackoffOptions = {}): number {
  const base = positive(options.baseMs, BACKOFF_BASE_MS);
  const max = Math.max(positive(options.maxMs, BACKOFF_MAX_MS), BACKOFF_MIN_MS);
  const jitterRatio = clampRatio(options.jitterRatio, BACKOFF_JITTER_RATIO);
  const random = options.random ?? Math.random;
  const exponent = Math.max(0, Math.trunc(Number.isFinite(retryCount) ? retryCount : 0));
  const raw = Math.min(base * Math.pow(2, exponent), max);   // clamp #1 — the ceiling
  const jitter = (random() * 2 - 1) * jitterRatio * raw;
  return clamp(Math.round(raw + jitter), BACKOFF_MIN_MS, max); // clamp #2 — the floor AND the ceiling
}
```

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the final clamp to `max` is part of the contract (F‑m11).** The v1.1 snippet applied only a **lower** clamp (`Math.max(1000, …)`) ⇒ the jitter (applied **after** the ceiling) could push the delay **20 % above** the 15-minute ceiling ⇒ the hard ceiling of §7.2.2 was not actually hard. The **shipped** code clamps **twice** — once on the raw delay (`min(base * 2^n, max)`) and once on the **final** value (`clamp(round(raw + jitter), BACKOFF_MIN_MS, max)`, `backoff.ts:63-72`, documented in the module header `backoff.ts:12-21`). The result still lies inside the ±jitter band around `raw`; at the ceiling the band is `[0.8 * max, max]`. ⇒ **the snippet above is the normative one**; the v1.1 single-clamp snippet is **SUPERSEDED (v1.1)** and kept above for traceability.

**The claim path honours the gate:**

```typescript
// backend/src/modules/memory/task-queue/PendingTaskRepositoryWrites.ts (modified)
async claimBatch(count: number): Promise<PendingTask[]> {
  const candidates = await this.db.allAsync<PendingTask>(
    `SELECT * FROM pending_tasks
      WHERE status = ? AND (next_attempt_at IS NULL OR next_attempt_at <= ${this.dialect.now()})
      ORDER BY priority DESC, created_at ASC LIMIT ?`,
    [TaskStatus.PENDING, count],
  );
  ...
}
```

| Rule | Value |
|------|-------|
| The gate is a **WHERE predicate on the claim**, not a sleep | the worker never blocks; a task in backoff is simply not a candidate |
| `next_attempt_at` is cleared on success and on an explicit re-queue | §6.5 clears it; `markCompleted` clears it |
| The backoff is **per task** | the schedule lives on the row, so it survives a restart |
| The existing `recoverStaleTasks` / `resetAllProcessing` paths must clear `next_attempt_at` | a task that was PROCESSING when the server died is re-queued immediately |

### 7.3 Dead-letter (AC-B.6)

#### 7.3.1 The mechanism

| Rule | Value | Evidence |
|------|-------|----------|
| The status **stays `FAILED`** | `TaskStatus` has exactly **4** values (`models.ts:13-18`) and `aggregateStatusCounts` aggregates exactly those 4 (`PendingTaskRepositoryReads.ts:131-142`). Adding a 5th status would silently break every stats query and every `getStats` consumer | measured + code |
| The marker is the **existing** `dead_lettered_at` column | it already exists (`migrations/003-pending-tasks.ts:51`) and has **0** non-null values — the design was anticipated but never used | measured |
| The error text stays in `error` | `error_message` has **0** non-null values — it is not the column in use | measured |
| The class is stored in `error_class` | §4.5 |
| `retryAllFailed` **excludes** `dead_lettered_at IS NOT NULL` | a dead-letter is terminal by definition | §6.5 |
| `resetForRetry` **clears** `dead_lettered_at` | the row is being revived | §7.2 |

#### 7.3.2 The shared contract (the single source of truth — H-3)

```typescript
// backend/src/modules/memory/task-queue/dead-letter.ts (new) — OWNED BY SA4E-468
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

/**
 * Mark a task as dead-lettered: terminal, retained for inspection, excluded
 * from every retry path. The status stays FAILED (models.ts:13-18).
 */
export async function markDeadLettered(
  db: DatabaseAdapter, taskId: number, errorClass: string, error: string,
): Promise<void> {
  await db.runAsync(
    `UPDATE pending_tasks
        SET status = 'FAILED', error = ?, error_class = ?,
            dead_lettered_at = ${db.getDialect().now()}, next_attempt_at = NULL
      WHERE id = ?`,
    [error, errorClass, taskId],
  );
}
```

| Consumer | How it uses it |
|----------|----------------|
| 468's `handleTaskError` | a `terminal` verdict ⇒ `markDeadLettered` |
| 468's drain runner | a task that fails terminally during the drain ⇒ `markDeadLettered` |
| **467's drain runner** | imports this **same** function (H-3) — the dead-letter SQL exists **once** |

### 7.3.3 The metric for the dead-letter

| Metric | Definition |
|--------|-----------|
| `kb_task_dead_lettered_total{error_class, task_type}` | the number of dead-lettered tasks, per class and per type |

#### 7.3.4 The column feature-detect MUST be schema-aware (amended v1.3 — D34)

> **🚨 D34 (NEW, 2026‑12‑17 — found by the SM while running the 467 integration suite).** The **fail-closed** contract of this section — *"without the marker column there is no dead-letter at all"* (`requireMarkerColumn`, `dead-letter.ts:165-171`) — is **not reliable** in a **multi-schema** environment, because the column feature-detect is **schema-blind**.

| # | The chain | The evidence |
|---|-----------|-------------|
| D34-1 | the PostgreSQL branch of the column detect does **not** filter by `table_schema` | `backend/src/database/dialect/DialectHelper.ts:42-47` — `SELECT column_name as name FROM information_schema.columns WHERE table_name = '<table>'` |
| D34-2 | the dead-letter path uses exactly that query | `backend/src/modules/memory/task-queue/dead-letter.ts:154-159` (`readPendingTaskColumns` → `dialect.columnExistsQuery('pending_tasks')`) |
| D34-3 | ⇒ in a multi-schema IT (`pg-fixture.ts:140-144` creates its own schema + `SET search_path TO <schema>, public`) the detect sees the columns of the **real** `public.pending_tasks` (which *does* have `error_class` / `dead_lettered_at`) ⇒ the detect believes the marker column **exists** ⇒ `requireMarkerColumn` is skipped ⇒ the **fail-closed guard does not fire** ⇒ the **raw** PostgreSQL error leaks instead of the intended message | `dead-letter.ts:165-171` + the IT fixture |

| Aspect | The normative contract (amended v1.3) |
|--------|---------------------------------------|
| The rule | **every** feature-detect MUST be bound to the **current schema**. For PostgreSQL the query MUST add the schema predicate (e.g. `table_schema = current_schema()`); if the schema **cannot be determined**, the column MUST be treated as **MISSING** ⇒ **fail closed** |
| Why | a detect that resolves against *another* schema reports a **false positive** ⇒ the guard silently disables itself ⇒ the ticket's central promise (*"the dead-letter only works once the migration has landed"*) becomes unverifiable |
| The blast radius | **prod** has a single schema (`public`) ⇒ the current behaviour is a **no-op** there ⇒ **not** a blocker of the R7 / R7.1 batches; but **every** multi-schema environment (the IT fixtures included) is affected |
| The ownership | `DialectHelper.ts` + `dead-letter.ts` are **468's** files (H‑3) ⇒ the fix belongs to **468** (**DEV batch R7.2**), **not** to 467 — 467 only consumes the shared dead-letter contract |
| The acceptance | a multi-schema IT that creates a `pending_tasks` **without** the marker columns MUST observe the **fail-closed** message (*"apply the pending_tasks migrations before dead-lettering"*), **not** the raw driver error |

### 7.4 The R7 batch — resolve duplicate-live → backfill `content_hash` → the index becomes effective (amended v1.1 — SA4E-459 wave 0' — post-pilot)

> **Status (amended v1.3): IMPLEMENTED, SHIPPED, APPLIED ON THE UAT — and independently verified.** The R7 batch **shipped** in the DEV commits **`49718655`** (+ `9d9d9725`) and the **SM approved the concrete PLAN and the APPLY on the UAT** (`sa4e_db_uat`, 2026‑12‑17) ⇒ the **independent verification is 13/13 PASS** (§7.4.5, Appendix A.2). **R7.1** (`bace2b23`) fixed **D33** (the probe contract of §7.4.6). The v1.1/v1.2 status line below is **SUPERSEDED (v1.2)** and kept for traceability only.
>
> *SUPERSEDED (v1.2) — **Status: SPECIFIED, NOT IMPLEMENTED.** The R7 batch is a **separate batch** (SM decision **D16**) — it does **not** run inside the current batch and it is **not** part of the shipped `3176df3e` / `299110e1`. DEV implements it **after** this TDD is approved; the SM approves the APPLY before it is executed.*

#### 7.4.1 Why it is needed — the measured evidence (UAT `sa4e_db_uat`, 2026-12-17)

Read-only measurement (the session was forced to `default_transaction_read_only = on` before any statement; only `SELECT` was issued; the full transcript is in **Appendix A.1**):

| # | Fact | Measured value |
|---|------|----------------|
| 1 | the live rows (`PENDING` / `PROCESSING`) | **9,427** (all `PENDING`, 0 `PROCESSING`) |
| 2 | the live rows with **no** `content_hash` (`NULL` or `''`) | **9,427** — **100 %** of the live rows |
| 3 | the live rows **covered** by the partial index (`content_hash <> ''`) | **0** ⇒ the index is **INERT** |
| 4 | the index itself | `idx_pending_tasks_dedupe` **exists** with the shipped predicate `WHERE content_hash <> '' AND status IN ('PENDING','PROCESSING')` |
| 5 | the live groups on `(entry_id, task_type, canonical_hash)` | 9,378 distinct groups ⇒ **49 collision groups / 98 rows** (the max group size is **2**) |
| 6 | the live groups on `(entry_id, task_type)` — **the DB-column measurement** | 9,376 distinct groups ⇒ **51 groups / 102 rows** carry more than one live row |
| 7 | the **self-resolving** groups (different payload ⇒ different hash ⇒ no collision after the backfill) | **2** — `658491\|TAG_ENRICHMENT` (ids 1228780 / 1228781) and `658661\|TAG_ENRICHMENT` (ids 1228916 / 1228917) |
| 8 | the unparsable payloads | **0** (every live payload parses ⇒ every live row can be hashed) |
| 9 | the live rows **in 468's scope** (the default task-type scope of R7 = `TAG_ENRICHMENT` + `CODE_ENRICHMENT`, C‑7) | **9,183** live (`CODE_ENRICHMENT` **3,960** + `TAG_ENRICHMENT` **5,223**); the remaining **244** live rows are `VECTOR_EMBEDDING` — **SA4E‑467's**, **not** in R7's scope |
| 10 | the canonical groups **in 468's scope** | **9,134** distinct `(entry_id, task_type, canonical_hash)` groups |
| 11 | the canonical collisions **in 468's scope** | **49 groups / 98 rows** — **all** of them `CODE_ENRICHMENT` |

> **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the grouping key of the resolve phase is the CANONICAL HASH computed by Node, NOT the DB column (F‑m2).** The resolve phase groups the live rows by **`(entry_id, task_type, canonical_hash)`**, where `canonical_hash` is computed **in Node** with **recipe A** of `content-hash.ts` (`sha256(stableStringify(JSON.parse(payload)))`, `computeContentHashFromStored`) — **never** by the `content_hash` **column**, which is **empty on 100 % of the live rows** until the backfill runs (row 2 of this table) ⇒ a column-based grouping would put **all 9,427** live rows into one bucket per `(entry_id, task_type)` and would resolve **legitimate work**. **Two measurements, two purposes — they are NOT contradictory:**
>
> | Measurement | Key | Value | What it answers |
> |------------|-----|-------|-----------------|
> | **the DB-column groups** | `(entry_id, task_type, content_hash='')` | **51 groups / 102 rows** | *"how many live rows would the (still inert) DB index see as a duplicate?"* — the raw data shape **before** the backfill |
> | **the canonical groups** | `(entry_id, task_type, canonical_hash)` — the Node-computed recipe-A hash | **49 groups / 98 rows** | *"which live rows are **really** the same work?"* — the **normative** key of the resolve phase |
>
> The difference (**51 − 49 = 2**) is exactly the **2 self-resolving groups** (row 7): their two rows have **different** payloads ⇒ different canonical hashes ⇒ after the backfill the index accepts **both** ⇒ they must **not** be resolved (R7‑6). **⇒ the number that the R7 batch resolves is 49, and `remainingDuplicateGroups` is counted with the SAME canonical key (F‑m2).** The v1.1 wording that left the two numbers side by side without naming the key is **SUPERSEDED (v1.1)**.

> **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the R7 scope and the scope-corrected expectations (F‑m3).** The **default** task-type scope of the R7 commands is **`TAG_ENRICHMENT`, `CODE_ENRICHMENT`** (C‑7) — exactly the two types of 468. ⇒ **the 244 `VECTOR_EMBEDDING` live rows are OUT of scope**: they belong to **SA4E‑467**, and their `content_hash` is written by **467's own re-queue path** — **R7 must not touch them and must not count them**. The two levels of measurement are both kept, so the global context is not lost:
>
> | Scope | live rows | canonical groups | canonical collisions | the residual after R7 (the **scope** field) |
> |-------|-----------|------------------|---------------------|-----------------------------|
> | **468's scope** (the R7 default) | **9,183** | **9,134** | **49 groups / 98 rows** (all `CODE_ENRICHMENT`) | **0** ✔ — **measured** |
> | **all live rows, every project** (context only — the **global** field) | **9,427** | **9,378** | 49 groups / 98 rows | **712** — **measured**, D28 |
>
> After the R7 batch, **in 468's scope**: `resolvedDuplicates = **49**` (one row per resolved group ⇒ **49** rows move to `FAILED`), the live rows drop from **9,183** to **9,134** (9,183 − 49), and **every** remaining live row in scope carries a non-empty hash ⇒ the **scope** residual is **0** (measured). The **global** context is a **different number** and it is **712** (measured after the APPLY, 2026‑12‑17) — the report MUST carry **both**, so the two numbers are never confused (the same rule as the per-type breakdown of §8.1).
>
> **⚠️ amended v1.3 (D28) — the v1.2 global figure was WRONG; it is SUPERSEDED (v1.2).** The v1.2 §7.4.1 / §7.4.2 / Appendix A.1 wording asserted that the global residual *"stays at the count of the 467 rows"*. That sentence **silently assumed** that every live row of 468's two task types sits in the pilot's project. The R7 mutation is **project-scoped** (D‑SEC‑02 — `KB_BACKLOG_PROJECT` is mandatory, §7.4.3) ⇒ the rows of 468's two types that live in **other** projects **cannot** be hashed by R7 ⇒ they keep the empty hash. The **measured** global residual after the APPLY is **712**, decomposed as follows (**measured on the UAT, not inferred**):
>
> | Measured quantity | Value |
> |------------------|-------|
> | the **global** residual — the shipped `globalLiveRowsWithoutHash` field | **712** |
> | of which: the `VECTOR_EMBEDDING` live rows owned by **SA4E‑467** | **244** |
> | of which: the rows of 468's two types that live in a **different** project | **468** |
> | the **scope** residual of the R7 project + scope — the shipped `liveRowsWithoutHash` field | **0** ✔ |
>
> **The measured breakdown — by project** (the shipped `globalLiveRowsWithoutHashByProject` field):
>
> | `project_id` | the live rows without a hash |
> |--------------|-----------------------------|
> | `168fda0c9e4c` | **404** |
> | `22b039993db3` (the R7 project) | **244** |
> | `default` | **1** |
> | `(null)` (the shipped `NULL_PROJECT_KEY`) | **63** |
> | **total** | **712** |
>
> **The measured breakdown — by task type** (the shipped `globalLiveRowsWithoutHashByTaskType` field):
>
> | `task_type` | the live rows without a hash |
> |-------------|-----------------------------|
> | `CODE_ENRICHMENT` | **373** |
> | `TAG_ENRICHMENT` | **95** |
> | `VECTOR_EMBEDDING` | **244** |
> | **total** | **712** |
>
> **⇒ the two numbers are complementary, not contradictory:** the **scope** residual is **0** (the R7 project + the two types of 468 are fully hashed) and the **global** residual is **712** (the rows R7 is **not allowed** to touch: the 467 rows + the 468 rows of 468's types that live in other projects). The rule from now on: **a residual number MUST carry its scope** — the scope number and the global number are never merged, never reconciled by assumption, and never forced to match.

> **"An index exists" ≠ "a dedupe exists".** The unique index is present in the catalogue, but because **every** live row carries `content_hash = ''` and the predicate excludes the empty hash, the index protects **nothing** today: a duplicate live row can still be inserted without a `23505` violation. That is the exact gap R7 closes.

**Why the backfill cannot run first.** If the backfill wrote the hashes while the 49 duplicate groups were still live, the `UPDATE` would **touch the index** ⇒ PostgreSQL would raise a **unique violation** (`23505`) on the colliding rows ⇒ the backfill aborts. The order is therefore **mandatory**:

> **(1) resolve duplicate-live → (2) backfill `content_hash` → (3) the index becomes effective.**

(This is the v1.0 rule of §7.1.3 — *"the backfill must dedupe first, then set the hash"* — and the order in §11.4 respects it. It is restated here because it is the **whole** point of R7.)

#### 7.4.2 The rule for a duplicate row (tất định — deterministic)

> **⚠️ Approval status (amended v1.2 — D16 / Q‑7): USER‑APPROVED 2026‑12‑17.** The **direction** (the rule below) is approved by the **user**. The **second gate remains**: the **SM must still approve the concrete PLAN output** (`npm run kb:backlog:hash:plan` on the UAT) **before** the APPLY is executed — the approval is **per run**, on the real plan, not a blanket green light. The spec below is written so DEV can implement it; the approval is a **gate**, not a design change.

| # | Rule | Value |
|---|------|-------|
| R7-1 | **Keep exactly one live row per collision group** | the survivor is the row with the **smaller `id`** (equivalently: the **older** row — the `created_at` order and the `id` order agree on the UAT, see Appendix A.1). The rule is **deterministic** — never random, never "the newest" |
| R7-2 | The **other** rows are moved to `FAILED` | `status = 'FAILED'` + `error_class = 'duplicate_live'` + `dead_lettered_at = now()` + `error` = a human-readable description of the resolution |
| R7-3 | **The row is KEPT — never deleted** | TDD §6 / E-4 forbids the deletion of a failure row ⇒ the audit trail is preserved and the operator can still see which entry was duplicated |
| R7-4 | **The row count of `pending_tasks` does not change** | only the `status` of the duplicate rows changes ⇒ `COUNT(*) FROM pending_tasks` is invariant ⇒ the batch is provably non-destructive |
| R7-5 | The survivor keeps its `id` and its payload | the survivor is then hashed normally (§7.4.3) and becomes protected by the index |
| R7-6 | The 2 **self-resolving** groups are **not** touched | their two rows have **different** payloads ⇒ different hashes ⇒ they are **not** a collision ⇒ the index accepts both. Resolving them would destroy legitimate work |
| R7-7 | The resolution is **idempotent** | a second pass finds no collision group (the survivors are unique, the losers are no longer live) ⇒ `resolvedDuplicates = 0` on the second pass |

**Expected outcome on the UAT (measured) — amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1), in the R7 default scope (`TAG_ENRICHMENT` + `CODE_ENRICHMENT`, C‑7):** **49** rows move to `FAILED` (`error_class = 'duplicate_live'` + `dead_lettered_at = now()`, R7‑2), the live rows of the scope drop by **49**, and **every** remaining live row of the scope receives a non-empty hash ⇒ the index covers the whole scope ⇒ the dedupe is finally real. **The global counters (context only):** the live rows of the whole table drop by **49**; the **global** residual is **712** (measured after the APPLY — D28), **not** the count of the 467 rows: the R7 mutation is **project-scoped** (D‑SEC‑02) ⇒ the **468** rows of 468's two types that live in **other** projects keep the empty hash, exactly like the **244** `VECTOR_EMBEDDING` rows of SA4E‑467 (whose hash is written by 467's own re-queue path). **The total `COUNT(*) FROM pending_tasks` stays 110,590** (R7‑4). *The v1.1 sentence ("**49** rows move to `FAILED` … **9,427 − 49 = 9,378** live rows remain") is **SUPERSEDED (v1.1)** — it mixed the global live count with the scope and did not name the scope.*

> **⚠️ amended v1.3 (D28) — the ACTUAL APPLY outcome (measured) and the SUPERSEDED (v1.2) global figure.** The APPLY ran on the UAT (`sa4e_db_uat`, 2026‑12‑17) with `KB_BACKLOG_TARGET_DB=sa4e_db_uat` · `KB_BACKLOG_PROJECT=22b039993db3` · `KB_BACKLOG_TASK_TYPE=TAG_ENRICHMENT,CODE_ENRICHMENT` · `KB_BACKLOG_LIMIT=49` · `KB_BACKLOG_ALLOW_WRITE=1` · `KB_BACKLOG_BACKUP_VERIFIED=1` · **no** `KB_BACKLOG_ALLOW_PROD` (a verified backup was taken first) ⇒ the report returned `resolvedDuplicates 49` · `hashedRows 8.666` · `remainingDuplicateGroups 0` · `budgetExhausted false` · `duplicateLiveTasks 0` · the **scope** residual **0** · `failedByClass {duplicate_live: 49, invalid_utf8: 1}`. The **live** counters drifted between the read-only measurement of §7.4.1 and the APPLY (the corpus moves — §8.6): the projected **9,183 → 9,134** became the measured **8.715 → 8.666** for the project's two types. The **stable** facts are the count of rows moved (**49**), the count of rows hashed (**8,666**) and the row-count invariant (**110,590**); the live counter is a point-in-time value. The v1.2 sentence — *"the global residual stays at the count of the 467 rows"* — is **SUPERSEDED (v1.2)**: the measured global value is **712** (§7.4.1, D28).

#### 7.4.3 The R7 CLI contract (K1 / K2 / K3)

**The two new aliases** (K1 — the flag lives **inside** the alias string; npm ≥ 11.12.0 swallows a flag that follows a single `--`, so `npm run x -- --flag` is **never** used): `"kb:backlog:hash:plan": "tsx scripts/kb-backlog/hash-backlog.mjs --dry-run"` and `"kb:backlog:hash:apply": "tsx scripts/kb-backlog/hash-backlog.mjs --apply"`.

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the alias MUST use `tsx`, never `node` (F‑M1).** The backlog scripts import `.ts` modules ⇒ the alias MUST use **`tsx`** (the **shipped** convention, `backend/package.json:61-67`); **`node` fails with `ERR_MODULE_NOT_FOUND`**. Reproduced by the SA on 2026‑12‑17 (`node scripts/kb-backlog/backlog-metrics.mjs`): `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '…/task-queue/backlog-cli-modes.js' imported from '…/task-queue/backlog-cli-contract.ts'` — Node resolves the **compiled** `./x.js` specifier of the TypeScript sources, and only `tsx` maps it back to the `.ts` file. The same `tsx` prefix is already used by every **shipped** `kb:backlog:*` alias (§8.3). **This must be honoured before DEV implements R7** — with `node` the CLI of AC‑B.13 fails on the very first run. **The v1.1 text (`node scripts/kb-backlog/hash-backlog.mjs --dry-run` / `--apply`) is SUPERSEDED (v1.1) and kept for traceability only.**

| Command (K1) | Mode | Env (K2) / knobs | Exit code | Output |
|--------------|------|------------------|-----------|--------|
| `npm run kb:backlog:hash:plan` | **PLAN** — **read-only**, the mode is **fixed to PLAN** (exactly like `kb:backlog:metrics`); an apply signal ⇒ refuse, exit `2`, `KB_BACKLOG_MODE_CONFLICT`, **zero writes** | `KB_BACKLOG_PROJECT` (**REQUIRED for the PLAN too** — amended v1.3, deviation 2) · `KB_BACKLOG_LIMIT` (**default 10** — the **duplicate groups resolved per pass** — amended v1.3, deviation 1) · `KB_BACKLOG_TASK_TYPE` · `KB_BACKLOG_HASH_PROBE=1` (opt-in, §7.4.6) | `0` ok · **`2` refused** (`KB_BACKLOG_REFUSED` / `KB_BACKLOG_PROJECT_REQUIRED` / `KB_BACKLOG_MODE_CONFLICT` — **every** failure, incl. a failed query, is routed through `refuse()`) | the **plan** (§7.4.4) |
| `npm run kb:backlog:hash:apply` | **APPLY** | `KB_BACKLOG_MODE=apply` · `KB_BACKLOG_PROJECT` (**required** — the mutation is project-scoped, D‑SEC‑02) · `KB_BACKLOG_LIMIT` (**default 10** — the **duplicate groups resolved per pass**; **1 group ⇒ exactly 1 row** moves to `FAILED` — amended v1.3, deviation 1) · `KB_BACKLOG_TASK_TYPE` · **`KB_BACKLOG_ALLOW_WRITE=1`** · **`KB_BACKLOG_BACKUP_VERIFIED=1`** · the target allow-list | `0` ok · `1` partial · **`2` refused** (`KB_BACKLOG_REFUSED` / `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING` / `KB_BACKLOG_PROJECT_REQUIRED` / `KB_BACKLOG_PROBE_WRITE_LEAK`) | the **report** (§7.4.4) |

> **⚠️ amended v1.3 — the 2 shipped deviations of the CLI contract (verified `file:line`).** The v1.2 table is **SUPERSEDED (v1.2)** on these two points; the shipped behaviour is the normative one from now on.
>
> | # | The v1.2 wording | The shipped behaviour (the deviation) | Evidence |
> |---|-----------------|--------------------------------------|----------|
> | **Deviation 1** | **SUPERSEDED (v1.2)** — *"`KB_BACKLOG_LIMIT` … the **rows per pass**"* and *"`KB_BACKLOG_LIMIT` bounds the number of **rows touched** per pass"* | the bound is the number of **duplicate GROUPS resolved** per pass ⇒ **1 group ⇒ exactly 1 row** is moved to `FAILED` (the group has 2 live rows; the survivor stays live, the victim is dead-lettered) ⇒ the report's `deadLettered` == the number of resolved **groups** == the number of rows moved | `backend/scripts/kb-backlog/hash-backlog.mjs:62-63` (the comment *"The bound of ONE pass — the number of duplicate GROUPS resolved (default 10)"*) · `:102` (`limitUnit: 'duplicate groups resolved per pass'`) · `backlog-hash-report-builder.ts:54-55` (`remaining = max(0, duplicates.length - budget)`; `budgetExhausted = duplicates.length > budget`) · `:63` / `:94` / `:135-136` (`deadLettered = input.budget`) · `backlog-hash-runner.ts:32/:55` (`budget = min(limit, duplicates.length)`) · `backlog-hash-groups.ts:94` (`pickMovedRows` ⇒ the victim of a 2-row group) |
> | **Deviation 2** | **SUPERSEDED (v1.2)** — *"`KB_BACKLOG_PROJECT` (**optional** for the PLAN)"* | the project scope is **REQUIRED for BOTH modes**: a plan without a scope cannot answer *"how many groups will be resolved in the scope"* ⇒ refuse `KB_BACKLOG_PROJECT_REQUIRED`, **exit 2**, **zero writes** | `backend/scripts/kb-backlog/hash-backlog.mjs:71-77` (the comment *"The project scope is REQUIRED for the PLAN as well: the mutation is project-scoped (D‑SEC‑02)…"*) · `backend/src/modules/memory/task-queue/backlog-cli-guards.ts:31` (`MISSING_PROJECT: 'KB_BACKLOG_PROJECT_REQUIRED'`) |

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the exit code `1 = a query failed` is NOT reachable (F‑m4).** The shipped plumbing routes **every** error through `refuse()` (`backend/scripts/kb-backlog/lib/kb-backlog-errors.mjs:32-37`), which prints one reason line and calls `process.exit(2)`; the generic code is `KB_BACKLOG_REFUSED` (`backlog-cli-guards.ts`). ⇒ the R7 commands use **`2`** for every refusal — the v1.1 wording *"`1` a query failed"* is **SUPERSEDED (v1.1)** and kept for traceability only. **Two consequences for DEV:**
> 1. a **unique violation** (`23505`) raised while the backfill writes the hashes is **not** yet mapped ⇒ the R7 implementation MUST map it explicitly to **`KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING`** (**exit 2**, the pass is **rolled back**, zero writes survive the rollback);
> 2. **`pg_indexes` is NOT admissible as the evidence** that the dedupe works — a catalogue row is a **schema** fact, not a **behaviour** fact. The evidence is a **real `INSERT` that fails with the real `23505`** (§7.4.5, AC‑B.13.3).

**The three simultaneous APPLY conditions** are **identical** to the existing 468 commands (§8.3) — the mode alone never authorises a write: (1) the **target DB allow-list** (`current_database()` = `sa4e_db_uat`; prod `sa4e_db` only with `KB_BACKLOG_ALLOW_PROD=1` **and** a verified backup) → `KB_BACKLOG_WRONG_DATABASE` / `KB_BACKLOG_PROD_NOT_ALLOWED`; (2) the **write guard** `KB_BACKLOG_ALLOW_WRITE=1` → `KB_BACKLOG_WRITE_NOT_ALLOWED`; (3) the **backup guard** `KB_BACKLOG_BACKUP_VERIFIED=1` → `KB_BACKLOG_BACKUP_NOT_VERIFIED`.

**The per-pass bound (amended v1.3 — deviation 1).** `KB_BACKLOG_LIMIT` bounds the number of **duplicate GROUPS resolved** per pass (the shipped `limitUnit: 'duplicate groups resolved per pass'`) — **the v1.2 wording *"bounds the number of rows touched per pass"* is SUPERSEDED (v1.2)**; the default for the R7 commands is **10** ⇒ **no mass-update in a single pass**. **1 resolved group ⇒ exactly 1 row** is moved to `FAILED` (the group holds 2 live rows: the survivor stays live, the victim is dead-lettered) ⇒ the report's `deadLettered` == the number of resolved **groups** == the number of rows moved. The bound is resolved **per command**: the re-queue / the drain keep **500** (§8.3, §11.4), the R7 hash commands default to **10**. An explicit `KB_BACKLOG_LIMIT` overrides both. At the measured volume (49 duplicate groups to resolve, 8,666 rows to hash) the batch is therefore **iterative**: the report tells the operator how many passes remain (`nextAttemptRequired`). **Measured on the UAT:** `KB_BACKLOG_LIMIT=10` ⇒ resolved **10** / remaining **39** / hashed **8.627** / `budgetExhausted=true`; `KB_BACKLOG_LIMIT=1000` ⇒ resolved **49** / remaining **0** / hashed **8.666** / `budgetExhausted=false` ⇒ **the default 10 needs several passes** ⇒ the default **10** is **kept** (the *"no mass-update in a single pass"* spirit of the design).

> **Correction to the SM's rationale (fact, not design):** the existing backfill migration's default is **`DEFAULT_BACKFILL_LIMIT = 20_000`** with a `BACKFILL_BATCH = 200` UPDATE chunk (`009-pending-task-backlog-backfill.ts:20`, `009-pending-task-backlog.ts:31`) — **not** 10. The R7 default of **10** is therefore a **new, stricter** bound chosen by the SM for R7 (R7 also resolves the duplicates first, which the migration never did), **not** "the same number as the backfill migration". The decision (default **10**) stands; the rationale is restated accurately here so the TA review does not flag a false premise.

**The machine-readable refusal codes** — the shipped `BACKLOG_ERROR_CODES` (`backlog-cli-guards.ts:23-33`) is reused **verbatim** and **not renumbered**: `KB_BACKLOG_MODE_CONFLICT` (an apply signal on a fixed-PLAN command) · `KB_BACKLOG_WRONG_DATABASE` (the measured `current_database()` is not the expected target) · `KB_BACKLOG_PROD_NOT_ALLOWED` (prod without `KB_BACKLOG_ALLOW_PROD=1`) · `KB_BACKLOG_WRITE_NOT_ALLOWED` · `KB_BACKLOG_BACKUP_NOT_VERIFIED` · `KB_BACKLOG_PROJECT_REQUIRED` (**a PLAN *or* an APPLY without `KB_BACKLOG_PROJECT`** — amended v1.3, deviation 2; the v1.2 description said *"an APPLY without…"* and is **SUPERSEDED (v1.2)**) · `KB_BACKLOG_MIGRATION_MISSING` (`pending_tasks` lacks `content_hash` / `next_attempt_at` / `error_class` / `dead_lettered_at`) · `KB_BACKLOG_FIX_NOT_DEPLOYED` (the conservative estimator `sa4e-468/3.0/0.85` is not in the build ⇒ exit **3**) · `KB_BACKLOG_REFUSED` (the generic fallback of `refuse()`) — all of them exit **2**. **Two codes are added:**

| Code | When | Exit |
|------|------|------|
| **`KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING`** | **NEW — the APPLY stopped because a collision group could not be resolved safely in this pass** (e.g. the survivor's hash is empty ⇒ the index would still reject the update, or the group has more than 2 live rows) ⇒ **the pass is rolled back** and the operator must re-run | 2 |
| **`KB_BACKLOG_PROBE_WRITE_LEAK`** (amended v1.3 — R7.1) | **NEW — the probe refused to publish its report because its OWN evidence was not consistent**: a probe transaction did **not** roll back, or a write survived the probe (the counts or the hashes of the probed rows moved) ⇒ the report would be **FALSE** evidence ⇒ the run is **refused** and **no report is published** (§7.4.6) | 2 |

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — a group with **>2 live rows is a HARD STOP** (F‑m13).** The v1.1 remedy (*"the operator must re-run"*) does **not** converge: a re-run meets the **same** group and stops again ⇒ an infinite refusal loop. The v1.2 rule is: **a group with more than 2 live rows is a HARD STOP requiring manual intervention — the batch is NOT retried automatically.** The R7 implementation MUST refuse that group with `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING` (**exit 2**), roll the pass back, and report the group's ids so the operator can triage it by hand (the v1.1 wording *"the operator must re-run"* is **SUPERSEDED (v1.1)**). The measured UAT data contains **no** such group (the max group size is **2** — Appendix A.1), so the rule is a **safety net**, not a routine path.

#### 7.4.4 The R7 report / plan schema

The **PLAN** is read-only and **must** print the concrete plan (the SM reads it before approving the APPLY). Every field is present in **both** modes:

| Field | Type | Meaning |
|-------|------|---------|
| `mode` | `"PLAN" \| "APPLY"` | the resolved mode |
| `scanned` | number | the live rows read in this pass |
| `hashed` / `hashedRows` | number | the rows whose `content_hash` was (or would be) written |
| `unhashable` / `unhashableRows` | number | the rows whose payload does not parse ⇒ the hash stays `''` (the row stays outside the index) |
| `resolvedDuplicates` | number | the duplicate **GROUPS** resolved in this pass — **1 group ⇒ exactly 1 row** moved to `FAILED` with `error_class = 'duplicate_live'` (in PLAN: the rows that **would** be moved) |
| `remainingDuplicateGroups` | number | the collision groups still unresolved **after** this pass — counted with the **canonical** key of §7.4.1 (the Node-computed recipe-A hash), **not** with the `content_hash` column (amended v1.2 — F‑m2) |
| `budgetExhausted` | boolean | `true` when the number of duplicate groups in the scope exceeded the per-pass bound (§7.4.3, deviation 1) |
| `nextAttemptRequired` | boolean | `true` when groups remain ⇒ **the batch must be run again** |
| `duplicateLiveTasks` | number | the collision groups (the §11.2 metric) — the **same canonical key** |
| `liveRowsWithoutHash` | number | **the SCOPE** residual — the live rows still outside the index, **in the R7 project + scope** (measured after the APPLY: **0**). The **global** figure is a **different field** — see `globalLiveRowsWithoutHash` below (amended v1.3 — D28). The v1.2 wording — *"the global value stays at the count of the 467 rows"* — is **SUPERSEDED (v1.2)** |
| `globalScope` | object | the **global** view of the live set (every project, every task type): `liveRows` · `canonicalGroups` · `duplicateGroups` · `duplicateRows` · `multiRowEntryGroups` · `selfResolvingPairs` · `hardStopGroupCount` · `hardStopGroups` — the shipped `ScopeSummary` (**D28‑b**) |
| `globalLiveRowsWithoutHash` | number | **the GLOBAL** count of the live rows without a hash — **every project, every task type** (measured after the R7 APPLY: **712** — D28). It is **context only** ⇒ it MUST **not** be reconciled with the scope residual by assumption (**D28‑b**) |
| `globalLiveRowsWithoutHashByProject` | object | the **global** residual **broken down by `project_id`** (the shipped `NULL_PROJECT_KEY` = `(null)` for a NULL project) — the report MUST carry it so the residual is **explained**, not merely reported (**D28‑b**) |
| `globalLiveRowsWithoutHashByTaskType` | object | the **global** residual **broken down by `task_type`** (**D28‑b**) |
| `candidates` | object | the candidate window: `scanned` · `actionable` (the duplicate groups in the scope) · `skippedContextOverflow` · `scanTruncated` (== `budgetExhausted`) · `byClass` (the per-class candidate counts) |
| `groupsResolved` | array | the per-group resolution detail of this pass (the group key, the survivor id, the moved row ids) |
| `hardStopGroups` | array | the groups with **>2 live rows** — the **HARD STOP** of §7.4.3 (a manual triage; the pass is refused **before** any write) |
| `deadLettered` | number | the rows moved to `FAILED` in this pass == the number of resolved **groups** (deviation 1) |
| `measuredAt` | ISO-8601 string | the snapshot timestamp (§8.6) |
| `engine` | object | the measured database + the server version + the resolved endpoint (§8.3) |
| `limit` / `limitUnit` | number / string | the per-pass bound + its unit — the shipped `limitUnit` is **`'duplicate groups resolved per pass'`** (deviation 1) |
| `probe` | object | the probe evidence (§7.4.6) |

**The PLAN output must answer three questions explicitly** (the SM's approval gate): **how many rows will be hashed** → `hashed`; **how many collision groups will be resolved** → `resolvedDuplicates` (+ `remainingDuplicateGroups`); **how many rows will be moved to `FAILED`** → `resolvedDuplicates` (one row per resolved group, per R7‑2). **Since v1.3 it must answer a fourth question (D28‑b): how much of the residual is OUT of the R7's reach** → `globalLiveRowsWithoutHash` + `globalLiveRowsWithoutHashByProject` + `globalLiveRowsWithoutHashByTaskType` + `globalScope`. A report that carries only the scope residual is **incomplete** — the reader cannot tell whether a non-zero global residual is a scope artefact or a data problem.

#### 7.4.5 The acceptance criteria for the dedupe (AC-B.13)

> **QA has not yet signed off this block** — it is **new** in v1.1 and it complements the existing §19 AC list. **Since v1.3 every criterion carries the MEASURED result** (the SM's independent verification, UAT `sa4e_db_uat`, 2026‑12‑17 — 13/13 PASS, Appendix A.2).

| # | Criterion | How it is proven | The **measured** result (UAT, 2026‑12‑17) |
|---|-----------|-----------------|--------------------------------------------------|
| AC-B.13.1 | `duplicateLiveTasks = 0` after the batch | `npm run kb:backlog:metrics` on the UAT ⇒ `queue.duplicateLiveTasks = 0` | **0** ✔ — the canonical, **global** duplicate count |
| AC-B.13.2 | the residual (the **scope** one) is **0** after the batch — **or** the residual rows are **explained** in the report | the **scope** residual in the R7 project + scope must be **0**; a non-zero residual must be **explained** by the report (it is **not** an abort condition — see A4) | the **scope** residual = **0** ✔ — and the **global** residual = **712** is **explained** by the two breakdowns of §7.4.1 (**D28‑b**) |
| AC-B.13.3 | the index **really blocks** a duplicate | **deliberately** insert a live row that duplicates `(entry_id, task_type, content_hash)` ⇒ the `INSERT` must fail with the **real** error code **`23505`** (PostgreSQL `unique_violation`) ⇒ the raw driver error is captured in the evidence. **The proof is a real INSERT on the UAT that is expected to fail — NOT `pg_indexes`** (a catalogue row is not a behaviour) | **PROVEN** — `errorCode 23505` · `constraint idx_pending_tasks_dedupe` · detail `Key (entry_id, task_type, content_hash)=(410806, CODE_ENRICHMENT, aaeed3d2…) already exists`; after the **ROLLBACK** both rows still carry `content_hash = ''` ⇒ **0 write** (§7.4.6) |
| AC-B.13.4 | the evidence is **real UAT data** | the transcript of the failing `INSERT` + the post-batch metric snapshot, both against `sa4e_db_uat`; **no** claim is accepted from `pg_indexes`, from a unit test alone, or from the prod catalogue | the transcript is the **probe** (PLAN / an independent rolled-back probe) on `sa4e_db_uat` + the post-APPLY snapshot — **never** `pg_indexes` |
| AC-B.13.5 | the row count is invariant | `COUNT(*) FROM pending_tasks` is **unchanged** by the batch (the duplicates are moved, never deleted) — the before/after counts are both in the evidence | **110.590 → 110.590** ✔ — and the 49 moved rows carry the **correct shape**: `error_class='duplicate_live'` + `dead_lettered_at` NOT NULL + `completed_at` NULL + an `error` that starts with `duplicate_live` (**0** rows with a wrong shape) |

> **The two limitations of the AC‑B.13 sign-off (amended v1.3).** (i) The `23505` proof comes from the **probe** — a **rolled-back** transaction (the PLAN, a group that is still live, or an independent rolled-back probe of the SM). It does **not** come from `pg_indexes`, and it does **not** come from a committed write: after the ROLLBACK both probed rows still carry `content_hash = ''` ⇒ **0 write** survived the proof. (ii) The HTTP surface `GET /api/v1/enrichment/backlog-metrics` is still **DEFERRED** (**AC‑B.12**) ⇒ **the CLI is the only surface** of the R7 evidence.

#### 7.4.6 The probe contract (R7.1 — the fix of D33)

> **Why this section exists (amended v1.3).** The v1.1/v1.2 spec assumed that the probe *"always rolls back"*. The shipped R7 probe did **not**: it re-threw only when the index **really** rejected the write ⇒ on the *"no violation"* path the transaction **COMMITTED** its probe write **and** the report still claimed `rolledBack: true` ⇒ **false evidence + one unwanted write** (**D33**). R7.1 (`bace2b23`) fixed the root cause: every probe transaction now goes through **`runRolledBackTransaction`**, and the report **measures** what happened.

| # | The rule (the normative contract) | The shipped implementation |
|---|-----------------------------------|------------------------------|
| P-1 | **The probe ROLLS BACK UNCONDITIONALLY** — also when no violation happens. There is **no** *"no violation ⇒ commit"* path | `backlog-hash-tx.ts:66-130` (`runRolledBackTransaction`): **SQLite** issues the explicit `BEGIN` → the callback → the `ROLLBACK` **always** (the error is caught, never re-thrown) · **PostgreSQL / MySQL** (client-scoped) throw the **`FORCED_ROLLBACK`** sentinel at the **end** of the callback ⇒ the adapter always takes its **ROLLBACK** branch and **never** reaches its `COMMIT` |
| P-2 | **`rolledBack` is MEASURED, never hardcoded** | `backlog-hash-tx.ts:124-130` (`issueRollback` ⇒ `true` **only** when the `ROLLBACK` statement really succeeded) · `backlog-hash-probe.ts:83` (`rolledBack = executedExperiments(update, insert).every(e => e.rolledBack)`) |
| P-3 | **`collisionObserved` is MEASURED and is `true` only for a real unique violation of the dedupe index** — not for any other unique constraint | `backlog-hash-probe.ts:66` (`update.collisionObserved \|\| insert.collisionObserved`) · `backlog-hash-errors.ts:91-95` (`isDedupeIndexViolation` ⇒ the driver code is `23505` / `SQLITE_CONSTRAINT*` **AND** the constraint identifies the dedupe index) |
| P-4 | **Fail-closed BEFORE the report is built** — if `rowsAfter ≠ rowsBefore` **OR** `liveWithoutHashAfter ≠ liveWithoutHashBefore` **OR** the hash of a probed row changed ⇒ the probe **refuses** with **`KB_BACKLOG_PROBE_WRITE_LEAK`**, **exit 2**, and **NO report is published** | `backlog-hash-probe-guard.ts:27-34` (`isProbeLeak` — the 3 invariants) · `:37-49` (`assertNoLeak`) · `:52-63` (`assertRolledBack`) · `backlog-hash-probe.ts:64-65` (**fail-closed before** the report is assembled) · `backlog-cli-guards.ts:45` (the new code — **no** new class in the 468 taxonomy) |
| P-5 | The report tells the **2 states apart explicitly** | `backlog-hash-probe-guard.ts:66-80` (`probeReason`) + the `reason` field of the report |
| P-6 | The probe is **opt-in** (`KB_BACKLOG_HASH_PROBE=1`) and **read-only** in the PLAN mode | `hash-backlog.mjs:67` · `backlog-hash-probe.ts:53` (the probe is OFF ⇒ the report says so) |

> **⚠️ amended v1.3 — the 3rd invariant is HARDENING that has SHIPPED (it is stronger than the v1.2 spec).** The v1.2 §7.4.5 only required *"the counts do not move"*. The shipped guard also checks **the hash of the probed rows themselves** (`backlog-hash-probe-guard.ts:33`) ⇒ a probe that changed a hash without changing a count is caught too. **The v1.2 wording is therefore SUPERSEDED (v1.2)** — the normative contract is the 3-invariant guard above.

**The 2 states of the probe (the report MUST distinguish them).**

| State | The report fields | What it means |
|-------|-------------------|---------------|
| **(a) the violation happened** | `collisionObserved: true` + the **real** `driverCode` (e.g. `23505`) + the **real** `constraint` + the **real** `message` + `rolledBack: true` | the dedupe index **rejected** the duplicate ⇒ the AC‑B.13.3 proof; the transaction was rolled back ⇒ **0 write** |
| **(b) no violation happened** | `collisionObserved: false` + `driverCode: null` + `rolledBack: true` + a `reason` that **explains** it | the index had **nothing to reject** (the group was already resolved / there is no duplicate group in the scope) ⇒ **this is NOT a failure of the index** and MUST NOT be reported as one |

> **The measured state after the R7 APPLY (the SM ran the PLAN with `KB_BACKLOG_HASH_PROBE=1` on the UAT, read-only, exit 0):** `probe.enabled = true` · `probe.attempted = **false**` · `probe.collisionObserved = **false**` · `probe.driverCode = **null**` · `probe.constraint = **null**` · `probe.rowsBefore → rowsAfter = 0 → 0` · `probe.liveWithoutHashBefore → After = 0 → 0` · `probe.rolledBack = false` · `probe.reason = *"no duplicate group exists in the scope — the index is already effective"*. ⇒ **the probe did not touch the DB at all** (there is no duplicate group left in the scope) ⇒ this is the **correct state after the APPLY**, **not** an error — and the **13/13 verification still passes** after the probe ⇒ **0 write** (§7.4.6, Appendix A.2). (`rolledBack = false` is **correct** here: no transaction was opened ⇒ there was nothing to roll back; the flag is **measured**, not hardcoded.)

**The 2 small deviations of the DEV implementation (shipped — the spec must match).**

| # | The deviation | The consequence for the spec |
|---|---------------|------------------------------|
| PR-1 | On **SQLite** the reported `constraint` is the **column list** (`pending_tasks.entry_id, pending_tasks.task_type, pending_tasks.content_hash`), **not** the index name | the sentence *"the constraint is `idx_pending_tasks_dedupe`"* is **only true on PostgreSQL**. The matcher accepts **both** shapes (`backlog-hash-errors.ts:77-81` — `isDedupeIndexConstraint`) ⇒ the AC‑B.13.3 evidence must be read as *"the constraint identifies the dedupe index"*, and the **exact** string depends on the engine |
| PR-2 | The **INSERT** experiment only runs when the group is **still collidable** (≥2 live rows) — `isCollidableNow` (`backlog-hash-probe-experiments.ts:107-119`) | in the **APPLY** flow the group was just resolved (the victim is `FAILED` ⇒ outside the partial-index predicate) ⇒ the probe **does not** manufacture a collision ⇒ the `23505` proof of AC‑B.13.3 is taken from the **PLAN** (a group that is still live) or from an **independent rolled-back probe** (the SM's own) |

---

## 8. The Backlog Drain (AC-B.7, AC-B.8, AC-B.9)

### 8.1 The scope (and the exclusion)

| Task type | Rows (đã đo lại 2026-12-16) | Owner |
|-----------|------------------------------|-------|
| `TAG_ENRICHMENT` | **5,222** (5,220 distinct `entry_id`) | **SA4E-468** |
| `CODE_ENRICHMENT` | **3,911** | **SA4E-468** |
| **468's drain scope** | **9,133** | |
| `VECTOR_EMBEDDING` | **244** | **SA4E-467** — **not** drained by 468 (C-7) |

Both drain runners filter **explicitly** by `task_type`; neither uses a type-agnostic "drain all pending" query.

> **Cross-ticket note — the 581 re-embed tasks (SA4E-467, §4.6.5).** The 2,591 legacy vectors split into **2,010 ONNX** and **581 `sin-hash-fallback`** rows (measured on the full population, 2026-12-16 ~13:40). 467 re-embeds the 581 by **re-enqueueing** `VECTOR_EMBEDDING` tasks ⇒ the `VECTOR_EMBEDDING` PENDING count **temporarily becomes 244 + 581 = 825** during that window. This does **not** affect 468:
> - 468 **never** claims a `VECTOR_EMBEDDING` row (the explicit `task_type` filter above) — the 581 are drained by **467**;
> - the §8.5 threshold is evaluated on **468's two types only** (`pending_tasks` PENDING **of 468's types** ≤ 100), so the 581 do not move the verdict;
> - the **global** counters (`queue.byStatus`) **do** include the 581 ⇒ the metric endpoint must always expose the per-type breakdown (`queue.pendingByType`, `queue.byStatusAndType`) so the two windows are never confused. The §11.2 metric set already provides both.

### 8.2 The drain algorithm

| # | Step | Detail |
|---|------|--------|
| 1 | **Pre-flight** | the overflow fix (§5) must be deployed, otherwise the re-queue reproduces the same failures. The runner **verifies the build** by checking a config/version marker and refuses to run when the fix is absent (exit code 3, `KB_BACKLOG_FIX_NOT_DEPLOYED`) |
| 2 | **Classify the FAILED rows** | every FAILED row is classified (§4) and the terminal ones are dead-lettered **before** the re-queue |
| 3 | **Re-queue the recoverable rows** | the bounded, class-aware `retryAllFailed` (§6.5), in 500-row calls, project-scoped |
| 4 | **Drain the PENDING rows** | the runner claims in bounded batches (`--batch-size`, default 50) with the backoff active (`--concurrency`, default 2) and processes them through the **existing** dispatch path (`task-dispatch.ts:9-42`) |
| 5 | **Classify each outcome** | success ⇒ completed; transient ⇒ `next_attempt_at`; terminal ⇒ dead-lettered |
| 6 | **Report** | the drain report: per task type, claimed / completed / failed / dead-lettered / deferred, plus the error-class histogram and the remaining backlog (§11.4) |

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — steps 4 and 5 describe the WORKER's behaviour, not the runner's (F‑M2).** **TA Note:** the task EXECUTION stays with the existing **`TaskWorker`**; the runner manages the **QUEUE** — it does **not** claim or process tasks; `concurrency` is **REPORTED, not used**. The shipped runner (`backend/src/modules/memory/task-queue/backlog-drain.ts:20-23`) states it in its own header: *"The task EXECUTION is NOT duplicated here: the PENDING rows are claimed and processed by the existing `TaskWorker` (the single dispatch path). This runner manages the QUEUE — it dead-letters the terminal rows and re-queues the recoverable ones."* ⇒ the shipped `runBacklogDrain` (`:103-149`) calls **`repo.retryAllFailedDetailed(...)`** in a bounded loop (it re-queues + dead-letters); it **never** calls `claimBatch` and **never** dispatches to an LLM. The `concurrency` knob is therefore a **reported / accepted-but-unused** input — it is echoed in the CLI header but it does **not** parallelise anything in the runner (the shipped `BacklogDrainOptions` has **no** `concurrency` field at all, `:35-48`). **The behaviour shipped is SAFER than the v1.1 text** — it does **not** duplicate the dispatch path, so there is no second LLM caller and no second failure mode. **The v1.1 steps 4/5/6 are SUPERSEDED (v1.1)** and kept above for traceability; §10.2 now carries the **shipped** report shape.

### 8.3 The drain command contract

| Command (K1 — the alias) | Mode | Env (K2) | Exit code |
|-----------------------|------|----------|-----------|
| `npm run kb:backlog:drain:plan` | **PLAN** (default) | `KB_BACKLOG_MODE=plan` | 0 = the report was produced; **2 = refused**; 3 = the overflow fix is not deployed. *(amended v1.2 — F‑m4: the exit code **1** is **not** reachable — every failure is routed through `refuse()` ⇒ exit 2; the v1.1 wording "1 = a partial failure" is SUPERSEDED (v1.1))* |
| `npm run kb:backlog:drain:apply` | **APPLY** | `KB_BACKLOG_MODE=apply` | as above — **only** when the three conditions of §8.3 hold |
| `npm run kb:backlog:requeue:plan` | **PLAN** | `KB_BACKLOG_MODE=plan` | 0 / **2** |
| `npm run kb:backlog:requeue:apply` | **APPLY** | `KB_BACKLOG_MODE=apply` | 0 / **2** |
| `npm run kb:backlog:metrics` | **read-only — mode cố định PLAN** (never writes) | *(no MODE env — the mode can not be changed; `KB_BACKLOG_MODE=apply` ⇒ refuse, exit 2, `KB_BACKLOG_MODE_CONFLICT`, zero writes)* | 0 |

**The knobs (K3 — a flag, usable when `node` is invoked directly; each has an env equivalent):**

| Knob | Env equivalent | Effect |
|------|----------------|--------|
| `--limit N` | `KB_BACKLOG_LIMIT` | The bounded batch count — **the unit differs per command family**: for **`kb:backlog:hash:*`** it bounds the **duplicate GROUPS resolved per pass** (default **10** — deviation 1, §7.4.3); for **`kb:backlog:requeue:*` / `kb:backlog:drain:*`** it bounds the **ROWS** (default **500**, max **500** — §8.3 / §11.4). The two families are **distinct commands** and their limits are **not** interchangeable |
| `--batch-size N` | `KB_BACKLOG_BATCH_SIZE` | The claim batch size (default 50) |
| `--concurrency N` | `KB_BACKLOG_CONCURRENCY` | The parallelism (default 2) |
| `--task-type TAG_ENRICHMENT\|CODE_ENRICHMENT` | `KB_BACKLOG_TASK_TYPE` | Repeatable on the CLI; defaults to **both** of 468's types |
| `--project <projectId>` | `KB_BACKLOG_PROJECT` | The project scope — **required** for every mutation |
| `--allow-prod` | `KB_BACKLOG_ALLOW_PROD=1` | Permit the prod target `sa4e_db` |
| `--i-have-a-backup` | `KB_BACKLOG_BACKUP_VERIFIED=1` | The backup-verified signal (replaces the old flag) |

> **⚠️ CLI contract — npm ≥ 11.12.0 (SM incident, 2026-12-16 ~15:40).** On the SM's machine **`npm run <script> -- --flag` swallows every flag**: the script receives `argv = []` (the SM proved it with an argv probe: `npm run probe -- --dry-run` ⇒ `[]`; `npm run probe -- -- --dry-run` ⇒ `["--dry-run"]`). ⇒ **Every command in this TDD is expressed as an `npm run` alias (K1), never as `npm run <script> -- --flag`** — otherwise DEV implements a CLI that silently runs in its default mode and QA cannot verify it.
>
> | Channel | Example | When |
> |---------|---------|------|
> | **K1 — the `package.json` alias** (canonical) | `npm run kb:backlog:drain:apply` | always, via `npm run` — **immune** to the npm bug (the flag lives inside the script string, npm never parses it) |
> | **K2 — an environment variable** | `KB_BACKLOG_MODE=apply` | a dynamic value (target DB, limit, task type, project) in CI / container exec |
> | **K3 — a command-line flag** | `tsx scripts/kb-backlog/drain-backlog.mjs --apply` | only when the script is invoked **directly**; through `npm run` it needs **two** `--`: `npm run kb:backlog:drain -- -- --apply` |
>
> **Mode resolution inside the script (SA decision, fail-safe).** `mode = APPLY` only if an explicit mode signal is present (the alias's flag, or a direct `--apply`), else `KB_BACKLOG_MODE`, else the default **`plan`**. If an explicit signal and `KB_BACKLOG_MODE` **conflict**, the script **refuses** (exit `2`, `KB_BACKLOG_MODE_CONFLICT`, **one** reason line, **zero writes**).
>
> **The self-proving header (SM §2.6).** Every script prints, as its **first line**, the resolved inputs and the resolved mode:
>
> ```
> argv: ["--apply"] · env: KB_BACKLOG_MODE=… KB_BACKLOG_TARGET_DB=… KB_BACKLOG_ALLOW_WRITE=… KB_BACKLOG_ALLOW_PROD=… KB_BACKLOG_BACKUP_VERIFIED=… · mode: PLAN
> ```
>
> The header is the evidence of *which* mode the script really ran in — a transcript that says "DRY RUN" while the process actually applied is exactly the failure this header prevents (the `db:uat:reset` incident of 2026-12-16).

**The npm aliases (K1) in `backend/package.json` (owner: **SA4E-468**, §5.6):**

```jsonc
"kb:backlog:drain":         "tsx scripts/kb-backlog/drain-backlog.mjs",
"kb:backlog:drain:plan":    "tsx scripts/kb-backlog/drain-backlog.mjs --dry-run",
"kb:backlog:drain:apply":   "tsx scripts/kb-backlog/drain-backlog.mjs --apply",
"kb:backlog:requeue":       "tsx scripts/kb-backlog/requeue-backlog.mjs",
"kb:backlog:requeue:plan":  "tsx scripts/kb-backlog/requeue-backlog.mjs --dry-run",
"kb:backlog:requeue:apply": "tsx scripts/kb-backlog/requeue-backlog.mjs --apply",
"kb:backlog:metrics":       "tsx scripts/kb-backlog/backlog-metrics.mjs"
```

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the aliases use `tsx`, never `node` (F‑M1).** The block above now shows the **shipped** values verbatim (`backend/package.json:61-67`); the v1.1 text (`node scripts/kb-backlog/…`) is **SUPERSEDED (v1.1)** and kept for traceability only. The backlog scripts import `.ts` modules ⇒ the alias MUST use **`tsx`** (the **shipped** convention, `backend/package.json:61-67`); **`node` fails with `ERR_MODULE_NOT_FOUND`** — reproduced 2026‑12‑17: `Cannot find module '…/task-queue/backlog-cli-modes.js' imported from '…/task-queue/backlog-cli-contract.ts'`. **The same rule applies to the two R7 aliases of §7.4.3 / §11.4.3.**

**The three simultaneous conditions for APPLY (SM §2.3).** The mode alone never authorises a write. `mode = APPLY` **and** all three of the following must hold, otherwise the runner **aborts** with its own error code, prints **one** reason line and performs **zero writes**:

| # | Condition | 468 | Error code |
|---|-----------|------|------------|
| 1 | **Target DB allow-list** | `current_database()` = `sa4e_db_uat`; prod `sa4e_db` only with `KB_BACKLOG_ALLOW_PROD=1` | `KB_BACKLOG_WRONG_DATABASE` / `KB_BACKLOG_PROD_NOT_ALLOWED` |
| 2 | **Write guard** | `KB_BACKLOG_ALLOW_WRITE=1` | `KB_BACKLOG_WRITE_NOT_ALLOWED` |
| 3 | **Backup verified** | `KB_BACKLOG_BACKUP_VERIFIED=1` (replaces the old `--i-have-a-backup` flag) | `KB_BACKLOG_BACKUP_NOT_VERIFIED` |

**Safety — the UAT/prod boundary.** The runner **never** issues a `DELETE` and refuses to write unless the target database is the **UAT database `sa4e_db_uat`** (the default). Because the UAT lives in the **same** Postgres instance as prod, the target guard is a hard rule:

| Target database | Required signals | Backup | Effect |
|-----------------|------------------|--------|--------|
| `sa4e_db_uat` (the default) | `mode = APPLY` **and** `KB_BACKLOG_ALLOW_WRITE=1` **and** `KB_BACKLOG_BACKUP_VERIFIED=1` | the UAT backup (`npm run db:uat:backup`, DevOps) | the runner proceeds |
| `sa4e_db` (prod) | `mode = APPLY` **and** `KB_BACKLOG_ALLOW_PROD=1` **and** `KB_BACKLOG_ALLOW_WRITE=1` **and** `KB_BACKLOG_BACKUP_VERIFIED=1` | the prod dump must exist and be verified: `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` | the runner proceeds **and** the report marks `target: "prod"` |
| anything else | — | — | **refused** (exit code 2), with the measured `current_database()` on stderr |

The runner **re-reads `current_database()` after connecting** — it never trusts the name in the connection string, and it never trusts a `--database` argument alone. Every report (JSON + Markdown) carries the measured `current_database()`, the server `version()` and the resolved endpoint, so the evidence of *which* database produced the numbers is never ambiguous.

> **The DevOps layer can not write prod either — but 468 still needs its own prod guard.** The `db:uat:*` scripts (DevOps) have a **hard allow-list** of managed databases: `sa4e_db_uat`, `sa4e_db_uat_scratch` and their derived staging / retired names (`*_restore`, `*_old`) — the prod database **`sa4e_db` is NOT in that list** and is refused by `assertManagedName` (`backend/scripts/db/uat-db-lib.mjs:78-89`), on top of `assertNotLiveDatabase`, which refuses the live database of `database.json` (`uat-db-lib.mjs:62-67`). ⇒ The DevOps layer **can not** accidentally write prod. **But that guard does not cover 468's own scripts** (`kb:backlog:*` talk to the database directly, they do not go through `db:uat:*`), so 468 keeps its **own** prod guard: `KB_BACKLOG_ALLOW_PROD=1` **and** `KB_BACKLOG_ALLOW_WRITE=1` **and** `KB_BACKLOG_BACKUP_VERIFIED=1` (condition 1 of §8.3). **Two independent layers, each with its own allow-list** — a defect in one does not open the other.

### 8.4 Why the drain cannot be a single pass

The worker re-creates `CODE_ENRICHMENT` tasks for every symbol whose `enrichment_status` is still empty, and it does so **when the queue is idle** (`task-dispatch.ts:48-73`). A single drain pass therefore competes with a continuous arrival process. The drain is consequently designed as a **loop with a convergence check**:

| Loop iteration | Action |
|----------------|--------|
| 1 | drain up to `--limit` tasks |
| 2 | wait one poll interval (`baseInterval` = 2 s) and re-measure the backlog |
| 3 | if the backlog is not decreasing, **stop** and report (the arrival rate >= the drain rate ⇒ the limit must be raised or the capacity increased) |

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the convergence check measures the QUEUE, not the LLM throughput (F‑M2).** **TA Note:** the task EXECUTION stays with the existing **`TaskWorker`**; the runner manages the **QUEUE** — it does **not** claim or process tasks; `concurrency` is **REPORTED, not used**. ⇒ the loop of §8.4 is the **shipped** bounded loop of `runBacklogDrain` (`backlog-drain.ts:113-145`): it repeats `retryAllFailedDetailed` until the bound is reached **or** a pass finds **no** candidate any more (`requeued === 0 && deadLettered === 0` ⇒ the backlog of the project is drained), and it re-measures the backlog after the loop (`measureBacklog`, `:146-147`). The **arrival rate** that competes with the drain is therefore the **worker's own re-creation** of `CODE_ENRICHMENT` tasks (the idle scan, `task-dispatch.ts:48-73`) — **not** a second runner inside 468. The v1.1 wording (*"drain up to `--limit` tasks"* implying the runner executes them) is **SUPERSEDED (v1.1)** and kept above for traceability.

### 8.5 The proposed target threshold (AC-B.9)

| Metric | **Proposed threshold** | Derivation |
|--------|------------------------|------------|
| `pending_tasks` PENDING (468's types) | **<= 100** | at `concurrency = 3` and `baseInterval = 2000` ms, the worker clears ~1.5 tasks/s in the best case; 100 pending rows = ~67 s of queue ⇒ the backlog is "caught up", not "invisible" |
| `pending_tasks` FAILED with `dead_lettered_at IS NULL` | **0** | every surviving failure must be either re-queued or dead-lettered — a non-terminal FAILED row is a regression |
| `pending_tasks` FAILED with `dead_lettered_at IS NOT NULL` | **unbounded but reported** | these are terminal by design; they must be visible in the metric, not counted against the threshold |
| `openai_400_context_overflow` rows | **0** | the §5 fix must eliminate the class; any remaining row is a regression of the fix |
| Duplicate `pending_tasks` rows per `(entry_id, task_type, content_hash)` | **0** | enforced by the partial unique index (§7.1.3) — **only once the index is effective**, i.e. after the R7 batch (§7.4) |
| `queue.liveRowsWithoutHash` (amended v1.1) — **scope-relative** (amended v1.3) | **0 in the scope of the command** — or the residual rows are **explained** in the report | the live rows that carry no `content_hash` are **outside** the partial index ⇒ the index does not protect them. A non-zero value is a **data condition**, **not** a script error ⇒ the tool **warns** and **does not abort** (§11.2, A4). **amended v1.3 (D28): the threshold is evaluated on the SCOPE of the command.** The **global** residual is a **context** number (measured **712** after the R7 APPLY — §7.4.1) and it is **not** part of this threshold: a global residual of that size is **not** a regression of 468 as long as the **scope** residual is **0** and the global residual is **explained** by the per-project / per-task-type breakdown (**D28‑b**) |

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the warning has a PRECONDITION (F‑m7).** The v1.1 text said the tool *"warns"* on a non-zero `liveRowsWithoutHash` — but the **shipped** code warns **only** when **`duplicateLiveTasks > 0`** (`backend/scripts/kb-backlog/backlog-metrics.mjs:55-66` — the `if (snapshot.queue.duplicateLiveTasks > 0)` guard). ⇒ the rule of §11.2 stands: the tool **warns** iff **`duplicateLiveTasks > 0`**; a non-zero `liveRowsWithoutHash` **alone** (with zero duplicates) is reported in the payload but produces **no** warning and **no** abort. The v1.1 wording is **SUPERSEDED (v1.1)** and kept above for traceability.

> **The threshold is a proposal for the SM to approve.** It is deliberately expressed as "PENDING <= 100 **and** 0 non-terminal FAILED" rather than "the backlog is empty", because the queue is fed by a live corpus (§2.4) and an empty queue is not a stable state.

### 8.6 The measurement point-in-time rule

> Every threshold evaluation uses **one** snapshot with its timestamp, because the PENDING counter moves while the worker runs (§2.4: 9,378 → 9,376 → 9,377 over ~40 minutes). The metric CLI (§11.4) emits a single consistent snapshot (one transaction, one `measuredAt` timestamp) so that the report is internally coherent.

---

## 9. Corpus Visibility — the `include_worker_findings` Flag (AC-B.10, AC-B.11)

> **Status (amended v1.4): IMPLEMENTED & SHIPPED (DEV `09b1c7a7`, 2026‑12‑17) — the SA re‑verified it independently.** The `include_worker_findings` flag (AC‑B.10) and its session‑isolation guarantee (AC‑B.11) **exist in the shipped source today** and are protected by **17 unit + integration tests** (§17.4 E‑6 … E‑9 + IM‑3) that the SA **re‑ran** on 2026‑12‑18 ⇒ **17/17 PASS**. The text below is the **design**; the shipped code is the **normative** behaviour, and the **4 shipped deviations** are recorded in the table that follows. **The v1.3 wording of the §19 rows (AC‑B.10 / AC‑B.11 = *"Designed — NOT IMPLEMENTED"*) is SUPERSEDED (v1.3)** — the feature was **already shipped** when v1.3 was written; only the status cell was stale.
>
> | # | The §9 design said | The **shipped** code | Evidence (file:line) |
> |---|--------------------|----------------------|---------------------|
> | 1 | the prefix regex is a **strict UUID** (§9.3) | the shipped regex is **looser** — `^(worker-findings\|worker-verdicts\|temp-kb)\/[0-9a-f-]{8,}\/` (an **8+ hex/dash segment**, not a full UUID). The §9.3 snippet as printed **cannot compile** (a misplaced `/` before the `/i` flag) ⇒ the shipped constant is the **canonical** one. The guard is still **fail‑closed** for a session boundary (a root + a segment + the **required** trailing `/`) | `backend/src/modules/memory/search-filters.ts:108` (the file states the TDD‑snippet defect in its own header, `:105-107`) |
> | 2 | the flag is **not** a `SearchFilters` field — it is a top‑level `ParsedSearchFilters` property only (§9.5) | the flag is **mirrored into BOTH** places (`ParsedSearchFilters.includeWorkerFindings` **and** `SearchFilters.includeWorkerFindings`); the SQL builder reads the **union** `options?.includeWorkerFindings ?? filters?.includeWorkerFindings ?? false` ⇒ the dispatcher path and the direct‑call path cannot diverge | `search-filters.ts:56-61` · `:89-95` · `:159-164`; `engine/search-filter-sql.ts:113` |
> | 3 | the fail‑closed gate lives in the **dispatcher** (§9.5) | the gate is **doubled** — the dispatcher rejects the request **before any SQL** (§9.5) **and** `buildFilterSql` **throws** when the flag is on without a prefix (**defense in depth**) | `dispatchers/search.ts:26-28`; `engine/search-filter-sql.ts:122-125` |
> | 4 | *"the flag is added to the audit payload so a worker‑findings search is distinguishable in the audit log"* (§9.5) | the shipped audit call is **unchanged** — `engine.auditLog('SEARCH')` carries **no** flag ⇒ a worker‑findings search is **not** distinguishable in the audit log. The v1.3 design line is **SUPERSEDED (v1.3)** — the behaviour is safe (the request is session‑scoped and the result set carries the `source`), but the audit distinguishability is **NOT IMPLEMENTED** | `dispatchers/search.ts:33` |
>
> **Everything else in §9 shipped as specified**: the default is `false` (bit‑for‑bit unchanged — `search-filters.ts:80` · `:90-97`; `engine/search-filter-sql.ts:92-96`); `WORKER_TASK` stays excluded **always** (`engine/search-filter-sql.ts:92-96`); the prefix is **ANDed** with the type clause and **escaped** (`:126-129`); the `source_prefix` clause is mandatory with the flag (`:122-125`); the tool schema advertises the flag (`definitions/search.ts:17-22`); the dispatcher passes the flag down to the engine (`dispatchers/search.ts:31`; `engine/core.ts:57` · `:65`). **One rendering fix in v1.4 (no content change):** the §9.2 row *"the mandatory companion"* carried the raw `|` characters of the regex inside a table cell ⇒ the row lost its trailing cell in the rendered table ⇒ the two pipes are now **markdown‑escaped** (`\|`). The **text** of the requirement is unchanged.

### 9.1 The problem and the non-negotiable constraint

**82.5 % of the corpus (28,589 of 34,628 rows) is invisible** to a normal search, because `DEFAULT_EXCLUDED_TYPES = [WORKER_FINDING, WORKER_TASK]` (`search-filters.ts:26`) is applied whenever the caller does not name a type (`search-filter-sql.ts:89-95`). That exclusion is **deliberate** — the worker findings are raw, unverified, session-scoped output (`search-filters.ts:4-7`).

The ticket asks for a way to retrieve them. The constraint is that **session isolation must not be relaxed**, and the backend **cannot** derive the session id from the caller's identity:

| Fact | Evidence |
|------|----------|
| The login JWT carries only `sub` + `sid` (the **login** session), never the pi-workflow session id | `backend/src/server/routes/enrichment-auth-guard.ts:5-12` (header comment: *"the login JWT is user-scoped and carries no `pid` claim (session-issue.ts / session-types.ts sign only `sub`+`sid`)"*) |
| There is **no** `session_id` column on `knowledge_entries` | measured: the columns include `tsvector_content`, `vector`, `enrichment_status`, `enriched_by`, `enriched_at`, `needs_verification`, `epoch_id`, `superseded_by` — and no session column |
| The session id is encoded **in the `source` path** | `worker-findings/<sessionId>/r<round>/<role>/<scopePart>` (`extension/src/pi-workflow/peer/worker-findings-kb-store-entry.ts:66`); `temp-kb/<sessionId>/<kind>/<id>` (`extension/src/pi-workflow/session-host/temp-kb-kb-mirror.ts:42`) |
| **Every** worker-findings row has a UUID as its 2nd path segment | measured: 28,589 / 28,589 (100 %) |
| The existing prefix filter already exists | `buildFilterSql` adds `source LIKE ? ESCAPE '!'` with `escapeLike(filters.sourcePrefix) + '%'` (`search-filter-sql.ts:96-99`) |

**Conclusion.** The session boundary is the `source` path prefix. A worker-findings search must therefore **carry the session-shaped prefix explicitly**, and the backend must **validate its shape** — it cannot infer it.

### 9.2 The flag contract

| Aspect | Decision |
|--------|----------|
| The flag name | `include_worker_findings` |
| The type | `boolean`, optional |
| **The default** | **false** — the current behaviour, bit-for-bit. A caller that does not pass the flag sees exactly the same results as before |
| The scope of the flag | it lifts the `WORKER_FINDING` exclusion **only**. `WORKER_TASK` stays excluded **always** — a delegated task brief is an internal artefact of one delegation round (`search-filters.ts:9-12`) |
| The **mandatory** companion | a `source_prefix` that matches `^(worker-findings\|worker-verdicts\|temp-kb)/<uuid>/` (the pipes are **markdown‑escaped** since v1.4 — the raw form broke this table's cell count) |
| The behaviour when the prefix is missing or malformed | **rejected** — the tool returns an error. The search is **not** broadened |
| The interaction with `type` | `type=WORKER_FINDING` already works today (an explicit type disables the default exclusion, `search-filter-sql.ts:90`). The new flag adds the *scoped* path: no type needed, but the session prefix is mandatory |

**Why the flag is fail-closed.** If `include_worker_findings=true` were allowed without a prefix, the call would return **all 28,589 worker findings across all 765 sessions** — a cross-session data leak. The validation makes that impossible.

### 9.3 The validation rule (grounded in the measurement)

```typescript
// backend/src/modules/memory/search-filters.ts (new)
/**
 * The session-shaped source prefixes that may be used with
 * include_worker_findings. Grounded in the 2026-12-16 prod measurement:
 * all 28,589 WORKER_FINDING rows have a UUID as their 2nd path segment.
 */
const WORKER_SESSION_PREFIX_RE = /^(worker-findings|worker-verdicts|temp-kb)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}//i;

export function validateWorkerFindingsRequest(
  includeWorkerFindings: boolean | undefined, sourcePrefix: string | undefined,
): { ok: true } | { ok: false; error: string } {
  if (!includeWorkerFindings) return { ok: true };               // the old behaviour
  if (!sourcePrefix) {
    return { ok: false, error: 'include_worker_findings requires source_prefix (e.g. "worker-findings/<sessionId>/")' };
  }
  if (!WORKER_SESSION_PREFIX_RE.test(sourcePrefix)) {
    return { ok: false, error: 'include_worker_findings requires a session-shaped source_prefix (worker-findings|worker-verdicts|temp-kb)/<uuid>/' };
  }
  return { ok: true };
}
```

| Rule | Value |
|------|-------|
| The regex is **case-insensitive** on the UUID hex | the writers emit lowercase; being tolerant avoids a false rejection |
| The trailing `/` is **required** | it ensures the prefix addresses a **session**, not a root — `worker-findings/` alone would match every session |
| The prefix is **escaped** before it reaches the SQL | `escapeLike` (`search-filter-sql.ts:98`) — the value comes from the caller and must not be able to inject `%` or `_` |
| The existing `type=WORKER_FINDING` path is **not** removed | it stays as the pre-existing escape hatch; the new flag is the *scoped* way |

### 9.4 The SQL change

```typescript
// backend/src/modules/memory/engine/search-filter-sql.ts (modified)
export function buildFilterSql(
  explicitType: string | undefined,
  filters: SearchFilters | undefined,
  alias?: string,
  options?: { includeWorkerFindings?: boolean },
): FilterSql {
  const out: FilterSql = { clauses: [], params: [] };
  const excluded = options?.includeWorkerFindings
    ? DEFAULT_EXCLUDED_TYPES.filter((t) => t !== WORKER_FINDING_TYPE)   // keep WORKER_TASK excluded
    : DEFAULT_EXCLUDED_TYPES;
  if (!explicitType && excluded.length > 0) {
    const typeCol = col(alias, 'type');
    out.clauses.push(`(${typeCol} IS NULL OR ${typeCol} NOT IN (${excluded.map(() => '?').join(', ')}))`);
    out.params.push(...excluded);
  }
  if (filters?.sourcePrefix) {
    out.clauses.push(`${col(alias, 'source')} LIKE ? ESCAPE '!'`);
    out.params.push(`${escapeLike(filters.sourcePrefix)}%`);
  }
  ...
}
```

**The isolation guarantee is structural, not procedural.** The prefix clause is **ANDed** with the type clause, so a worker-findings search can only ever return rows whose `source` starts with the supplied session prefix. There is no code path where the type is lifted and the prefix is dropped — the flag is rejected before the SQL is built (§9.5).

### 9.5 The dispatch change

```typescript
// backend/src/modules/memory/dispatchers/search.ts (modified)
export async function handleSearch(engine, scopeCtx, a): Promise<string> {
  ...
  const parsed = parseSearchFilters(a);
  if ('error' in parsed) return `Error: ${parsed.error}`;
  // NEW: the fail-closed gate (§9.3)
  const wf = validateWorkerFindingsRequest(parsed.includeWorkerFindings, parsed.filters.sourcePrefix);
  if (!wf.ok) return `Error: ${wf.error}`;
  ...
  const hits = await engine.search(query, limit, tier, parsed.type, scopeCtx, parsed.filters,
    { includeWorkerFindings: parsed.includeWorkerFindings === true });
  ...
}
```

| Step | Behaviour |
|------|-----------|
| The flag is **not** a `SearchFilters` field | it is a *mode* flag, not a narrowing filter — it is kept in `ParsedSearchFilters` as a top-level property, next to `type` and `scope` |
| The flag is passed down to `buildFilterSql` | via an explicit options object, so the default call sites (`engine.search(...)` without the options) keep the old behaviour |
| The audit trail is unchanged | `engine.auditLog('SEARCH')` still runs (`dispatchers/search.ts:30`); the flag is added to the audit payload so a worker-findings search is distinguishable in the audit log |

### 9.6 The tool schema

```typescript
// backend/src/modules/memory/definitions/search.ts (modified — mem_search)
include_worker_findings: {
  type: 'boolean',
  description: 'Include WORKER_FINDING entries (session-scoped raw worker output). Default false. '
    + 'REQUIRES a session-shaped source_prefix (worker-findings|worker-verdicts|temp-kb)/<uuid>/); '
    + 'the request is rejected without it. WORKER_TASK is never included.',
},
```

The existing `source_prefix` description already advertises the shape (*"e.g. worker-findings/<sessionId>/"*, `definitions/search.ts:16`); the new description makes the **mandatory** relationship explicit.

### 9.7 The performance reality (measured)

| Fact | Measurement |
|------|-------------|
| The DB collation | `en_US.utf8` (not `C`) — measured on prod 2026-12-16 |
| The existing index | `idx_ke_source ON knowledge_entries USING btree (source)` — present on prod |
| The plan for the session-prefix query | `EXPLAIN (COSTS OFF) SELECT id FROM knowledge_entries WHERE source LIKE 'temp-kb/11111111-1111-1111-1111-111111111111/%';` → **Seq Scan on knowledge_entries** — measured on prod 2026-12-16 |

**Why the index is not used.** PostgreSQL can use a plain btree for a prefix `LIKE` only under the `C` collation or with the `text_pattern_ops` operator class. The prod database uses `en_US.utf8`, so the prefix scan degrades to a **sequential scan over 34,628 rows** — and the worker-findings rows are 82.5 % of that table.

**The fix (part of 468's schema change):**

```sql
-- PostgreSQL: enable the prefix LIKE on the non-C collation.
CREATE INDEX IF NOT EXISTS idx_ke_source_prefix
  ON knowledge_entries USING btree (source text_pattern_ops);

-- SQLite: the default LIKE is already case-insensitive prefix matching and the
-- existing idx_ke_source (schema/indexes.ts:8) is usable; no change required.
```

| Acceptance | Criterion |
|------------|-----------|
| The plan after the index | `Index Scan using idx_ke_source_prefix` — **not** `Seq Scan` (verified with `EXPLAIN (ANALYZE, BUFFERS)` on the **UAT database `sa4e_db_uat`**) |
| The latency | the session-prefix query on 34,628 rows must stay under the search SLA (the existing `/health` and search budgets — the exact SLA is **chưa xác minh**) |

### 9.8 The impact measurement plan

Before the flag is enabled in production, the following is measured and recorded under `documents/KB-RAG-PIPELINE/evidence/phase-0-backlog/`:

| # | Measurement | Method | Decision criterion |
|---|-------------|--------|--------------------|
| IM-1 | The **result-count delta** | 20 representative queries (5 about the KB domain, 5 about recent session activity, 5 generic) run twice: once without the flag, once with the flag + a session prefix | the delta must be **attributable to the session** — a result whose source is outside the supplied prefix is a **defect** (0 tolerated) |
| IM-2 | The **latency delta** | the same 20 queries, p50 / p95, before and after the `idx_ke_source_prefix` index | the p95 must not regress by more than **20 %** vs. the pre-index baseline |
| IM-3 | The **leak test** | a request with `include_worker_findings=true` and **no** prefix; then with a prefix from session A while querying terms known to exist only in session B | both must be **rejected** or return **0** rows from the other session |
| IM-4 | The **noise ratio** | for 5 sessions, the share of returned rows whose type is `WORKER_FINDING` | recorded as the baseline; a regression guard for future changes |
| IM-5 | The **row-count sanity** | the number of rows matching a prefix must be <= the number of rows under that session measured directly in the DB | a mismatch indicates a missing index / a broken filter |

**The flag stays off by default.** The measurements are the evidence that turns it on for a specific caller; it is never turned on globally.

### 9.9 What is explicitly NOT relaxed

| Item | Statement |
|------|-----------|
| The `WORKER_FINDING` default exclusion | unchanged for every caller that does not pass the flag |
| `WORKER_TASK` | excluded **always**, with or without the flag |
| The scope | the worker findings are `scope = PROJECT` (measured: 28,589 / 28,589); the flag does not change the scope semantics |
| The cross-session boundary | the prefix is mandatory and shape-validated; the `source` prefix clause is ANDed with the type clause |
| The identity channel | the JWT still supplies the identity and the `X-Project-Id` header the scope (`enrichment-auth-guard.ts:5-12`) — the session id comes from the **prefix**, not from the token |
| The extension | `extension/src/pi-workflow/**` is **not** modified (C-6) — the writers are untouched |

---

## 10. Class / Module Design

### 10.1 Package structure (new)

```text
backend/src/modules/memory/task-queue/
  error-classifier.ts      (new)  — classifyError(): the §4 contract
  content-hash.ts          (new)  — stableStringify() + computeContentHash()
  backoff.ts               (new)  — computeBackoffMs()
  dead-letter.ts           (new)  — markDeadLettered()  [the SHARED contract, H-3]
  backlog-drain.ts         (new)  — the bounded drain runner for 468's two task types
  metrics/corpus-metrics.ts(new)  — the metric aggregation (§11.2)

backend/src/engine/enrichment/
  token-estimator.ts       (new)  — ConservativeTokenEstimator + the exact-tokenizer hook
  budget-guard.ts          (modified)
  CodeEnrichmentHandler.ts (modified)
  CodeEnrichmentPromptBuilder.ts (modified)

backend/src/modules/memory/migrations/
  009-pending-task-backlog.ts (new) — content_hash / next_attempt_at / error_class + the indexes

backend/scripts/kb-backlog/
  drain.mjs                (new)
  requeue.mjs              (new)
  metrics.mjs              (new)
  README.md                (new)
```

### 10.2 Key interfaces

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the `BacklogDrainReport` is the SHIPPED shape (F‑M2).** The v1.1 interface described a runner that **claims and processes** tasks (`claimed` / `completed` / `failed` / `deferred` / `byTaskType` / `durationMs`). The **shipped** runner does **not** claim and **not** process: it manages the **QUEUE** (re-queue + dead-letter) and the **task EXECUTION stays with the existing `TaskWorker`** (`backlog-drain.ts:20-23`). The v1.1 interface is **kept below, marked SUPERSEDED (v1.1)**, and the **field mapping** table that follows is the normative bridge.

**The SHIPPED `BacklogDrainReport` (normative — `backend/src/modules/memory/task-queue/backlog-drain.ts:64-85`):**

```typescript
// backend/src/modules/memory/task-queue/backlog-drain.ts (SHIPPED)
export interface BacklogDrainOptions {
  readonly projectScope: string;            // REQUIRED — the project scope of the mutation
  readonly limit?: number;                  // the total bound of the run (default 500)
  readonly batchSize?: number;              // the bound of one pass (default 500)
  readonly taskTypes?: readonly string[];   // default [TAG_ENRICHMENT, CODE_ENRICHMENT]
  readonly allowContextOverflow?: boolean;  // re-queue the `context_overflow` rows
  readonly now?: Date;                      // the injectable clock (a deterministic test)
}

export interface BacklogDrainPass {
  readonly pass: number;
  readonly requeued: number;
  readonly deadLettered: number;
  readonly skippedTerminal: number;
  readonly skippedContextOverflow: number;
  readonly skippedDuplicateLive: number;
  readonly skippedUnhashable: number;
  readonly scanned: number;
  readonly byClass: Record<string, number>;
}

export interface BacklogDrainReport {
  readonly mode: 'PLAN' | 'APPLY';
  readonly projectScope: string;
  readonly taskTypes: string[];
  readonly passes: BacklogDrainPass[];
  readonly requeued: number;
  readonly deadLettered: number;
  readonly skippedTerminal: number;
  readonly skippedContextOverflow: number;
  readonly skippedDuplicateLive: number;
  readonly skippedUnhashable: number;
  readonly failedByClass: Record<string, number>;
  readonly failedDeadLettered: number;
  readonly failedNonTerminal: number;
  readonly pendingByType: Record<string, number>;
  readonly backlogDeferred: number;
  readonly duplicateLiveTasks: number;
  readonly liveRowsWithoutHash: number;
  readonly candidates: RequeueCandidateWindow;
  readonly allowContextOverflow: boolean;
  readonly measuredAt: string;              // ONE snapshot timestamp (§8.6)
}
```

**The field mapping — v1.1 (intent) → v1.2 (shipped).**

| v1.1 field (SUPERSEDED) | v1.2 shipped counterpart | Note |
|--------------------------|--------------------------|------|
| `dryRun: boolean` | `mode: 'PLAN' \| 'APPLY'` | the mode is **explicit**, not a boolean — the PLAN is **read-only**, the APPLY mutates (§8.3) |
| `claimed: number` | *(removed)* | the runner does **not** claim — the `TaskWorker` claims (§8.2 TA Note) |
| `completed: number` | *(removed)* | the runner does **not** execute — the `TaskWorker` completes |
| `failed: number` | `failedByClass: Record<string, number>` + `failedNonTerminal` + `failedDeadLettered` | the failure information is **class-based**, not a single counter |
| `deferred: number` | `backlogDeferred: number` | the count of the PENDING rows whose `next_attempt_at` is in the future |
| `deadLettered: number` | `deadLettered: number` | **unchanged** |
| `byTaskType: Record<…>` | `pendingByType: Record<string, number>` | the shipped field is the **pending** breakdown **per type**, not a per-type outcome breakdown |
| `byErrorClass: Record<string, number>` | `failedByClass: Record<string, number>` | **renamed** to state that it counts the **FAILED** rows per class |
| `remaining: { pending; failedNonTerminal; failedDeadLettered }` | `pendingByType` + `failedNonTerminal` + `failedDeadLettered` | **flattened** into three top-level fields |
| `measuredAt: string` | `measuredAt: string` | **unchanged** (§8.6) |
| `durationMs: number` | *(removed)* | the runner does not execute ⇒ there is no meaningful execution duration |
| *(not in v1.1)* | `projectScope`, `taskTypes`, `passes[]`, `requeued`, `skippedTerminal`, `skippedContextOverflow`, `skippedDuplicateLive`, `skippedUnhashable`, `duplicateLiveTasks`, `liveRowsWithoutHash`, `candidates`, `allowContextOverflow` | the **queue-management** fields the shipped runner actually produces (§6.5.1, §11.2) |

**The v1.1 interface — SUPERSEDED (v1.1), kept verbatim for traceability:**

```typescript
// ⚠️ SUPERSEDED (v1.1) — the shape of a runner that claims AND processes. NOT the shipped shape.
export interface BacklogDrainReport {
  readonly dryRun: boolean;
  readonly claimed: number;
  readonly completed: number;
  readonly failed: number;
  readonly deferred: number;               // rescheduled with a backoff
  readonly deadLettered: number;
  readonly byTaskType: Record<string, { claimed: number; completed: number; failed: number; deadLettered: number }>;
  readonly byErrorClass: Record<string, number>;
  readonly remaining: { pending: number; failedNonTerminal: number; failedDeadLettered: number };
  readonly measuredAt: string;              // ONE snapshot timestamp (§8.6)
  readonly durationMs: number;
}
```

**The re-queue report — the fields added by the fix batch (amended v1.1 — SA4E-459 wave 0' — post-pilot).** The `BacklogDrainReport` above is the **drain** report; the **re-queue** report (`RetryAllFailedReport`, `PendingTaskRepositoryRequeue.ts:51-72` + the CLI payload `requeue-backlog.mjs:104-121`) carries **three** additional fields:

| # | Field | Type | Meaning | Where it is produced |
|---|-------|------|---------|----------------------|
| A3-1 | **`skippedDuplicateLive`** | number | the rows the **live-duplicate guard** skipped (another `PENDING`/`PROCESSING` row already covers the same `(entry_id, task_type)`). It is a **data condition**, **not** an error — the run still exits `0` | `PendingTaskRepositoryRequeueRows.hasLiveDuplicate` → `RetryAllFailedReport.skippedDuplicateLive` → the CLI payload |
| A3-2 | **`skippedUnhashable`** | number | the rows that **were** re-queued but whose `content_hash` is **empty** (the stored payload does not parse ⇒ `computeContentHashFromStored` returned `''`). The row stays **outside** the partial index ⇒ the index does not protect it | `PendingTaskRepositoryRequeueRows.requeueRow` → `RequeueRowOutcome.unhashable` → the CLI payload |
| A3-3 | **`contextOverflowPolicy`** | string | the human-readable **policy** applied to the `context_overflow` class. Knob **ON**: *"the context_overflow rows are INCLUDED (the operator acknowledged the knob)"*. Knob **OFF**: the `CONTEXT_OVERFLOW_SKIPPED_REASON` constant of §11.4.1 | `backlog-cli-contract.ts:67-70` → the CLI payload (`requeue-backlog.mjs:113-115`) |

> The re-queue report keeps the three fields it already had (`requeued`, `skippedDeadLettered`, `skippedTerminal`); v1.1 **adds** the three above — it does **not** rename or remove anything. The full CLI payload also carries `deadLettered`, `skippedContextOverflow`, `candidates`, `allowContextOverflow`, `failedByClass`, `duplicateLiveTasks`, `liveRowsWithoutHash`, `measuredAt` and `engine` (`requeue-backlog.mjs:104-121`).

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the field names are aligned to the REAL payload (F‑m10).** Two corrections:
>
> | Field | The v1.1 text | The **shipped** reality | The v1.2 rule |
> |-------|---------------|-------------------------|-------------|
> | `skippedTerminalClass` | the v1.1 §11.4 payload example named it `skippedTerminalClass` | the code emits **`skippedTerminal`** (`PendingTaskRepositoryRequeue.ts:57` → `backlog-drain.ts:55,71` → the CLI payload `requeue-backlog.mjs:107`) | the canonical name is **`skippedTerminal`**; the name `skippedTerminalClass` is **SUPERSEDED (v1.1)** |
> | `skippedDeadLettered` | the v1.1 text called it one of "the three fields it already had" | it is **VESTIGIAL — always 0**: it is declared (`PendingTaskRepositoryRequeue.ts:61`) and initialised to `0` (`:99`) but **never incremented** ⇒ **a dead-lettered row is never a candidate** of the re-queue window (it is excluded by the `dead_lettered_at IS NULL` predicate), so the counter can never move. **It is also NOT in the CLI payload** (`requeue-backlog.mjs:104-121` carries `requeued`, `deadLettered`, `skippedTerminal`, `skippedContextOverflow`, `skippedDuplicateLive`, `skippedUnhashable`, `candidates`, `allowContextOverflow`, `contextOverflowPolicy`, `failedByClass`, `duplicateLiveTasks`, `liveRowsWithoutHash`, `measuredAt`, `engine`) | keep the name **only** with the explicit note *"vestigial, always 0 — a dead-lettered row is never a candidate"*; it MUST **not** be presented as an active counter and MUST **not** be expected in the CLI payload |
>
> **Consequence for the acceptance criteria:** the `context_overflow` AC may be signed **only at the re-queue mechanism level** (the row was re-queued / skipped as designed) — **not** as *"the 14,886 entries were re-enriched"*: the **worker UAT has NOT been run** (USER, 2026‑12‑17), so no enrichment outcome may be claimed. See §19 (AC‑B.2) and §5.5.

### 10.3 Design patterns

| Pattern | Where | Why it matches the codebase |
|---------|-------|------------------------------|
| **Strategy** | the error classification + the backoff | a pure, ordered rule table (§4.3) — testable without a DB |
| **Repository** | the queue writes | the existing `PendingTaskRepositoryBase` / `...Reads` / `...Writes` split |
| **Facade** | the metric aggregation | `corpus-metrics.ts` aggregates over the repository without exposing SQL |
| **Guard / validation** | the `include_worker_findings` prefix check | fail-closed at the boundary (§9.3) |
| **Bounded batch loop** | the drain | the existing `claimBatch` (`PendingTaskRepositoryWrites.ts:57-72`) and the 500-row `retryAllFailed` bound (`:134-153`) |
| **Circuit-free retry with backoff** | the task lifecycle | the existing `handleTaskError` shape, extended with a delay |

### 10.4 Dependency injection

| Dependency | Provided by | Style |
|-----------|-------------|-------|
| `DatabaseAdapter` | the memory module builder | constructor (existing convention) |
| `Logger` (pino) | the module builder | constructor (existing convention) |
| `TaskWorker` / `PendingTaskRepository` | the memory module | constructor (existing convention: `enrichment-status-routes.ts:167-170`) |
| The token estimator | the enrichment handler | constructor with a default (`ConservativeTokenEstimator`), injectable for the tests |
| The config (`llmTimeout`, `maxRetries`, `concurrency`) | `TaskWorkerConfig` | read at call time, not cached |

No service locator, no new global state.

### 10.5 Error handling

| Situation | Handling | Log level |
|-----------|----------|-----------|
| The overflow fix is not deployed and the drain is invoked | refuse to run, exit code 3, `KB_BACKLOG_FIX_NOT_DEPLOYED` | error |
| A transient task failure | `markFailed` + `next_attempt_at` | debug |
| A terminal task failure | `markFailed` + `dead_lettered_at` | warn |
| A `context_overflow` after the re-budget | terminal (§5.4) | warn |
| A create that hits the dedupe index | return the existing id (§7.1.4) | debug |
| `include_worker_findings` without a valid prefix | the tool returns `Error: …` — **no** broadening | — (the caller sees the error) |
| A metric query fails | the endpoint returns `500` with the standard error envelope | error |

### 10.6 The error hierarchy

No new exception classes are introduced for the queue: the existing code throws plain `Error` objects whose **message** carries a machine-readable prefix (`invalid_payload:`, `symbol_not_found:`, `context_overflow_after_rebudget:`) and the classifier parses that prefix (§4.3). This is the existing convention (`task-lifecycle.ts:75-78`) and changing it would be a larger refactor with no benefit.

### 10.7 File ownership matrix — SA4E-468 vs SA4E-467

**A ticket MUST NOT edit a file owned by the other ticket.** (This is the 468-side view; the 467-side view is §5.6 of the SA4E-467 TDD — the two must agree.)

#### 10.7.1 Owned exclusively by SA4E-468

| File | Action |
|------|--------|
| `backend/src/modules/memory/task-queue/error-classifier.ts` | create |
| `backend/src/modules/memory/task-queue/content-hash.ts` | create |
| `backend/src/modules/memory/task-queue/backoff.ts` | create |
| `backend/src/modules/memory/task-queue/dead-letter.ts` | create — **the shared dead-letter contract (H-3)** |
| `backend/src/modules/memory/task-queue/backlog-drain.ts` | create |
| `backend/src/modules/memory/metrics/corpus-metrics.ts` | create |
| `backend/src/modules/memory/migrations/009-pending-task-backlog.ts` | create |
| `backend/scripts/kb-backlog/**` | create |
| `backend/src/modules/memory/task-queue/PendingTaskRepositoryWrites.ts` | modify — the dedupe, the backoff gate, the dead-letter exclusion, the class-aware retry |
| `backend/src/modules/memory/task-queue/PendingTaskRepositoryReads.ts` | modify — the per-task-type / per-class stats |
| `backend/src/modules/memory/task-queue/task-lifecycle.ts` | modify — the class-driven error handling |
| `backend/src/modules/memory/task-queue/models.ts` | modify — `content_hash`, `next_attempt_at`, `error_class`, `dead_lettered_at` on the `PendingTask` interface |
| `backend/src/modules/memory/task-queue/TaskWorkerConfig.ts` | modify — the backoff base / max / jitter |
| `backend/src/modules/memory/search-filters.ts` | modify — `include_worker_findings` + the validation |
| `backend/src/modules/memory/engine/search-filter-sql.ts` | modify — the options parameter |
| `backend/src/modules/memory/dispatchers/search.ts` | modify — the gate + the flag pass-through |
| `backend/src/modules/memory/definitions/search.ts` | modify — the tool schema |
| `backend/src/engine/enrichment/token-estimator.ts` | create |
| `backend/src/engine/enrichment/budget-guard.ts` | modify |
| `backend/src/engine/enrichment/CodeEnrichmentHandler.ts` | modify |
| `backend/src/engine/enrichment/CodeEnrichmentPromptBuilder.ts` | modify |
| `backend/src/engine/enrichment/CodeEnrichmentPromptBuilder/token-budget.ts` | modify |
| `backend/src/server/routes/enrichment-status-routes.ts` | modify — mount the metric endpoint |
| `backend/package.json` | modify — 3 `kb:backlog:*` scripts (hotspot H-1) |

#### 10.7.2 Owned exclusively by SA4E-467

The 468 side does **not** touch any of them: `backend/src/modules/memory/vector/**`, `migrations/008-kb-vector-ann.ts`, `backend/scripts/kb-vector-store/**`, `pg-schema-ensure.ts`, `schema/tables.ts`, `schema/indexes.ts`, `task-queue/code-summary.ts`, `admin/db/kb-embeddings.ts`, `server/routes/kb-vector-routes.ts`, `server/HttpRouteRegistrar-routes.ts`.

#### 10.7.3 Owned by NEITHER ticket

| File | Why |
|------|-----|
| `backend/src/modules/memory/engine/core.ts` | 468 changes the filter builder and the dispatcher; 467 exposes the vector read path as a service. Neither needs the engine facade changed in wave 0' — the RRF wiring is SA4E-461 |
| `backend/src/engine/retrieval/snapshot-retrieval.ts` | the code-path exact scan over 1,462,086 `code_embedding` rows — out of scope for both |
| `extension/src/pi-workflow/**` | the SA4E-445 lane; C-6 guardrail |
| `backend/src/modules/orchestration/__tests__/McpClientManager.connect-timeout.test.ts` | C-6 guardrail |

#### 10.7.4 Shared hotspots

| # | Hotspot | Risk | Resolution rule |
|---|---------|------|-----------------|
| H-1 | `backend/package.json` (both add `scripts`) | Low | 467 inserts its 4 scripts after `db:uat:info`; 468 inserts its 3 scripts **after** the 467 block. On conflict: **keep both** |
| H-2 | `backend/src/database/migration/pg-schema-ensure.ts` | **Medium** | Both tickets need an idempotent PG DDL ensure. **Resolution**: 467 owns the file and calls `migrate008KbVectorAnn`; 468 does **not** touch it — its `009-pending-task-backlog` migration is invoked **from the 009 module's own bootstrap** (the memory-module migration runner, `memory-db-bootstrap.ts:72-88`). If the SM prefers a single call site, 468's migration is added **after** 467's — in that case 468 waits for the 467 PR to land (the ordering in §10.7.5) |
| H-3 | The dead-letter SQL | Medium | **Single source of truth**: `task-queue/dead-letter.ts`, owned by 468; 467 imports `markDeadLettered`. **No duplication** |
| H-4 | `backend/src/modules/memory/schema/indexes.ts` | Low | 467 owns the `knowledge_vectors` indexes; 468 adds the `knowledge_entries` prefix index there **only if** the PG/SQLite index sets are kept in one place — otherwise the prefix index goes into the 009 migration for both engines. **Resolution**: the 009 migration owns it (one owner, one place) |

#### 10.7.5 The ordering constraints

| Order | Item | Reason |
|-------|------|--------|
| **T+0** | 468 lands `dead-letter.ts` + the `models.ts` change | 467's drain imports `markDeadLettered` (H-3) |
| **T+0** | 468 lands the §5 overflow fix | it is independent of 467 |
| **T+1** | 467 lands the drain runner | depends on T+0 |
| **T+1** | 468 lands the dedupe + the backoff + the drain runner | independent of 467 |
| **T+2** | 468 runs the re-queue + the drain | requires T+0 + T+1 for 468, and T+0 for 467 (so the two drains do not fight over the queue) |
| **T+2** | 467 runs the vector drain (the 244) | requires the 468 dedupe to be live, otherwise duplicate `VECTOR_EMBEDDING` tasks can be re-created |
| **T+3** | 467 runs the **re-embed pass** for the 581 hash rows (`npm run kb:vector:migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1`, then `npm run kb:vector:drain:apply` — SA4E-467 §4.6.5; **never** `npm run … -- --flag`, see the CLI contract of §8.3) | it re-enqueues **581** `VECTOR_EMBEDDING` tasks ⇒ it runs **after** 468's drain window, so the two runners never compete for the same queue; the `VECTOR_EMBEDDING` PENDING count reaches **825** during that window and returns to 0 |

> **Task-ownership rule (C-7).** 467 owns the 244 `VECTOR_EMBEDDING` tasks; 468 owns 9,133. Both drain runners filter explicitly by `task_type`.

#### 10.7.6 The cross-ticket dependency list of this amendment — **EMPTY**

> **amended v1.3 (SA4E-459 wave 0' — post-R7 / post-R7.1).** The v1.3 amendment changes **only this document** ⇒ the list of the changes it requires from **another ticket** is **EMPTY**. Nothing in `documents/SA4E-467/**` has to be amended.

| # | The candidate dependency | The verdict | Why |
|---|--------------------------|------------|-----|
| 1 | the **error taxonomy** of the shared dead-letter contract (H-3): 468's `entry_not_found` / `invalid_payload` / `invalid_json` (§6.5, §7.3) | **NOT REQUIRED** — the list stays **EMPTY** | the two terminal classes that 467 needs (`entry_not_found` · `invalid_payload`) **already exist in 467's own TDD v3.2** (ST-4) ⇒ 467's §5.6 already states that `dead-letter.ts` is **NOT MODIFIED** ⇒ there is nothing to align |
| 2 | the **file-ownership matrix** (§10.7) | **NOT REQUIRED** | the v1.3 amendment is **text-only** ⇒ it touches **no** source file ⇒ no ownership question arises |
| 3 | the **D34** fix (the schema-aware column feature-detect, §7.3.4) | **NOT REQUIRED of 467** | `DialectHelper.ts` + `dead-letter.ts` are **468's** files (H-3) ⇒ the fix belongs to **468 (R7.2)**; 467 only **consumes** the shared contract ⇒ 467 needs **no** amendment |
| 4 | the **global residual of 712** (D28) | **NOT REQUIRED of 467** | the **244** `VECTOR_EMBEDDING` rows of the global residual are 467's own scope, but they are hashed by **467's own re-queue path** — 468 does **not** mutate them (C-7) ⇒ the 712 is **468's** reporting obligation (**D28‑b**), not a change request to 467 |
| 5 | the **ordering constraints** of §10.7.5 | **already satisfied** | both tickets' R7 / R7.1 work has **shipped** (468: `49718655` + `9d9d9725` + `bace2b23`) ⇒ the T+0 … T+3 sequence is **historical**; it is kept for traceability and is **not** a live dependency |

---

## 11. API Design — the Metric Endpoint and CLI (AC-B.12)

### 11.1 The surface

| Surface | Purpose | Audience |
|---------|---------|----------|
| `GET /api/v1/enrichment/backlog-metrics` | a consistent, point-in-time snapshot of the queue + the corpus + the threshold verdict | an operator / the SM, via the admin-gated HTTP API — **DEFERRED, the route does not exist yet** (§11.3, F‑m12) |
| `npm run kb:backlog:metrics` | the **same** snapshot on the CLI (for a container without an HTTP client) | an operator running the drain |
| `npm run kb:backlog:drain:plan` / `npm run kb:backlog:drain:apply` | the drain | an operator |
| `npm run kb:backlog:requeue:plan` / `npm run kb:backlog:requeue:apply` | the bounded, class-aware re-queue | an operator |

### 11.2 The metric set

| Metric | Definition | Source |
|--------|-----------|--------|
| `queue.byStatus` | the count per status (4 statuses) | `pending_tasks` GROUP BY status |
| `queue.byStatusAndType` | the count per (status, task_type) | ditto |
| `queue.pendingByType` | the PENDING count per task type | ditto |
| `queue.failedByErrorClass` | the FAILED count per `error_class` | `error_class` (backfilled, §11.4) |
| `queue.failedNonTerminal` | FAILED with `dead_lettered_at IS NULL` — the number that must reach **0** | |
| `queue.failedDeadLettered` | FAILED with `dead_lettered_at IS NOT NULL` | |
| `queue.contextOverflow` | the FAILED rows classified as `context_overflow` — must reach **0** | |
| `queue.duplicateLiveTasks` | the number of `(entry_id, task_type, content_hash)` groups with more than one PENDING/PROCESSING row — must be **0** | measured: **2 (prod, 2026‑12‑16) / 51 (UAT, 2026‑12‑17)** — the two numbers are **two different measurements** (the prod snapshot of 2026‑12‑16 and the UAT snapshot of 2026‑12‑17); the v1.1 wording *"measured today: 2"* is **SUPERSEDED (v1.1)** (it implied a single, current value). The **canonical** measurement of the UAT is **49** (the Node-computed recipe-A hash — §7.4.1); the **51** is the **DB-column** measurement of the same snapshot (§7.4.1, F‑m2) |
| **`queue.liveRowsWithoutHash`** (amended v1.1) — **scope-relative** (amended v1.3) | the number of PENDING/PROCESSING rows whose `content_hash` is `NULL` or `''` **in the scope of the measurement** — the live rows the partial index **does not protect**. Measured on the UAT **before** the R7 APPLY: **9,427 / 9,427** (the index was inert); **after** the R7 APPLY the **scope** residual is **0** ✔ and the **global** residual is **712** (context only — §7.4.1, D28) | `pending_tasks` WHERE `status IN ('PENDING','PROCESSING') AND (content_hash IS NULL OR content_hash = '')` (+ the project scope) |
| `queue.backlogDeferred` | the PENDING rows whose `next_attempt_at` is in the future (the backoff queue) | |
| `queue.oldestPendingAgeSec` | the age of the oldest PENDING row — the drain-progress indicator | |
| `corpus.entriesTotal` | `knowledge_entries` total | |
| `corpus.byType` | the count per knowledge type | |
| `corpus.byScopeTier` | the count per (scope, tier) | measured in §2.2 |
| `corpus.workerFindings.total` | the `WORKER_FINDING` count | measured: 28,589 |
| `corpus.workerFindings.bySourceRoot` | the count per root (`temp-kb` / `worker-findings` / `worker-verdicts`) | measured in §2.3 |
| `corpus.workerFindings.distinctSessions` | the number of distinct session segments | measured: 765 |
| `corpus.searchablePct` | the % of the corpus visible to a normal search | measured: 15.7 % |
| `thresholds` | the §8.5 verdict: the thresholds, the measured values and the pass/fail | |

> **The two metrics travel together — `duplicateLiveTasks` + `liveRowsWithoutHash` (amended v1.1 — SA4E-459 wave 0' — post-pilot).** They are **not** two independent counters: together they **explain the cause** of a live duplicate. **`duplicateLiveTasks > 0` AND `liveRowsWithoutHash > 0`** ⇒ the legacy rows carry `content_hash = ''` ⇒ the partial unique index **does not cover them** ⇒ the duplicates are a **data condition**, **not** a script defect ⇒ **warn only**, the CLI prints the warning of §11.4 and **does NOT abort** (exit `0`). **`duplicateLiveTasks > 0` AND `liveRowsWithoutHash = 0`** ⇒ every live row is hashed, yet a duplicate survives ⇒ the index predicate or the create path is broken ⇒ still warn-only, but this one is a **real defect** — the R7 batch (§7.4) is the remedy. **`duplicateLiveTasks = 0`** ⇒ the live set is unique and the threshold of §8.5 is met. The warning is emitted by `npm run kb:backlog:metrics` (`backlog-metrics.mjs:55-66`) and names both counters. **A non-zero `liveRowsWithoutHash` is never an abort condition** — it is a **data condition** that the R7 batch (§7.4) resolves.

> **⚠️ amended v1.3 (D28) — a residual number MUST carry its scope.** The `queue.liveRowsWithoutHash` of the drain / the re-queue report is measured **in the scope of the command** (the project scope of §8.3). The **global** figure is a **different measurement** and it lives in the **R7 report** under the shipped field `globalLiveRowsWithoutHash` (+ the two breakdowns). ⇒ **a reader MUST never compare the scope residual with the global one** and conclude that one of them is wrong: after the R7 APPLY the scope residual is **0** and the global residual is **712** (the rows of the other projects + the 467 rows) — both are **correct** at the same time. The v1.2 wording that mixed the two levels is **SUPERSEDED (v1.2)**.

### 11.3 The HTTP endpoint

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — this endpoint is a DEFERRED DESIGN, not a wave-0' deliverable (F‑m12).** The **CLI** `npm run kb:backlog:metrics` is **SHIPPED** and runs (`backend/scripts/kb-backlog/backlog-metrics.mjs` → `collectBacklogMetrics`, `backend/src/modules/memory/task-queue/backlog-metrics.ts:64`). The **HTTP route** `GET /api/v1/enrichment/backlog-metrics` **does NOT exist**: `collectBacklogMetrics` has **no** route caller (the only caller in the repo is the CLI script). ⇒ the route below is the **designed** surface for a **later** wave; it is **NOT** an acceptance criterion of wave 0' and **NOT** a deliverable that QA must sign off in this wave. **Consequently:** (a) the **freshness check** of §16.2 MUST NOT use this route — it uses the **CLI** (`npm run kb:backlog:metrics`) until the route is implemented; (b) the **Screen Inventory** of §16.3 marks it **DEFERRED**; (c) **AC‑B.12** is split in §19 — the **CLI is Shipped**, the **endpoint is DEFERRED**. The v1.1 text, which presented the endpoint as a deliverable of this wave, is **SUPERSEDED (v1.1)** and kept below for traceability.

**`GET /api/v1/enrichment/backlog-metrics`** (the designed surface — **DEFERRED**)

| Aspect | Value |
|--------|-------|
| The mount | the existing enrichment route group (`enrichment-status-routes.ts:31`) — the file is already mounted, so **no new route file** and **no change to `HttpRouteRegistrar-routes.ts`** (which keeps that file exclusively 467's) |
| The path | `/api/v1/enrichment/backlog-metrics` |
| The auth | `jwtAuth` + `rateLimiter` + `requireEnrichmentAdmin` — **the same chain as `/enrichment/failures`** (`enrichment-status-routes.ts:66-71`) |
| The scope | the `X-Project-Id` header (`enrichment-auth-guard.ts:5-12`); when absent, the snapshot covers all projects and the response says `projectId: null` |
| The rate limit | the shared `rateLimiter` middleware |
| The method | GET (read-only) |
| The body | none |

**Response `200`:**

> ⚠️ **amended v1.3 — this example is the PRE‑R7 snapshot (2026‑12‑16), not a post‑R7 value.** It is kept verbatim (the route is **DEFERRED**, so there is no live payload to show) ⇒ `liveRowsWithoutHash: 9427` and `duplicateLiveTasks: 2` are the **before** values of the prod snapshot. The **post‑R7** measured values are in Appendix A.2 (the **scope** residual **0**, the canonical duplicate count **0**, the **global** residual **712** — D28). A reader must not read the example as the current state.

```json
{
  "data": {
    "measuredAt": "2026-12-16T11:40:00.000Z",
    "projectId": "3e268111b055",
    "queue": {
      "byStatus": { "PENDING": 9377, "PROCESSING": 0, "COMPLETED": 0, "FAILED": 15372 },
      "byStatusAndType": {
        "PENDING":  { "TAG_ENRICHMENT": 5222, "CODE_ENRICHMENT": 3911, "VECTOR_EMBEDDING": 244 },
        "FAILED":   { "CODE_ENRICHMENT": 15372 }
      },
      "pendingByType": { "TAG_ENRICHMENT": 5222, "CODE_ENRICHMENT": 3911, "VECTOR_EMBEDDING": 244 },
      "failedByErrorClass": {
        "context_overflow": 14886, "symbol_not_found": 292, "network": 91,
        "provider_5xx": 53, "timeout": 49, "invalid_utf8": 1, "unknown": 0
      },
      "failedNonTerminal": 15372,
      "failedDeadLettered": 0,
      "contextOverflow": 14886,
      "duplicateLiveTasks": 2,
      "liveRowsWithoutHash": 9427,
      "backlogDeferred": 0,
      "oldestPendingAgeSec": 104320
    },
    "corpus": {
      "entriesTotal": 34628,
      "byType": { "WORKER_FINDING": 28589 },
      "byScopeTier": { "WORKING/PROJECT": 31870, "SEMANTIC/PROJECT": 2478 },
      "workerFindings": {
        "total": 28589,
        "bySourceRoot": { "temp-kb": 27958, "worker-findings": 488, "worker-verdicts": 143 },
        "distinctSessions": 765
      },
      "searchablePct": 15.7
    },
    "thresholds": {
      "pendingMax": 100,
      "failedNonTerminalMax": 0,
      "contextOverflowMax": 0,
      "duplicateLiveTasksMax": 0,
      "passed": false,
      "violations": [
        { "metric": "queue.pendingByType.TAG_ENRICHMENT", "actual": 5222, "threshold": 100 },
        { "metric": "queue.failedNonTerminal", "actual": 15372, "threshold": 0 },
        { "metric": "queue.contextOverflow", "actual": 14886, "threshold": 0 },
        { "metric": "queue.duplicateLiveTasks", "actual": 2, "threshold": 0 }
      ]
    }
  },
  "error": null
}
```

**Error responses**

| Status | Body | When |
|--------|------|------|
| `401` | the standard JWT error | a missing/invalid token (`jwtAuth`) |
| `403` | `identityDenied` | the missing `X-Project-Id` header or a missing permission (`enrichment-auth-guard.ts:14-18`) |
| `429` | the standard rate-limit body | the rate limiter |
| `503` | `{ "error": "Enrichment service unavailable", "details": "TaskWorker not initialized" }` | the TaskWorker is not up — the same pattern as `/enrichment/status` (`enrichment-status-routes.ts:41-42`) |
| `500` | `{ "error": "Failed to retrieve backlog metrics", "details": "…" }` | a DB failure |

### 11.4 The CLI contract

| Command (K1 — the alias) | Mode | Env (K2) / knobs | Exit code | Output |
|-----------------------|------|------------------|-----------|--------|
| `npm run kb:backlog:metrics` | **read-only — mode cố định PLAN** (never writes) | `KB_BACKLOG_PROJECT` (`--json` is the default output, `--markdown` for the Markdown variant) — **no MODE env**: the mode can not be changed; `KB_BACKLOG_MODE=apply` ⇒ refuse, exit 2, `KB_BACKLOG_MODE_CONFLICT`, zero writes | 0 ok · **`2` refused** (`KB_BACKLOG_REFUSED` — see the exit-code note below) | the §11.2 payload (the same aggregation, the same code path) |
| `npm run kb:backlog:requeue:plan` | **PLAN** | `KB_BACKLOG_MODE=plan` · `KB_BACKLOG_PROJECT` (required) · `KB_BACKLOG_LIMIT` (default 500, max 500) | 0 ok · **`2` refused** | the dry-run plan: the rows that **would** be re-queued, per class |
| `npm run kb:backlog:requeue:apply` | **APPLY** | `KB_BACKLOG_MODE=apply` · `KB_BACKLOG_PROJECT` (required) · `KB_BACKLOG_LIMIT` (default 500, max 500) · `KB_BACKLOG_ALLOW_WRITE=1` · `KB_BACKLOG_BACKUP_VERIFIED=1` | 0 ok · **`2` refused** | `{ "requeued": N, "deadLettered": N, "skippedTerminal": N, "skippedContextOverflow": N, "skippedDuplicateLive": N, "skippedUnhashable": N, "failedByClass": {…}, "duplicateLiveTasks": N, "liveRowsWithoutHash": N, "measuredAt": "…" }` — the **real** payload shape (amended v1.2 — F‑m10; the v1.1 example named `skippedTerminalClass` and `skippedDeadLettered`, the latter being **vestigial / always 0** and **not** part of the payload) |
| `npm run kb:backlog:drain:plan` / `:apply` | **PLAN** / **APPLY** | see §8.3 | 0 ok · **`2` refused** · `3` the overflow fix is not deployed | the `BacklogDrainReport` — the **shipped** shape of §10.2 |

> **The exit codes of the `kb:backlog:*` scripts (amended v1.2 — F‑m4, generalised from §7.4.3 / §11.4.3).** The shipped plumbing emits exactly **three** exit codes: **`0`** (the script ran to the end), **`2`** (a **refusal** — `refuse()` prints one reason line and calls `process.exit(2)`, `kb-backlog-errors.mjs:32-37`) and **`3`** (`refuseFixNotDeployed` — `KB_BACKLOG_FIX_NOT_DEPLOYED`, `:39-43`). ⇒ **the exit code `1` is NOT reachable**: it is emitted neither for *"a query failed"* nor for *"a partial failure"* — a failed query is caught and routed through `refuse()` ⇒ **exit 2** with `KB_BACKLOG_REFUSED`. The v1.1 wording (*"`1` a query failed"*, *"`1` partial"*) is **SUPERSEDED (v1.1)** in §7.4.3, §11.4.3 and §11.4. **⇒ the R7 implementation MUST map the raw PostgreSQL unique violation (`23505`) explicitly to `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING`** (**exit 2**, the pass is **rolled back**) — the shipped plumbing does **not** map `23505` yet. **The evidence of the dedupe is a real `INSERT` failing with the real `23505` — never `pg_indexes`** (a catalogue row is a schema fact, not a behaviour fact; §7.4.5, AC‑B.13.3).

> **The exit code `2` (refused) means:** one of the three conditions of §8.3 is missing (target DB not allow-listed · `KB_BACKLOG_ALLOW_WRITE` ≠ 1 · `KB_BACKLOG_BACKUP_VERIFIED` ≠ 1) ⇒ the runner prints **one** reason line on stderr and performs **zero writes**.

#### 11.4.1 The `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` knob (amended v1.1 — SA4E-459 wave 0' — post-pilot)

| Aspect | Value |
|--------|-------|
| The env var | **`KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW`** |
| The default | **OFF** |
| The **only** value that turns it ON | **`'1'`** — after `trim()` |
| Every other value ⇒ **OFF** | `'0'`, `'true'`, `'yes'`, `'on'`, the empty string, `'-'`, `'TRUE'`, `'01'` ⇒ **OFF**. The comparison is **exact and case-sensitive**: `(env.KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW ?? '').trim() === '1'` (`backlog-cli-contract.ts:60-64`) — it is **not** a truthiness test, so a typo can never open the gate |
| The scope of the knob | **per class** — it gates the `context_overflow` rows **only**. It is **an additional condition**, **not** a replacement for the three APPLY conditions of §8.3 (`KB_BACKLOG_ALLOW_WRITE` + `KB_BACKLOG_BACKUP_VERIFIED` + the target allow-list) |
| Where it is read | `backlogAllowContextOverflow(env)` — a **pure** function, shared by the CLI and the drain; the value is passed down as `allowContextOverflow` in `BacklogDrainOptions` |

**The behaviour when the knob is OFF (the default).** The `context_overflow` rows are **NOT** re-queued — they stay `FAILED`; they are **filtered out inside the scan loop** (§6.5.1), so they do not occupy the candidate window; the report counts them in `skippedContextOverflow` and **`contextOverflowPolicy`** carries the reason (§10.2, A3-3): *"the context_overflow rows are NOT re-queued: the conservative token estimator (3.0 chars/token) must be DEPLOYED in the RUNNING backend first — set KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1 to acknowledge that and include them"* (`CONTEXT_OVERFLOW_SKIPPED_REASON`, `backlog-cli-contract.ts:67-70`).

**The behaviour when the knob is ON — the mandatory warning.** The CLI prints it on **stderr** before the run (`requeue-backlog.mjs:81-83`): *"KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1 — the context_overflow rows WILL be re-queued. This REQUIRES the conservative token estimator (3.0 chars/token, marker `sa4e-468/3.0/0.85`) to be DEPLOYED in the RUNNING backend (the worker instance must have been restarted with the new build); with the old estimator (/4) the very same failures will be reproduced."* (`CONTEXT_OVERFLOW_ENABLED_WARNING`, `backlog-cli-contract.ts:73-78`). **The why:** the CLI cannot prove that the **running** backend carries the new build — the operator's acknowledgement **is** the proof; with the old estimator (**chars/4**) the identical `context_overflow` failures are reproduced ⇒ the re-queue would only create more failures. **The marker:** the required estimator version is **pinned** in the CLI (`REQUIRED_TOKEN_ESTIMATOR_VERSION = 'sa4e-468/3.0/0.85'`, `backlog-cli-contract.ts:49`) and the script **refuses** (exit `3`, `KB_BACKLOG_FIX_NOT_DEPLOYED`) when the build's estimator does not match the pin — the check is deliberately **not** a tautology (the pin is a literal, not a re-export of the estimator's own constant). **The report:** `contextOverflowPolicy` = *"the context_overflow rows are INCLUDED (the operator acknowledged the knob)"*. **The backoff:** a re-queued `context_overflow` row gets **`next_attempt_at = NULL`** — **no** backoff (§6.5.1).

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the estimator check is BUILD-LEVEL, not a runtime-level proof (D18).** The pin comparison (`sa4e-468/3.0/0.85`) is a **build-level** check: it proves that **the build the CLI runs from** carries the conservative estimator. It does **not** prove that the **running worker** does — the worker is a **separate process** with its own start time. ⇒ the **runtime-level** guarantee remains **the operator's acknowledgement** (the knob `= 1` + the mandatory warning). **No wording in this TDD may be read as *"the CLI proves the running worker is fixed"*.** The v1.1 wording is not contradicted — it already states that the CLI cannot prove it — but it is now **explicit** so that no QA sign-off can be based on the build-level check alone.

#### 11.4.2 The transcript header — the knob is visible (amended v1.1)

The self-proving header of §8.3 is **unchanged in format**; the knob is one of the resolved env values it prints. The header remains the **first stdout line** of every `kb:backlog:*` script:

```
argv: ["--apply"] · env: KB_BACKLOG_MODE=- KB_BACKLOG_TARGET_DB=- KB_BACKLOG_ALLOW_WRITE=1 KB_BACKLOG_ALLOW_PROD=- KB_BACKLOG_BACKUP_VERIFIED=1 KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1 KB_BACKLOG_LIMIT=- KB_BACKLOG_BATCH_SIZE=- KB_BACKLOG_CONCURRENCY=- KB_BACKLOG_TASK_TYPE=- KB_BACKLOG_PROJECT=- · mode: APPLY
```

**The rules.** The format is **unchanged** — `argv: [...] · env: ... · mode: PLAN|APPLY` (`buildBacklogHeader`, `backlog-cli-contract.ts:99-107`); the header adds **no new line** and changes **no format** — it is the same single line, with one more resolved env value in it. **`KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW`** appears in the `env:` segment with its **resolved** value (`-` when unset) ⇒ the transcript proves whether the gate was open. The header prints the **whole** `BACKLOG_ENV_VARS` list, in the fixed order of `backlog-cli-contract.ts:28-40` — the knob was **added to that list**, so every other script's header now carries it too. The header shows the **raw env value**; the **resolved** ON/OFF state is reported by the payload field `allowContextOverflow` (a boolean) and by `contextOverflowPolicy` (the reason) — the two together are the unambiguous evidence.

#### 11.4.3 The R7 hash aliases (amended v1.1 — see §7.4 for the full contract)

| Command (K1) | Mode | Env (K2) / knobs | Exit code |
|--------------|------|------------------|-----------|
| `npm run kb:backlog:hash:plan` | **PLAN** — read-only, the mode is **fixed to PLAN** (like `kb:backlog:metrics`) | `KB_BACKLOG_PROJECT` (**REQUIRED** — amended v1.3, deviation 2) · `KB_BACKLOG_LIMIT` (**default 10** — the **duplicate groups resolved per pass**, amended v1.3, deviation 1) · `KB_BACKLOG_TASK_TYPE` · `KB_BACKLOG_HASH_PROBE=1` (opt-in, §7.4.6) | 0 ok · **`2` refused** (`KB_BACKLOG_REFUSED` / `KB_BACKLOG_PROJECT_REQUIRED` / `KB_BACKLOG_MODE_CONFLICT` — **every** failure, incl. a failed query, is routed through `refuse()`) |
| `npm run kb:backlog:hash:apply` | **APPLY** — the **three** conditions of §8.3 hold simultaneously | `KB_BACKLOG_MODE=apply` · `KB_BACKLOG_PROJECT` (required) · `KB_BACKLOG_LIMIT` (**default 10** — the **duplicate groups resolved per pass**; **1 group ⇒ exactly 1 row** moves to `FAILED`) · `KB_BACKLOG_ALLOW_WRITE=1` · `KB_BACKLOG_BACKUP_VERIFIED=1` · the target allow-list | 0 ok · 1 partial · **`2` refused** (`KB_BACKLOG_REFUSED` / `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING` / `KB_BACKLOG_PROJECT_REQUIRED` / `KB_BACKLOG_PROBE_WRITE_LEAK`) |

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — the exit code `1 = a query failed` is NOT reachable (F‑m4).** The shipped plumbing routes **every** error through `refuse()` (`backend/scripts/kb-backlog/lib/kb-backlog-errors.mjs:32-37`) ⇒ **`process.exit(2)`** with the code `KB_BACKLOG_REFUSED`. ⇒ the R7 commands use **`2`** for every refusal; the v1.1 wording *"`1` a query failed"* is **SUPERSEDED (v1.1)** and kept above for traceability. **The R7 implementation MUST map the raw PostgreSQL unique violation (`23505`) explicitly to `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING`** (**exit 2**, the pass is **rolled back**) — the shipped plumbing does **not** map `23505` yet. **The evidence of the dedupe is a real `INSERT` failing with the real `23505` — never `pg_indexes`** (a catalogue row is a schema fact, not a behaviour fact; §7.4.5, AC‑B.13.3).

The aliases are `"kb:backlog:hash:plan": "tsx scripts/kb-backlog/hash-backlog.mjs --dry-run"` and `"kb:backlog:hash:apply": "tsx scripts/kb-backlog/hash-backlog.mjs --apply"` — the flag lives **inside** the alias string (**K1**), never after a `--` (**npm ≥ 11.12.0** swallows it). **The `tsx` prefix is mandatory (amended v1.2 — F‑M1):** the backlog scripts import `.ts` modules ⇒ the alias MUST use **`tsx`** (the **shipped** convention, `backend/package.json:61-67`); **`node` fails with `ERR_MODULE_NOT_FOUND`** (reproduced 2026‑12‑17 — `Cannot find module '…/backlog-cli-modes.js' imported from '…/backlog-cli-contract.ts'`). The report fields and the machine-readable error codes are in §7.4.3 / §7.4.4.

> **✅ amended v1.3 — the R7 implementation has SHIPPED (the v1.2 "MUST map" wording is SUPERSEDED (v1.2)).** The `23505` → `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING` mapping, the project-scope guard, the per-pass bound, the global breakdown of the report and the probe contract of §7.4.6 are **all implemented** (DEV `49718655` + `9d9d9725` + `bace2b23`) and **exercised on the UAT** (the SM's 13/13 verification — Appendix A.2). The aliases above are the **shipped** ones and they ran with `KB_BACKLOG_HASH_PROBE=1` in the read-only PLAN mode (exit 0).

**The backfill step.** The 15,372 pre-existing FAILED rows have `error_class = NULL`. The metric endpoint classifies them **on read** (the same pure function) so the numbers are correct immediately; the **materialisation** happens in a bounded backfill that the re-queue command performs as its first step:

| # | Step | Detail |
|---|------|--------|
| BL-1 | Compute the hash for the existing rows | `content_hash = sha256(canonical(parse(payload)))` — computed in Node (portable across both engines; SQLite has no `sha256` built-in, PostgreSQL does) |
| BL-2 | **Dedupe before hashing** | two live rows with the same `(entry_id, task_type, canonical_payload)` would violate the new unique index ⇒ the older row is first moved out of the live statuses (**not deleted** — it is moved to FAILED with `error_class = 'duplicate_live'` **and** `dead_lettered_at = now()`, exactly as **R7‑2** of §7.4.2), then the hash is set. **amended v1.2 (F‑m1): the class is `duplicate_live` — the v1.1 name `duplicate_superseded` is SUPERSEDED (v1.1) and must not be used anywhere** |
| BL-3 | Set `error_class` | via the classifier (§4) |
| BL-4 | Verify | `SELECT COUNT(*) FROM pending_tasks WHERE error_class IS NULL AND status = 'FAILED'` ⇒ 0; `SELECT COUNT(*) FROM pending_tasks WHERE content_hash IS NULL` ⇒ 0 (except the rows that are COMPLETED, which are excluded from the index anyway) |

**The backfill is bounded** (500 rows per call) and runs inside the re-queue command — it is never a separate unbounded job.

### 11.5 The audit trail

The metric endpoint is read-only and does **not** write an audit entry (the same as `/enrichment/status`). The **re-queue** and the **drain** are mutations and therefore write an audit entry through the existing `recordAudit` helper (`enrichment-status-routes.ts:156-164`), with the action `enrichment_backlog_requeue` / `enrichment_backlog_drain` and the actor / project scope.

---

## 12. Integration Design

### 12.1 Integration inventory

| System | Direction | Protocol | Component | Failure behaviour |
|--------|-----------|----------|-----------|-------------------|
| PostgreSQL `sa4e_db` | bidir | TCP / `pg` | the queue repository, the corpus metrics | a DB failure ⇒ the endpoint returns `500`; the drain aborts the current batch |
| The LLM provider (OpenAI-compatible) | outbound | HTTPS | the enrichment handler | a 400 context overflow ⇒ the re-budget (§5.4); a 5xx / a network failure ⇒ the backoff (§7.2) |
| The task worker | in-process | the `TaskWorker` / `PendingTaskRepository` | the drain runner | the worker is idle while the drain runs ⇒ the two must not claim the same row (the claim is atomic, `PendingTaskRepositoryWrites.ts:57-72`) |
| The search engine (BM25 + tsvector) | in-process | the `MemoryEngine` | the `include_worker_findings` path | unchanged — the flag only changes the SQL filter |
| The extension (`pi-workflow`) | inbound (the writers) | the MCP ingest path | **not modified** (C-6) | — |

### 12.2 The drain sequence (external interaction)

| # | Step | Interaction | Timeout | Retry |
|---|------|-------------|---------|-------|
| 1 | the pre-flight check | a local config/version read | 1 s | — |
| 2 | the FAILED classification | PG read | 30 s per batch | 3 x exponential |
| 3 | the dead-letter pass | PG write (bounded 500) | 60 s | 3 x exponential |
| 4 | the re-queue | PG write (bounded 500, project-scoped) | 60 s | 3 x exponential |
| 5 | the claim loop | PG read + write, batch by batch | 30 s per batch | 3 x exponential |
| 6 | the LLM call (per task) | HTTPS to the provider | `llmTimeout` = 120,000 ms | the task-level backoff |
| 7 | the report | a local file + stdout | — | — |

**Transaction policy.** Each batch is one transaction. The drain is **not** one transaction for the whole run: a 9,133-task run against an LLM provider takes minutes and must be interruptible.

**Idempotency.** Re-running the drain is safe: the claim moves a row to PROCESSING (atomic), the completion is an idempotent UPSERT into the enrichment tables, and a re-queue only touches FAILED rows that are not dead-lettered.

### 12.3 The re-budget sequence (the runtime recovery)

| # | Step | Component | Notes |
|---|------|-----------|-------|
| 1 | the prompt is built with the corrected budget | `CodeEnrichmentPromptBuilder.build` | §5.3 |
| 2 | the LLM call | `callLLMWithTimeout` | |
| 3 | a 400 context overflow | caught | `isContextOverflow(err)` matches the provider's message |
| 4 | the re-budget with half the budget and **one** retry | `callWithOverflowRecovery` | §5.4 |
| 5 | a second overflow | thrown as a terminal error | `context_overflow_after_rebudget: …` |
| 6 | the task lifecycle classifies it | `handleTaskError` | terminal ⇒ dead-letter (§7.3) |

### 12.4 Timeout / retry / circuit-breaker configuration

| Concern | Value | Rationale |
|---------|-------|-----------|
| The LLM call timeout | `llmTimeout` = **120,000 ms** (the existing default) | `TaskWorkerConfig.ts:54` |
| The enrichment API timeout | 30 s per provider call | `task-dispatch.ts` / the existing enrichment client |
| The task-level retry | `maxRetries` = 3 (the existing default) + the backoff | `TaskWorkerConfig.ts:49` |
| The backoff curve | 5 s → 15 min, exponential + ±20 % jitter | §7.2 |
| The provider circuit breaker | **not added** | the backoff already bounds the load; a breaker would hide the failures that the drain must observe |
| The drain batch timeout | 60 s per batch | |

### 12.5 Fallback strategies

| Failure | Fallback | Observable signal |
|---------|----------|-------------------|
| The provider is down | the task is deferred with a backoff | the backlog grows; `queue.oldestPendingAgeSec` rises; the metric endpoint shows it |
| The provider rejects a prompt | the re-budget (§5.4), then a terminal error | the warn log + the dead-letter |
| The DB is unreachable | the drain aborts the batch and exits 1 | the CLI reports the DB error |
| The metric query fails | the endpoint returns `500` | — |

---

## 13. Security Design

### 13.1 Authentication & authorization

| Surface | Control | Evidence |
|---------|---------|----------|
| `GET /api/v1/enrichment/backlog-metrics` | `jwtAuth` + `rateLimiter` + `requireEnrichmentAdmin` (the `ADMIN` / `CONFIG_EDIT` permission) | the identical chain as `/enrichment/failures` (`enrichment-status-routes.ts:66-71`); the required permissions at `enrichment-auth-guard.ts:26-28` — **the route itself is DEFERRED (§11.3, F‑m12); this row is the design, not a shipped guard** |
| The project scope | the `X-Project-Id` header — **required**, no implicit "all projects" for a mutation | `enrichment-auth-guard.ts:14-18` |
| The drain / requeue CLIs | OS + DB credential; no HTTP listener | — |
| The `mem_search` flag | no new privilege — the flag is **not** a permission gate, it is a **scope** gate | §9.3 |

**The flag is not an authorization bypass.** It narrows the result set to one session; it cannot widen the caller's project scope (the scope filter is applied separately, `dispatchers/search.ts:26` + `applyScopeFilter`).

### 13.2 Data protection

| Aspect | Control |
|--------|---------|
| Data at rest | unchanged — the drain writes no new content, only task states |
| Data in transit | unchanged — the existing provider connection |
| The failure text | the `error` column already contains the provider's raw message (including the prompt-size numbers). 468 **classifies** it but does **not** copy it anywhere new |
| The audit trail | the re-queue and the drain write an audit entry with the actor, the username and the project scope (`enrichment-status-routes.ts:156-164`) — the same channel as the existing retry audit |

### 13.3 Input validation & sanitization

| Input | Validation | Where |
|-------|-----------|-------|
| `include_worker_findings` | a boolean; anything else ⇒ the schema rejects it | `SearchFilterArgsSchema` (`search-filters.ts:53-64`) |
| `source_prefix` | the shape regex (§9.3) **when** the flag is on; the existing `escapeLike` always | `search-filters.ts:95`, `search-filter-sql.ts:98` |
| The CLI flags | an allow-list; an unknown flag ⇒ exit code 2 | `backend/scripts/kb-backlog/*.mjs` |
| `--limit` / `--batch-size` (or `KB_BACKLOG_LIMIT` / `KB_BACKLOG_BATCH_SIZE`) | a positive integer, clamped to the documented maxima (500 / 5,000). **Per command family**: the **`kb:backlog:requeue:*` / `kb:backlog:drain:*`** maxima are **500 / 5,000**; the **`kb:backlog:hash:*`** commands use their own bound (default **10 duplicate groups per pass** — §7.4.3 / deviation 1) and their own unit — the two are **not** the same knob |
| `--project` (or `KB_BACKLOG_PROJECT`) | required for every mutation; it must be a known project id (the DB scope check applies) | §6.5 |
| The payload hash | computed from the **parsed** payload, never from a raw string | §7.1.2 |

**SQL-injection posture.** Every query uses bound parameters. The only literal SQL introduced by 468 is in the DDL (constant text) and in the classifier (pure TypeScript). The `source_prefix` reaches the SQL as a **bound parameter** after `escapeLike`.

### 13.4 Audit logging

| Event | Log | Level | Fields |
|-------|-----|-------|--------|
| The drain starts / ends | pino | info | `dryRun`, `limit`, `claimed`, `completed`, `failed`, `deadLettered`, `durationMs` |
| A task is dead-lettered | pino | warn | `taskId`, `entry_id`, `errorClass`, `error` |
| A task is deferred | pino | debug | `taskId`, `errorClass`, `nextAttemptAt`, `backoffMs` |
| The re-queue runs | pino | info | `requeued`, `skippedTerminal`, `actor`, `projectScope` (amended v1.2 — F‑m10: the canonical field name is `skippedTerminal`; `skippedDeadLettered` is **vestigial / always 0** and is **not** logged as an active counter) |
| A context overflow is recovered | pino | warn | `strategy`, `inputBudget`, `halfBudget` |
| A context overflow is terminal | pino | warn | `strategy`, `error` |
| `include_worker_findings` is rejected | pino | info | `reason` (the missing/invalid prefix) |

### 13.5 Threat considerations

| Threat | Mitigation |
|--------|-----------|
| A cross-session data leak via `include_worker_findings` | the mandatory, shape-validated session prefix + the ANDed `source LIKE` clause + the leak test (IM-3) |
| A mass re-queue that floods the provider | the bounded re-queue (500/call), the backoff, the project scope, the admin gate |
| A malicious payload inflating the content hash | the hash is over the **parsed** payload; the payload is bounded by the task-creation path |
| A destroyed audit trail | no deletion (§6); the mutation audit entry is written for every re-queue and drain |
| A denial of service through the metric endpoint | the rate limiter + the admin gate + the read-only nature |

---

## 14. Performance & Scalability

### 14.1 Caching

| What | Where | TTL | Rationale |
|------|-------|-----|-----------|
| The metric snapshot | **not cached** | — | the point-in-time rule (§8.6) requires a coherent snapshot; a cache would mix two moments |
| The error classification | **not cached** | — | the classifier is a pure function over a short string; caching would cost more than it saves |
| The backoff schedule | **stored on the row** | n/a | it must survive a restart (§7.2) |
| The context window | the existing 5-minute TTL cache (`context-window.ts:18-19`) | 5 min | unchanged — the discovery is a network call to the provider |

**No new cache dependency is introduced.**

### 14.2 The cost of the changes

| Operation | Before | After | Assessment |
|-----------|--------|-------|------------|
| `create` | 1 SELECT + 1 INSERT | 1 SELECT + 1 INSERT (+ a hash computation) | the hash is O(payload) — the payload is < 1 KB ⇒ negligible |
| `claimBatch` | a `status = PENDING` scan | + `next_attempt_at` | the new partial index `idx_pending_tasks_next_attempt` keeps the candidate set small; the claim is bounded by `LIMIT ?` |
| `markFailed` | 1 UPDATE | 1 UPDATE (+ `error_class`, `next_attempt_at`) | negligible |
| The metric snapshot | — | ~6 aggregate queries over `pending_tasks` (the largest table) | the tables are small (15 k FAILED + 9 k PENDING); the indexes on `(error_class, status)` and `(status, task_type)` cover the grouping |
| The backfill | — | 15,372 classification + hash computations | bounded to 500 rows per call; a one-off cost of a few seconds |
| The search with the flag | the same query + a prefix filter | + the `idx_ke_source_prefix` index | **before** the index the prefix query is a **Seq Scan** (measured); **after**, it is an index scan (§9.7) |

### 14.3 Query optimization notes

| Note | Detail |
|------|--------|
| The dedupe lookup | `(entry_id, task_type, content_hash)` with `status IN (PENDING, PROCESSING)` — the partial unique index covers exactly this predicate, so the lookup is an index probe |
| The claim | `status = 'PENDING' AND (next_attempt_at IS NULL OR next_attempt_at <= now())` — the partial index is on `(next_attempt_at) WHERE status = 'PENDING'` |
| The metric grouping | `GROUP BY status, task_type` — an index on `(status, task_type)` would help; the existing table has only the PK, so 468 adds `idx_pending_tasks_error_class (error_class, status)` and may add `(status, task_type)` — **decision**: add `idx_pending_tasks_status_type ON pending_tasks(status, task_type)` (measured table size makes it cheap and it serves every dashboard query) |
| The session-prefix search | `source LIKE 'prefix%'` — requires `text_pattern_ops` under the `en_US.utf8` collation (§9.7) |

### 14.4 The drain throughput model

| Parameter | Value | Source |
|-----------|-------|--------|
| The worker concurrency | 3 | `TaskWorkerConfig.ts:35` |
| The poll interval | 2,000 ms | `TaskWorkerConfig.ts:46` |
| The LLM call | ~2-10 s per task (provider dependent — **chưa xác minh**) | — |
| The theoretical drain rate | ~0.3-1.5 tasks/s | 3 concurrent / (2-10 s) |
| The 9,133-row drain | **~1.7 h to ~8.4 h** | the arithmetic above |
| The drain runner's own concurrency | 2 (the default) — **REPORTED, not used**: the runner does not execute the tasks (§8.2 TA Note, F‑M2); the worker concurrency below is the one that matters | §8.3 |

> The drain rate is dominated by the provider latency, **not** by the database. 468 therefore does **not** raise the concurrency beyond the default: a higher concurrency would increase the 400/5xx rate against a provider that is already returning 14,886 context-overflow errors. The **correct** lever is the §5 fix, not the parallelism.

### 14.5 Horizontal scaling

The queue is a shared PostgreSQL table; the worker is a singleton inside one backend process (`TaskWorker`). Scaling out means running **more backend replicas**, each with its own worker — the atomic claim (`PendingTaskRepositoryWrites.ts:57-72`) makes that safe today, but the **ordering** of the claim (`ORDER BY priority DESC, created_at ASC`) means two replicas can interleave. 468 does not change the claim semantics; a multi-replica deployment is out of scope for wave 0'.

---

## 15. Monitoring & Observability

### 15.1 Logging standards

| Aspect | Convention | Evidence |
|--------|-----------|----------|
| Format | structured JSON via pino | `backend/package.json:80` |
| Levels | `info` for the lifecycle, `warn` for a dead-letter / a recovered overflow, `debug` for a deferral | — |
| Health noise | the request logger skips `/health` | `backend/src/server/middleware/request-logger.ts:20` |

**The log field contract for the backlog subsystem.**

| Field | Type | Always present |
|-------|------|----------------|
| `component` | `'kb-backlog'` | yes |
| `operation` | `'drain' | 'requeue' | 'metrics' | 'enrich'` | yes |
| `task_type` | the task type | when relevant |
| `taskId` / `entry_id` | number | when relevant |
| `errorClass` | the class from §4 | on every failure |
| `backoffMs` / `nextAttemptAt` | number / ISO string | on a deferral |
| `durationMs` | number | on every operation |

### 15.2 The metrics

The repo has no metrics registry (no prom-client dependency). 468 exposes the counters through the **metric endpoint** (§11.3) and the **metric CLI** (§11.4) — the same approach as 467.

| Metric | Definition |
|--------|-----------|
| `kb_task_backlog_pending{type}` | the PENDING count per task type |
| `kb_task_backlog_failed{class, type}` | the FAILED count per error class and per type |
| `kb_task_backoff_total{class}` | the number of deferrals per error class |
| `kb_task_backoff_pending` | the number of tasks currently in a backoff window |
| `kb_task_dead_lettered_total{class, type}` | the dead-letter counter |
| `kb_task_duplicate_live_total` | the number of duplicate live `(entry_id, task_type, content_hash)` groups |
| **`kb_task_live_rows_without_hash`** (amended v1.1) | the number of live (`PENDING`/`PROCESSING`) rows whose `content_hash` is empty ⇒ the rows the partial unique index **does not protect**. It travels with `kb_task_duplicate_live_total`: a non-zero `duplicate_live` **with** a non-zero `live_rows_without_hash` is a **data condition** ⇒ **warn only**, **never abort** (§11.2, A4) |
| `kb_enrichment_route_total{route}` | `single_shot` vs `map_reduce` vs `rebudgeted` — the proof that the §5 fix changed the routing |
| `kb_enrichment_context_overflow_total` | the context-overflow counter (must reach 0) |
| `kb_corpus_entries_total{type}` | the corpus size per type |
| `kb_corpus_worker_findings_total{root}` | the worker-findings count per source root |
| `kb_corpus_searchable_pct` | the % of the corpus visible to a normal search |

### 15.3 Health checks

| Endpoint | Purpose | Success | Degraded | Failure |
|----------|---------|---------|----------|---------|
| `GET /health` | the global backend health | `200` `status: healthy` | `503` `status: starting` | — |
| `GET /api/v1/enrichment/status` | the existing enrichment progress | `200` | — | `503` when the TaskWorker is down |
| `GET /api/v1/enrichment/backlog-metrics` | **the new** backlog + corpus snapshot | `200` | — | `500` on a DB failure — **DEFERRED, the route does not exist yet** (§11.3, F‑m12); the CLI `npm run kb:backlog:metrics` is the shipped surface |

The global `/health` endpoint (`backend/src/server/routes/health.ts:15`) is **not modified** by 468.

### 15.4 Alerting thresholds

| Alert | Condition | Severity | Rationale |
|-------|-----------|----------|-----------|
| The context overflow returns | `kb_enrichment_context_overflow_total` increases | **P1** | the §5 fix regressed — 14,886 failures in 1 day proved the impact |
| A non-terminal failure remains | `kb_task_backlog_failed` with `dead_lettered_at IS NULL` > 0 for > 1 h | **P2** | the drain / the dead-letter pass did not complete |
| The backlog does not shrink | `kb_task_backlog_pending` unchanged for 30 min while the drain is enabled | **P2** | the arrival rate >= the drain rate (§8.4) |
| The backoff queue grows | `kb_task_backoff_pending` > 1,000 | **P2** | the provider is degraded |
| The duplicates return | `kb_task_duplicate_live_total` > 0 | **P3** | the dedupe index was bypassed (a write path that does not set `content_hash`) |
| The corpus collapses | `kb_corpus_entries_total` drops by > 5 % in 1 h | **P1** | something deleted knowledge rows |

**No new alerting platform is introduced** — the thresholds are evaluated against the metric endpoint until a metrics stack exists (out of scope).

---

## 16. Deployment

### 16.1 Environment configuration

| Variable | Purpose | Default | Where |
|----------|---------|---------|-------|
| `CODE_INTEL_PORT` | the backend HTTP port | 48721 | `backend/src/config/paths.ts:93-99` |
| `DATABASE_URL` / `DATABASE_URL_FILE` | the PostgreSQL connection | prod: the Docker secret `/run/secrets/database_url` | `backend/docker-compose.yml:26,37-38` |
| `TASK_WORKER_ENABLED` | the background worker | enabled in the compose test stack | `backend/docker-compose.test.yml:35` |
| `TASK_WORKER_MAX_RETRIES` | the retry cap | 2 in the compose test stack / 3 by default | `docker-compose.test.yml:37`, `TaskWorkerConfig.ts:49` |
| `TASK_WORKER_BACKOFF_BASE_MS` | the backoff base | 100 in the compose test stack; **the new default is 5,000** | `docker-compose.test.yml:38`, §7.2 |
| `LLM_ENRICH_PROMPT_TOKEN_CAP` | the **fallback** prompt cap | 24,000 | `token-budget.ts:27-30` |
| `LLM_CONTEXT_WINDOW` | the provider window override | 24,000 in the compose file | `backend/docker-compose.yml:23` |
| `KB_BACKLOG_MODE` | the **mode** — `plan` \| `apply` (K2; the alias of §8.3 is the canonical way to set it) — **not applicable** to `kb:backlog:metrics`, whose mode is **fixed to PLAN**: `KB_BACKLOG_MODE=apply` ⇒ refuse, exit 2, `KB_BACKLOG_MODE_CONFLICT`, zero writes | **`plan`** (read-only) | §8.3, §11.4 |
| `KB_BACKLOG_TARGET_DB` | the **expected** target database — a guard, **not** a selector | `sa4e_db_uat` | §8.3 |
| `KB_BACKLOG_ALLOW_WRITE` | the **write guard** (condition 2 of the 3) | unset (writes refused) | §8.3 |
| `KB_BACKLOG_ALLOW_PROD` | permit the prod target `sa4e_db` (part of condition 1) | unset (prod refused) | §8.3 |
| `KB_BACKLOG_BACKUP_VERIFIED` | the **backup-verified** signal (condition 3 of the 3) — **replaces** the old `--i-have-a-backup` flag | unset (writes refused) | §8.3 |
| **`KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW`** (amended v1.1) | the **`context_overflow` class gate** — **OFF** by default; **only** the value `'1'` (after `trim()`) turns it ON. When OFF the `context_overflow` rows are **not** re-queued and the report carries `skippedContextOverflow` + `contextOverflowPolicy`; when ON a **mandatory warning** is printed (the conservative estimator `sa4e-468/3.0/0.85` must be **deployed in the RUNNING backend**). It is an **additional, per-class** condition — it never replaces the three APPLY conditions | unset (**OFF**) | §11.4.1 |
| `KB_BACKLOG_LIMIT` / `KB_BACKLOG_BATCH_SIZE` / `KB_BACKLOG_CONCURRENCY` | the bounds of the drain / the re-queue | 500 / 50 / 2 | §8.3, §11.4 |
| `KB_BACKLOG_TASK_TYPE` / `KB_BACKLOG_PROJECT` | the task-type filter and the project scope | both of 468's types / none (required for a mutation) | §8.3 |
| `DB_UAT_APPLY` / `DB_UAT_DOWN` | the **DevOps** apply signals — `DB_UAT_APPLY=1` for `db:uat:reset`, `DB_UAT_DOWN=1` for `db:uat:down`. **There is no `DB_UAT_MODE` and no `DB_UAT_ALLOW_DROP`** — those names never existed | unset (the DevOps scripts stay in PLAN / REFUSE) | `backend/scripts/db/uat-db-lib.mjs:132-159` |
| `DB_UAT_TARGET` / `DB_UAT_SOURCE` | the **DevOps** target database and the source dump — **there is no `DB_UAT_TARGET_DB`** | `sa4e_db_uat` / `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` | `backend/scripts/db/uat-db-lib.mjs:96-117` |

**No new configuration file is introduced.**

### 16.2 Runtime Profile (for UG evidence)

| Aspect | Value | Evidence |
|--------|-------|----------|
| Deliverable type | **API / MCP backend + CLI** (no new UI screen) | §9 does not add a screen; the flag is an MCP tool argument |
| Start command (dev) | `npm run dev` from `backend/` (tsx watch on `src/index.ts`) | `backend/package.json:11` |
| Start command (container) | `docker compose up -d` from `backend/` — service `sdlc-agent-4-enterprise` | `backend/docker-compose.yml:9-11` |
| Port | **48721** (host ↔ container); overridable with `CODE_INTEL_PORT` / `PUBLISH_HOST` | `docker-compose.yml:20`, `paths.ts:93-99` |
| Health endpoint | `GET /health` → `{ status, version, uptime, tools_loaded, modules }` | `backend/src/server/routes/health.ts:15-30` |
| Feature endpoint | `GET /api/v1/enrichment/backlog-metrics` — **DEFERRED, it does NOT exist yet** (§11.3, F‑m12). The **shipped** feature surface of this wave is the **CLI**: `npm run kb:backlog:metrics` | §11.1, §11.3 |
| Existing feature endpoint | `GET /api/v1/enrichment/status` | `enrichment-status-routes.ts:37` |
| Feature CLI | `npm run kb:backlog:metrics` · `npm run kb:backlog:drain:plan` / `:apply` · `npm run kb:backlog:requeue:plan` / `:apply` | §8.3, §11.4 |
| Config file | `backend/.env` (local) / `backend/.env.production.example` (template) / Docker secrets (prod) | `docker-compose.yml:37-38` |
| UAT database (the test + drain target) | **`sa4e_db_uat`** inside the prod Postgres instance (`sa4e-postgres`, image `pgvector/pgvector:pg16`, **PostgreSQL 16.13**, `vector` **0.8.2**), seeded with a full `pg_restore` of the prod dump. The credentials are read from `backend/.code-intel/database.json` via the DevOps `db:uat:*` scripts — **no hardcoded host/port/password** | USER decision 2026-12-16 ~11:10; §16.2a T-1…T-5 |
| Prod database (the final target) | the database **`sa4e_db`** in the same container — reachable **only** with `KB_BACKLOG_ALLOW_PROD=1` + `KB_BACKLOG_BACKUP_VERIFIED=1` + `KB_BACKLOG_ALLOW_WRITE=1` (§8.3); the container was started manually (`docker run`, **no compose labels** — the repo compose declares `container_name: postgres-sa4e` + `postgres:15-alpine`) | `docker inspect sa4e-postgres`, `SELECT version()`, `SELECT extversion FROM pg_extension WHERE extname='vector'` (re-verified 2026-12-16) |
| **How to detect an already-running instance** | 1) `GET /health` on :48721 — a `200` means one is already up; 2) `docker ps` (the backend container `sdlc-agent-4-enterprise`); 3) `Get-NetTCPConnection -LocalPort 48721` | `health.ts:15` |
| **Freshness check** | **`npm run kb:backlog:metrics` must succeed and print the snapshot** (the CLI is the shipped surface of this wave) — the payload must contain `queue.duplicateLiveTasks`, `queue.liveRowsWithoutHash` and `queue.failedByErrorClass`. **Do NOT use `GET /api/v1/enrichment/backlog-metrics` as the freshness probe** — that route is **DEFERRED** and does not exist (§11.3, F‑m12); a `404` there is **not** a stale build | §11.2, §11.4 |
| Build / commit info | `GET /health` returns `version` | `health.ts:23` |

**UG evidence capture for 468 (API / CLI deliverable).**

| # | Evidence | Command |
|---|----------|---------|
| E-1 | The health response of the running build | `curl -s http://127.0.0.1:48721/health` |
| E-2 | The backlog metric snapshot | `npm run kb:backlog:metrics` (stdout) — the **shipped** surface. *(The HTTP variant `curl -s -H "Authorization: Bearer <jwt>" -H "X-Project-Id: <pid>" http://127.0.0.1:48721/api/v1/enrichment/backlog-metrics` is **DEFERRED** — the route does not exist; §11.3, F‑m12)* |
| E-3 | The error-class histogram (before / after the drain) | the same CLI snapshot, before and after the drain run |
| E-4 | The CLI report | `npm run kb:backlog:metrics` (stdout) |
| E-5 | The drain report | `npm run kb:backlog:drain:plan` (stdout; the header line proves `mode: PLAN`) |
| E-5b | The **mode header** of every CLI run | the first stdout line shows `argv: [...] · env: KB_BACKLOG_MODE=… KB_BACKLOG_TARGET_DB=… KB_BACKLOG_ALLOW_WRITE=… KB_BACKLOG_ALLOW_PROD=… KB_BACKLOG_BACKUP_VERIFIED=… · mode: PLAN|APPLY` — the transcript proves which mode really ran (SM §2.6) |
| E-6 | The **refusal** evidence | run `npm run kb:backlog:requeue:apply` **without** `KB_BACKLOG_BACKUP_VERIFIED=1` ⇒ exit code **2**, **one** reason line on stderr, **zero** writes — the three-conditions contract of §8.3 |
| E-6 | The `include_worker_findings` behaviour | the `mem_search` transcript: without the flag, with the flag + a valid prefix, and with the flag + **no** prefix (must be rejected) |
| E-7 | The failures endpoint (the dead-letters are visible) | `curl -s -H "Authorization: Bearer <jwt>" http://127.0.0.1:48721/api/v1/enrichment/failures?limit=10` |

> **No screenshot is required for 468** — the deliverable is an API/CLI. The UG agent must capture the **real request/response transcripts** above. If the endpoint is absent, the build is stale: restart the same instance and record the reason.

### 16.2a Infrastructure premise (the UAT replaces the docker test stack)

The drain / re-queue / metrics scripts and the PostgreSQL integration tests need a running PostgreSQL. **USER decision 2026-12-16 ~11:10 (chốt): the UAT does NOT run on the docker test stack** — it runs on a dedicated database **`sa4e_db_uat`** inside the **prod Postgres instance** ⇒ **the same server as prod** ⇒ PG **16.13** + pgvector **0.8.2** ⇒ **true parity with prod**.

**Why the test stack was rejected (measured, 2026-12-16).**

| # | Fact | Evidence |
|---|------|----------|
| I-1 | `npm run db:test:config` **fails** | 6 compose interpolation errors (`DATABASE_URL_SECRET_FILE`, `POSTGRES_PASSWORD_SECRET_FILE`, `POSTGRES_USER`, `POSTGRES_DB`, `PRIMARY_WORKSPACE`, `ORCA_WORKSPACE_1`): `backend/scripts/db/test-compose.mjs:30-35` passes **no env**, while `backend/docker-compose.yml:4-5,45-46,68-70,105-107` uses `${VAR:?…}`; `backend/secrets/` holds only `.example` files |
| I-2 | The test stack has **no pgvector** | `docker-compose.yml:65` → `image: postgres:15-alpine`; `docker-compose.test.yml:19-28` overrides the container name / env / ports but **not the image** |
| I-3 | Prod is a **different engine** from the repo compose | `docker inspect sa4e-postgres` → image `pgvector/pgvector:pg16`, **0 compose labels** (started manually, not by `docker-compose.yml`, which declares `container_name: postgres-sa4e`); the server is **PostgreSQL 16.13 (Debian 16.13-1.pgdg12+1)** with `vector` **0.8.2** |

⇒ a stack built from the repo compose would be a **different engine** from prod ⇒ any parity conclusion drawn on it would be invalid.

**The UAT target (the environment 468 uses).**

| # | Property of the UAT target | Value | Why it matters |
|---|------------------------------|-------|----------------|
| T-1 | The database | **`sa4e_db_uat`** (owner `sa4e_user`) in the prod PG container `sa4e-postgres` | a dedicated database ⇒ the UAT writes never touch prod's tables |
| T-2 | The engine | PostgreSQL **16.13** · `vector` **0.8.2** · `max_connections = 100` | **identical to prod** ⇒ the queue behaviour proven under UAT is the behaviour prod runs |
| T-3 | The seed | a full `pg_restore` of the prod dump (`backend/backups/sa4e_db_2026-12-16-10-40-49.dump`, 3.08 GB) ⇒ `knowledge_entries` ~34.6k · `knowledge_entries.vector` 2,591 · `knowledge_vectors` 0 · `pending_tasks` **15,372 FAILED + 9,378 PENDING** · `code_embedding` 1.46M | the UAT holds the **real** corpus ⇒ the drain, the re-queue and the overflow fix are exercised against production-shaped data, not a toy |
| T-4 | The connection | the credentials come from `backend/.code-intel/database.json` (`engines[activeEngine]` → `username` / `password` / `database` / `host` / `port`) via the DevOps `db:uat:*` scripts — **no hardcoded host/port/password**; only the database **name** `sa4e_db_uat` is fixed | the scripts cannot drift from the real endpoint |
| T-5 | The safety boundary | every command targets `sa4e_db_uat`; **no** script may `DROP DATABASE sa4e_db` — and the DevOps layer **enforces** it: `db:uat:*` refuses every target outside `sa4e_db_uat` / `sa4e_db_uat_scratch` / `*_restore` / `*_old` (`assertManagedName`) and the live database of `database.json` (`assertNotLiveDatabase`), audited **8/8 PASS** in `documents/KB-RAG-PIPELINE/evidence/uat-db/db-uat-safety-audit-2026-12-16-16-45.log`; the prod backup exists and is validated (`pg_restore --list`: 672 TOC entries) | a mistake is recoverable; and the `kb:backlog:*` layer keeps its **own** prod guard (`KB_BACKLOG_ALLOW_PROD=1` + `KB_BACKLOG_ALLOW_WRITE=1` + `KB_BACKLOG_BACKUP_VERIFIED=1`) — **two independent layers** |

**How 468 absorbs it.**

| # | Consequence | Design response |
|---|-------------|-----------------|
| C-I-1 | The PostgreSQL steps of §17 run against the **UAT database**, not a compose stack | the endpoint is read from the **environment** (`DATABASE_URL` / `PGHOST` + `PGPORT`); the port is **never hardcoded**; the UAT and prod share the server, so the host/port are the prod ones — only the **database name** differs |
| C-I-2 | A DEV could run the drain against the **wrong** database (prod!) | the drain / re-queue refuse to run unless the target is `sa4e_db_uat`; prod requires `KB_BACKLOG_ALLOW_PROD=1` **and** a verified backup (`KB_BACKLOG_BACKUP_VERIFIED=1`) **and** `KB_BACKLOG_ALLOW_WRITE=1`; the runner re-reads `current_database()` after connecting; every report carries the measured database + server version (§8.3). **The mode is decided by the alias, never by a flag swallowed by npm** (§8.3, CLI contract) |
| C-I-3 | The only engine available for the E2E layer today is SQLite | the E2E suite runs on SQLite (the global setup boots without `DATABASE_URL`); the PG-specific behaviour (the partial unique index, the `next_attempt_at` predicate) is therefore proven in the **integration** layer against the UAT database (§17.5) |
| C-I-4 | 468 itself does **not** need pgvector | the queue schema uses no vector type — but the **engine-parity rule** still applies: the behaviour proven under UAT must be the behaviour prod runs (PG 16.x). The UAT satisfies that by construction; a PG 15 instance would be recorded in the report as a non-parity artefact |

> **Status: the premise is satisfied — the DevOps contract is CLOSED and MEASURED (SM charter C-5, 2026-12-16 ~17:00).** The DevOps `db:uat:*` script set is **shipped and audited**; 468 only **references** it and never modifies `backend/scripts/db/**`:
>
> | Item | The real value | Evidence |
> |------|----------------|----------|
> | The alias catalogue (K1) | `db:uat:info` · `db:uat:backup` · `db:uat:reset` (**PLAN**) · `db:uat:reset:plan` · `db:uat:reset:apply` · `db:uat:down` (**REFUSE**) · `db:uat:down:apply` · `db:uat:env` | `backend/package.json:32-39` |
> | The teardown alias | **`db:uat:down:apply`** (= `node scripts/db/uat-db-down.mjs --yes`) — **there is no `db:uat:down:yes`** | `backend/package.json:38` |
> | The apply signal (reset) | **`DB_UAT_APPLY=1`** — there is **no** `DB_UAT_MODE` | `backend/scripts/db/uat-db-lib.mjs:132-146` |
> | The apply signal (down) | **`DB_UAT_DOWN=1`** — the charter's `DB_UAT_ALLOW_DROP` does **not** exist | `uat-db-lib.mjs:149-159` |
> | The target database | **`DB_UAT_TARGET=<db>`** — the charter's `DB_UAT_TARGET_DB` does **not** exist | `uat-db-lib.mjs:96-104` |
> | The source dump | **`DB_UAT_SOURCE=<path>`** (default `backend/backups/sa4e_db_2026-12-16-10-40-49.dump`) | `uat-db-lib.mjs:111-117` |
> | The target allow-list | `sa4e_db_uat` · `sa4e_db_uat_scratch` · `*_restore` · `*_old` — **prod `sa4e_db` is refused** by `assertManagedName` | `uat-db-lib.mjs:12-14, 69-89` |
> | The live-DB guard | `assertNotLiveDatabase` refuses the live database of `database.json` | `uat-db-lib.mjs:62-67` |
> | The npm-config rule | `npm_config_apply` / `npm_config_dry_run` / `npm_config_yes` **never** grant authorisation — they only produce a warning | `uat-db-lib.mjs:142-144, 170-188` |
> | The base aliases | `db:uat:reset` and `db:uat:down` carry **no destructive flag** | `backend/package.json:34, 37` |
>
> **Evidence — the DevOps safety audit, 8/8 PASS:** `documents/KB-RAG-PIPELINE/evidence/uat-db/db-uat-safety-audit-2026-12-16-16-45.log` — A: no forbidden docker volume/prune/down commands · B: no `DROP DATABASE` targeting prod `sa4e_db` · C: the `DROP DATABASE` is guarded by the `assertManagedName` allow-list (2 call-sites) · D: reset/down are safe-by-default (an explicit opt-in is required) and `npm_config_apply` never grants authorisation · E: no executable `drop schema … cascade` path remains (atomic staging/swap only) · F: `rm -f` is only used for temp files inside the container · G: the base `package.json` scripts carry no destructive flag, only the `:apply` aliases do · H: `assertNotLiveDatabase` refuses the live database. **`# RESULT: ALL CHECKS PASSED`.**
>
> ⇒ **Consequence for 468:** the UAT can be rebuilt with `npm run db:uat:reset` (PLAN) → `npm run db:uat:reset:apply` (APPLY), and torn down with `npm run db:uat:down:apply` — **never** `db:uat:down:yes`. The DevOps env prefix is **`DB_UAT_*`** (`DB_UAT_APPLY` · `DB_UAT_DOWN` · `DB_UAT_TARGET` · `DB_UAT_SOURCE`), **separate** from the `KB_*` namespace of §8.3 — the two groups never share a variable. And because the prod database is **outside** the DevOps allow-list, the `kb:backlog:*` layer keeps its **own** prod guard (`KB_BACKLOG_ALLOW_PROD=1` + `KB_BACKLOG_ALLOW_WRITE=1` + `KB_BACKLOG_BACKUP_VERIFIED=1`) — two independent layers. DevOps does **not** modify or restart prod; aligning the repo compose with the real prod topology awaits the SM/user's approval. **468 does not modify the compose files or the `db:uat:*` scripts itself.**

### 16.3 Screen Inventory

| Screen / surface | Route / command | Deliverable type | Present after 468? |
|------------------|-----------------|------------------|-------------------|
| Backend health | `GET /health` | API | unchanged |
| Enrichment status | `GET /api/v1/enrichment/status` | API | unchanged |
| Enrichment failures | `GET /api/v1/enrichment/failures` | API | unchanged (the payload gains `errorClass` / `deadLettered`) |
| **Backlog metrics** | `GET /api/v1/enrichment/backlog-metrics` | API | **DEFERRED — the route does not exist** (§11.3, F‑m12); the CLI below is the shipped surface |
| Backlog metrics CLI | `npm run kb:backlog:metrics` | CLI | **new — SHIPPED** |
| Backlog drain CLI | `npm run kb:backlog:drain:plan` / `npm run kb:backlog:drain:apply` | CLI | **new** |
| Backlog re-queue CLI | `npm run kb:backlog:requeue:plan` / `npm run kb:backlog:requeue:apply` | CLI | **new** |
| `mem_search` (the `include_worker_findings` argument) | the MCP tool `mem_search` | MCP | **the argument is new**; the tool itself is unchanged |
| Admin UI | n/a | UI | **unchanged — no screen is added by 468** |

### 16.4 Feature verification points

| # | Verification point | Expected observation |
|---|--------------------|----------------------|
| FV-1 | `SELECT COUNT(*) FROM pending_tasks WHERE error_class IS NULL AND status = 'FAILED'` | 0 after the backfill |
| FV-2 | `SELECT error_class, COUNT(*) FROM pending_tasks WHERE status='FAILED' GROUP BY 1 ORDER BY 2 DESC` | 6 classes with the §4.2 counts; `context_overflow` = 14,886 before the fix |
| FV-3 | `SELECT COUNT(*) FROM pending_tasks WHERE dead_lettered_at IS NOT NULL` | > 0 after the dead-letter pass (the terminal rows are retained, **not** deleted) |
| FV-4 | `SELECT COUNT(*) FROM pending_tasks WHERE status='FAILED' AND dead_lettered_at IS NULL` | **0** after the re-queue + the drain |
| FV-5 | `SELECT COUNT(*) FROM pending_tasks WHERE content_hash IS NULL AND status IN ('PENDING','PROCESSING')` | 0 after the backfill |
| FV-6 | `SELECT COUNT(*) FROM (SELECT entry_id, task_type, content_hash FROM pending_tasks WHERE status IN ('PENDING','PROCESSING') GROUP BY 1,2,3 HAVING COUNT(*)>1) x` | 0 (the partial unique index enforces it) |
| FV-7 | `SELECT COUNT(*) FROM pending_tasks WHERE status='PENDING' AND next_attempt_at > NOW()` | > 0 right after a transient failure (the backoff is active) |
| FV-8 | `npm run kb:backlog:metrics` (the **shipped** CLI) | the payload's `thresholds` block flips to `passed: true` when the backlog is drained. *(The HTTP variant `GET /api/v1/enrichment/backlog-metrics` is **DEFERRED** — the route does not exist; §11.3, F‑m12)* |
| FV-9 | `mem_search` with `include_worker_findings=true` and **no** `source_prefix` | an `Error:` response — the request is **rejected** |
| FV-10 | `mem_search` with `include_worker_findings=true` and a session prefix | only the rows under that prefix; the count matches the DB (§9.8 IM-5) |
| FV-11 | `mem_search` **without** the flag | exactly the pre-468 results (the backward-compatibility proof) |
| FV-12 | `EXPLAIN (ANALYZE, BUFFERS)` on the session-prefix query | an index scan on `idx_ke_source_prefix`, **not** a `Seq Scan` (§9.7) |

### 16.5 The deployment order

> **Order (chốt, USER 2026-12-16 ~11:10): UAT first → QA sign-off → prod.** The UAT database `sa4e_db_uat` is a **separate database on the same server** ⇒ steps 1-7 can be executed at production fidelity (real engine, real corpus) with **zero** risk to prod's data; prod runs the same sequence **only after QA has signed off**.

| Step | Action | Environment | Gate |
|------|--------|-------------|------|
| 1 | deploy the code **without** the drain (the flag stays off) | UAT backend (pointed at `sa4e_db_uat` via the **env**) | `GET /health` is 200; the metric endpoint returns 200 |
| 2 | run the migration 009 (it runs automatically at the startup, or explicitly on the UAT DB) | **UAT** | FV-1, FV-5, FV-6 |
| 3 | the metric snapshot before the drain | **UAT** | E-3 (the "before" numbers are recorded) |
| 4 | the dead-letter pass + the re-queue (468's two task types only): `npm run kb:backlog:requeue:apply` (with `KB_BACKLOG_ALLOW_WRITE=1` + `KB_BACKLOG_BACKUP_VERIFIED=1`) | **UAT** | FV-3, FV-4 |
| 5 | the drain in bounded batches, monitoring the metric snapshot between the batches: `npm run kb:backlog:drain:apply` (`KB_BACKLOG_LIMIT` / `KB_BACKLOG_BATCH_SIZE` / `KB_BACKLOG_CONCURRENCY`) | **UAT** | §8.5's threshold verdict |
| 6 | enable `include_worker_findings` for a **single** caller after the IM-1 … IM-5 measurements | **UAT** | §9.8 |
| 7 | the final metric snapshot | **UAT** | FV-8 passes |
| 8 | **QA sign-off** on the UAT artefacts (the before/after metric snapshots, the drain report, the re-queue report) | — | QA confirms the acceptance criteria. **Prod stays untouched until this gate passes** |
| 9 | repeat steps 1-7 | **prod** (`KB_BACKLOG_ALLOW_PROD=1` + `KB_BACKLOG_ALLOW_WRITE=1` + `KB_BACKLOG_BACKUP_VERIFIED=1`, §8.3) | the same FVs pass |
| 10 | the final prod metric snapshot | prod | FV-8 passes |

**Stop conditions.** The operator aborts if: the target database is not `sa4e_db_uat` (or an explicitly allowed prod); `KB_BACKLOG_ALLOW_WRITE` / `KB_BACKLOG_BACKUP_VERIFIED` is missing; the drain exceeds the bounded `KB_BACKLOG_LIMIT`; the §8.5 threshold verdict is not `passed`; or **QA has not signed off** (step 8) before any prod step.

### 16.5a Rollback strategy — the UAT is the drill

Because the UAT is a **separate database on the same server**, the full rollback → re-apply cycle can be executed at production fidelity **before** prod is touched:

| # | Drill step | Environment | Pass criterion |
|---|-------------|-------------|-----------------|
| D-1 | apply the 009 migration | `sa4e_db_uat` | FV-1, FV-5, FV-6 pass |
| D-2 | drop the additive columns + the unique index (`ALTER TABLE pending_tasks DROP COLUMN IF EXISTS content_hash; …` / `DROP INDEX IF EXISTS idx_pending_tasks_dedupe;`) | `sa4e_db_uat` | the schema returns to the pre-468 state; the **task rows are untouched** (the columns were nullable) |
| D-3 | re-apply the migration | `sa4e_db_uat` | the backfill recomputes the same values (the classifier is a pure function) — the migration is **idempotent** |
| D-4 | `npm run db:uat:reset` (the **PLAN** mode of the DevOps script) then `npm run db:uat:reset:apply` | `sa4e_db_uat` | the UAT returns to the seeded prod dump state — the last-resort recovery of the UAT itself |

> **Prod is not part of the drill.** The prod rollback (§16.6) remains available but is only exercised if a prod step fails; the prod backup (`backend/backups/sa4e_db_2026-12-16-10-40-49.dump`, validated: `pg_restore --list` → 672 TOC entries) is the recovery path.

### 16.6 Rollback strategy

| Layer | Rollback | Data impact |
|-------|----------|-------------|
| The application code | redeploy the previous backend image | none |
| The schema | the 009 migration's columns are **additive**; dropping them is optional (`ALTER TABLE pending_tasks DROP COLUMN IF EXISTS content_hash; …`) | the data is lost, so the rollback is only recommended if the columns corrupt something — they cannot (they are additive and nullable) |
| The unique index | `DROP INDEX IF EXISTS idx_pending_tasks_dedupe;` | re-enables the duplicate behaviour — only if it must be undone |
| The drain | the drain only transitions the task states; a task that was dead-lettered can be revived with `resetForRetry` (which clears `dead_lettered_at`) | reversible |
| The `include_worker_findings` flag | set it back to `false` (the default) | immediate, no redeploy |

### 16.7 Feature flags

| Flag | Default | Effect |
|------|---------|--------|
| `include_worker_findings` | **false** | the per-call opt-in (§9.2) |
| `KB_BACKLOG_ALLOW_WRITE` | unset | guards every **APPLY** mode of the drain / the re-queue (condition 2 of 3) |
| `KB_BACKLOG_MODE` | **`plan`** | the mode (`plan` \| `apply`) — the alias of §8.3 is the canonical way to set it |
| `KB_BACKLOG_DRAIN_ENABLED` | unset | when set, the **background worker** may also process the backlog during the drain window — off by default so the drain is an explicit operator action |

---

## 17. E2E Test Architecture

### 17.1 Framework & language

| Aspect | Choice | Evidence |
|--------|--------|----------|
| Language | **TypeScript** (strict ESM) — all test code MUST be TypeScript | `backend/package.json:9` |
| E2E-API runner | **vitest** (`vitest run --config vitest.e2e.config.ts`) | `backend/package.json:24` |
| E2E-UI runner | **Playwright** (`npx playwright test`) | `backend/package.json:25` |
| Integration runner | vitest (`vitest run tests/integration/`) | `backend/package.json:22` |
| Unit runner | vitest (`vitest run src/`) | `backend/package.json:18` |
| API client | `fetch` against the running server | `backend/tests/e2e/setup/global-setup.ts:47-62` |

> **No UI is added by 468** (§16.3) ⇒ the E2E-UI layer is **not applicable**; the equivalent evidence is the API transcript (§16.2 E-1 … E-7).

### 17.2 Test structure (existing layout, unchanged by 468)

| Layer | Location | Runner |
|-------|----------|--------|
| Unit | `backend/src/**/*.test.ts` (colocated) and `backend/src/**/__tests__/*.test.ts` | vitest |
| Integration | `backend/tests/integration/*.it.test.ts` | vitest |
| Contract | `backend/tests/contract/` | vitest |
| E2E-API | `backend/tests/e2e/*.e2e.test.ts` | vitest |
| E2E-UI | `backend/tests/e2e/*.ui.test.ts` | Playwright |
| Test data | `backend/tests/testdata/` | — |

**New files for 468:**

| File | Layer |
|------|-------|
| `backend/src/modules/memory/task-queue/__tests__/error-classifier.test.ts` | unit |
| `backend/src/modules/memory/task-queue/__tests__/content-hash.test.ts` | unit |
| `backend/src/modules/memory/task-queue/__tests__/backoff.test.ts` | unit |
| `backend/src/modules/memory/task-queue/__tests__/dead-letter.test.ts` | unit |
| `backend/src/modules/memory/task-queue/__tests__/backlog-drain.test.ts` | unit |
| `backend/src/modules/memory/__tests__/include-worker-findings.test.ts` | unit |
| `backend/src/engine/enrichment/__tests__/token-estimator.test.ts` | unit |
| `backend/src/engine/enrichment/__tests__/budget-guard.test.ts` | unit |
| `backend/src/modules/memory/task-queue/__tests__/pending-task-backlog.it.test.ts` | integration (SQLite + PG) |
| `backend/tests/integration/backlog-drain.pg.it.test.ts` | integration (PostgreSQL) |
| `backend/tests/e2e/enrichment-backlog.e2e.test.ts` | E2E-API |

### 17.3 Reusable components

| Component | Location | What it gives 468 |
|-----------|----------|------------------|
| E2E global setup | `backend/tests/e2e/setup/global-setup.ts:35-78` | an isolated temp data dir, a free port, `npx tsx src/index.ts` with `CODE_INTEL_DATA_DIR` / `CODE_INTEL_WORKSPACE` / `CODE_INTEL_PORT` / `ADMIN_INITIAL_PASSWORD`, and a `/health` wait |
| E2E config / env | `backend/tests/e2e/setup/e2e-config.ts`, `env-setup.ts` | the base URL, the port file, the admin credentials |
| Admin API fixtures | `backend/tests/e2e/admin-api/fixtures.ts` | the login / JWT helpers |
| MCP API helpers | `backend/tests/e2e/mcp-api.helpers.ts` | the JSON-RPC request helpers — the path for the `mem_search` tests |
| Integration helpers | `backend/tests/integration/helpers.ts` | the shared integration bootstrap |
| PG integration pattern | `backend/tests/integration/pg-memory.test.ts` | Testcontainers PostgreSQL + an inline schema DDL — the pattern for the queue tests that need real PG (the partial unique index, the `next_attempt_at` predicate). **Primary target: the UAT database `sa4e_db_uat`** (the same server as prod ⇒ PG 16.13 ⇒ true parity); Testcontainers is the hermetic/CI fallback (§17.5) |

> **Constraint.** The E2E global setup boots the backend with an isolated temp dir and **no** `DATABASE_URL` ⇒ the E2E suite runs on **SQLite**. Therefore:
> - the **queue** behaviour (the dedupe index, the backoff gate, the dead-letter) is proven in the **integration** layer against both engines;
> - the **E2E-API** layer proves the endpoints exist, are authenticated, are admin-gated, and that the `mem_search` flag behaves (accept / reject / scope).

### 17.4 E2E-API test design

**File:** `backend/tests/e2e/enrichment-backlog.e2e.test.ts`

| # | Test case | Assertion | AC |
|---|-----------|-----------|-----|
| E-1 | `GET /api/v1/enrichment/backlog-metrics` without a JWT | `401` | §11.3 — **DEFERRED to a later wave: the route does not exist yet (§11.3, F‑m12). E‑1 … E‑4 are the design of the endpoint test suite; they are NOT a wave-0' deliverable and QA must not sign them in this wave** |
| E-2 | the same with a JWT but **without** `X-Project-Id` | `403` (the fail-closed scope contract) | §11.3 |
| E-3 | the same with a JWT but **without** the admin permission | `403` | §11.3 |
| E-4 | the same with an admin JWT + `X-Project-Id` | `200`; the body has `data.queue.byStatus`, `data.corpus.workerFindings.total`, `data.thresholds.passed` | AC-B.12 |
| E-5 | the thresholds block | `thresholds.pendingMax === 100` and `thresholds.failedNonTerminalMax === 0` | AC-B.9 |
| E-6 | the `mem_search` tool call **without** `include_worker_findings` | the result set is identical to the pre-468 behaviour (the backward-compatibility proof) | AC-B.10 |
| E-7 | `mem_search` with `include_worker_findings: true` and **no** `source_prefix` | an `Error:` response naming the requirement | AC-B.10 |
| E-8 | `mem_search` with `include_worker_findings: true` and a **malformed** prefix (`worker-findings/not-a-uuid/`) | an `Error:` response | AC-B.10, AC-B.11 |
| E-9 | `mem_search` with `include_worker_findings: true` and a valid session prefix | `200`; **every** returned row's source starts with the prefix; the `WORKER_TASK` type never appears | AC-B.10, AC-B.11 |
| E-10 | `GET /api/v1/enrichment/failures` | each item carries `errorClass`; a dead-lettered item carries `deadLettered: true` | AC-B.1, AC-B.6 |
| **E-11** | **The mode header of every CLI run** (the CLI contract of §8.3) | the **first** stdout line matches `argv: [...] · env: KB_BACKLOG_MODE=… KB_BACKLOG_TARGET_DB=… KB_BACKLOG_ALLOW_WRITE=… KB_BACKLOG_ALLOW_PROD=… KB_BACKLOG_BACKUP_VERIFIED=… · mode: PLAN\|APPLY` — the transcript proves which mode really ran (SM §2.6) | §8.3 |
| **E-12** | **`npm run kb:backlog:drain:apply` without `KB_BACKLOG_ALLOW_WRITE=1`** | exit code **2**, **one** reason line on stderr, **zero** writes — the three-conditions contract of §8.3 | §8.3 |
| **E-13** | **`npm run kb:backlog:requeue:apply` without `KB_BACKLOG_BACKUP_VERIFIED=1`** | exit code **2**, **one** reason line, **zero** writes | §8.3 |
| **E-14** | **The mode resolution**: no flag + no `KB_BACKLOG_MODE` ⇒ **PLAN**; the `:apply` alias ⇒ **APPLY**; `KB_BACKLOG_MODE=apply` ⇒ **APPLY**; an explicit signal **conflicting** with `KB_BACKLOG_MODE` ⇒ exit **2** (`KB_BACKLOG_MODE_CONFLICT`), zero writes | the mode is **never** inferred from a swallowed flag — the npm bug can not silently downgrade an apply, and a conflict is refused instead of silently resolved | §8.3 (CLI contract) |
| **E-15** | **The read-only command has no apply branch**: `npm run kb:backlog:metrics` with `KB_BACKLOG_MODE=apply` | exit code **2**, `KB_BACKLOG_MODE_CONFLICT`, **one** reason line, **zero writes** — the mode is **fixed to PLAN** and can not be overridden (SM charter C-3) | §8.3, §11.4 |
| **E-16** (amended v1.2 — F‑M2) | **The runner does NOT dispatch**: `npm run kb:backlog:drain:plan` / `:apply` with a live PENDING row of 468's types | the runner **re-queues / dead-letters only** — it **never** claims the row (`claimBatch` is **not** called) and **never** dispatches to an LLM; the row's `status` is `PENDING` **before** the worker picks it up | §8.2 TA Note, §10.2 |
| **E-17** (amended v1.2 — F‑M2) | **The runner's report shape** | the payload carries `mode`, `projectScope`, `taskTypes`, `passes[]`, `requeued`, `deadLettered`, `skippedTerminal`, `skippedContextOverflow`, `skippedDuplicateLive`, `skippedUnhashable`, `failedByClass`, `failedDeadLettered`, `failedNonTerminal`, `pendingByType`, `backlogDeferred`, `duplicateLiveTasks`, `liveRowsWithoutHash`, `candidates`, `allowContextOverflow`, `measuredAt` — and it does **NOT** carry `claimed` / `completed` / `deferred` / `byTaskType` / `durationMs` | §10.2 |
| **E-18** (amended v1.2 — F‑M2) | **`concurrency` is REPORTED, not used** | `KB_BACKLOG_CONCURRENCY=8` changes **nothing** in the run: the number of LLM calls of the drain is **0** (the worker owns them) and the report is identical to a run with the default value | §8.2 TA Note, §8.3 |
| **E-19** (amended v1.2 — F‑m1 / F‑m9) | **the `duplicate_live` classification** | after the R7 batch, a resolved row reads back with `errorClass = 'duplicate_live'` (NOT `unknown`) and `failedByErrorClass.duplicate_live = 49` | §4.1, §4.3, §7.4.2 R7‑2 |

**Auth setup.** Use the existing admin fixture from `backend/tests/e2e/admin-api/fixtures.ts` (the login with `ADMIN_INITIAL_PASSWORD` from `global-setup.ts:56`, then reuse the JWT). **No new auth helper is needed.**

> ⚠️ **amended v1.2 (SA4E-459 wave 0' — post-TA-review-r1) — E‑1 … E‑4 are DEFERRED (F‑m12).** They exercise the HTTP route `GET /api/v1/enrichment/backlog-metrics`, which **does not exist** (`collectBacklogMetrics` has no route caller). ⇒ **E‑1 … E‑4 are the design of the endpoint test suite for a later wave** — they are **not** a wave‑0' deliverable and QA must **not** sign them in this wave. **In wave 0' the metric evidence is the CLI** (`npm run kb:backlog:metrics`), covered by **E‑11 … E‑15** (the header, the refusal, the mode resolution) and **E‑16 … E‑19** (the runner's queue-only behaviour, the report shape, `concurrency` reported-not-used, and the `duplicate_live` classification).

**Data cleanup.** The E2E suite runs against an isolated temp data dir deleted in `teardown` (`global-setup.ts:80-99`) ⇒ no explicit cleanup. The **integration** layer cleans up after itself: a Testcontainers container is disposed per suite; when it runs against the **UAT database `sa4e_db_uat`**, the fixtures live in a **transaction that is rolled back**, or in a per-test namespace that the teardown deletes — the UAT is a dedicated database, but it is **not** a scratch pad (§16.2a T-5).

### 17.5 Integration test design

**File:** `backend/tests/integration/backlog-drain.pg.it.test.ts` (pattern: `backend/tests/integration/pg-memory.test.ts`)

> **Engine parity (see §16.2a).** The suite runs against a PostgreSQL that is the **prod engine class** — PG **16.x** — and it **does not depend on the docker test stack** (the stack neither starts nor carries pgvector; the UAT replaces it). The endpoint is read from the **environment** (`TEST_PG_URL` / `DATABASE_URL` / `PGHOST` + `PGPORT`); a fixed port is never hardcoded. The **primary** target is the **UAT database `sa4e_db_uat`** (the same server as prod ⇒ true parity); a **Testcontainers pgvector image** is the hermetic/CI fallback. The suite records the measured `version()` + `current_database()` in its output, so an artefact produced on a different engine is visible.
>
> 468 does **not** require the `vector` extension (the queue schema has no vector type); the pgvector part of the infrastructure work matters to SA4E-467, not to 468.

| # | Test case | Assertion | AC |
|---|-----------|-----------|-----|
| I-1 | apply the 009 migration twice | no error; the second run is a no-op | AC-B.4 |
| I-2 | create two tasks with the **same** `(entry_id, task_type, payload)` | the second `create` returns the **first id** (no duplicate row) | AC-B.4 |
| I-3 | create two tasks with the same `(entry_id, task_type)` but a **different** payload | two distinct rows (the content hash distinguishes them) | AC-B.4 |
| I-4 | insert a duplicate **directly** (bypassing `create`) | the partial unique index **rejects** it | AC-B.4 |
| I-5 | a PENDING row with `next_attempt_at` in the future | `claimBatch` does **not** claim it | AC-B.5 |
| I-6 | a PENDING row with `next_attempt_at` in the past | `claimBatch` claims it | AC-B.5 |
| I-7 | a transient failure | `status = FAILED`, `error_class` set, `dead_lettered_at IS NULL`, `next_attempt_at` in the future | AC-B.1, AC-B.5 |
| I-8 | a terminal failure | `status = FAILED`, `dead_lettered_at` set, `next_attempt_at IS NULL` | AC-B.6 |
| I-9 | `retryAllFailed` on a dead-lettered row | the row is **not** re-queued | AC-B.6 |
| I-10 | `resetForRetry` on a dead-lettered row | `dead_lettered_at` is cleared | AC-B.6 |
| I-11 | the drain runner with a `VECTOR_EMBEDDING` row in the queue | the row is **never** claimed (the 467 boundary) | C-7 |
| I-12 | the drain runner with both of 468's types | both are drained; the report counters add up | AC-B.7 |

**File:** `backend/src/modules/memory/task-queue/__tests__/pending-task-backlog.it.test.ts` — the same cases on **SQLite**, proving the cross-engine parity (C-8).

### 17.6 Unit test design

| File | Key cases |
|------|-----------|
| `error-classifier.test.ts` | every row of the §4.2 table maps to its class; the order is respected (`context_overflow` before `unknown`); a `null` error ⇒ `unknown`; the terminal verdicts match the §4.2 verdicts |
| `content-hash.test.ts` | the hash is stable under key re-ordering (nested included); the array order is significant; `undefined` values are dropped; the hash equals sha256 of the canonical string |
| `backoff.test.ts` | the curve: 5 s → 10 s → 20 s … capped at 15 min; the jitter stays within ±20 %; the minimum is 1 s |
| `dead-letter.test.ts` | the status stays `FAILED`; `dead_lettered_at` is set; `error_class` is set; `next_attempt_at` is cleared |
| `backlog-drain.test.ts` | the PLAN mode claims nothing; the report counters add up; the task-type filter excludes `VECTOR_EMBEDDING`; a terminal failure calls `markDeadLettered` exactly once |
| `cli-mode.test.ts` (new, §8.3) | the **mode resolution** is a pure function: no flag + no `KB_BACKLOG_MODE` ⇒ **PLAN**; `--apply` ⇒ **APPLY**; `KB_BACKLOG_MODE=apply` ⇒ **APPLY**; an explicit signal **conflicting** with `KB_BACKLOG_MODE` ⇒ **refused** (`KB_BACKLOG_MODE_CONFLICT`). The header builder is tested as a pure function too: it renders `argv: [...] · env: … · mode: PLAN\|APPLY`. The three APPLY conditions are tested as a pure predicate: each missing condition ⇒ **refused** with its own error code. One more pure predicate: the **fixed read-only mode** — `kb:backlog:metrics` with an apply signal ⇒ **refused** (`KB_BACKLOG_MODE_CONFLICT`), because the command has **no apply branch** (SM charter C-3) |
| `include-worker-findings.test.ts` | the flag defaults to false; the prefix is required; the regex accepts the three roots and a UUID; the prefix must end with `/`; the SQL keeps `WORKER_TASK` excluded |
| `token-estimator.test.ts` | the estimate is >= the real token count on the dense-Pega fixtures; the margin is applied once; the exact tokenizer wins when present |
| `budget-guard.test.ts` | `withinBudget` is false for the 2026-12-16 failing prompt; the map-reduce route is selected; the measured overhead replaces the hard-coded 2,000 |

### 17.7 The regression test for the overflow (the most important test)

| # | Test | Assertion |
|---|------|-----------|
| R-1 | Feed the **exact** prompt text of a measured failing symbol into `estimateTokens` | the old estimator says **<= 29,968** (the bug) and the new one says **> the input budget** |
| R-2 | Run `BudgetGuard.check` with the failing digest | `withinBudget === false` ⇒ the map-reduce route |
| R-3 | Simulate a 400 context overflow from the provider | the handler re-budgets **once** with half the budget and retries |
| R-4 | Simulate a second 400 | the handler throws `context_overflow_after_rebudget: …` — a **terminal** error |
| R-5 | Feed that terminal error to the classifier | `cls = 'context_overflow'`, `verdict = 'terminal'` ⇒ the task is dead-lettered and the row is **kept** |

The fixture for R-1 … R-5 is the **measured** failing prompt (a dense Pega symbol body of ~120 k characters). It is stored in `backend/tests/testdata/` (a new directory entry, owned by 468).

---

## 18. Risks, Constraints and Open Questions

### 18.1 Risk register

| # | Risk | Severity | Likelihood | Mitigation | Owner |
|---|------|----------|------------|------------|-------|
| R-1 | The overflow fix does not eliminate the class (the char/3 heuristic is still not enough for some payloads) | **Critical** | Medium | defence in depth: the conservative ratio + the margin + the corrected routing + the runtime re-budget; the drain reports the residual count and the threshold requires it to be **0** | 468 |
| R-2 | The drain re-creates the failures faster than it drains them (the idle-scan re-creates CODE_ENRICHMENT tasks) | **High** | High | the convergence check (§8.4); the drain stops and reports when the backlog does not decrease; the root cause (§5) must land **before** the re-queue | 468 |
| R-3 | A bulk re-queue floods the provider and triggers the rate limit | High | Medium | the bounded re-queue (500/call), the backoff, the project scope, the admin gate; the **provider pressure comes from the `TaskWorker`** (concurrency 3) — the drain runner itself does **not** dispatch (amended v1.2, F‑M2: the runner's `concurrency` is REPORTED, not used) | 468 |
| R-4 | The partial unique index rejects a legitimate insert | Medium | Low | the insert path catches the violation and re-reads the existing id (§7.1.4); the index only covers PENDING/PROCESSING, so a completed task never blocks a new one | 468 |
| R-5 | The backfill violates the unique index while it is being built | Medium | Medium | the order is **dedupe first, then hash** (§11.4 BL-2); the index is created with **`content_hash <> ''`** (the **shipped** predicate, §7.1.3 — amended v1.2, F‑m5: the v1.1 text said `content_hash IS NOT NULL`, which is **SUPERSEDED (v1.1)**) so the un-backfilled rows (the empty hash) are excluded | 468 |
| R-6 | The `include_worker_findings` flag leaks across sessions | **Critical** | Low | the mandatory, shape-validated prefix; the ANDed `source LIKE` clause; the leak test (IM-3); the flag is off by default | 468 |
| R-7 | The prefix search stays a Seq Scan (the `en_US.utf8` collation) | Medium | **Measured** | `idx_ke_source_prefix` with `text_pattern_ops` (§9.7) + the EXPLAIN acceptance (FV-12) | 468 |
| R-8 | 467 and 468 conflict on the shared hotspots (H-1 … H-4) | High | Medium | the ownership matrix (§10.7) + the ordering (§10.7.5); the SM resolves the `package.json` and the `pg-schema-ensure.ts` hotspots | SM |
| R-9 | The drain and the background worker claim the same row | Medium | Low | the claim is atomic (`claimBatch`, `PendingTaskRepositoryWrites.ts:57-72`); the two runners use disjoint task types | 468 |
| R-10 | The `error_class` backfill mis-classifies a legacy row | Low | Low | the classifier is a pure, ordered function; the materialised value is always recomputable from `error`; the metric endpoint classifies on read as well | 468 |
| R-11 | **Infrastructure drift**: the repo compose describes a `postgres:15-alpine` instance (without pgvector) while prod is `pgvector/pgvector:pg16` / PG 16.13 — a DEV following the compose would test against a **different engine** than prod runs | **High** | **Observed** | **mitigated by the UAT decision (§16.2a)**: the UAT database `sa4e_db_uat` lives **inside the prod Postgres instance** ⇒ the parity premise holds by construction; on top of that every script reports the measured `current_database()` + the server version, and the write paths are guarded by the UAT-default target + `KB_BACKLOG_ALLOW_PROD=1` + `KB_BACKLOG_BACKUP_VERIFIED=1` + `KB_BACKLOG_ALLOW_WRITE=1` (§8.3); the compose alignment with prod awaits the SM/user's approval and is **outside** 468's scope | SM + DevOps |
| R-12 | The UAT and prod **share the same Postgres instance** ⇒ a mis-pointed `DATABASE_URL` could write to prod data | **Critical** | Low | the target guard (§8.3): the default target is `sa4e_db_uat`; prod requires `KB_BACKLOG_ALLOW_PROD=1` **and** a verified backup (`KB_BACKLOG_BACKUP_VERIFIED=1`) **and** `KB_BACKLOG_ALLOW_WRITE=1`; the runner re-reads `current_database()` after connecting | 468 |
| R-13 | The UAT corpus is a **snapshot** of prod: it drifts from the live prod data, so a prod-only regression could be missed | Medium | Medium | the drain is bounded and the re-queue is project-scoped; the prod run repeats the dry-run + the metric comparison (§16.5 step 9); the UAT is refreshed with `npm run db:uat:reset:apply` when the corpus changes materially | 468 + DevOps |
| R-14 (amended v1.3 — D34) | The dead-letter **column feature-detect is schema-blind** ⇒ in a multi-schema environment the fail-closed guard is disabled by a false positive ⇒ the raw driver error leaks instead of the intended message | **High** (in a multi-schema env) / **Low** on prod | **Observed** | the detect MUST be **schema-aware** (`table_schema = current_schema()`; unknown ⇒ **missing** ⇒ fail closed) — specified in §7.3.4, to be implemented by **DEV 468 (R7.2)**; on prod (a single schema) the current behaviour is a **no-op** | 468 |

### 18.2 Constraints carried from the ticket / the plan

| # | Constraint | Where it is honoured |
|---|-----------|----------------------|
| C-1 | no writes to prod `sa4e_db` by the SA agent | §1.5 C-1 — the SA only ran SELECTs |
| C-2 | the git / worktree / docker guardrails | respected |
| C-3 | proven on the **UAT database `sa4e_db_uat`** first, and prod only after QA signs off | §16.5 steps 1-7 (UAT), step 8 (QA gate), steps 9-10 (prod); §16.5a (the rollback drill) |
| C-4 | no version bump, no push/tag/merge/publish | respected |
| C-5 | files <= 200 lines, functions <= 20 lines | every new module in §10.1 is split accordingly |
| C-6 | do not touch `extension/src/pi-workflow/**` or the McpClientManager test | respected |
| C-7 | 467 owns the 244 `VECTOR_EMBEDDING` tasks | §8.1, §17.5 I-11 |
| C-8 | the DDL must work on both PostgreSQL and SQLite | §7.1.3, §17.5 |

### 18.3 Open questions for the SM / the BA

| # | Question | Why it matters | Proposed default |
|---|----------|----------------|------------------|
| Q-1 | Is `PENDING <= 100 AND 0 non-terminal FAILED` the right target threshold? | it is the acceptance criterion for AC-B.9 | **accept** as proposed (§8.5); it is derived from the worker capacity, not chosen arbitrarily |
| Q-2 | Should the 292 `symbol_not_found` rows be **deleted** (they are true orphans) instead of dead-lettered? | the pre-existing `reconcileOrphans` would delete them | **no** — dead-letter them; the deletion stays an explicit, admin-gated operator action (§6.3) |
| Q-3 | Should `include_worker_findings` also be exposed on the HTTP search endpoint (if one exists)? | the flag is currently an MCP-tool argument | **the MCP tool only** in wave 0' — the HTTP surface is not part of this ticket |
| Q-4 | Should the dead-letter rows be included in the `/enrichment/failures` payload? | the endpoint currently lists every FAILED row | **yes** — with a `deadLettered` flag, so the operator can filter; the default list stays unchanged |
| Q-5 | Is `CONSERVATIVE_CHARS_PER_TOKEN = 3.0` too conservative (it truncates more than necessary)? | a smaller ratio means a smaller prompt ⇒ a possibly poorer enrichment | **3.0 with the 15 % margin**, then tuned with the F-2 measurement (§5.5) — the ratio is a config value, not a constant |
| Q-6 | Should the drain also run automatically (a background mode)? | the `KB_BACKLOG_DRAIN_ENABLED` flag is designed for it | **off by default** — the drain is an explicit operator action in wave 0' |
| **Q-7** (amended v1.1) → **(amended v1.2: USER-APPROVED 2026‑12‑17)** → **(amended v1.3: BOTH GATES CLOSED 2026‑12‑17)** | **Is the R7 duplicate-resolution rule (§7.4.2) approved?** — keep the row with the **smaller `id`**, move the other 49 live rows to `FAILED` with `error_class = 'duplicate_live'` + `dead_lettered_at = now()`, **never delete** them | the rule changes the status of **49 live rows** on the UAT ⇒ it needs the SM's / the user's sign-off **before** the APPLY. The spec is complete; only the approval is missing | **✅ BOTH GATES CLOSED (2026‑12‑17).** **(1) USER-APPROVED 2026‑12‑17** (the direction / the rule). **(2) SM-APPROVED 2026‑12‑17** — the SM read the **concrete PLAN output** (`npm run kb:backlog:hash:plan` on the UAT), approved it, then approved the **APPLY**, which ran with a **verified backup** + the **project scope** + the **49-group** budget ⇒ the independent verification is **13/13 PASS** (§7.4.5, Appendix A.2). **The question is kept in the form it was asked — the rule itself is unchanged** — but it no longer gates anything. The v1.2 wording *"the second gate remains"* is **SUPERSEDED (v1.2)** |

---

## 19. AC Traceability (SA4E-468)

> The authoritative AC wording is the Jira issue SA4E-468 (fetched 2026-12-16). The table below maps each acceptance criterion to the section of this TDD that satisfies it and to the evidence that proves it. Where the AC wording could not be re-verified during this session, the row is marked **"chưa xác minh"** and listed again in §20.
>
> **The status legend (amended v1.2 — F‑m12).** The v1.1 table marked **every** AC as *"Designed"* ⇒ a reader could conclude that AC‑B.12 (the metric CLI + the endpoint) was **done**, while the **HTTP endpoint does not exist** (`collectBacklogMetrics` has no route caller). ⇒ **from v1.2 the status column uses exactly three values:**
>
> | Status | Meaning |
> |--------|---------|
> | **Shipped** | the code **exists and runs** in the repo today (verified against the shipped source) |
> | **Designed** | the design is complete and the implementation is **planned** — it is **not** in the repo yet |
> | **NOT IMPLEMENTED** | the design exists but the implementation is **explicitly deferred / out of scope** for this wave |
>
> **A criterion may carry more than one status** (e.g. *"CLI shipped; the HTTP endpoint is DEFERRED"*). **QA must not sign off an AC whose status is not `Shipped` against a running artefact.**

| AC | Requirement (paraphrase) | Design section | Evidence / verification | Status |
|----|--------------------------|----------------|--------------------------|--------|
| AC-B.1 | Classify every failed task by its error, with an actionable verdict | §4.1 – §4.5 | the §4.2 table (6 classes, 15,372 rows) + the pure classifier (§4.3) + `error_class` on the row (§4.5) + `GET /api/v1/enrichment/failures` gains `errorClass` | **Shipped** (the classifier `decideDeadLetter` + the `error_class` column + the on-read histogram in the metrics) — **the `/enrichment/failures` payload fields (`errorClass` / `deadLettered`) are NOT IMPLEMENTED** (the route returns `listFailedDetailed`, which selects only `id`/`source`/`error`/`retryCount`/`completedAt`) |
| AC-B.2 | Fix the root cause of the context overflow (not the symptom) | §5.1 – §5.3 | the estimator + the margin + the corrected routing (§5.3); the regression test R-1 … R-5 (§17.7) | **Shipped** (the estimator + the budget guard + the routing) — **the outcome evidence is limited to the re-queue mechanism: the worker UAT has NOT been run (USER, 2026‑12‑17) ⇒ QA signs the MECHANISM only, never "the 14,886 entries were re-enriched"** |
| AC-B.3 | Do not delete the failure rows | §6 | no `DELETE` is introduced; the overflow class is re-queued (§6.5) and the irrecoverable rows are dead-lettered (§7.3) | **Shipped** (the re-queue path issues no `DELETE`; the terminal rows are dead-lettered, never deleted) |
| AC-B.4 | Dedupe on `(entry_id, task_type, content_hash)` | §7.1 | `content_hash` + the partial unique index (§7.1.3); the create path (§7.1.4); the integration tests I-2 … I-4 | **Shipped** (the column + the partial unique index + the create path) — **and, since v1.3, EFFECTIVE in the R7 scope: the R7 batch has shipped and has hashed 8,666 rows of the project + scope ⇒ the scope residual is 0 and the canonical duplicate count is 0 (§7.4.5). The global residual is 712 (context — D28). The v1.2 wording *"the index is INERT … the R7 batch … is NOT IMPLEMENTED"* is **SUPERSEDED (v1.2)** |
| AC-B.5 | A real backoff + a backoff metric | §7.2 | `next_attempt_at` + the exponential curve with jitter + the claim gate (§7.2); `kb_task_backoff_total` / `kb_task_backoff_pending` (§15.2) | **Shipped** (the curve + the double clamp + the `next_attempt_at` gate) — the **metric names** of §15.2 are **Designed** |
| AC-B.6 | A dead-letter mechanism that keeps the row | §7.3 | the existing `dead_lettered_at` column + `markDeadLettered` (§7.3.2) + the retry exclusion (§6.5) | **Shipped** (`markDeadLettered` — the status stays `FAILED`, the row is retained, `dead_lettered_at` is the marker) |
| AC-B.7 | Drain the backlog | §8 | the drain runner (§8.2, §8.3) + the report (§10.2) | **Shipped** (the runner + the shipped report shape of §10.2) — **the backlog itself is NOT yet drained: the UAT run is gated (§16.5). The runner manages the QUEUE; the task EXECUTION stays with the `TaskWorker` (F‑M2)** — **amended v1.4 (the backlog item F‑M2 is CLOSED):** the *"claim+process"* runner described by §10.2 / §8.2 step 4‑5 / §8.4 (the v1.0‑v1.1 wording) is **NOT IMPLEMENTED** and is **not planned** — it stays out of scope. The shipped runner **re‑queues + dead‑letters** only (`backend/src/modules/memory/task-queue/backlog-drain.ts:113-145` — it calls `repo.retryAllFailedDetailed(...)` at `:118` in a bounded loop; it **never** calls `claimBatch` and **never** dispatches to an LLM; the module header states it at `:20-23`) and the CLI entrypoint only calls `runBacklogDrain` / `planBacklogDrain` (`backend/scripts/kb-backlog/drain-backlog.mjs:101` · `:103`). `KB_BACKLOG_CONCURRENCY` is **echoed** in the report, **not used** (`drain-backlog.mjs:67` · `:110`). The deviation was **already documented** in §8.2 (the TA Note), §8.4 (the TA Note), §10.2, §17.4 (E‑16 / E‑17 / E‑18) and §18.1 (R‑3); **v1.4 records it in §19 as well** ⇒ the backlog item **F‑M2** is closed by this row |
| AC-B.8 | Do not drain the tasks owned by SA4E-467 | §8.1, §17.5 I-11 | the explicit `task_type` filter; the integration test I-11 | **Shipped** (`BACKLOG_TASK_TYPES = ['TAG_ENRICHMENT','CODE_ENRICHMENT']`) |
| AC-B.9 | A target threshold for the backlog | §8.5, §8.6 | `PENDING <= 100 AND 0 non-terminal FAILED AND 0 context_overflow AND 0 duplicates`, evaluated on one point-in-time snapshot | **Designed** (the exact threshold is a **proposal** for the SM — Q-1) |
| AC-B.10 | An explicit `include_worker_findings` flag, default = the old behaviour | §9.2, §9.3, §9.4, §9.5, §9.6 | the default is `false`; the validation is fail-closed; the E2E tests E-6 … E-9 | **Shipped** (amended v1.4) — DEV **`09b1c7a7`** (2026‑12‑17): the flag is parsed (`backend/src/modules/memory/search-filters.ts:80` · `:150-165`), validated fail‑closed (`:120-132`), enforced in the dispatcher **before any query** (`dispatchers/search.ts:26-28`), ANDed into the SQL with the escaped session prefix (`engine/search-filter-sql.ts:113-129`), advertised in the tool schema (`definitions/search.ts:17-22`) and passed down to the engine (`dispatchers/search.ts:31` · `engine/core.ts:57`). The protecting tests are `backend/src/modules/memory/__tests__/IncludeWorkerFindings.unit.test.ts` (12) + `IncludeWorkerFindings.it.test.ts` (5) — **E‑6 … E‑9** — **re‑run by the SA on 2026‑12‑18 ⇒ 17/17 PASS**. The v1.3 wording *"Designed — NOT IMPLEMENTED (no `include_worker_findings` occurrence in `backend/src` today)"* is **SUPERSEDED (v1.3)** — it was already false when v1.3 was written. **The 4 shipped deviations** of §9 are recorded there; the **audit‑payload distinguishability** of §9.5 is the only one that is **NOT IMPLEMENTED** |
| AC-B.11 | Session isolation is not relaxed | §9.1, §9.3, §9.4, §9.8 | the mandatory session-shaped prefix; the ANDed `source LIKE` clause; the leak test IM-3; `WORKER_TASK` stays excluded | **Shipped** (amended v1.4) — it landed **with** AC‑B.10 (DEV **`09b1c7a7`**) and is **independently re‑verified**: the session‑shaped prefix is **mandatory** (a request without one is **rejected before any SQL** — `dispatchers/search.ts:26-28`), the `source LIKE` clause is **ANDed** with the type clause and the prefix is **escaped** (`engine/search-filter-sql.ts:126-129`), `WORKER_TASK` stays excluded **always** (`:92-96`), and the leak test **IM‑3** proves the isolation (`IncludeWorkerFindings.it.test.ts:91-101` — a prefixless request is rejected **and** a session‑A query never returns a session‑B row). **SA re‑run on 2026‑12‑18 ⇒ 17/17 PASS.** The v1.3 wording *"Designed — NOT IMPLEMENTED"* is **SUPERSEDED (v1.3)** |
| **AC-B.12** (amended v1.2) | A metric CLI + an endpoint | §11.1 – §11.5 | `npm run kb:backlog:metrics` (the **shipped** CLI) + `GET /api/v1/enrichment/backlog-metrics` (the **designed** route) + `npm run kb:backlog:drain:plan` / `:apply` + `npm run kb:backlog:requeue:plan` / `:apply` (the aliases of §8.3 — **not** `npm run … -- --flag`) | **CLI shipped; the HTTP endpoint is DEFERRED (out of wave 0')** — `collectBacklogMetrics` has **no** route caller (§11.3, F‑m12). **QA signs the CLI in this wave; the endpoint is NOT a wave-0' deliverable** |
| **AC-B.13** (amended v1.1) → **(amended v1.3: IMPLEMENTED + RUN ON THE UAT + PROVEN)** | **The dedupe is real, not just indexed** — the live duplicates are resolved, the live rows carry a hash, and the partial unique index **actually blocks** a duplicate | **§7.4** (the whole R7 batch) + **§7.4.5** (the acceptance criteria + the measured results) + **§7.4.6** (the probe contract of R7.1) + §7.1.3 (the shipped index predicate) + §8.5 / §11.2 (`duplicateLiveTasks`, the scope / global residuals) | the R7 CLI (`kb:backlog:hash:plan` / `:apply`, **`tsx`** — F‑M1) + the §7.4.5 acceptance criteria: `duplicateLiveTasks = 0`; the **scope** residual = **0** (the global residual = **712** is **explained** by the breakdowns — D28‑b); **a deliberate duplicate INSERT that fails with the real `23505`** on the UAT — the evidence is the **real data**, **not** `pg_indexes` | **Shipped + applied on the UAT + independently verified (13/13 PASS, 2026‑12‑17)** — DEV `49718655` + `9d9d9725` (+ `bace2b23` for R7.1 / **D33**); the SM approved the PLAN **and** the APPLY (Q‑7 — both gates closed). **The two limitations of the sign-off:** (i) the `23505` proof comes from the **probe** (a rolled-back transaction), **never** from `pg_indexes`; (ii) the HTTP endpoint `GET /api/v1/enrichment/backlog-metrics` is still **DEFERRED** (**AC‑B.12**) ⇒ **the CLI is the only surface** |

> **Amendment v1.4 — the AC‑B sign‑off conditions (the limits that bind EVERY AC‑B row of this table).** The QA wave‑0' sign‑off (`documents/SA4E-467/TEST‑REPORT.md`, QA commit `6be8ad3a`) opened the blocking condition **C‑3**: this table still described **AC‑B.10 / AC‑B.11** as *"NOT IMPLEMENTED"* although the feature **had shipped** (DEV `09b1c7a7`) ⇒ a spec‑to‑code drift that blocked the sign‑off. The SA **re‑verified the code independently** (read the shipped source + re‑ran the protecting tests ⇒ **17/17 PASS** on 2026‑12‑18) and amended the two rows. The following **conditions of sign‑off** are normative and bind **every** AC‑B row:
>
> | # | Condition | Detail |
> |---|-----------|--------|
> | 1 | **The AC‑B block is signed at the MECHANISM level only** | the **mechanism** (the flag, the fail‑closed gate, the re‑queue / dead‑letter path, the report counters) is proven by the code + the tests; the **outcome** of a worker run is **not** claimed |
> | 2 | **The knob `context_overflow` is OFF ⇒ 0 LLM call** | `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` defaults to **OFF** (`backend/src/modules/memory/task-queue/backlog-cli-contract.ts:60-63` — only the exact value `1` opens the gate). With the knob OFF the `context_overflow` rows are **skipped**, so the drain / re‑queue issues **no LLM call** for them; the runner itself **never** dispatches (AC‑B.7 / F‑M2) |
> | 3 | **The 14,886 `context_overflow` rows are NOT re‑queued and NOT re‑enriched** | the **worker UAT has NOT been run** (USER, 2026‑12‑17) ⇒ those rows were **never** re‑queued and **never** enriched. **No wording in this TDD may be read as *"the 14,886 entries were re‑queued"* or *"re‑enriched"*** — the signed fact is *"the re‑queue / skip path behaves as designed"* (the report counter `skippedContextOverflow` = 14,886) |
> | 4 | **D18 — restart the new build before a prod re‑queue** | the estimator pin (`sa4e-468/3.0/0.85`) is a **build‑level** check (§11.4.1): it proves the **build the CLI runs from**, **not** the **running worker** (a separate process). ⇒ the worker instance **must be restarted with the new build** before any `context_overflow` re‑queue in prod, otherwise the identical `context_overflow` failures are reproduced (the mandatory warning, §11.4.1) |
> | 5 | **AC‑B.9 stays `Designed` (DEFERRED by design)** | the threshold (`PENDING <= 100 AND 0 non‑terminal FAILED AND 0 context_overflow AND 0 duplicates`) is a **proposal for the SM** (Q‑1) — QA **does not sign** it because **this TDD** excludes it from wave 0', **not** because it was overlooked |
> | 6 | **The HTTP half of AC‑B.12 stays DEFERRED** | the metric **CLI** is shipped (`npm run kb:backlog:metrics`); the route `GET /api/v1/enrichment/backlog-metrics` has **no** caller (`collectBacklogMetrics` is not mounted — §11.3, F‑m12) ⇒ QA signs **the CLI half only**; the endpoint is **not** a wave‑0' deliverable |
> | 7 | **The AC‑B.1 payload caveat stays** | the classifier + the `error_class` column are shipped, but the `/enrichment/failures` payload fields (`errorClass` / `deadLettered`) are **NOT IMPLEMENTED** — the route still returns `listFailedDetailed` |
> | 8 | **The test surface of E‑6 … E‑9 / IM‑3 is the unit + integration layer, not the E2E‑API layer** | the identifiers E‑6 / E‑7 / E‑8 / E‑9 / IM‑3 shipped as `backend/src/modules/memory/__tests__/IncludeWorkerFindings.unit.test.ts` (12) + `IncludeWorkerFindings.it.test.ts` (5) — the project's `__tests__` convention — and **not** as the `backend/tests/e2e/*.e2e.test.ts` E2E‑API surface sketched in §17.4. The evidence is therefore **in‑process** (the **real** dispatcher + the **real** SQL builder + a **real** temporary SQLite DB via `makeTempDb`), not an out‑of‑process MCP `tools/call` round‑trip ⇒ the §17.4 E2E‑API rows for E‑6 … E‑9 remain **Designed** as a separate artefact |

### 19.1 Requirement → design mapping

| # | Requirement | Where |
|---|-------------|-------|
| The plan's §3.5.4 "drain the 9,378 pending tasks" | §8.1 (the scope is 9,133 + the 244 that belong to 467) | |
| The plan's "fix the context overflow" | §5 (the root cause is the estimator + the routing, **not** `code-summary.ts`) | |
| The plan's "clean the failed backlog" | §6 (re-queue + dead-letter; **no deletion**) | |
| The plan's "expose the corpus" | §9 (the flag + the metric endpoint) | |
| The plan's "wave 0' ordering" | §10.7.5 | |
| The plan's guardrails (no destructive git/docker; no prod writes) | §1.5 C-1, C-2 | |
| **The plan's "dedupe on (entry_id, task_type, content_hash)"** (amended v1.1) | §7.1 (the key + the index) **and** §7.4 — the index alone is not enough: the legacy rows carry no hash ⇒ the R7 batch resolves the duplicates and backfills the hashes | |
| **The TA review round 1** (amended v1.2) | the **2 MAJOR + 13 MINOR** findings — the closure table is in the §0 amendment note (v1.2) and the per-finding markers are inlined in every affected section | §0, §4.1, §4.3, §6.5.1, §7.2.2, §7.4, §8.2, §8.3, §8.4, §8.5, §10.2, §11.2, §11.3, §11.4, §13.4, §16.2, §16.3, §16.4, §17.4, §18.1, §18.3, §19 |
| **The QA wave‑0' sign‑off + the backlog F‑M2** (amended v1.4) | the **C‑3** finding (the §19 status of AC‑B.10 / AC‑B.11 was stale ⇒ the code had shipped but the spec said *"NOT IMPLEMENTED"*) + the backlog item **F‑M2** (the drain runner is **queue‑management only** — the *"claim+process"* runner of §10.2 / §8.2 step 4‑5 / §8.4 is **NOT IMPLEMENTED**) | §0 (the v1.4 amendment note), §9 (the shipped implementation + its 4 deviations), §19 (the two amended rows + the AC‑B.7 row + the AC‑B sign‑off conditions) |

---

## 20. Items That Could Not Be Verified

The following are **chưa xác minh** (not verified) as of 2026-12-16. They must be confirmed by DEV/QA during implementation; none of them is a fabricated assumption.

| # | Item | Why it could not be verified | How to close it |
|---|------|-------------------------------|-----------------|
| U-1 | The exact wording of AC-B.1 … AC-B.12 | the Jira AC list was retrieved earlier in the session but the verbatim text is not retained in this document; the mappings in §19 use paraphrases | the DEV/QA agent re-reads the Jira issue and checks the §19 mapping cell by cell |
| U-2 | The **exact** tokens-per-character ratio of the dense Pega content | only one measured failure (31,969 real tokens) was available; the ratio 3.0 is derived from it with a 15 % margin, not from a large sample | the F-2 measurement (§5.5) over 200 failing symbols; the ratio is then tuned |
| U-3 | Whether the `content_hash` backfill produces collisions on the existing rows | the backfill was not executed (no writes allowed) | the BL-1 … BL-4 verification (§11.4) on the **UAT database `sa4e_db_uat`** |
| **U-3 (amended v1.1)** | ~~Whether the `content_hash` backfill produces collisions on the existing rows~~ | **CLOSED — MEASURED (read-only, UAT `sa4e_db_uat`, 2026-12-17; Appendix A.1).** The collision question is answered without executing the backfill: the canonical hash was computed in Node from the stored payloads (the same recipe A, `computeContentHashFromStored`). Result: **9,427** live rows, **9,427** of them with an empty hash ⇒ the partial index covers **0** of them; **49** collision groups / **98** rows on `(entry_id, task_type, canonical_hash)`; **2** self-resolving groups (different payload ⇒ different hash); **0** unparsable payloads | the R7 batch resolves the **49** rows and then backfills (§7.4); the post-batch evidence is the §7.4.5 acceptance criteria (`duplicateLiveTasks = 0` + a real `23505` violation) |
| U-4 | The **provider latency** per enrichment task | the SA did not call the provider | the drain report's `durationMs` / the task count (§14.4) |
| U-5 | The number of `CODE_ENRICHMENT` tasks the worker re-creates per minute | the arrival rate was not sampled over a long window (the PENDING counter moved by only 2 rows in ~40 minutes) | a 1-hour observation of the metric endpoint before the drain |
| U-6 | Whether the `text_pattern_ops` index makes the prefix query an index scan | the index was not created on prod (no writes allowed) | the EXPLAIN acceptance on the **UAT database `sa4e_db_uat`** (FV-12) |
| U-7 | The exact search latency SLA for a session-prefix query | the repo does not document a search SLA | the IM-2 measurement (§9.8) establishes the baseline |
| U-8 | Whether a **different** provider (not OpenAI) returns a 400 with a different message | the 14,886 failures are from an OpenAI-compatible endpoint; the classifier also matches `context_length_exceeded` (the Anthropic-style key) but this was not observed | the classifier is written to match both; a new message shape would land in `unknown` and is retried once — the metric surfaces it |
| U-9 | The number of `WORKER_TASK` rows | 0 in the `WORKER_FINDING` type; the `WORKER_TASK` type was not separately counted | the metric endpoint reports the per-type counts (§11.2) |
| U-10 | Whether another agent is concurrently editing `backend/package.json` or `pg-schema-ensure.ts` | the working tree contains unrelated modifications (§10.7.4 H-1, H-2) | the SM resolves the hotspots before the merge |
| U-11 | The **final UAT endpoint** (host/port/credentials) and the exact `db:uat:*` script contract (flags, exit codes) | the DevOps `db:uat:*` scripts are being finalised; the SA must not hardcode the connection | the scripts read the endpoint from `backend/.code-intel/database.json` via `DATABASE_URL` / `PGHOST` + `PGPORT` (never hardcoded); every report carries the measured database + server version (§16.2a) |
| U-12 | Whether the repo compose will be aligned with the real prod topology (`pgvector/pgvector:pg16`, manually started, no compose labels) | that alignment awaits the SM/user's approval and is **outside** 468's scope | the SM decides; 468's design is immune to the outcome because every mutation is guarded by the UAT-default target + `KB_BACKLOG_ALLOW_PROD=1` + `KB_BACKLOG_BACKUP_VERIFIED=1` + `KB_BACKLOG_ALLOW_WRITE=1` (§8.3) |
| U-13 | The exact wording of the DevOps `db:uat:*` CLI contract (the aliases, the env names, the exit codes) | **CLOSED — MEASURED from the shipped code + the 8/8-PASS safety audit (SM charter C-5, 2026-12-16 ~17:00).** The real contract: aliases `db:uat:info` · `db:uat:backup` · `db:uat:reset` (**PLAN**) · `db:uat:reset:plan` · `db:uat:reset:apply` · `db:uat:down` (**REFUSE**) · **`db:uat:down:apply`** (there is **no** `db:uat:down:yes`) · `db:uat:env`; env `DB_UAT_APPLY=1` · `DB_UAT_DOWN=1` · `DB_UAT_TARGET=<db>` · `DB_UAT_SOURCE=<path>` (**no** `DB_UAT_MODE`, **no** `DB_UAT_ALLOW_DROP`, **no** `DB_UAT_TARGET_DB`); the target allow-list is `sa4e_db_uat` + `sa4e_db_uat_scratch` + their staging / retired names ⇒ **prod `sa4e_db` is refused** by `assertManagedName`, and `assertNotLiveDatabase` refuses the live database of `database.json`; `npm_config_apply` / `npm_config_dry_run` / `npm_config_yes` **never** grant authorisation. Evidence: `backend/package.json:32-39`, `backend/scripts/db/uat-db-lib.mjs:62-67, 78-89, 96-117, 132-159`, `documents/KB-RAG-PIPELINE/evidence/uat-db/db-uat-safety-audit-2026-12-16-16-45.log` (**8/8 PASS**). 468 only **references** these scripts (§16.2a) and implements its own against the fail-safe contract of §8.3 — it never depends on a flag being passed through `npm run` |
| U-14 | The **UAT corpus drift**: the UAT is a snapshot of prod and the live prod corpus keeps growing | the snapshot is taken at a point in time | the UAT is refreshed with `npm run db:uat:reset:apply`; the prod run repeats the dry-run and the metric comparison (§16.5 step 9) |

---

## Appendix A — Measured Baseline Snapshot (read-only, 2026-12-16)

The canonical query used for every number in §2:

```sql
docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -t -A -F "|" -c "<SELECT>"
```

No DML, no DDL and no `ANALYZE` was issued against prod during this session. The backup taken by the SM is `backend/backups/sa4e_db_2026-12-16-10-40-49.dump`.

**Second snapshot (the SM's later re-measure, 2026-12-16).** `knowledge_entries` = **34,631**, `WORKER_FINDING` = **28,590** (snapshot A was 34,628 / 28,589). `knowledge_entries.vector` = **2,591** (unchanged). `code_embedding` = **1,462,086** rows, bytea (out of scope).

**Infrastructure facts (read-only, re-verified 2026-12-16).**

| Fact | Value | How it was obtained |
|------|-------|---------------------|
| The prod server | `PostgreSQL 16.13 (Debian 16.13-1.pgdg12+1)` | `SELECT version()` |
| The prod pgvector | `vector` **0.8.2** | `SELECT extversion FROM pg_extension WHERE extname='vector'` |
| The prod container | `sa4e-postgres`, image `pgvector/pgvector:pg16`, **0 compose labels** (started manually) | `docker inspect sa4e-postgres --format '{{.Config.Image}} {{json .Config.Labels}}'` |
| The repo compose DB service | `postgres:15-alpine`, `container_name: postgres-sa4e` | `backend/docker-compose.yml:65-66` |
| The test-stack DB service | inherits `postgres:15-alpine` (**no image override**) ⇒ **no pgvector** | `backend/docker-compose.test.yml:19-28` |
| The test-stack driver | passes **no env** to `docker compose` ⇒ the `${VAR:?…}` vars abort the interpolation | `backend/scripts/db/test-compose.mjs:30-35` + `backend/docker-compose.yml:4-5,45-46,68-70,105-107` |

**The UAT decision (USER, 2026-12-16 ~11:10) — the environment that replaces the test stack.**

| Aspect | Value | Note |
|--------|-------|------|
| The UAT database | **`sa4e_db_uat`** (owner `sa4e_user`) **inside the prod Postgres instance** | a dedicated database ⇒ the UAT writes never touch prod's tables |
| The engine | PostgreSQL **16.13** · `vector` **0.8.2** · `max_connections = 100` | **identical to prod** ⇒ the parity premise holds by construction |
| The seed | a full `pg_restore` of the prod dump (`backend/backups/sa4e_db_2026-12-16-10-40-49.dump`, 3.08 GB) | the UAT holds the **real** corpus (34.6k entries · 15,372 FAILED + 9,378 PENDING · 1.46M `code_embedding`); the dump is validated (`pg_restore --list` → 672 TOC entries) |
| The scripts | `npm run db:uat:info` (PG + vector version, fail-safe) · `db:uat:backup` · `db:uat:reset` (**PLAN** by default) · `db:uat:reset:plan` · `db:uat:reset:apply` (**APPLY**) · `db:uat:down` (**REFUSE**) · **`db:uat:down:apply`** (**the teardown — there is no `db:uat:down:yes`**) · `db:uat:env` — **DevOps owns them**; they read the credentials from `backend/.code-intel/database.json` (`engines[activeEngine]` → `username` / `password` / `database` / `host` / `port`) and **hardcode nothing** but the database **name**. The DevOps env prefix is **`DB_UAT_*`** — `DB_UAT_APPLY` · `DB_UAT_DOWN` · `DB_UAT_TARGET` · `DB_UAT_SOURCE` — separate from the `KB_*` namespace of §8.3 | 468 references them; it does not modify them (`backend/package.json:32-39`) |
| Pointing the backend at the UAT | through the **environment** (`DATABASE_URL` / `DATABASE_ADAPTER`) | `backend/.code-intel/database.json` is **not** modified (it is live for the extension) |
| The safety boundary | every command targets `sa4e_db_uat`; **no** script may `DROP DATABASE sa4e_db` | the prod dump exists and is validated |

## Appendix A.1 — The R7 measurement (read-only, UAT `sa4e_db_uat`, 2026-12-17)

> **Safety.** The session was forced to **`default_transaction_read_only = on`** **before** the first statement ⇒ a write was impossible at the server level. **Only `SELECT` was issued.** **No** migration, **no** backfill, **no** backoff, **no** `DELETE`, **no** `UPDATE`, **no** `docker` command and **no** backend restart were performed. The credentials were read (never written) from `backend/.code-intel/database.json`.

**The transcript (condensed — the raw output is the JSON of the 13 labelled queries).**

| # | Query | Result |
|---|-------|--------|
| 1 | `SELECT current_database(), current_user, version()` | `sa4e_db_uat` · `sa4e_user` · `PostgreSQL 16.13 (Debian 16.13-1.pgdg12+1)` |
| 2 | `SELECT COUNT(*) FROM pending_tasks WHERE status IN ('PENDING','PROCESSING')` | **9,427** |
| 3 | the same, `GROUP BY status` | `PENDING` = 9,427 · `PROCESSING` = 0 |
| 4 | `… AND (content_hash IS NULL OR content_hash = '')` | **9,427** ⇒ **100 %** of the live rows are outside the index |
| 5 | `SELECT indexdef FROM pg_indexes WHERE indexname='idx_pending_tasks_dedupe'` | `CREATE UNIQUE INDEX idx_pending_tasks_dedupe ON public.pending_tasks USING btree (entry_id, task_type, content_hash) WHERE ((content_hash <> ''::text) AND (status = ANY (ARRAY['PENDING'::text,'PROCESSING'::text])))` — the **shipped** predicate of §7.1.3 |
| 6 | the live rows covered by the index (`content_hash <> ''`) | **0** ⇒ the index is **INERT** |
| 7 | `SELECT COUNT(*) FROM pending_tasks` | **110,590** (COMPLETED 85,840 · FAILED 15,323 · PENDING 9,427) — the **row count is the invariant of R7-4** |
| 8 | the columns | `content_hash` (text) · `next_attempt_at` (timestamptz) · `error_class` (text) · `dead_lettered_at` (timestamptz) · `completed_at` (text) · `status` (text) · `error` (text) — the 009 migration has landed |

**The collision analysis** — the canonical hash was computed in Node from the stored payloads (the same **recipe A** as `computeContentHashFromStored`; **read-only**, nothing was written): the live rows **9,427**; the distinct `(entry_id, task_type)` groups **9,376**; the groups with **> 1** live row **51** (102 rows); the **self-resolving** groups (different payload ⇒ different hash ⇒ no collision) **2** — `658491\|TAG_ENRICHMENT` (ids **1228780** / **1228781**), `658661\|TAG_ENRICHMENT` (ids **1228916** / **1228917**); the **real** hash collisions (same canonical payload) **49 groups / 98 rows** (the max group size is **2**); the distinct `(entry_id, task_type, canonical_hash)` groups **9,378**; the unparsable payloads **0**.

**The scope split (amended v1.2 — F‑m3).** The live rows by task type: `CODE_ENRICHMENT` **3,960** · `TAG_ENRICHMENT` **5,223** · `VECTOR_EMBEDDING` **244** ⇒ **468's scope** (the R7 default = the two types of 468) = **9,183** live rows; the **244** `VECTOR_EMBEDDING` rows belong to **SA4E‑467** and are **out of scope** — their `content_hash` is written by **467's own re-queue path**, not by R7. The collision groups by type: `CODE_ENRICHMENT` **49 groups / 98 rows** · `TAG_ENRICHMENT` **2 groups / 4 rows** (**the self-resolving ones** — they are **not** collisions: their payloads differ ⇒ their hashes differ ⇒ the index accepts both ⇒ **R7‑6 leaves them untouched**). ⇒ **in 468's scope**: the canonical groups are **9,134**, the canonical collisions are **49 groups / 98 rows** (**all** `CODE_ENRICHMENT`). The **DB-column** measurement of the same snapshot is **51 groups / 102 rows** (it counts the 2 self-resolving groups as duplicates because the column is empty on every row) — the two numbers measure **different keys** and are **not** contradictory (§7.4.1, F‑m2).

**The expected R7 outcome on this exact data set:** in 468's scope, **49** rows move to `FAILED` (`error_class = 'duplicate_live'` + `dead_lettered_at = now()`), the live rows of the scope drop by **49**, and every remaining live row of the scope receives a non-empty hash ⇒ the index covers the whole scope ⇒ the **scope** residual becomes **0**. Globally (context only): the live rows drop by **49**, and the **global** residual is **712** — **not** the count of the 467 rows: the R7 mutation is **project-scoped** (D‑SEC‑02) ⇒ the **468** rows of 468's two types that live in **other** projects keep the empty hash, exactly like the **244** `VECTOR_EMBEDDING` rows of SA4E‑467. The **2** self-resolving groups are **untouched** (R7‑6). The total row count stays **110,590** (R7‑4). *The v1.2 sentence — "the global residual stays at the count of the 467 rows" — is **SUPERSEDED (v1.2)**; the measured value and its breakdowns are in **Appendix A.2**.*

---

## Appendix A.2 — The R7 APPLY result + the SM's independent verification (UAT `sa4e_db_uat`, 2026-12-17)

> **This appendix is the EVIDENCE of §7.4.5 and of the D28 correction.** It is **measured**, not inferred: the SM ran the commands and verified the outcome with an **independent** script (`sm-verify-r7.mjs`), not by trusting the DEV's report.

**The APPLY (the conditions).** Target `sa4e_db_uat` · project `22b039993db3` · task types `TAG_ENRICHMENT,CODE_ENRICHMENT` · `KB_BACKLOG_LIMIT=49` · `KB_BACKLOG_ALLOW_WRITE=1` · `KB_BACKLOG_BACKUP_VERIFIED=1` · **no** `KB_BACKLOG_ALLOW_PROD` · a **verified** backup (`sa4e_db_uat_2026-12-17-09-47-25.dump`, TOC 679 OK) taken first · the **probe OFF** for the APPLY (the `23505` proof was taken separately) · the `DATABASE_URL` / `PG*` variables removed from the environment so that no other DB could be reached by accident.

**The report returned by the APPLY.**

| Field | Value |
|-------|-------|
| `resolvedDuplicates` | **49** |
| `hashedRows` | **8.666** |
| `remainingDuplicateGroups` | **0** |
| `budgetExhausted` | **false** |
| `duplicateLiveTasks` | **0** |
| the **scope** residual (`liveRowsWithoutHash`, project + scope) | **0** ✔ |
| `failedByClass` | `{ duplicate_live: 49, invalid_utf8: 1 }` — the classifier reads the **new** class correctly (the evidence is self-consistent) |
| `limit` / `limitUnit` | **49** / **`"duplicate groups resolved per pass"`** |

**The independent verification — 13/13 PASS.**

| # | Assertion | The measured result |
|---|-----------|---------------------|
| 1 | `COUNT(*) FROM pending_tasks` is **unchanged** | 110.590 → **110.590** ✔ |
| 2 | FAILED **+49** | 15.323 → **15.372** ✔ |
| 3 | PENDING **−49** | 9.427 → **9.378** ✔ |
| 4 | PROCESSING = **0** | **0** ✔ |
| 5 | `duplicateLiveTasks` (canonical, **global**) | **0** ✔ |
| 6 | the live 2-type rows **in the project** | 8.715 → **8.666** ✔ |
| 7 | the **scope** residual (project + scope) | **0** ✔ |
| 8 | the **global** residual | **712** ✔ (= 244 `VECTOR_EMBEDDING` + 468 rows of 468's two types **in another project**) ⇒ **D28 confirmed by the shipped artefact** |
| 9 | the `VECTOR_EMBEDDING` live rows (**467's** scope) | **244 — unchanged** ✔ (468 did not touch them) |
| 10 | the shape of the 49 dead-lettered rows | **49** with `error_class='duplicate_live'` + `dead_lettered_at` NOT NULL + `completed_at` NULL + an `error` that starts with `duplicate_live`; **0** rows with a wrong shape ✔ |
| 11 | `skippedUnhashable` | **0** ✔ |
| 12 | the dedupe index | intact ✔ |
| 13 | the per-project / per-task-type breakdown | the two tables of §7.4.1 ✔ |

**The `23505` proof of AC‑B.13.3 (a real behaviour, not a catalogue row).** The SM's **own** rolled-back probe produced:

```
errorCode: 23505
constraint: idx_pending_tasks_dedupe
detail: Key (entry_id, task_type, content_hash)=(410806, CODE_ENRICHMENT, aaeed3d2b92f…) already exists.
rowsAfterRollback: id 1190900 content_hash='' · id 1226108 content_hash=''   ⇒ writePersisted = false
```

⇒ **0 write survived the proof** ⇒ the evidence is a **behaviour**, **not** a `pg_indexes` row ⇒ **QA can sign the AC‑B dedupe**.

**The R7.1 probe run (read-only, PLAN, `KB_BACKLOG_HASH_PROBE=1`, exit 0).** After the APPLY there is **no duplicate group left in the scope** ⇒ the probe **never touched the DB**: `probe.enabled = true` · `probe.attempted = **false**` · `probe.collisionObserved = **false**` · `probe.driverCode = **null**` · `probe.constraint = **null**` · `probe.rowsBefore → rowsAfter = 0 → 0` · `probe.liveWithoutHashBefore → After = 0 → 0` · `probe.rolledBack = false` · `probe.reason = *"no duplicate group exists in the scope — the index is already effective"*. The **13/13 verification still passes** after the probe ⇒ the probe leaked **no** write. **This is the correct state after an APPLY, not an error** (§7.4.6).

**The 2 deviations measured on the limit (the default is kept).** `KB_BACKLOG_LIMIT=10` ⇒ resolved **10** / remaining **39** / hashed **8.627** / `budgetExhausted=true`; `KB_BACKLOG_LIMIT=1000` ⇒ resolved **49** / remaining **0** / hashed **8.666** / `budgetExhausted=false` ⇒ the bound is by **duplicate GROUP** (deviation 1) and the default **10** needs several passes ⇒ the default **10** is **kept**.

---

## Appendix B — Glossary

| Term | Meaning in this document |
|------|--------------------------|
| The drain | the bounded, task-type-scoped processing of the PENDING backlog |
| Dead-letter | a terminal task failure that is retained for inspection but excluded from the retry path |
| The backoff | the delay before a failed task becomes claimable again (`next_attempt_at`) |
| `content_hash` | the sha256 of the canonical payload; the third part of the dedupe key |
| The canonical payload | the payload serialized with recursively sorted object keys |
| A session segment | the 2nd path segment of a worker-finding `source` (the session UUID) |
| The re-budget | the one-time retry with half the body budget after a 400 context overflow |
| `recoverable_after_fix` | an error class that will succeed once the corresponding code fix is deployed |
| `text_pattern_ops` | the PostgreSQL operator class that enables a prefix `LIKE` under a non-C collation |
| **The live-duplicate guard** (amended v1.1) | the **application-level** check (R2) that skips a re-queue when another `PENDING`/`PROCESSING` row already covers the same `(entry_id, task_type)` — a **data condition**, not a system error (§6.5.1) |
| **The R7 batch** (amended v1.1) | the separate batch that makes the partial unique index **effective**: resolve the duplicate-live rows → backfill `content_hash` → the index protects the live set (§7.4) |
| **`liveRowsWithoutHash`** (amended v1.1) | the number of live rows with an empty `content_hash` ⇒ the rows **outside** the partial index; it explains **why** `duplicateLiveTasks` is non-zero and is **never** an abort condition (§11.2) |
| **Recipe A** (amended v1.1) | the hash of a **stored** payload: `sha256(stableStringify(JSON.parse(payload)))` — an unparsable payload yields the empty hash `''` and is counted as `skippedUnhashable` (§6.5.1) |
| **The canonical grouping key** (amended v1.2 — F‑m2) | `(entry_id, task_type, canonical_hash)`, where `canonical_hash` is computed **in Node** with **recipe A** — **never** the `content_hash` **column** (which is empty on 100 % of the live rows until the backfill). It is the **normative** key of the R7 resolve phase and of `remainingDuplicateGroups`; the **DB-column** measurement of the same snapshot (**51** groups) and the **canonical** measurement (**49** groups) are two different measurements, not a contradiction (§7.4.1) |
| **The R7 scope** (amended v1.2 — F‑m3) | the **default** task-type scope of the R7 commands = **`TAG_ENRICHMENT` + `CODE_ENRICHMENT`** (C‑7) ⇒ **9,183** live rows on the UAT; the **244** `VECTOR_EMBEDDING` rows belong to **SA4E‑467** and are **out of scope** — their hash is written by 467's own re-queue path (§7.4.1, Appendix A.1) |
| **The queue-management runner** (amended v1.2 — F‑M2) | the shipped drain runner: it **re-queues** + **dead-letters** and it manages the **QUEUE**; the task **EXECUTION** stays with the existing **`TaskWorker`** — the runner does **not** claim and **not** process, and `concurrency` is **reported, not used** (§8.2, §10.2) |
| **The scope residual** (amended v1.3 — D28) | the number of live rows without a hash **in the scope of the command** — the shipped `liveRowsWithoutHash` field; **measured 0** after the R7 APPLY |
| **The global residual** (amended v1.3 — D28) | the number of live rows without a hash **across every project and every task type** — the shipped `globalLiveRowsWithoutHash` field; **measured 712** after the R7 APPLY. It is **context**, **never** a threshold, and it is **never** reconciled with the scope residual by assumption |
| **`globalLiveRowsWithoutHashByProject` / `globalLiveRowsWithoutHashByTaskType`** (amended v1.3 — D28‑b) | the two **REQUIRED** breakdowns of the global residual (the shipped field names) — they make the residual **explainable** instead of merely reported (§7.4.1) |
| **`globalScope`** (amended v1.3 — D28‑b) | the **global** view of the live set (every project, every task type) — the shipped `ScopeSummary` (§7.4.4) |
| **The per-pass bound** (amended v1.3 — deviation 1) | the number of **duplicate GROUPS resolved** per pass (the shipped `limitUnit: 'duplicate groups resolved per pass'`) ⇒ **1 group ⇒ exactly 1 row** moved to `FAILED` (§7.4.3) |
| **`rolledBack` / `collisionObserved`** (amended v1.3 — R7.1) | the two **measured** probe flags — a transaction that **really** rolled back, and a **real** unique violation of the dedupe index. Neither is hardcoded (§7.4.6) |
| **D34** (amended v1.3 — new) | the column feature-detect of the dead-letter path is **schema-blind** ⇒ the **fail-closed** guard is unreliable in a multi-schema environment ⇒ the detect MUST be **schema-aware** (§7.3.4) |

---

**End of SA4E-468 TDD (v1.3, delta — amended v1.3, SA4E-459 wave 0' — post-R7 / post-R7.1).**


## Addendum 2026-12-24 — thiết kế as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Module: `M/task-queue/* (backlog-drain, backlog-metrics, corpus-metrics, dead-letter, PendingTaskRepositoryClaims), scripts/kb-backlog/*, M/search-filters.ts` (`M/` = `backend/src/modules/memory/`).
- Wave C: bằng chứng "trước" trên UAT (drain plan read-only). Wave D: không đổi code.
- Mọi tính năng kbRag đọc cấu hình qua `getKbRag()` (không đọc `process.env` trực tiếp); thứ tự ưu tiên env > admin > default.

