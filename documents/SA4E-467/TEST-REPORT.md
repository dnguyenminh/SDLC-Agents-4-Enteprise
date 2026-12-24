# QA Sign-off Report — Wave 0' (SA4E-467 + SA4E-468) — Epic SA4E-459

| Field | Value |
|---|---|
| **Report ID** | QA-SIGNOFF-WAVE0-2026-12-18 (re-verification round 2 — supersedes the 2026-12-17 round) |
| **Tickets** | SA4E-467 (KB vector store v2 — pgvector/HNSW ANN backfill, provenance, CLI, API) · SA4E-468 (KB backlog requeue / dedupe / backoff / dead-letter) |
| **Epic** | SA4E-459 (KB-RAG pipeline) — **Wave 0'** |
| **Prepared by** | QA Agent — evidence-first re-verification (artefacts + code + independent re-execution), read-only |
| **Date** | 2026-12-18 |
| **Baseline** | HEAD `89dae3c9` · `backend/package.json` version **1.56.0** (unchanged — no bump, no tag, no push, no merge, no VSIX publish) |
| **Closing commits verified** | **C-1** DEV `159a1f66` · **C-2** SM/evidence `ac3b0db8` · **C-3** SA `5e5024a4` (all three are ancestors of HEAD — verified by `git merge-base --is-ancestor`) |
| **Report file** | `documents/SA4E-467/TEST-REPORT.md` (single report — see §0.2) |
| **Verdict** | **APPROVED** (Wave 0' is CLOSED — C-1 / C-2 / C-3 are all verified closed, see §10) |

---

## 0. Executive summary

### 0.1 Verdict

**APPROVED.**

- **All 24 acceptance criteria that are in scope are signed** with admissible, real evidence: AC-A.1, AC-A.1b, AC-A.1c, AC-A.2 … AC-A.10 (SA4E-467 — **12 ACs**) and AC-B.1 … AC-B.8, AC-B.10, AC-B.11, AC-B.12 (**CLI half only**) and AC-B.13 (SA4E-468 — **12 ACs**). **AC-B.9** (a threshold *proposal* for the SM) and the **HTTP** half of **AC-B.12** are **not** signed — the TDD itself marks them `Designed` / `DEFERRED`, so they are out of Wave 0' **by design**, not by omission. **AC-A.1.8 / AC1.8 (web ingest)** is **not** part of TDD 467 §15 (it is a **conditional** AC of **SA4E-460**, `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md:197`) ⇒ **carried to the backlog**, not signed here (§4.2).
- **All 3 release conditions are CLOSED and independently re-verified by QA on 2026-12-18** (§10):

| Condition | What was required | What QA verified on 2026-12-18 | Status |
|---|---|---|---|
| **C-1** | the drift artefact contract broken by D33 (F-1) fixed **at the producer**, the QA integration test untouched | the shipped producer publishes `population` as a **NUMBER** (2,010) + the additive `populationFilter`; the API reader **normalises both shapes**; `driftOption()` reads robust ⇒ the ticket's own no-silent-skip suite is **254 executed / 254 passed / 0 failed / 0 skipped** with the **unmodified** `backend/tests/integration/sa4e-467-kb-vector.it.test.ts` | ✅ **CLOSED** |
| **C-2** | the canonical OFFICIAL evidence re-issued from the OFF-0…OFF-6 chain run on UAT after a fresh backup (F-2) | the 7 canonical artefacts were re-issued (commit `ac3b0db8`) after a fresh UAT backup `sa4e_db_uat_2026-12-18-01-23-35.dump` (3,331,930,865 B · 698 TOC) and the SM's own verifier `sm-verify-c2.cjs` re-run by QA returns **ALL CHECKS PASSED** (exit 0) | ✅ **CLOSED** |
| **C-3** | TDD 468 §19 marks AC-B.10 / AC-B.11 as **Shipped** (F-3) | TDD 468 **v1.4** (commit `5e5024a4`) carries both rows as **Shipped (amended v1.4)** with the DEV commit `09b1c7a7` + the 17 protecting tests referenced | ✅ **CLOSED** |

- **8 of the 8 technical gates pass on independent re-execution at HEAD `89dae3c9`** (the 2026-12-17 round had 7/8 — G-1 was red) ⇒ **no blocking finding remains open**.
- The **prod zero-write invariant for SA4E-467 still holds** (QA's read-only probe, 2026-12-18): prod `sa4e_db` → `knowledge_vectors` = **0 rows / 6 legacy columns / no `embedding` / no `needs_reindex` / 0 HNSW indexes** ⇒ the 467 DDL, backfill and HNSW build have **not** run on prod. ⚠ QA observed that prod `pending_tasks` now carries the **20** columns of migration 009 (468) with **69.400** hashed rows — a prod schema/data change that happened **outside** this QA round (see **O-1**, §12). QA executed **zero** writes in this round.
- **AC-B is signed at the MECHANISM level only** (the chartered decision, unchanged): the worker UAT was **not** run (0 LLM call), the **14.886 `context_overflow` rows are NOT re-queued / re-enriched** — that work remains open (§9, R-5).

### 0.2 Why one report for two tickets

Wave 0' is chartered as **one** wave with **one** sign-off round (the SM's chain: T+3-5 → T+3-6 → T+3-7 → T+3-9 → T+3-10 → 468 drain → **1 lượt QA sign-off chung 467+468** → Wave 1). To keep the single decision point auditable, this round produces **one** report at `documents/SA4E-467/TEST-REPORT.md`, with a **dedicated SA4E-468 section** (§5). No second file is created under `documents/SA4E-468/` — that avoids two verdicts for one wave.

### 0.3 What QA did — and did not — do in this re-verification round (2026-12-18)

| | Action |
|---|---|
| **Executed by QA** | the 8 technical gates (read-only / build-only), the prod read-only probe, the C-1 code inspection (7 files), the canonical-artefact re-read (7 files) + the SM verifier script `sm-verify-c2.cjs`, the TDD 467 §15 / TDD 468 §19 AC-table re-read |
| **NOT executed by QA** | any DB **write** on UAT or prod (`migrate:*`, `drain:*`, `benchmark:apply`, `rollback:*`, `db:backup`, `db:uat:*` writes), any **LLM call**, any **worker UAT**, any **re-queue of the 14.886 `context_overflow` rows**, any `docker compose down -v` / `volume rm` / `prune` / `docker rm -f sa4e-postgres` |
| **Consequence** | AC-A.4 / AC-A.5 / AC-A.8 / AC-B.13 are signed **from the canonical artefacts + the shipped code + read-only state probes**, not from a re-execution of the write batches (re-running them is forbidden in this round and would also destroy the 2.835 final state) |
| **Evidence written by QA** | **Only** `documents/SA4E-467/TEST-REPORT.md`. QA did **not** modify `documents/SA4E-467/evidence/**` (canonical, SM-owned, commit `ac3b0db8`), any TDD, any source code, any test code, `documents/KB-RAG-PIPELINE/**`, `documents/SA4E-454/**`, `documents/SA4E-445/**`, `documents/SA4E-466/**` or `extension/**`. QA's own gate artefact was written to the **TEMP** folder `C:\Users\ASUS\AppData\Local\Temp\opencode\kb-vector-suite-467.report.json` (`KB_VECTOR_EVIDENCE_DIR` override) — the canonical artefact was **not** overwritten |

---

## 1. Scope & method

### 1.1 In scope

- **SA4E-467** — the KB vector store v2: the additive `embedding vector(384)` column + provenance columns, the idempotent migration/backfill of the 2,591 legacy vectors, the re-embed of the 581 hash-space rows, the bounded drain of the 244 `VECTOR_EMBEDDING` tasks, the HNSW index + ANN read path + exact-scan fallback, the dimension/model mismatch skip, the SQLite parity, the `/api/v1/kb/vector/stats` + `/health` API, the drift metric, the benchmark harness and the verification CLI (TDD v3.3 §4.8.3.1 + §4.8.3.2 **D33-1…D33-11** + the **C-1 / D41** V-11 contract repair).
- **SA4E-468** — the KB backlog: the error classifier, the context-overflow root-cause fix, the no-deletion policy, the `(entry_id, task_type, content_hash)` dedupe + the R7 hash/resolve batch, the backoff, the dead-letter semantics, the bounded drain runner (2 task types), the metric CLI, and the R7 acceptance criteria (AC-B.13).
- The **Wave 0' chain** (T+3-5 → T+3-6 → T+3-7 → T+3-9 → T+3-10 → 468 drain) and the **prod zero-write invariant**.

### 1.2 Out of scope (explicitly not signed)

- AC-B.9 (target threshold — a **proposal** for the SM, Q-1) and the **HTTP** endpoint half of AC-B.12 (`GET /api/v1/enrichment/backlog-metrics` — **DEFERRED**, no route caller).
- **AC-A.1.8 / AC1.8 (web ingest)** — a **conditional** AC of **SA4E-460** (`IMPLEMENTATION_PLAN.md:197`); it is **not** an AC of TDD 467 §15 ⇒ **not signed in Wave 0'**, carried to the backlog (§4.2).
- The **RRF wiring** of the vector path into `mem_search` (SA4E-461), the **ANN for the `code_embedding` code path** (1.46 M rows, untouched by 467), the **worker UAT** for the 14,886 `context_overflow` rows (no worker instance was run ⇒ QA signs the **mechanism** only), the **re-embedding of the 2,010 drifted rows** (U-18 — out of 467 by charter).

### 1.3 Method

1. **KB-first** — `mem_search` was executed **before** any conclusion (`SA4E-467 AC-A KB vector store test report`, `SA4E-468 AC-B KB vector drift mechanism`, `SA4E-467 KB vector official OFF-0 OFF-6 evidence corpus ratio recall`, plus the personalised-rules query); the TDD 467 v3.3 / TDD 468 v1.4 / TEST-REPORT entries were loaded from memory and then re-read from disk.
2. **Artefact-first** — every number in this report was re-read from the committed canonical artefact (JSON) or re-measured by a read-only probe on 2026-12-18; no number is quoted from a DEV/SM summary alone.
3. **Code inspection** — the **C-1 / D41** repair was checked line-by-line against the shipped code at HEAD (producer + API reader + the verify scripts), and the **QA integration test was confirmed untouched** by the fix.
4. **Independent re-execution** — the 8 technical gates were re-run by QA at HEAD `89dae3c9`, with the evidence redirected to the TEMP folder, plus the SM verifier script `sm-verify-c2.cjs` re-run against the canonical evidence.
5. **Scope discipline** — QA did not fix anything; every deviation is reported, not repaired.

---

## 2. Baseline & environment

| Item | Value (verified by QA, 2026-12-18) |
|---|---|
| Repo / HEAD | shared worktree `C:\projects\kiro\SDLC-Agents-4-Enterprise` · HEAD `89dae3c9` · ~240 dirty paths pre-existing (shared tree) — **none** staged, **none** reset |
| Version | `backend/package.json` → **1.56.0** (unchanged) |
| Node / package manager | Node `v22.x` + npm (scripts executed through the shipped `package.json` aliases) |
| Prod engine | PostgreSQL **16.13** + pgvector **0.8.2** (container `sa4e-postgres`, image `pgvector/pgvector:pg16`, up 4 days), DB `sa4e_db` |
| UAT engine | the **same** Postgres instance, DB `sa4e_db_uat` (D-8: the UAT lives inside the prod Postgres instance ⇒ true engine parity) |
| Prod state (QA read-only probe, 2026-12-18) | `knowledge_vectors` = **0 rows**, **6 columns** (legacy: created_at, dimensions, entry_id, id, model, vector), **no** `embedding`, **no** `needs_reindex`, **0** HNSW indexes ⇒ **467 has not touched prod**; `pending_tasks` = **109.052 rows / 20 columns** ⇒ migration 009 (468) **is** present on prod (⇒ **O-1**, §12.1) |
| UAT state (carried from the C-2 chain, read-only) | `knowledge_vectors` = **2.835** rows = **2.835** with embedding, **0** stale, **0** hash-in-ONNX, **1** distinct model, provenance split `legacy_bytea_converted=2.010 / onnx_reembed=581 / live_onnx=244`; `idx_kv_embedding_hnsw` present with `vector_cosine_ops` + `m=16, ef_construction=64`; `pending_tasks` = **111.171** (PENDING 9.134 / COMPLETED 86.665 / FAILED 15.372), `content_hash` column present, **0** duplicate live groups on the hashed population |
| QA evidence folder (write target) | `C:\Users\ASUS\AppData\Local\Temp\opencode\` (`KB_VECTOR_EVIDENCE_DIR` override) |
| Canonical evidence (read-only) | `documents/SA4E-467/evidence/**` (SM-owned, re-issued in commit `ac3b0db8`) · `documents/KB-RAG-PIPELINE/**` (read-only) |

---

## 3. Independent technical gates (8) + the prod zero-write probe

All gates were **re-executed by QA at HEAD `89dae3c9`** on 2026-12-18 (not trusted from the previous report). QA's gate artefacts were written to the **TEMP** folder (`KB_VECTOR_EVIDENCE_DIR=C:\Users\ASUS\AppData\Local\Temp\opencode`), so the canonical `documents/SA4E-467/evidence/**` folder was **not** touched (`git status --short -- documents/SA4E-467` still shows only the pre-existing dirty `kb-vector-api-evidence.json` of another session).

| # | Gate | Command (run by QA, 2026-12-18) | Expected | Measured by QA | Verdict |
|---|---|---|---|---|---|
| **G-1** | 467 no-silent-skip suite (TDD §16, U-20) | `KB_VECTOR_EVIDENCE_DIR=<TEMP> node scripts/kb-vector-store/check-suite-467.mjs` | 28 suites · 254 executed · **254 passed** · 0 failed · 0 skipped | **28 suites · 254 executed · 254 passed · 0 failed · 0 skipped · `passed=true` · exit 0** (artefact → TEMP) ⇒ the **unmodified** `backend/tests/integration/sa4e-467-kb-vector.it.test.ts` now passes ⇒ **F-1 closed** | ✅ **PASS** |
| **G-2** | vector-module unit suite | `npx vitest run src/modules/memory/vector` | all green | **36 files passed · 314 tests passed** (25.38 s) | ✅ PASS |
| **G-3** | stale-notice artefact suite (**OFF-6** guard) | `npx vitest run src/modules/memory/vector/__tests__/verify-artefact-stale-notice.test.ts` | 14 / 14 | **1 file · 14 tests passed** (1.65 s) — matches the canonical OFF-6 result | ✅ PASS |
| **G-4** | TypeScript build | `npm run build` | exit 0 | exit **0** (`tsc` + viewer/grammar copy) | ✅ PASS |
| **G-5** | line-count gate (≤ 200 lines/file) | `npm run lint:lines` | all changed files ≤ 200 | exit **0** — "No changed .ts/.mjs files under backend/src / backend/scripts. Gate PASSED." (the C-1 files are already committed ⇒ the changed-set is empty). **Independently measured by QA on the 7 C-1 files**: 87 / 164 / 52 / 81 / 131 / 154 / 83 lines ⇒ **all ≤ 200** | ✅ PASS |
| **G-6** | lint | `npm run lint` (`eslint src/ --ext .ts`) | 0 errors · no new warning on the changed files | exit **0** — **0 errors / 45 warnings**, all `max-lines` on pre-existing files; **0 warnings** on the C-1 files | ✅ PASS |
| **G-7** | syntax check of the C-1 `.mjs` | `node --check` × 3 | 3 / 3 OK | **3/3 exit 0** (`verify-drift-measure.mjs`, `verify-embedding.mjs`, `verify-v6prime-run.mjs`) | ✅ PASS |
| **G-8** | shared-tree / commit-reachability safety | `git merge-base --is-ancestor <c> HEAD` × 3 + `git log` | the 3 closing commits are reachable from HEAD | exit **0** for `159a1f66` (C-1), `ac3b0db8` (C-2) and `5e5024a4` (C-3) ⇒ all three are ancestors of `89dae3c9` | ✅ PASS |
| **G-0** | **prod zero-write invariant** (read-only probe, not one of the 8) | `docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -c "BEGIN READ ONLY; … COMMIT;"` | prod untouched by 467 | `knowledge_vectors` = **0 rows**, **6 columns**, no `embedding`, no `needs_reindex`, **0** HNSW indexes ⇒ **467 = zero prod write**; `pending_tasks` = **109.052 rows / 20 columns** (migration 009 present ⇒ **O-1**, §12.1) | ✅ PASS (with observation O-1) |

### 3.1 Context (not a Wave 0' gate): the repo-wide unit suite

The repo-wide `npm run test:unit` is **not green at HEAD**, but **not because of this wave**: the failures are **outside the 467/468 diff** — `src/engine/map/__tests__/repo-map-service.test.ts` (wall-clock budget < 500 ms), `src/shared/__tests__/per-tool-base-dir.file-tools.test.ts` (TC-310 draw.io export, load-sensitive flake) and `backend/tests/integration/sa4e-449-sync-code.it.test.ts` (timeout). They are tracked in the **B-11 backlog** item and **must not be attributed to SA4E-467**. QA did **not** re-run the full repo suite in this round (the 8 wave gates + the vector-module suite are the chartered scope); the last full run recorded in the 2026-12-17 round was 5.043–5.044 passed / 1–2 failed / 4 skipped, all out of diff.

### 3.2 The canonical C-2 evidence re-verified by QA (read-only)

QA re-ran the SM verifier `C:\Users\ASUS\AppData\Local\Temp\opencode\sm-verify-c2.cjs` against the **committed canonical artefacts** (commit `ac3b0db8`) ⇒ **ALL CHECKS PASSED (exit 0)**:

| Canonical artefact | Measured value (from the artefact) | `measuredAt` |
|---|---|---|
| `kb-vector-suite-467.report.json` | 28 suites · **254 executed / 254 passed / 0 failed / 0 skipped** · `passed=true` | 2026-12-17T18:52:09.008Z |
| `kb-vector-drift.json` | `population=2010` (**NUMBER**) · `populationRows=2010` · `populationFilter="provenance_source = legacy_bytea_converted AND embedding IS NOT NULL AND needs_reindex = false"` · `drifted=839` · `driftedRate=0.4174` · `p05=0.362802` · `p50=0.994678` · `percentileMethod=PERCENTILE.INC` · `reembeddedRows=2010` | 2026-12-17T18:49:28.268Z |
| `kb-vector-verify-window-14835.report.json` (OFF-2) | `expectedTotal=14835` · **`failed=[]`** · **`notMeasured=[]`** · V-6′ `passed=true` (`p05=0.543728`, `p50=0.994488`, `p05_pop=0.362802`, `p50_pop=0.994678`, `r_s=0.34`, `r_pop=0.4174`, `difference=0.0774`, `toleranceBand.halfWidth=0.336689`, `absoluteFloor=0.30`, `relativeFloor=0.30`) | 2026-12-17T18:47:34.363Z |
| `kb-vector-real-shape-explain.report.json` (OFF-3) | `corpus.searchable=14835` · `realShapeVerdict={hasJoin:true, usesIndex:true, usesSeqScan:false, corpusAtLeast10k:true}` · `annIndexNames=["idx_kv_embedding_hnsw","knowledge_entries_pkey"]` | 2026-12-17T18:47:47.775Z |
| `kb-vector-benchmark-apply.report.json` (OFF-1) | `runId=kb-vector-benchmark-2026-12-17T18-30-22-678Z` · `corpus={seededRows:12000, corpusRows:14835, cleanedUp:false}` · `gates={g1:true,g2:true,g3:true,g4:true, stale:0, staleRows:0, distinctModels:1, searchableRows:14835, passed:true}` · `provisional=false` · `staleRows=0` · **`ratioNet=9.98`** (CI lower 8.57, threshold 5, `weakResult=false`) · **`ratioServer=19.14`** (`serverPassed=true`, co-primary) · **`recall@10=0.988`** (ef=80; ef=40 → 0.9515) · `explain.ann.usesIndex=true` | 2026-12-17T18:30:22.730Z |
| `kb-vector-verify.report.json` (OFF-5, state B) | `expectedTotal=2835` · `vectors={total_rows:2835, with_embedding:2835, stale:0, hash_in_onnx:0, searchable:2835, distinct_models:1}` · **`failed=[]`** · **`notMeasured=[]`** · V-6′ `passed=true` · `byteIdentity.divergent=0` | 2026-12-17T18:49:28.276Z |

**OFF chain summary (UAT `sa4e_db_uat`, fresh backup `sa4e_db_uat_2026-12-18-01-23-35.dump` · 3.331.930.865 B · 698 TOC entries, before any write):** OFF-0 pre-cleanup → corpus **2.835** · OFF-1 benchmark on **14.835** rows (`ratio_net=9,98` · `ratio_server=19,14` · `recall@10=0,988`) · OFF-2 verify window 14.835 → **V-6′ PASS**, `failed=[]`, `notMeasured=[]` · OFF-3 explain canonical (JOIN + HNSW index scan) · OFF-4 cleanup of the new seed → **2.835** (`leftoverSeed=0`, **no** `kb:vector:rollback:apply` used) · OFF-5 verify state B (2.835) · OFF-6 guard test **14/14** · suite artefact re-issued **254/254/0/0**.

---

## 4. AC sign-off — SA4E-467 (AC-A)

> Signing rule: an AC is signed only when **real** evidence exists on the **prod-parity engine** (PG 16.13 + pgvector 0.8.2, UAT `sa4e_db_uat`) or on the real SQLite parity engine, **and** the artefact is *admissible* under the TDD §9.3.4 evidence-acceptance rule (`gates.passed === true` ∧ `provisional === false` ∧ `staleRows === 0` ∧ `failed[]` empty ∧ `notMeasured[]` empty).

| AC | Requirement (short) | Evidence verified by QA | Measured value | Verdict |
|---|---|---|---|---|
| **AC-A.1** | Migrate the 2,591 legacy vectors with full provenance; report migrated / skipped / mismatched + a concrete reason | `evidence/kb-vector-migrate-apply.report.json` + QA's read-only UAT probe | `scanned=2,591` = `migrated=2,010` + `skipped=581` (reason `hash_backend_signature_not_comparable`) + `mismatch=0`; UAT: 2,835 rows with the full provenance split (2,010 / 581 / 244) | ✅ **SIGNED** |
| **AC-A.1b** | One vector space: 0 stale, all searchable, 1 model, 0 hash rows in the ONNX column | UAT probe + `kb-vector-verify.report.json` (V-1/V-1b/V-1c/V-1d/V-9) | `total_rows=2,835` = `with_embedding=2,835`, `stale=0`, `hash_in_onnx=0`, `distinct_models=1`; the 581 hash rows were re-embedded (`onnx_reembed=581`) | ✅ **SIGNED** |
| **AC-A.1c** | The text-drift rate of the migrated rows is **measured and reported** (REPORTING-ONLY, never blocks) | `evidence/kb-vector-drift.json` (re-issued 2026-12-17T18:49:28.268Z) + both verify artefacts | `population=2,010` (**NUMBER** — the C-1 / D41 contract), `populationRows=2,010`, `populationFilter` present (additive), `drifted=839`, `driftedRate=0.4174` (= the chartered **41,74 %**), `threshold=0.95`, `recipe=summary_content_4000`, `p05=0.362802`, `p50=0.994678`, `percentileMethod=PERCENTILE.INC`, `reembeddedRows=2,010`, `percentilesMeasured=true`, `nonComparable=0` — exposed at `GET /api/v1/kb/vector/stats` → `legacyTextDrift` | ✅ **SIGNED** (value = charter; never a gate) |
| **AC-A.2** | Drain the 244 `VECTOR_EMBEDDING` backlog tasks | UAT probe + the drain PLAN artefact | UAT total = **2,835 = 2,591 + 244**; `byProvenanceSource.live_onnx = 244` (244/244 rows produced, per D30 v3.2 — including the 2 stale-text ones); the PLAN artefact: `candidates=244` | ✅ **SIGNED** |
| **AC-A.3** | pgvector + HNSW index **actually read through** (the 4 charter criteria C-A.3-1…4, §15.1a) | `evidence/kb-vector-real-shape-explain.report.json` (re-issued 2026-12-17T18:47:47.775Z) + the benchmark EXPLAIN + the UAT index catalogue | **C-A.3-1** ✓ `idx_kv_embedding_hnsw … USING hnsw (embedding vector_cosine_ops) WITH (m='16', ef_construction='64')`; **C-A.3-2** ✓ the **real** query shape **with the JOIN** on the 14,835-row corpus → `Index Scan using idx_kv_embedding_hnsw`, `hasJoin=true`, `usesIndex=true`, `usesSeqScan=false`; **C-A.3-3** ✓ `/health` → `annAvailable=true`, `mode="ann"`, `degraded_total=0`, breaker `closed`; **C-A.3-4** ✓ the real-corpus plan is **observed and recorded** (benchmark exact arm = `Seq Scan`, `usesSeqScan=true`), **not judged** (planner cost at 2,591/2,835 rows is not a defect) | ✅ **SIGNED** |
| **AC-A.4** | p95 measured on a corpus ≥ 10,000 chunks | `evidence/kb-vector-benchmark-apply.report.json` (the OFFICIAL OFF-1 artefact, `measuredAt=2026-12-17T18:30:22.730Z`) | `mode=apply`, `provisional=false`, `staleRows=0`, `gates.g1…g4 = true`, `gates.passed=true`, `searchableRows=14,835`, `stale=0`, `staleInOnnxColumn=0`, `hashRowsInOnnxColumn=0`, `distinctModels=1`; `corpus.seededRows=12,000`, `corpus.corpusRows=14,835`; **verdict** `ratio_net=9,98 ≥ 5` (CI lower 8,57, `weakResult=false`), **server-side co-primary** `ratio_server=19,14` (`serverPassed=true`) | ✅ **SIGNED** |
| **AC-A.5** | Recall of the ANN close to the exact scan (recall@10 ≥ 0.95 vs the exact-scan ground truth) | same benchmark artefact (`recall.sweep`) | `ef=40 → 0,9515` · **`ef=80 → 0,988` (the selected arm, `ratio_net=9,98`)** · per-arm `recallMin` / `recallP5` / `recallP50` published; the exact arm is proven to be a `Seq Scan` over the same corpus (`explain.exact.usesSeqScan=true`) | ✅ **SIGNED** |
| **AC-A.6** | If the ANN path is unavailable → degrade gracefully **and warn**, never fail silently | G-1 (`sa4e-467-kb-vector.it.test.ts` → *"degrades the health endpoint on SQLite (the exact-scan fallback)"* ✓ — now green) + `backend/tests/e2e/kb-vector-store.e2e.test.ts` + `kb-vector-stats.ts` | the health payload carries `mode="exact_scan_fallback"` on SQLite, `degraded_total`, `skipped.{undecodable,dimension_mismatch,model_mismatch}` and the breaker state; on UAT `mode="ann"` with `degraded_total=0` and `notes=[]` | ✅ **SIGNED** |
| **AC-A.7** | A dimension / model mismatch is **skipped and logged**, never breaking the query | G-1 suites `kb-vector-model-space-paths.it.test.ts` (5) · `kb-vector-write-guards.it.test.ts` (6) · `model-space-guard.test.ts` (6) — all PASS + the verify checks V-1d / V-2 / V-9 | the 581 hash rows are quarantined (`needs_reindex=true`, `backend_kind=hash`, **0** in the ONNX column); the write path quarantines on a model mismatch with **zero write**; the read path re-validates each row and counts the skips (`skipped.model_mismatch=0`, `skipped.dimension_mismatch=0` today) | ✅ **SIGNED** |
| **AC-A.8** | The migration is **idempotent** — running it twice changes nothing | `evidence/kb-vector-migrate-apply.report.json` + `evidence/kb-vector-migrate-reapply-after-rollback.log` + `evidence/kb-vector-rollback-drill-d2a.json` | the re-apply after the rollback reports the **same** `scanned=2,591 / migrated=2,010 / skipped=581 / mismatch=0` and the **same** checksum pair ⇒ no new row, no new error; the scoped rollback drill (D-2a) **preserved** the fake `live_onnx` row and the UAT was back to 2,591 rows | ✅ **SIGNED** |
| **AC-A.9** | SQLite keeps the same logical behaviour (no pgvector dependency) | G-1 suite `sa4e-467-kb-vector.it.test.ts` (real SQLite + **real Hono** `app.request()`, real schema DDL) + `backend/tests/e2e/kb-vector-store.e2e.test.ts` | the SQLite branch answers 200 with the `{data,error}` envelope, the provenance counters, `mode="exact_scan_fallback"` and both endpoints mounted; the parity is **logical** (same columns / semantics) + the same-top-k rule with the `1e-6` tie tolerance | ✅ **SIGNED** — the drift-payload assertion of that file is **green again** (C-1) |
| **AC-A.10** | Unit + integration tests executed against a **real engine** (no mocked DB) | G-1 (28 suites · 254/254) + G-2 (36 files · 314 tests) + `sa4e-467-kb-vector-uat.it.test.ts` (real UAT PG, real route stack, real signed JWT, read-only) + the SQLite integration suite | the integration layer uses the **real** adapter (pg / SQLite), the **real** Hono route factory and the **real** schema DDL — the DB is **not** mocked; the UAT suite refuses to run against any DB other than `sa4e_db_uat` | ✅ **SIGNED** — **0 failed / 0 skipped** in the ticket's own gate (the 2026-12-17 red assertion is closed) |

### 4.1 The C-1 / D41 repair — QA's independent code verification (read-only)

QA read the shipped code of commit `159a1f66` at HEAD (7 files, **all ≤ 200 lines**: 87 / 164 / 52 / 81 / 131 / 154 / 83) and confirmed the **root-cause** repair — *not* a test-side workaround:

| # | Element of the C-1 decision | Shipped code at HEAD (verified by QA) | Verdict |
|---|---|---|---|
| **C-1-a** | `population` is a **NUMBER** (the row count) on the producer side | `backend/scripts/kb-vector-store/lib/verify/verify-drift-measure.mjs` → the published descriptor carries `population: rowCount`, `populationRows: rowCount`, `populationFilter: DRIFT_POPULATION_FILTER`, `populationSource: DRIFT_POPULATION_SOURCE` (the additive filter literal, not a shape change) | ✅ |
| **C-1-b** | the API **normalises both shapes** (the old D33 object shape and the new number shape) | `backend/src/server/routes/kb-vector-drift-artefact.ts` → `populationCountOf()` accepts a finite number **or** `population.count`; `populationFilterOf()` accepts `populationFilter` **or** `population.filter` ⇒ the public contract `legacyTextDrift.population: number | null` holds for **every** artefact vintage | ✅ |
| **C-1-c** | `driftOption()` reads robust ⇒ the V-6′ block is unchanged | `verify-v6prime-run.mjs` + `verify-embedding.mjs` (both touched by the fix) carry the population percentiles / filter into the V-6′ evaluation; the canonical artefact still shows `p05_pop=0.362802`, `p50_pop=0.994678`, `absoluteFloor=0.30`, `relativeFloor=0.30`, `partA/partB` PASS ⇒ **the drift still never blocks** | ✅ |
| **C-1-d** | the **QA integration test is NOT modified** (the defect was in the producer) | `git show --stat 159a1f66` touches **7 files** and **does not touch** `backend/tests/integration/sa4e-467-kb-vector.it.test.ts`; that file still asserts `expect(drift.population).toBeGreaterThan(0)` (line 90) — a **number** — and it is now **green** in G-1 | ✅ |
| **C-1-e** | a regression guard exists | `backend/src/modules/memory/vector/__tests__/verify-drift-population-contract.test.ts` (131 lines, new) + `verify-drift-fail-closed.test.ts` (81 lines) + `backend/src/server/routes/__tests__/kb-vector-stats.test.ts` (154 lines) — all executed in G-2 (314/314) | ✅ |

### 4.2 AC status table — SA4E-467

| AC | Signed? | Level | Evidence | Note |
|---|---|---|---|---|
| AC-A.1 | ✅ | full | migrate-apply report + UAT probe | — |
| AC-A.1b | ✅ | full | verify report + UAT probe | — |
| AC-A.1c | ✅ | full | drift artefact (NUMBER contract, C-1) | reporting-only by charter |
| AC-A.2 | ✅ | full | UAT provenance split + drain PLAN | — |
| AC-A.3 | ✅ | full | explain artefact + benchmark EXPLAIN + `/health` | C-A.3-1…4 all recorded |
| AC-A.4 | ✅ | full | OFF-1 benchmark artefact (`ratio_net=9,98`) | admissible (`provisional=false`, `staleRows=0`) |
| AC-A.5 | ✅ | full | OFF-1 benchmark artefact (`recall@10=0,988`) | — |
| AC-A.6 | ✅ | full | G-1 fallback suite + health payload | — |
| AC-A.7 | ✅ | full | model-space / write-guard suites + V-1d/V-2/V-9 | — |
| AC-A.8 | ✅ | full | re-apply log + rollback drill | — |
| AC-A.9 | ✅ | full | real-SQLite integration suite | green again after C-1 |
| AC-A.10 | ✅ | full | G-1 (254/254) + G-2 (314/314) + real-UAT API suite | 0 failed / 0 skipped |
| **AC-A.1.8 / AC1.8 (web ingest)** | ❌ **NOT SIGNED** | — | — | **not an AC of TDD 467 §15**; it is a **conditional** AC of **SA4E-460** (`IMPLEMENTATION_PLAN.md:197`) and web ingest is **not done in Wave 1** ⇒ **backlog**, no evidence expected in this wave |

---

## 5. AC sign-off — SA4E-468 (AC-B)

> **Naming note.** The identifiers `D-1 … D-9` in TDD 467 are the TDD's own **delta findings** (§0), and the same labels are re-used inside TDD 467 for the rollback-drill steps (§4.8.4) and the drain steps (§11.2) — the TDD itself warns about this collision. QA therefore uses the prefix **Q-D-x** for its own deviations (§7) and **F-x** for its own findings (§8), so no QA identifier can be confused with a TDD one.

> **Signing rule (468).** An AC is signed when the mechanism is shipped **and** verifiable on the real UAT engine (`sa4e_db_uat`, PG 16.13 + pgvector 0.8.2) or by a real-engine automated test. **AC-B.2 is signed at the MECHANISM level only** — no worker UAT was executed, so QA never claims that the 14.886 `context_overflow` entries were re-enriched. Where the TDD itself marks an AC as `Designed` / `NOT IMPLEMENTED` / `DEFERRED`, QA does **not** sign it.

| AC | Requirement (short) | Evidence verified by QA | Measured value | Verdict |
|---|---|---|---|---|
| **AC-B.1** | Classify every failed task by its error, with an actionable verdict | code: `task-queue/dead-letter.ts` (`decideDeadLetter`) + migration 009 (`error_class`) + the **on-read** classification `backlog-metrics.ts`; QA's read-only UAT probe | UAT FAILED = **15.372** rows; the persisted `error_class` covers **70** rows (`duplicate_live` 49 · `symbol_not_found` 20 · `invalid_utf8` 1) and **15.302** rows still have `error_class IS NULL` ⇒ they are classified **on read** by the metrics CLI (code-verified), not persisted | ✅ **SIGNED (mechanism)** — the `GET /api/v1/enrichment/failures` payload extension (`errorClass` / `deadLettered`) is **NOT shipped** ⇒ explicitly out of the signed scope (TDD §19) |
| **AC-B.2** | Fix the **root cause** of the context overflow (the estimator + the routing), not the symptom | the knob proof on real data — `documents/KB-RAG-PIPELINE/RUN-LOG.md:2863` (PLAN, **read-only**) | project `3e268111b055`: `scanned=15.040` ⇒ `skippedContextOverflow=14.886` ⇒ `actionable=154` (91 `network` + 53 `provider_5xx` transient + 10 `symbol_not_found` terminal) ⇒ **0 LLM call** ⇒ the 14.886 rows are **not** re-queued | ✅ **SIGNED (MECHANISM ONLY)** — ⛔ QA explicitly does **not** claim that the 14.886 entries were re-queued/enriched (no worker UAT was run; the user has closed that at "chưa chạy worker UAT") |
| **AC-B.3** | Do **not** delete the failure rows | QA code scan of every `backend/scripts/kb-backlog/**/*.mjs` + the live UAT rows | **zero** `DELETE FROM` statements in the 468 scripts (the re-queue path only re-queues / dead-letters); the 70 dead-lettered rows are **still present** in the table (status `FAILED`, `dead_lettered_at` set) | ✅ **SIGNED** |
| **AC-B.4** | Dedupe on `(entry_id, task_type, content_hash)` enforced by the schema | UAT probe (`information_schema`, `pg_indexes`, `COUNT(*)`) + the R7 hash apply (RUN-LOG) | the `content_hash` column exists on UAT (**20** columns); **8.666** live rows carry a hash; the partial unique index is exactly `UNIQUE (entry_id, task_type, content_hash) WHERE content_hash <> '' AND status IN ('PENDING','PROCESSING')`; **0 duplicate live groups** on the hashed live population | ✅ **SIGNED (scope)** — the **global** residual **712** is a documented, explained number (D28) and was **not** re-derived by QA (that would require re-running the R7 batch = a write) |
| **AC-B.5** | A real backoff (delay + jitter) + a backoff metric | code (`backoff.ts`, the claim gate) + migration 009 + the UAT index | `next_attempt_at` column present; `idx_pending_tasks_next_attempt ON pending_tasks(next_attempt_at) WHERE status='PENDING'` exists; **49** live rows currently sit in a backoff window | ✅ **SIGNED (the curve + the claim gate)** — the **metric names** of TDD §15.2 are `Designed` ⇒ not signed separately |
| **AC-B.6** | A dead-letter mechanism that **keeps** the row | code (`markDeadLettered`) + QA's UAT probe | status stays `FAILED`, `dead_lettered_at` is set, `error_class` is stored, `completed_at` is not used as the terminal marker; QA's probe: **70** dead-lettered rows, **all retained** (`duplicate_live` 49 · `symbol_not_found` 20 · `invalid_utf8` 1) | ✅ **SIGNED** |
| **AC-B.7** | Drain the backlog (the runner manages the **queue**) | the UAT drain run (RUN-LOG) + code (`backlog-drain.ts`) | PLAN (read-only): `scanned=0 actionable=0`, `liveRowsWithoutHash=0`, `pendingByType={CODE:3.538, TAG:5.128}`; APPLY: `requeued=0 deadLettered=0` ⇒ **0 mutation**, **0 LLM call**, idempotent | ✅ **SIGNED (the runner + the report shape)** — the backlog itself is **NOT** drained (the UAT run is gated by TDD §16.5); TDD 468 v1.4 explicitly closes the backlog item **F-M2** (the shipped runner re-queues + dead-letters only, it never claims or dispatches) |
| **AC-B.8** | Do **not** drain the tasks owned by SA4E-467 | code (`BACKLOG_TASK_TYPES`, `backlog-drain.ts`) + QA's UAT probe + RUN-LOG | the runner is restricted to `['TAG_ENRICHMENT','CODE_ENRICHMENT']`; the live rows without a hash are **exactly** those 2 types (CODE 373 + TAG 95); the 467-owned `VECTOR_EMBEDDING` queue is **3.416 COMPLETED / 0 PENDING** (drained by 467, not by 468) | ✅ **SIGNED** |
| **AC-B.9** | A target threshold for the backlog | TDD §8.5 / §8.6 (Q-1) | the threshold `PENDING <= 100 AND 0 non-terminal FAILED AND 0 context_overflow AND 0 duplicates` is a **proposal** for the SM; the current UAT snapshot is far above it (PENDING 9.134) | ⛔ **NOT SIGNED** — `Designed` (a proposal, out of the wave's acceptance scope) |
| **AC-B.10** | An explicit `include_worker_findings` flag, default = the old behaviour | **shipped at HEAD** (commit `09b1c7a7`) + the real-engine tests re-run by QA + **TDD 468 v1.4 §19** (commit `5e5024a4`) now marks the row **Shipped (amended v1.4)** | the fail-closed gate sits in the dispatcher **before any query**; the MCP tool schema at HEAD advertises the flag; the MCP server forwards the raw arguments verbatim ⇒ the gate applies at the exposed boundary; the protecting tests = `IncludeWorkerFindings.unit.test.ts` (12) + `IncludeWorkerFindings.it.test.ts` (5) ⇒ **17/17 PASS** | ✅ **SIGNED (mechanism)** — ⛔ the **live MCP transcript** (E-6…E-9 via `tools/call`) could **not** be captured ⇒ see **Q-D-7** (the MCP instances on this machine are stale builds) |
| **AC-B.11** | Session isolation is **not** relaxed | the same commit + the same 17 tests + **TDD 468 v1.4 §19** (now **Shipped (amended v1.4)** ⇒ **F-3 closed**) | the mandatory session-shaped prefix `(worker-findings|worker-verdicts|temp-kb)/<uuid>/`; the `source LIKE` clause is **ANDed** and **escaped**; `WORKER_TASK` stays excluded in every branch; the IM-3 leak test proves that session A never returns session B's rows and that a prefix-less request is rejected | ✅ **SIGNED (mechanism)** — same evidence gap as AC-B.10 (Q-D-7) |
| **AC-B.12** | A metric CLI + an admin-gated metric endpoint | `backend/package.json` (the shipped aliases) + QA's grep for a route caller | the CLI half is shipped: `npm run kb:backlog:metrics` (+ `drain:plan|apply`, `requeue:plan|apply`, `hash:plan|apply`); the HTTP half `GET /api/v1/enrichment/backlog-metrics` has **no route caller** | ✅ **SIGNED (CLI only)** — the HTTP endpoint is **DEFERRED** and is **not** a wave-0' deliverable |
| **AC-B.13** | The R7 dedupe batch (AC-B.13.1 … AC-B.13.5) | QA's read-only UAT probe + the TDD §7.4.5 transcript | **.1** the canonical live duplicate count = **0** (QA probe: 0 duplicate groups over the 8.666 hashed live rows) ✔ · **.2** the scope residual = 0 and the global residual = 712 is **explained** (D28) ✔ (not re-derived by QA — a re-run is a write) · **.3** the blocking index re-verified by QA with the exact partial-unique definition; the `23505` behaviour proof is the TDD-quoted transcript (a real failing INSERT inside a rolled-back transaction) — QA did **not** re-run the failing INSERT (a write, forbidden this round) ⇒ signed from the transcript + the re-verified index · **.4** the data is **real UAT** (`sa4e_db_uat`) ✔ · **.5** the row-count invariant `110.590 → 110.590` is quoted from the transcript; QA's live counter is now **111.171** (other work moved it afterwards) and no deletion is attributable to 468 | ✅ **SIGNED (with the two noted residuals: .2 and .3 not re-executed)** |

### 5.1 The 468 numbers QA re-measured on the live UAT (read-only, 2026-12-17 — carried into this round)

| Metric | Value |
|---|---|
| `pending_tasks` rows | **111.171** (PENDING **9.134** · COMPLETED **86.665** · FAILED **15.372**) |
| `pending_tasks` columns | **20** (prod: **20** — see **O-1**; UAT carried the same migration 009) |
| live rows with `content_hash <> ''` | **8.666** |
| live rows with an **empty** `content_hash` | **468** (CODE_ENRICHMENT 373 · TAG_ENRICHMENT 95) — all older than 24 h (0 created in the last 24 h) |
| duplicate live groups on the hashed population | **0** |
| rows with `next_attempt_at` in the future | **49** |
| dead-lettered rows | **70** (`duplicate_live` 49 · `symbol_not_found` 20 · `invalid_utf8` 1) — all retained |

### 5.2 AC status table — SA4E-468 (all at the **mechanism** level)

| AC | Signed? | Level | Evidence | Note |
|---|---|---|---|---|
| AC-B.1 | ✅ | mechanism | `decideDeadLetter` + migration 009 + on-read histogram + UAT class counts | the `/enrichment/failures` payload fields are not shipped (out of scope) |
| AC-B.2 | ✅ | **mechanism only** | the knob proof (15.040 / 14.886 / 154 / 0 LLM) | ⛔ the 14.886 rows are **not** re-queued (worker UAT not run) |
| AC-B.3 | ✅ | mechanism | 0 `DELETE` in the 468 scripts + the retained dead-lettered rows | — |
| AC-B.4 | ✅ | mechanism (scope) | the index definition + 8.666 hashed rows + 0 duplicate groups | global residual 712 explained (D28) |
| AC-B.5 | ✅ | mechanism | `next_attempt_at` + the claim gate + the index | the §15.2 metric names stay `Designed` |
| AC-B.6 | ✅ | mechanism | `markDeadLettered` + the 70 retained rows | — |
| AC-B.7 | ✅ | mechanism (runner) | the UAT drain (0 mutation, 0 LLM) | the backlog itself is not drained; F-M2 closed in TDD v1.4 |
| AC-B.8 | ✅ | mechanism | `BACKLOG_TASK_TYPES` + the VECTOR_EMBEDDING queue (3.416/0) | — |
| AC-B.9 | ❌ | — | TDD §8.5 (a proposal) | **by design** (out of the wave's acceptance scope) |
| AC-B.10 | ✅ | mechanism | commit `09b1c7a7` + 17/17 tests (E-6…E-9, IM-3) + TDD 468 v1.4 §19 | the live MCP transcript is still not capturable (Q-D-7) |
| AC-B.11 | ✅ | mechanism | the same tests + the escaped ANDed `LIKE` + TDD 468 v1.4 §19 | same evidence gap as AC-B.10 |
| AC-B.12 | ✅ | **CLI half only** | the npm aliases + the absent route caller | the HTTP endpoint is DEFERRED |
| AC-B.13 | ✅ | mechanism | the index + 0 duplicates + the TDD transcript | 2 residuals noted (.2 / .3 not re-executed) |

---

## 6. D33 conformance — the normative DEV change list (TDD 467 §4.8.3.2, D33-1 … D33-11)

QA checked every item line-by-line against the **shipped code at HEAD** (not against the D33 commit messages). The D33 work in the tree is the 12-file set (10 `.mjs` under `backend/scripts/kb-vector-store/**` + `verify-v6prime.test.ts` + `verify-v6prime-checklist-tristate.test.ts`).

| # | D33 requirement (short) | Shipped code at HEAD (verified by QA) | Verdict |
|---|---|---|---|
| **D33-1** | `V6P_MISMATCH_FLOOR` 0.60 ⇒ **0.30** | `lib/verify/verify-v6prime-floor.mjs` → `export const V6P_MISMATCH_FLOOR = 0.30;` — the withdrawn `0.60`/`**`0,60`** no longer appears in the shipped code (the only remaining occurrence is a **negative** assertion in the test) | ✅ |
| **D33-2** | `V6P_RELATIVE_FLOOR_MARGIN` = **0.1** (a new export) | `verify-v6prime-floor.mjs` → `= 0.1;` (exported from `verify-v6prime.mjs`) | ✅ |
| **D33-3** | the new `V6P_CRITERION` text, **verbatim** | `lib/verify/verify-v6prime-criterion.mjs` → the criterion string contains **0,30 / 0,10 / 0,90 / 0,95 / 1,96** and is re-exported + published in the artefact (`criterion: V6P_CRITERION`) | ✅ |
| **D33-4** | `evaluateV6Prime(sample, options)`: read `options.drift.p05/p50`; `relativeFloor = Math.max(V6P_MISMATCH_FLOOR, p05_pop − V6P_RELATIVE_FLOOR_MARGIN)`; `partA` / `partB`; publish the new fields | `verify-v6prime.mjs` (`relativeFloorOf(p05Population, …)`, `absolutePassed` + `relativePassed` + `medianPassed` ⇒ part A, `p50Population >= V6P_MEDIAN_FLOOR` ⇒ part B's anti-collapse guard); the published fields are assembled in `verify-v6prime-artefact.mjs` ⇒ **present in the re-issued canonical artefact** (`absoluteFloor=0.3`, `floorMargin=0.1`, `relativeFloor=0.3`, `p05_pop`, `p50_pop`, `populationPercentiles`) | ✅ |
| **D33-5** | the populations differ **or** the percentiles are missing ⇒ `passed: null` + the label **"not measured"**, evaluated **before** the part (a) verdict | `verify-v6prime.mjs` (`POPULATION_NOT_EVALUABLE`, `{ passed: null, label: 'not measured' }`); the checklist maps `null` to **"not measured"** and never to a failure | ✅ |
| **D33-6** | `measureDrift` publishes `p05/p50/min/max/mean` + `percentileMethod: 'PERCENTILE.INC'` + `reembeddedRows` + `percentilesMeasured: true` | `lib/verify/verify-drift-measure.mjs` → the canonical artefact confirms `percentileMethod=PERCENTILE.INC`, `reembeddedRows=2010`, `percentilesMeasured=true`, `p05=0.362802`, `p50=0.994678` — **and, after C-1, `population=2010` (NUMBER) + `populationFilter`** | ✅ |
| **D33-7** | `verify-vectors.mjs` passes the population percentiles in the `drift` option | `verify-vectors.mjs` → `evaluateV6PrimeInRun(reembed, drift)`; the option carries `filter`, `count`, `driftedRate`, `p05`, `p50` (+ `min/max/mean/percentileMethod`) ⇒ the C-1 fix keeps this path **robust to both artefact shapes** | ✅ |
| **D33-8** | the `V-6-prime` **checklist row** must use the new criterion text — a reader of `checks[]` must never see the withdrawn `0,60` | the checklist row is built from `V6P_CRITERION`; QA's grep confirms **no** `0.60`/`0,60` literal remains in the shipped verify code | ✅ |
| **D33-9** | the tests: the **measured** fixture ⇒ PASS; the **wrong-space** fixture ⇒ FAIL on **both** parts; the criterion assertion ⇒ `'0,30'` (+ `'0,10'`); assert the new fields | `src/modules/memory/vector/__tests__/verify-v6prime.test.ts` — the measured fixture (`p05_sample=0.543728`, `p50_sample=0.994488`, `r_s=0.34`, `r_pop=0.4174`, `p05_pop=0.362802`, `p50_pop=0.994678`) and the wrong-space fixture (every cosine ≈ 0.20, `r_pop=1.0`) | ✅ (executed by QA in G-2: 36 files / 314 tests pass) |
| **D33-10** | the tri-state test: the new branch ⇒ `passed: null` ⇒ the row lands in `notMeasured[]` and **never** in `failed[]` | `src/modules/memory/vector/__tests__/verify-v6prime-checklist-tristate.test.ts` | ✅ (executed by QA in G-2/G-3) |
| **D33-11** | **NO CHANGE** to `percentile` / `toleranceBand` and to the suite list — both helpers are reused as they are | `lib/verify/verify-sampling.mjs` untouched by the D33 commits; `check-suite-467.mjs` still lists `verify-v6prime.test.ts` | ✅ |

### 6.1 The V-6′ verdict on the real corpus (as published, as re-read by QA from the re-issued canonical artefact)

| Quantity | Value | Source |
|---|---|---|
| `p05_sample` | **0.543728** | `kb-vector-verify-window-14835.report.json` → `v6prime` |
| `p50_sample` | **0.994488** | same |
| `p05_population` | **0.362802** | same (`kb-vector-drift.json`) |
| `p50_population` | **0.994678** | same |
| the absolute floor | **0.30** (`absoluteFloor=0.3`) | D33-1 |
| the relative floor | `max(0.30 ; 0.362802 − 0.10)` = **0.30** (`relativeFloor=0.3`) | D33-4 |
| `r_s` / `r_pop` | **0.34** / **0.4174** ⇒ \|Δ\| = **0.0774** ≤ the band half-width **0.336689** | TDD §4.8.3.1 (b) |
| the anti-collapse guard | `p50_population = 0.994678 ≥ 0.90` ✔ | D33-4 (part B) |
| **verdict** | **PASS** (`label: "pass"`, `passed: true`) — part A ✔, part B ✔ ⇒ the **drift never blocks** | artefact (identical in the OFF-2 window artefact and in the OFF-5 state-B artefact) |

### 6.2 The wrong-space case is really detected (the reason D33 existed)

The wrong-space fixture (every cosine ≈ **0.20**, `r_pop = 1.0`) fails **both** parts ⇒ the artefact is **not admissible** ⇒ AC-A.1 / AC-A.4 / AC-A.5 stay unsigned. QA re-ran this through the shipped code in G-2 (**314 tests pass**, including the wrong-space case) — the withdrawn `p05 ≥ 0,60` floor (which sat **above** the measured `p05_pop = 0.362802` and made V-6′ unachievable on its own corpus) is gone, and the C-1 fix **did not** touch the V-6′ criterion (the canonical artefact still carries `absoluteFloor=0.3` / `relativeFloor=0.3`).

---

## 7. QA deviations (Q-D-1 … Q-D-8) — reported, **not** repaired by QA

> QA does **not** modify test code, production code or any TDD. Every item below is handed back to its owner (DEV / SA / SM) with the exact, reproducible evidence. **The first three are now CLOSED** (the closing commits are verified by QA on 2026-12-18).

| # | Deviation | Severity | Status (2026-12-18) | Evidence (reproducible) | Owner / requested action |
|---|---|---|---|---|---|
| **Q-D-1** | The 467 integration test asserted the **pre-v3.3 drift shape** (`drift.population` as a number) while the D33 artefact published `population = { filter, count }` ⇒ the ticket's own no-silent-skip suite was **RED** (254 executed / 253 passed / **1 failed**). | **MAJOR** (F-1) | ✅ **CLOSED by C-1** — the **producer** was repaired (root cause): `population` is a **NUMBER** again + the additive `populationFilter`, and the API reader normalises both shapes. The **QA integration test was NOT modified** (the SM's decision: the defect was in the producer). | QA's G-1 on 2026-12-18: **254 executed / 254 passed / 0 failed / 0 skipped**; `git show --stat 159a1f66` does not touch the integration test | closed — no further action |
| **Q-D-2** | The **committed canonical suite evidence was stale** (measured 2026-12-17T07:22:45Z, 28/256/0 — before D33 and before C-1) ⇒ it no longer described HEAD. | **MAJOR** (F-2, evidence) | ✅ **CLOSED by C-2** — the whole OFFICIAL chain OFF-0…OFF-6 was re-run on UAT after a fresh validated backup and the **7 canonical artefacts were re-issued** (commit `ac3b0db8`); the suite artefact now reads `measuredAt = 2026-12-17T18:52:09.008Z`, **254/254/0/0**, `passed=true`. | `sm-verify-c2.cjs` re-run by QA on 2026-12-18 → **ALL CHECKS PASSED** (exit 0); `git show --stat ac3b0db8` → exactly the 7 canonical files | closed — no further action |
| **Q-D-3** | The TDD names a **non-existent npm alias**: TDD 467 states the suite command is `npm run kb:vector:check-suite`, but `backend/package.json` defines no such script ⇒ the real entry point is `node scripts/kb-vector-store/check-suite-467.mjs` (the evidence folder is redirected with `KB_VECTOR_EVIDENCE_DIR`). | MINOR (documentation) | ⏳ **OPEN** (non-blocking) | `backend/package.json` (the `kb:vector:*` aliases stop at `kb:vector:benchmark:explain`) vs TDD 467 line 1374 | **SA**: correct the command in the TDD/runbook |
| **Q-D-4** | The **prod deploy of 467/468 is not a zero-write deploy** (TDD §12.5 says so explicitly): the prod columns/indices are added by the migration. | scope note (no defect) | ⏳ **OPEN as a scope note** — and now **partly realised on prod** (see **O-1**): prod `pending_tasks` already carries migration 009's 20 columns, while prod `knowledge_vectors` is still **pre-467** (6 columns, 0 rows, 0 HNSW). | the prod probe (G-0, 2026-12-18) vs TDD §12.5 | **SM/DevOps**: the prod rollout of 467 (DDL → backfill → REINDEX HNSW → ANALYZE) still needs the chartered backup + maintenance window + operational notice |
| **Q-D-5** | The official benchmark artefact is a **write artefact** (`mode=apply`, 12.000 seeded rows, `corpus.cleanedUp=false`) ⇒ it is **not reproducible by a read-only QA re-run**; the seed removal happened in the separate OFF-4 cleanup step, which the artefact itself does not record. | traceable (no defect) | ✅ **TRACEABLE** — the OFF-0…OFF-6 chain (commit `ac3b0db8` message) records the cleanup explicitly: OFF-4 → corpus **14.835 → 2.835**, `leftoverSeed=0`, **no** `kb:vector:rollback:apply` used | `kb-vector-benchmark-apply.report.json` + the C-2 commit message | closed as a traceability item |
| **Q-D-6** | **Two different benchmark numbers exist in the pipeline**: the RUN-LOG's first T+3-5 run reports `ratio_net=8,62` / `ratioServer=14,22` / `recall@10=0,9885`, while the **first** canonical artefact reported `ratio_net=9,09` / `ratioServer=13,72` / `recall@10=0,9905`. | MINOR (traceability) | ✅ **CLOSED by C-2** — the re-issued canonical artefact is the single admissible source: **`ratio_net=9,98` · `ratio_server=19,14` · `recall@10=0,988`** (`measuredAt=2026-12-17T18:30:22.730Z`). This report uses the canonical artefact everywhere. | `kb-vector-benchmark-apply.report.json` (re-issued) | closed |
| **Q-D-7** | The **MCP instances running on this machine are stale builds.** The `mem_search` schema advertised by the live server (verified by QA on 2026-12-18) has the properties `query, limit, tier, type, source_prefix, tags, scope, detail` — **no** `include_worker_findings`, **no** `module`, **no** `include_pending` ⇒ the live MCP-level transcript for E-6…E-9 cannot be captured. | MINOR (evidence gap) + **ENV note** | ⏳ **OPEN** (non-blocking — the mechanism is code-verified + covered by 17/17 tests) | the live `mem_search` input schema read by QA in this round; the source of truth (`definitions/search.ts`, `dispatchers/search.ts`, `server/mcpServer.ts`) proves the gate applies on the current build | **SM/DEV**: restart the IDE-hosted MCP server so the shipped flag is visible to the agents |
| **Q-D-8** | **TDD 468 §19 was stale vs HEAD**: the status table said AC-B.10/B.11 = *"Designed — NOT IMPLEMENTED"* although the feature shipped (`09b1c7a7`) and is covered by 17 green tests. | **MAJOR** (F-3, documentation/traceability) | ✅ **CLOSED by C-3** — TDD 468 **v1.4** (commit `5e5024a4`) marks both rows **Shipped (amended v1.4)** with the DEV commit + the test references, and records the F-M2 backlog item as closed | `documents/SA4E-468/TDD.md` §19 (rows AC-B.10 / AC-B.11) | closed — no further action |

---


## 8. Defects and findings raised by QA (F-1 … F-7)

| ID | Severity | Priority | Finding | Where | Owner | Action | Status (2026-12-18) |
|---|---|---|---|---|---|---|---|
| **F-1** | **MAJOR** | P1 | The 467 integration test asserted the **pre-v3.3 drift shape** ⇒ the ticket's own no-silent-skip suite was **RED** (254 executed / 253 passed / **1 failed**). The production behaviour was the defective side. | `backend/tests/integration/sa4e-467-kb-vector.it.test.ts:90` + the producer | **DEV** | repair the **producer** (keep the public contract `population: number`), **do not** edit the QA test | ✅ **CLOSED** — `159a1f66`; G-1 = 254/254/0/0 with the test **unmodified** |
| **F-2** | **MAJOR** | P1 | The **canonical suite evidence was stale** (measured 2026-12-17T07:22:45Z, 28/256/0) ⇒ it no longer described HEAD and could not be cited as the green proof. | `documents/SA4E-467/evidence/kb-vector-suite-467.report.json` | **SM/DEV** | re-issue it **after** F-1 is fixed | ✅ **CLOSED** — `ac3b0db8`; `measuredAt=2026-12-17T18:52:09.008Z`, 254/254/0/0; re-verified by QA with `sm-verify-c2.cjs` |
| **F-3** | **MAJOR** | P1 | **TDD 468 §19 was stale vs HEAD**: AC-B.10/B.11 were still marked *"Designed — NOT IMPLEMENTED"* although the feature shipped (`09b1c7a7`) and is covered by 17 green tests ⇒ the wave's "what is shipped" table was wrong for 2 ACs. | `documents/SA4E-468/TDD.md` §19 | **SA** | amend §19 → mark AC-B.10/B.11 **Shipped** with the test references | ✅ **CLOSED** — `5e5024a4` (TDD 468 v1.4) |
| **F-4** | MINOR | P3 | The two live MCP instances on this machine are **stale builds** (a pre-468 `mem_search` schema; the fail-closed rejection does not trigger) ⇒ the MCP-level transcript for E-6…E-9 cannot be captured, and the shipped flag is invisible to the agents until the server is restarted. | the live MCP server (schema re-read by QA on 2026-12-18) | **SM/DEV** | restart the IDE-hosted MCP server; the gate itself is already code-verified + covered by the 17 tests (Q-D-7) | ⏳ **OPEN** — non-blocking (environment) |
| **F-5** | MINOR | P3 | `src/engine/map/__tests__/repo-map-service.test.ts` — the perf budget "< 500 ms for 10k files" fails on this machine (**1.239 s** measured in the full run, **510 ms** isolated). The file is **not** in the 467/468 diff ⇒ environment-sensitive, pre-existing. | — | (owning ticket) | fix in its own ticket — **out of the wave's scope** | ⏳ **OPEN** — backlog (B-11) |
| **F-6** | MINOR | P3 | `src/shared/__tests__/per-tool-base-dir.file-tools.test.ts` — TC-310 `drawio_export_png` times out under the parallel full-suite load (a 2.2 s draw.io export) but **passes in isolation** (2,246 ms). Also **not** in the 467/468 diff. | — | (owning ticket) | fix in its own ticket — **out of the wave's scope** | ⏳ **OPEN** — backlog (B-11) |
| **F-7** | MINOR | P3 | The **repo-wide unit suite** is not green at HEAD because of **3 failures outside the 467/468 diff**: `repo-map-service.test.ts` (wall-clock), `per-tool-base-dir.file-tools.test.ts` (flake) and `backend/tests/integration/sa4e-449-sync-code.it.test.ts` (timeout). | the repo-wide suite | (owning tickets) | tracked in the **B-11 backlog** item — **must not** be attributed to SA4E-467 (the wave's own gate is 254/254 + 314/314, 0 failed / 0 skipped) | ⏳ **OPEN** — backlog (B-11), non-blocking |

### 8.1 Severity / priority scale used by this round

| Severity | Definition | SLA to fix (business days) |
|---|---|---|
| **Critical** | prod data loss / prod write / the wave cannot be deployed | 1 |
| **Major** | a gate is red, or the shipped-vs-specified traceability is broken | 2 |
| **Minor** | documentation, environment or out-of-scope noise | 5 |
| **Trivial** | cosmetic | 10 |

| Priority | Meaning |
|---|---|
| **P1** | blocks the wave sign-off / the release |
| **P2** | blocks a downstream wave |
| **P3** | scheduled (post-release) |
| **P4** | backlog |

**Defect lifecycle:** New → Open → In Progress → Fixed → Verified → Closed. **QA opened F-1 … F-7 across the two rounds and fixed none of them** (fixing production code / test code / TDDs is outside the QA role). **F-1, F-2 and F-3 are VERIFIED-CLOSED in this round** (they were the blocking conditions of §10); F-4 … F-7 are non-blocking and remain in their owners' backlog.

---

## 9. Residual risks

| # | Risk | Impact | Likelihood | Mitigation / owner |
|---|---|---|---|---|
| **R-1** | ~~The canonical suite artefact says "256 executed / 0 failed" for a HEAD that was actually 253/254 ⇒ a downstream agent may cite a false-green sign-off.~~ | — | — | ✅ **CLOSED** by C-2 (`ac3b0db8`) — the canonical artefact now describes HEAD: **254/254/0/0**, `measuredAt=2026-12-17T18:52:09.008Z` |
| **R-2** | The IDE-hosted MCP server runs a pre-468 build ⇒ the `include_worker_findings` flag is invisible to the agents and the fail-closed rejection does not trigger on that instance | the feature cannot be used until the server is restarted | High (still true on 2026-12-18) | **SM/DEV**: restart the server (F-4 / Q-D-7); the gate is code-verified + covered by the 17 tests meanwhile |
| **R-3** | The **drift of 41.74 % (839/2.010)** is **REPORTING-ONLY** ⇒ those 2.010 entries keep a drifted vector for the semantic path | the retrieval quality of the drifted entries is not guaranteed | Medium (by charter) | out of 467 by design (U-18); needs a dedicated re-embed ticket in a later wave |
| **R-4** | The **prod deploy is not a zero-write deploy** (the migration adds the columns + the indices) | a prod write | Certain if deployed | the DPG runbook: validated backup → maintenance window → operational notice → DDL → backfill → **REINDEX HNSW** → ANALYZE (TDD §12.5). **Note:** the 468 part of this DDL has already landed on prod (**O-1**) |
| **R-5** | The **14.886 `context_overflow` rows** (project `3e268111b055`) remain queued; the knob keeps them OFF by default (the safe default) | the backlog stays large; the enrichment of those entries does not progress | High | the Q-1 threshold decision + a **worker UAT** in a later wave — AC-B.2 is signed at the **mechanism** level only, and the re-queue of the 14.886 rows stays **open work** (the user has closed the worker UAT out of this wave) |
| **R-6** | The UAT database lives **inside the prod Postgres instance** ⇒ a UAT mistake can touch prod | prod data | Low (the write guards are triple-gated: `ALLOW_WRITE` + `BACKUP_VERIFIED` + the absence of `ALLOW_PROD`) | QA ran **zero** writes in this round; keep the triple gate mandatory |
| **R-7** | The repo-wide unit suite is **not green at HEAD** (3 environment-sensitive failures outside the diff) | a noisy global CI signal | Medium | fix F-5 / F-6 / F-7 in their own tickets (B-11); they must **not** be attributed to this wave |
| **R-8** | **AC-A.1.8 / AC1.8 (web ingest)** is not covered by any Wave 0' evidence ⇒ a reader of the Jira AC list may expect it in this sign-off | an expectation gap, not a defect | Medium | it is a **conditional** AC of **SA4E-460** and web ingest is out of Wave 0' ⇒ keep it in the **backlog** with an explicit pointer (this report, §4.2) |
| **R-9** | The **canonical artefacts are only as fresh as their `measuredAt`** — the C-2 chain was measured on 2026-12-17/18 with the code of `159a1f66` ⇒ any later change to the producer/reader invalidates them again | a false-green sign-off | Medium | re-issue the artefacts whenever the producer/reader changes (the lesson already in memory: *"a committed green artefact is NOT proof of HEAD"*); QA's re-verification pattern (§3.2) is the cheap detector |

---


## 10. Release conditions — the closure of C-1 / C-2 / C-3

**Wave 0' IS CLOSED by this round.** The verdict is **APPROVED** because all three blocking conditions are verified closed by QA on 2026-12-18:

| # | Condition | Owner | Acceptance | QA's verification (2026-12-18) | Status |
|---|---|---|---|---|---|
| **C-1** | **F-1** fixed — the drift artefact contract broken by D33 repaired **at the producer** (the QA integration test stays untouched) | DEV | `node scripts/kb-vector-store/check-suite-467.mjs` ⇒ **254 executed / 254 passed / 0 failed / 0 skipped** | the 7 files of `159a1f66` inspected at HEAD: `population` = **NUMBER** + additive `populationFilter`; the API reader normalises both shapes; `driftOption()` robust; the integration test **unmodified**; **G-1 = 254/254/0/0, exit 0** | ✅ **CLOSED** |
| **C-2** | **F-2** closed — the canonical OFFICIAL evidence re-issued from the OFF-0…OFF-6 chain run on UAT after a fresh validated backup | SM/DEV | the 7 canonical artefacts re-issued with a `measuredAt` **after** C-1 and 0 failures; `failed=[]`, `notMeasured=[]`, V-6′ PASS | commit `ac3b0db8` re-issued **7 files** after the backup `sa4e_db_uat_2026-12-18-01-23-35.dump` (3,331,930,865 B · 698 TOC); `sm-verify-c2.cjs` re-run by QA → **ALL CHECKS PASSED** (exit 0); OFF-0…OFF-6 recorded (2.835 → 14.835 → **2,835**, OFF-6 **14/14**) | ✅ **CLOSED** |
| **C-3** | **F-3** closed — TDD 468 §19 marks AC-B.10/B.11 as **Shipped** | SA | the status table matches the code at HEAD (the commit `09b1c7a7` + the 17 tests) | TDD 468 **v1.4** (commit `5e5024a4`) carries both rows as **Shipped (amended v1.4)** with the DEV commit + the test references | ✅ **CLOSED** |
| **C-4** *(recommended, non-blocking)* | **F-4** closed — the IDE-hosted MCP server is restarted on the current build | SM/DEV | `tools/list` advertises `include_worker_findings` and a flag-without-prefix call is rejected | the live `mem_search` schema read by QA on 2026-12-18 still lacks `include_worker_findings` ⇒ the restart has not happened | ⏳ **OPEN** — recommended, **does not block** the wave (the mechanism is code-verified + 17/17 tests) |

**⇒ The verdict becomes APPROVED (Wave 0' đóng).** The prod deploy of **1.56.0** may proceed under the DPG runbook (validated backup + maintenance window + operational notice; the rollout adds the columns and rebuilds the HNSW index ⇒ **it is not a zero-write deploy**).

**Version discipline (unchanged by this round):** the version stays **1.56.0**. QA performed **no** tag, **no** push, **no** merge, **no** VSIX publish and **no** version bump; the only file this round writes is this report.

---

## 11. Final verdict

# **APPROVED**

**Wave 0' (SA4E-467 + SA4E-468, Epic SA4E-459) IS CLOSED.** The *behaviour* of both tickets is signed against real evidence (artefacts + the shipped code + independent re-execution + read-only state probes) — **all 24 acceptance criteria that are in scope are signed**, and the ones that are not signed are excluded **by the TDD itself** (AC-B.9, the HTTP half of AC-B.12) or are **not part of this wave** (AC-A.1.8 / AC1.8 web ingest → backlog). The three blocking conditions **C-1 / C-2 / C-3** (§10) are **CLOSED and independently re-verified** on 2026-12-18; the 2026-12-17 red gate (G-1) is green again, and the canonical evidence now describes HEAD.

| Dimension | Result |
|---|---|
| Acceptance criteria signed | **AC-A.1, A.1b, A.1c, A.2 … A.10** (12) + **AC-B.1 … B.8, B.10, B.11, B.12 (CLI), B.13** (12) = **24 ACs signed** |
| Acceptance criteria **not** signed (by design / out of wave) | **AC-B.9** (`Designed` — a proposal for the SM) · the **HTTP half of AC-B.12** (`DEFERRED`) · **AC-A.1.8 / AC1.8 (web ingest)** (a conditional SA4E-460 AC → backlog) |
| Technical gates re-executed by QA (2026-12-18) | **8** ⇒ **8 PASS / 0 FAIL** + the prod zero-write probe (G-0) PASS |
| C-1 / C-2 / C-3 | ✅ **CLOSED / CLOSED / CLOSED** (verified against `159a1f66`, `ac3b0db8`, `5e5024a4` — all ancestors of HEAD `89dae3c9`) |
| D33 items (D33-1 … D33-11) | **11/11 conform** at HEAD (the C-1 fix preserved the V-6′ criterion) |
| Canonical OFFICIAL chain (UAT) | OFF-0…OFF-6 **PASS** — corpus 2.835 → **14.835** → **2.835**; **ratio_net 9,98** · **ratio_server 19,14** · **recall@10 0,988** · **OFF-6 14/14** · `failed=[]` · `notMeasured=[]` · V-6′ PASS |
| Prod write risk (467) | **none** — the prod state is provably untouched by 467 (0 rows / 6 legacy columns / 0 HNSW on `knowledge_vectors`); ⚠ the 468 part of the DDL **is** present on prod (**O-1**) |
| Blocking findings | **none** — F-1 / F-2 / F-3 are VERIFIED-CLOSED |
| Non-blocking findings | F-4 (stale MCP instances — env), F-5 / F-6 / F-7 (out-of-scope flakes, backlog B-11), Q-D-3 (TDD alias — documentation) |
| Open work carried to the next wave | the **worker UAT** for the 14.886 `context_overflow` rows (AC-B.2 stays mechanism-level) · the prod rollout of 467's DDL + backfill + HNSW build · the web-ingest AC (AC1.8) · the stale MCP restart (C-4) |

### 11.1 Traceability matrix (QA's own) — AC → test → evidence

| Requirement | Source | Test / gate (executed by QA) | Evidence | Coverage |
|---|---|---|---|---|
| AC-A.1 (migrate + provenance) | TDD 467 §15 | G-1 (`vector-migrate.it.test.ts`, `provenance.test.ts`) + the migrate artefact | `kb-vector-migrate-apply.report.json` + the UAT probe | ✅ |
| AC-A.1b (one vector space) | TDD 467 §15 | G-1 (`vector-store.test.ts`, `vector-search.test.ts`) | the UAT probe + `kb-vector-verify.report.json` | ✅ |
| AC-A.1c (drift measured = 41,74 %) | TDD 467 §15 | G-2 (`verify-drift-population-contract.test.ts`, `verify-v6prime.test.ts`) | `kb-vector-drift.json` (NUMBER contract, C-1) + both verify artefacts | ✅ |
| AC-A.2 (drain 244) | TDD 467 §15 | G-1 (`vector-drain.test.ts`, `drain-scope.test.ts`) | the UAT provenance split + the drain PLAN artefact | ✅ |
| AC-A.3 / C-A.3-1…4 (HNSW really read) | TDD 467 §15 + §15.1a | G-1 (`ann-plan-evidence.test.ts`, `kb-ann-search.it.test.ts`) | `kb-vector-real-shape-explain.report.json` + the benchmark EXPLAIN + the UAT index catalogue | ✅ |
| AC-A.4 (p95 on ≥ 10k) | TDD 467 §15 | G-1 (`benchmark-protocol.test.ts`, `benchmark-plan.test.ts`) | `kb-vector-benchmark-apply.report.json` (`ratio_net=9,98`) | ✅ |
| AC-A.5 (recall@10) | TDD 467 §15 | G-1 (`benchmark-recall.test.ts`) | the same artefact (`0,988` @ ef=80) | ✅ |
| AC-A.6 (graceful degradation) | TDD 467 §15 | G-1 (`sa4e-467-kb-vector.it.test.ts` → the SQLite fallback case) | the SQLite fallback suite + `kb-vector-stats.ts` | ✅ |
| AC-A.7 (mismatch skip + log) | TDD 467 §15 | G-1 (`kb-vector-model-space-paths.it.test.ts`, `kb-vector-write-guards.it.test.ts`, `model-space-guard.test.ts`) | the model-space / write-guard suites + the verify checks V-1d/V-2/V-9 | ✅ |
| AC-A.8 (idempotent migration) | TDD 467 §15 | G-1 (`vector-migrate.it.test.ts`) | the re-apply log + the rollback drill | ✅ |
| AC-A.9 (SQLite parity) | TDD 467 §15 | G-1 (`sa4e-467-kb-vector.it.test.ts`, real SQLite + real Hono) | the real-SQLite integration suite | ✅ |
| AC-A.10 (tests on a real engine) | TDD 467 §15 | G-1 (28 suites · 254/254) + G-2 (36 files · 314 tests) | the real-UAT API suite + the SQLite integration suite | ✅ |
| **AC-A.1.8 / AC1.8 (web ingest)** | SA4E-460 `IMPLEMENTATION_PLAN.md:197` | — (not in Wave 0') | — | ⛔ **not signed → backlog** |
| AC-B.1 (error classification) | TDD 468 §19 | the shipped classifier + the metrics histogram | `decideDeadLetter` + the on-read histogram + the UAT class counts | ✅ (mechanism) |
| AC-B.2 (context-overflow root cause) | TDD 468 §19 | the knob proof (PLAN, read-only) | the knob proof (15.040 / 14.886 / 154 / **0 LLM**) | ✅ (mechanism only) |
| AC-B.3 (no deletion) | TDD 468 §19 | the QA code scan of the 468 scripts | 0 `DELETE` + the retained dead-lettered rows | ✅ |
| AC-B.4 (dedupe on the canonical hash) | TDD 468 §19 | the UAT read-only probe | the index definition + 8.666 hashed rows + 0 duplicate groups | ✅ |
| AC-B.5 (backoff) | TDD 468 §19 | the claim-gate code + the UAT index | `next_attempt_at` + the claim gate + the index | ✅ |
| AC-B.6 (dead-letter keeps the row) | TDD 468 §19 | `markDeadLettered` + the UAT probe | the 70 retained rows | ✅ |
| AC-B.7 (bounded drain runner) | TDD 468 §19 | the UAT drain (0 mutation, 0 LLM) | the runner + the report shape | ✅ (runner) |
| AC-B.8 (467 tasks untouched) | TDD 468 §19 | `BACKLOG_TASK_TYPES` + the UAT probe | the VECTOR_EMBEDDING queue (3.416/0) | ✅ |
| AC-B.9 (target threshold) | TDD 468 §19 / §8.5 | — | TDD §8.5 (a proposal) | ⛔ **not signed (by design)** |
| AC-B.10 (the opt-in flag) | TDD 468 §19 (v1.4) | the 17 protecting tests (E-6…E-9, IM-3) | commit `09b1c7a7` + 17/17 tests | ✅ (mechanism) |
| AC-B.11 (session isolation) | TDD 468 §19 (v1.4) | the same tests + the escaped ANDed `LIKE` | the same commit + the tests | ✅ (mechanism) |
| AC-B.12 (metric CLI + endpoint) | TDD 468 §19 | the npm aliases + the route-caller grep | the shipped CLI; the HTTP endpoint has no caller | ✅ **CLI only** |
| AC-B.13 (the R7 dedupe batch) | TDD 468 §7.4.5 | the UAT read-only probe | the index + 0 duplicates + the TDD transcript | ✅ (2 residuals noted) |
| D33-1 … D33-11 | TDD 467 §4.8.3.2 | §6 (line-by-line code inspection) + G-2 | the shipped code at HEAD | ✅ 11/11 |
| The prod zero-write invariant (467) | the Wave 0' charter | G-0 (the read-only prod probe) | prod: 0 rows / 6 legacy columns / 0 HNSW | ✅ |
| The canonical-artefact freshness | the Wave 0' charter | G-1 + §3.2 (`sm-verify-c2.cjs`) | the 7 re-issued artefacts (commit `ac3b0db8`) | ✅ |

### 11.2 Evidence index (read-only, as re-read by QA on 2026-12-18)

| Artefact | What it proves |
|---|---|
| `documents/SA4E-467/evidence/kb-vector-migrate-apply.report.json` · `kb-vector-migrate-reapply-after-rollback.log` · `kb-vector-rollback-drill-d2a.json` | the migration, its idempotency, the scoped rollback |
| `documents/SA4E-467/evidence/kb-vector-benchmark-apply.report.json` | the OFFICIAL benchmark (OFF-1): gates g1…g4, `ratio_net=9,98`, `ratioServer=19,14`, `recall@10=0,988`, the ANN/exact EXPLAIN — `measuredAt=2026-12-17T18:30:22.730Z` |
| `documents/SA4E-467/evidence/kb-vector-benchmark.json` | the benchmark companion artefact re-issued in the same commit (the chain's benchmark copy) |
| `documents/SA4E-467/evidence/kb-vector-verify-window-14835.report.json` | the 14.835-row window (OFF-2): `failed[]` empty, `notMeasured[]` empty, V-6′ PASS |
| `documents/SA4E-467/evidence/kb-vector-real-shape-explain.report.json` | the **real** query shape on the ≥10k corpus (OFF-3): the JOIN + the HNSW index scan |
| `documents/SA4E-467/evidence/kb-vector-drift.json` | the drift block in the **restored V-11 contract** (`population=2010` NUMBER + the additive `populationFilter` + `populationRows=2010`, p05/p50, PERCENTILE.INC) |
| `documents/SA4E-467/evidence/kb-vector-verify.report.json` | the final 2.835-row state (OFF-5): `failed[]` empty, `notMeasured[]` empty |
| `documents/SA4E-467/evidence/kb-vector-suite-467.report.json` | the canonical no-silent-skip gate: **28 suites · 254/254/0/0** — `measuredAt=2026-12-17T18:52:09.008Z` (re-issued in `ac3b0db8`) |
| `documents/SA4E-467/evidence/kb-vector-api-evidence.json` | ⚠ the **live** `/api/v1/kb/vector/stats` + `/health` capture — a **dirty working-tree file of another session**, **not committed** in `ac3b0db8` ⇒ QA does **not** use it as the single source of truth (the canonical artefacts above are) |
| `documents/KB-RAG-PIPELINE/RUN-LOG.md:2862-2864, 2999-3009` | the 468 drain, the knob proof, the C-1/C-2 chain records (read-only reference) |
| `C:\Users\ASUS\AppData\Local\Temp\opencode\kb-vector-suite-467.report.json` | **QA's own** G-1 artefact of 2026-12-18 (TEMP — the canonical folder was **not** overwritten) |

### 11.3 QA's compliance statement

- **KB-first**: done before any conclusion (`mem_search` for SA4E-467 / SA4E-468 / the OFFICIAL chain + the personalised-rules query); the TDD 467 v3.3, TDD 468 v1.4 and the previous TEST-REPORT were loaded from memory and then re-read from disk.
- **Artefact-first**: every number in this report comes from a committed canonical artefact, the shipped code, or a read-only probe re-run by QA on 2026-12-18 — none is quoted from a DEV/SM summary alone.
- **No forbidden command**: no `migrate:*`, no `drain:*`, no `benchmark:apply`, no `rollback:*`, no `db:uat:*` write, no `db:backup`; no `docker compose down -v`, no `volume rm`, no `prune`, no `docker rm -f sa4e-postgres`; `KB_VECTOR_ALLOW_WRITE` / `KB_VECTOR_ALLOW_PROD` were **never set**; **0 LLM call**; the 14.886 `context_overflow` rows were **not** re-queued. **Zero DB writes** were executed in this round.
- **Scope discipline**: the **only** file this round writes is `documents/SA4E-467/TEST-REPORT.md`. No TDD, no source, no test, no canonical evidence, no `documents/KB-RAG-PIPELINE/**`, no `documents/SA4E-454/**`, no `documents/SA4E-445/**`, no `documents/SA4E-466/**`, no `extension/**`.
- **Shared tree**: ~240 dirty paths pre-existed; **none** were staged, reset or modified by QA. The commit uses an **explicit pathspec** (`git add documents/SA4E-467/TEST-REPORT.md`) — never `git add -A` / `git add .` / `git commit -a` — and `git diff --cached` is verified **empty** after it.

---


## 12. Observations for the SM (non-blocking — none of them gates the Wave 0' sign-off)

| # | Observation | Why it matters | Suggested owner / action |
|---|---|---|---|
| **O-1** | QA's read-only prod probe (2026-12-18) shows prod `sa4e_db` → `knowledge_vectors` = **0 rows / 6 legacy columns / 0 HNSW** (467 = untouched) **but** `pending_tasks` = **20 columns** (migration 009 of 468 **is** applied) with **69.400** rows carrying a `content_hash`. The 2026-12-17 QA probe measured **17** columns on the same table ⇒ the prod schema changed **outside** this QA round (the DPG's "application startup owns migration 009" step); a prod dump `sa4e_db_2026-12-18-01-48-03.dump` (3,761,308,432 B) also exists from that window. | the DPG / RLN narrative "prod not executed" must be reconciled with the **observed** prod state, and the 467 prod rollout (DDL → backfill → REINDEX HNSW → ANALYZE) still has **not** happened | **SM/DevOps**: reconcile the DPG/RLN with the measured prod state before the final deploy approval; QA performed **zero** writes |
| **O-2** | `documents/SA4E-467/evidence/kb-vector-api-evidence.json` is a **dirty working-tree file of another session** (it was deliberately **not** committed in `ac3b0db8`) ⇒ it is **not** part of the canonical evidence set | a reader could cite it as canonical while it is a WIP capture | **SM**: keep it out of the canonical set until it is re-issued by its owner (QA did not use it as the source of truth) |
| **O-3** | The live MCP server still advertises the **pre-468** `mem_search` schema (no `include_worker_findings`) ⇒ the AC-B.10/B.11 live transcript cannot be captured (F-4 / Q-D-7 / C-4) | the agents cannot exercise the shipped flag until the server restarts | **SM/DEV**: restart the IDE-hosted MCP server |
| **O-4** | The **repo-wide** `npm run test:unit` is not green because of **3 failures outside the 467/468 diff** (F-5 / F-6 / F-7, backlog **B-11**) | a noisy global CI signal could be misread as a wave regression | **owning tickets**: fix in their own scope; the wave's own gate is 254/254 + 314/314 with **0 failed / 0 skipped** |
| **O-5** | The **worker UAT** for the 14.886 `context_overflow` rows was **not** run (per the user's decision) ⇒ AC-B.2 stays signed at the **mechanism** level and the re-queue/enrichment of those rows is **open work** | the backlog does not progress on its own | **next wave**: the worker UAT + the Q-1 threshold decision |
| **O-6** | The TDD 467 line 1374 names a **non-existent npm alias** (`npm run kb:vector:check-suite`); the real entry point is `node scripts/kb-vector-store/check-suite-467.mjs` (Q-D-3) | a documentation defect that can mislead an operator | **SA**: correct the TDD/runbook |

---

**Signed:** QA Agent · 2026-12-18 · baseline HEAD `89dae3c9` · version `1.56.0`
**Verdict:** **APPROVED** — Wave 0' is CLOSED; the conditions **C-1 / C-2 / C-3** are **CLOSED and independently re-verified** (the recommended **C-4** remains open and does not block the wave).

## Sync after the SA4E-459 fixes (2026-12-24)
Executed from `backend/` on 2026-12-24: `npx tsc --noEmit` clean; `npx vitest run src/engine/retrieval src/modules/memory/migrations src/modules/memory/engine src/modules/memory/dispatchers src/modules/memory/task-queue src/database/migration`: 72 files, 447 tests passed, 0 failed; `npx vitest run src/modules/memory/vector ...` part of the 787-test run, 0 failures in the vector folder.

The sign-off above (2026-12-18) holds for the mechanism on UAT. Changes since then: ANN wired into search, one drain, parity and migrate-twice tests. Production `sa4e_db` has not been migrated: A.1/A.3 stay UAT-only until the user runs the steps in `user-actions.md`.


## Addendum 2026-12-24 — kết quả chạy thật (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Hạng mục | Kết quả |
|---|---|
| Lệnh | `cd backend; npx vitest run src/modules/memory src/server/routes src/admin src/modules/orchestration src/config src/engine/db src/database src/engine/retrieval src/engine/context tests/generation` với `TEST_PG_URL` = UAT (schema tách biệt) |
| Toàn bộ | 1.100 file, 2.941 test: 2.940 đạt, 0 lỗi, 1 skip (SA4E-413, ngoài phạm vi, cần DATABASE_URL) |
| Riêng SA4E-467 | 38 file, 319 test đạt, 0 lỗi, 0 skip |
| `npx tsc --noEmit` | 0 lỗi |
| Verdict AC | 11 PASS, 1 PARTIAL (A.2 apply production) |

