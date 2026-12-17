# QA Sign-off Report — Wave 0' (SA4E-467 + SA4E-468) — Epic SA4E-459

| Field | Value |
|---|---|
| **Report ID** | QA-SIGNOFF-WAVE0-2026-12-17 |
| **Tickets** | SA4E-467 (KB vector store v2 — pgvector/HNSW ANN backfill, provenance, CLI, API) · SA4E-468 (KB backlog requeue / dedupe / backoff / dead-letter) |
| **Epic** | SA4E-459 (KB-RAG pipeline) — **Wave 0'** |
| **Prepared by** | QA Agent — one single sign-off round, evidence-first (artefacts + code + independent re-execution) |
| **Date** | 2026-12-17 |
| **Baseline** | HEAD `2d067094` · `backend/package.json` version **1.56.0** (unchanged — no bump, no tag, no push, no merge, no VSIX publish) |
| **Report file** | `documents/SA4E-467/TEST-REPORT.md` (single report — see §0.2) |
| **Verdict** | **APPROVED-CONDITIONED** (Wave 0' is NOT yet closed — see §10 / §11) |

---

## 0. Executive summary

### 0.1 Verdict

**APPROVED-CONDITIONED.**

- **All 24 acceptance criteria that are in scope are signed** with admissible, real evidence: AC-A.1, AC-A.1b, AC-A.1c, AC-A.2 … AC-A.10 (SA4E-467) and AC-B.1 … AC-B.8, AC-B.10, AC-B.11, AC-B.12 (**CLI half only**) and AC-B.13 (SA4E-468). Only **AC-B.9** (a threshold *proposal* for the SM) and the **HTTP** half of **AC-B.12** are **not** signed — the TDD itself marks them `Designed` / `DEFERRED`, so they are out of Wave 0' by design, not by omission. ⚠ AC-B.10/B.11 were signed **in this round** after QA found the feature **shipped at HEAD** (commit `09b1c7a7`, 17 green tests) — although TDD 468 §19 still says `Designed — NOT IMPLEMENTED` ⇒ **that table is stale** (F-3 / Q-D-8).
- **7 of the 8 technical gates pass on independent re-execution at HEAD**; **1 gate is RED** (the ticket's own no-silent-skip suite, §3 G-1): `backend/tests/integration/sa4e-467-kb-vector.it.test.ts` fails 1 of 254 cases because one assertion still encodes the **pre-v3.3 drift-artefact shape**. The production code is spec-compliant and the live API capture proves it; the defect is in **test code** (owner: DEV), not in the shipped behaviour. ⇒ **F-1 (MAJOR)**.
- The **committed canonical suite evidence** (`documents/SA4E-467/evidence/kb-vector-suite-467.report.json`, measured 2026-12-17T07:22:45Z, 28 suites / 256 executed / 0 failed) is **stale** with respect to HEAD ⇒ it must be re-issued after F-1 is fixed. ⇒ **F-2 (MAJOR, evidence)**.
- A **third blocking finding (F-3, MAJOR)**: TDD 468 §19 still marks AC-B.10/B.11 as `NOT IMPLEMENTED` although they are shipped and tested ⇒ the wave's own traceability table is stale (owner: **SA**).
- The **prod zero-write invariant holds**: QA's own read-only probe of `sa4e_db` (2026-12-17) confirms `knowledge_vectors` = **0 rows / 6 legacy columns / no `embedding` / no `needs_reindex`**, `pending_tasks` = **17 columns / no `content_hash`**, and **0 HNSW indexes** on prod. No write command was executed against any database in this round.

### 0.2 Why one report for two tickets

Wave 0' is chartered as **one** wave with **one** sign-off round (the SM's chain: T+3-5 → T+3-6 → T+3-7 → T+3-9 → T+3-10 → 468 drain → **1 lượt QA sign-off chung 467+468** → Wave 1). To keep the single decision point auditable, this round produces **one** report at `documents/SA4E-467/TEST-REPORT.md`, with a **dedicated SA4E-468 section** (§5). No second file is created under `documents/SA4E-468/` — that avoids two verdicts for one wave.

### 0.3 What QA did — and did not — do in this round

| | Action |
|---|---|
| **Executed by QA** | The 8 technical gates (read-only / build-only), the prod read-only probe, the UAT read-only probe, the D33 code inspection, the artefact re-reading, the shared-tree safety check |
| **NOT executed by QA** | Any DB **write** on UAT or prod (`migrate:*`, `drain:*`, `benchmark:apply`, `rollback:*`, `db:uat:*` writes, `db:backup`), any `docker compose down -v` / `volume rm` / `prune` / `docker rm -f sa4e-postgres` |
| **Consequence** | AC-A.4 / AC-A.5 / AC-A.8 / AC-B.13 are signed **from the canonical artefacts + the shipped code + read-only state probes**, not from a re-execution of the write batches (re-running them is forbidden in this round and would also destroy the 2.835 final state) |
| **Evidence written by QA** | **Only** `documents/SA4E-467/TEST-REPORT.md`. QA did **not** modify `documents/SA4E-467/evidence/**` (canonical, SM-owned, commit `11d08e5c`), any TDD, any source code, any test code, `documents/KB-RAG-PIPELINE/**`, `documents/SA4E-454/**`, `documents/SA4E-445/**` or `extension/**`. QA's own gate evidence was written to the **TEMP** folder `C:\Users\ASUS\AppData\Local\Temp\opencode\qa-evidence\` (never to `documents/SA4E-467/evidence/**`) |

---

## 1. Scope & method

### 1.1 In scope

- **SA4E-467** — the KB vector store v2: the additive `embedding vector(384)` column + provenance columns, the idempotent migration/backfill of the 2,591 legacy vectors, the re-embed of the 581 hash-space rows, the bounded drain of the 244 `VECTOR_EMBEDDING` tasks, the HNSW index + ANN read path + exact-scan fallback, the dimension/model mismatch skip, the SQLite parity, the `/api/v1/kb/vector/stats` + `/health` API, the drift metric, the benchmark harness and the verification CLI (TDD v3.3 §4.8.3.1 + §4.8.3.2 **D33-1…D33-11**).
- **SA4E-468** — the KB backlog: the error classifier, the context-overflow root-cause fix, the no-deletion policy, the `(entry_id, task_type, content_hash)` dedupe + the R7 hash/resolve batch, the backoff, the dead-letter semantics, the bounded drain runner (2 task types), the metric CLI, and the R7 acceptance criteria (AC-B.13).
- The **Wave 0' chain** (T+3-5 → T+3-6 → T+3-7 → T+3-9 → T+3-10 → 468 drain) and the **prod zero-write invariant**.

### 1.2 Out of scope (explicitly not signed)

- AC-B.9 (target threshold — a **proposal** for the SM, Q-1) and the **HTTP** endpoint half of AC-B.12 (`GET /api/v1/enrichment/backlog-metrics` — **DEFERRED**, no route caller). AC-B.10/B.11 (`include_worker_findings`) are **in scope and signed at the mechanism level** — they shipped at HEAD (`09b1c7a7`) although TDD 468 §19 still says `Designed — NOT IMPLEMENTED` (F-3 / Q-D-8).
- The **RRF wiring** of the vector path into `mem_search` (SA4E-461), the **ANN for the `code_embedding` code path** (1.46 M rows, untouched by 467), the **worker UAT** for the 14,886 `context_overflow` rows (no worker instance was run ⇒ QA signs the **mechanism** only), the **re-embedding of the 2,010 drifted rows** (U-18 — out of 467 by charter).

### 1.3 Method

1. **KB-first** — the lessons `SA4E-459/sa-tdd-467-v3-3`, `SA4E-459/sm-runbook-t3-prod-reverify`, `SA4E-459/sm-drain-468-knob-proof`, `SA4E-459/ta-review-468-r1` were loaded before any conclusion.
2. **Artefact-first** — every number in this report was re-read from the committed artefact (JSON/log) or re-measured by a read-only probe on 2026-12-17; no number is quoted from a DEV/SM report alone.
3. **Code inspection** — the D33 normative list (D33-1…D33-11) was checked line-by-line against the shipped code at HEAD.
4. **Independent re-execution** — the 8 technical gates were re-run by QA (not trusted from the previous report), with the evidence redirected to the TEMP folder.
5. **Scope discipline** — QA did not fix anything; every deviation is reported, not repaired.

---

## 2. Baseline & environment

| Item | Value (verified by QA, 2026-12-17) |
|---|---|
| Repo / HEAD | shared worktree `C:\projects\kiro\SDLC-Agents-4-Enterprise` · HEAD `2d067094` · ~240 dirty paths pre-existing (shared tree) — **none** staged, **none** reset |
| Version | `backend/package.json` → **1.56.0** (unchanged) |
| Node / package manager | Node `v22.x` + npm (scripts executed through the shipped `package.json` aliases) |
| Prod engine | PostgreSQL **16.13** + pgvector **0.8.2** (container `sa4e-postgres`, image `pgvector/pgvector:pg16`), DB `sa4e_db` |
| UAT engine | the **same** Postgres instance, DB `sa4e_db_uat` (D-8: the UAT lives inside the prod Postgres instance ⇒ true engine parity) |
| Prod state (QA read-only probe) | `knowledge_vectors` = **0 rows**, **6 columns** (legacy: created_at, dimensions, entry_id, id, model, vector), **no** `embedding`, **no** `needs_reindex`, **0** HNSW indexes; `pending_tasks` = **17 columns**, **no** `content_hash` |
| UAT state (QA read-only probe) | `knowledge_vectors` = **2,835** rows = **2,835** with embedding, **0** stale, **0** hash-in-ONNX, **1** distinct model, provenance split `legacy_bytea_converted=2,010 / onnx_reembed=581 / live_onnx=244`; `idx_kv_embedding_hnsw` present with `vector_cosine_ops` + `m=16, ef_construction=64`; `pending_tasks` = **111,171** (PENDING 9,134 / COMPLETED 86,665 / FAILED 15,372), `content_hash` column present, **0** duplicate live groups on the hashed population |
| QA evidence folder (write target) | `C:\Users\ASUS\AppData\Local\Temp\opencode\qa-evidence\` (`KB_VECTOR_EVIDENCE_DIR` override) |
| Canonical evidence (read-only) | `documents/SA4E-467/evidence/**` (SM-owned, commit `11d08e5c`) · `documents/KB-RAG-PIPELINE/**` (read-only) |

---

## 3. Independent technical gates (8) + the prod zero-write probe

All gates were **re-executed by QA at HEAD `2d067094`** on 2026-12-17 (not trusted from the previous report). QA's gate artefacts were written to the **TEMP** folder (`KB_VECTOR_EVIDENCE_DIR=C:\Users\ASUS\AppData\Local\Temp\opencode\qa-evidence`), so the canonical `documents/SA4E-467/evidence/**` folder was **not** touched.

| # | Gate | Command (run by QA) | Expected | Measured by QA | Verdict |
|---|---|---|---|---|---|
| **G-1** | 467 no-silent-skip suite (TDD §16, U-20) | `KB_VECTOR_EVIDENCE_DIR=<TEMP> node scripts/kb-vector-store/check-suite-467.mjs` | 28 suites · 254 executed · **0 failed** · 0 skipped | 28 suites · **254 executed · 253 passed · 1 failed** · 0 skipped (the failure: `backend/tests/integration/sa4e-467-kb-vector.it.test.ts` → *"never presents an unmeasured drift metric as a number"*) | ❌ **FAIL** → **F-1** |
| **G-2** | vector-module unit suite | `npx vitest run src/modules/memory/vector` | 35 files · 307 tests pass | **35 files passed · 307 tests passed** (24.02 s) | ✅ PASS |
| **G-3** | stale-notice artefact suite | `npx vitest run src/modules/memory/vector/__tests__/verify-artefact-stale-notice.test.ts` | 14 / 14 | **1 file · 14 tests passed** (1.08 s) | ✅ PASS |
| **G-4** | TypeScript build | `npm run build` | exit 0 | exit **0** (`tsc` + viewer/grammar copy) | ✅ PASS |
| **G-5** | line-count gate (≤ 200 lines/file) | `bash ../scripts/check-line-count.sh --changed 39704132` | all changed files ≤ 200 | **PASSED — all 12 changed files ≤ 200 lines** (base `39704132`; the 12 = 10 `backend/scripts/kb-vector-store/**.mjs` + 2 `backend/src/modules/memory/vector/__tests__/*.ts`) | ✅ PASS |
| **G-6** | lint | `npm run lint` (`eslint src/ --ext .ts`) | 0 errors · no new warning on the changed files | exit **0** — **0 errors / 45 warnings**, all `max-lines` on pre-existing files; **0 warnings** on the 2 changed files under `src/`; the other 10 changed files are `.mjs` under `backend/scripts/` (outside `eslint src/`) | ✅ PASS |
| **G-7** | syntax check of the 10 changed `.mjs` | `node --check` × 10 | 10 / 10 OK | **NODE_CHECK_FILES=10 FAILED=0** | ✅ PASS |
| **G-8** | shared-tree safety | `git merge-base --is-ancestor fcb99842 HEAD` + `git branch --contains fcb99842` + `git log` | the other session's commit stays reachable | exit **0** (ancestor) · branches **`SA4E-445`**, **`SA4E-454-m3`** · commit **`fcb99842`** still present in the log | ✅ PASS |
| **G-0** | **prod zero-write invariant** (read-only probe, not one of the 8) | `docker exec sa4e-postgres psql -d sa4e_db -c "BEGIN READ ONLY; … COMMIT;"` | prod untouched | `knowledge_vectors` = **0 rows**, **6 columns**, no `embedding`, no `needs_reindex`; `pending_tasks` = **17 columns**, no `content_hash`; **0** HNSW indexes — identical to the committed `kb-vector-prod-readonly.log` | ✅ PASS |

### 3.1 Context (not a Wave 0' gate): the repo-wide unit suite

| Run | Result | Note |
|---|---|---|
| `npm run test:unit` (run 1) | **1 failed** · 5,044 passed · **4 skipped** (5,049) · 625 files | the failure = `src/engine/map/__tests__/repo-map-service.test.ts` → *"repo map generation < 500 ms for 10k files"* measured **1,239 ms** |
| `npm run test:unit` (run 2) | **2 failed** · 5,043 passed · **4 skipped** (5,049) · 625 files | + `src/shared/__tests__/per-tool-base-dir.file-tools.test.ts` → TC-310 `drawio_export_png` (a 2.2 s draw.io export that times out under parallel load) |
| Isolated re-run of both files | `per-tool-base-dir` → **18/19 PASS** (TC-310 passes in isolation, 2,246 ms); `repo-map-service` → **1 failed** (510.0 ms vs the 500 ms budget) | ⇒ both are **machine-speed / load-sensitive**, not functional |

**Assessment:** neither failing file is in the **12 changed files** of Wave 0' (`git diff --name-only 39704132..HEAD -- backend/src backend/scripts` → 10 scripts + 2 vector tests). They are **pre-existing, environment-sensitive** assertions of other tickets (SA4E-418 perf budget; the shared file-tool base-dir suite) ⇒ **F-5 / F-6 (MINOR, out of scope)**. The 4 skipped tests are repo-wide and outside the 467 scope, whose own gate reports **0 skipped**.

---

## 4. AC sign-off — SA4E-467 (AC-A)

> Signing rule: an AC is signed only when **real** evidence exists on the **prod-parity engine** (PG 16.13 + pgvector 0.8.2, UAT `sa4e_db_uat`) or on the real SQLite parity engine, **and** the artefact is *admissible* under the TDD §9.3.4 evidence-acceptance rule (`gates.passed === true` ∧ `provisional === false` ∧ `staleRows === 0` ∧ `failed[]` empty ∧ `notMeasured[]` empty).

| AC | Requirement (short) | Evidence verified by QA | Measured value | Verdict |
|---|---|---|---|---|
| **AC-A.1** | Migrate the 2,591 legacy vectors with full provenance; report migrated / skipped / mismatched + a concrete reason | `evidence/kb-vector-migrate-apply.report.json` + QA's read-only UAT probe | `scanned=2,591` = `migrated=2,010` + `skipped=581` (reason `hash_backend_signature_not_comparable`) + `mismatch=0`; UAT: 2,835 rows with the full provenance split (2,010 / 581 / 244) | ✅ **SIGNED** |
| **AC-A.1b** | One vector space: 0 stale, all searchable, 1 model, 0 hash rows in the ONNX column | UAT probe + `kb-vector-verify.report.json` (V-1/V-1b/V-1c/V-1d/V-9) | `total_rows=2,835` = `with_embedding=2,835`, `stale=0`, `hash_in_onnx=0`, `distinct_models=1`; the 581 hash rows were re-embedded (`onnx_reembed=581`) | ✅ **SIGNED** |
| **AC-A.1c** | The text-drift rate of the migrated rows is **measured and reported** (REPORTING-ONLY, never blocks) | `evidence/kb-vector-drift.json` + both verify artefacts + the live API capture | `populationRows=2,010`, `drifted=839`, `driftedRate=0.4174` (= the chartered **41,74 %**), `threshold=0.95`, `recipe=summary_content_4000`, `p05=0.362802`, `p50=0.994678`, `percentileMethod=PERCENTILE.INC`, `reembeddedRows=2,010`, `percentilesMeasured=true`, `nonComparable=0` — exposed at `GET /api/v1/kb/vector/stats` → `legacyTextDrift` | ✅ **SIGNED** (value = charter; never a gate) |
| **AC-A.2** | Drain the 244 `VECTOR_EMBEDDING` backlog tasks | UAT probe + `evidence/kb-vector-api-evidence.json` (live capture) + `kb-vector-drain-plan.report.json` | UAT total = **2,835 = 2,591 + 244**; `byProvenanceSource.live_onnx = 244` (244/244 rows produced, per D30 v3.2 — including the 2 stale-text ones); the PLAN artefact: `candidates=244` | ✅ **SIGNED** |
| **AC-A.3** | pgvector + HNSW index **actually read through** (the 4 charter criteria C-A.3-1…4, §15.1a) | QA's read-only UAT probe (`pg_indexes`) + `evidence/kb-vector-real-shape-explain.report.json` + `evidence/kb-vector-api-evidence.json` (`/health`) + the verify artefact | **C-A.3-1** ✓ `CREATE INDEX idx_kv_embedding_hnsw ON public.knowledge_vectors USING hnsw (embedding vector_cosine_ops) WITH (m='16', ef_construction='64')` (verified by QA today); **C-A.3-2** ✓ the **real** query shape **with the JOIN** on the 14,835-row corpus → `Limit → Nested Loop → Index Scan using idx_kv_embedding_hnsw` + `Index Scan using knowledge_entries_pkey`, `usesIndex=true`, `hasJoin=true`, `usesSeqScan=false`; **C-A.3-3** ✓ `/health` → `annAvailable=true`, `mode="ann"`, `degraded_total=0`, breaker `closed`; **C-A.3-4** ✓ the real-corpus plan is **observed and recorded** (benchmark exact arm = `Seq Scan`, `usesSeqScan=true`), **not judged** (planner cost at 2,591/2,835 rows is not a defect) | ✅ **SIGNED** |
| **AC-A.4** | p95 measured on a corpus ≥ 10,000 chunks | `evidence/kb-vector-benchmark-apply.report.json` (the official T+3-5 artefact) | `mode=apply`, `provisional=false`, `staleRows=0`, `gates.g1…g4 = true`, `gates.passed=true`, `searchableRows=14,835`, `stale=0`, `staleInOnnxColumn=0`, `hashRowsInOnnxColumn=0`, `distinctModels=1`; `corpus.seededRows=12,000`, `corpus.corpusRows=14,835`; **verdict** `ratio_net=9.09 ≥ 5` (CI lower 8.71, `weakResult=false`), **server-side co-primary** `ratioServer=13.72` (`serverPassed=true`) | ✅ **SIGNED** |
| **AC-A.5** | Recall of the ANN close to the exact scan (recall@10 ≥ 0.95 vs the exact-scan ground truth) | same benchmark artefact (`recall.sweep`) | `ef=40 → 0.95` · **`ef=80 → 0.9905` (the selected arm, `ratio_net=9.09`)** · `ef=100 → 0.995` · `ef=200 → 0.9995`; per-arm `recallMin` / `recallP5` / `recallP50` published; the exact arm is proven to be a `Seq Scan` over the same corpus (`explain.exact.usesSeqScan=true`) | ✅ **SIGNED** |
| **AC-A.6** | If the ANN path is unavailable → degrade gracefully **and warn**, never fail silently | G-1 (`sa4e-467-kb-vector.it.test.ts` → *"degrades the health endpoint on SQLite (the exact-scan fallback)"* ✓) + `backend/tests/e2e/kb-vector-store.e2e.test.ts` + `kb-vector-stats.ts` | the health payload carries `mode="exact_scan_fallback"` on SQLite, `degraded_total`, `skipped.{undecodable,dimension_mismatch,model_mismatch}` and the breaker state; on UAT `mode="ann"` with `degraded_total=0` and `notes=[]` | ✅ **SIGNED** |
| **AC-A.7** | A dimension / model mismatch is **skipped and logged**, never breaking the query | G-1 suites `kb-vector-model-space-paths.it.test.ts` (5) · `kb-vector-write-guards.it.test.ts` (6) · `model-space-guard.test.ts` (6) — all PASS + the verify checks V-1d / V-2 / V-9 | the 581 hash rows are quarantined (`needs_reindex=true`, `backend_kind=hash`, **0** in the ONNX column); the write path quarantines on a model mismatch with **zero write**; the read path re-validates each row and counts the skips (`skipped.model_mismatch=0`, `skipped.dimension_mismatch=0` today) | ✅ **SIGNED** |
| **AC-A.8** | The migration is **idempotent** — running it twice changes nothing | `evidence/kb-vector-migrate-apply.report.json` + `evidence/kb-vector-migrate-reapply-after-rollback.log` + `evidence/kb-vector-rollback-drill-d2a.json` | the re-apply after the rollback reports the **same** `scanned=2,591 / migrated=2,010 / skipped=581 / mismatch=0` and the **same** checksum pair (`before sha256:e3b0…` → `after sha256:53d4…`), i.e. no new row, no new error; the scoped rollback drill (D-2a) **preserved** the fake `live_onnx` row and the UAT was back to 2,591 rows | ✅ **SIGNED** |
| **AC-A.9** | SQLite keeps the same logical behaviour (no pgvector dependency) | G-1 suite `sa4e-467-kb-vector.it.test.ts` (real SQLite + **real Hono** `app.request()`, real schema DDL) + `backend/tests/e2e/kb-vector-store.e2e.test.ts` | the SQLite branch answers 200 with the `{data,error}` envelope, the provenance counters, `mode="exact_scan_fallback"` and both endpoints mounted; the parity is **logical** (same columns / semantics) + the same-top-k rule with the `1e-6` tie tolerance | ✅ **SIGNED** — note **F-1**: the *drift-payload* assertion of that file is red; the **parity** assertions of the same file are green (4/4) |
| **AC-A.10** | Unit + integration tests executed against a **real engine** (no mocked DB) | G-1 (28 suites) + G-2 (307 tests) + `sa4e-467-kb-vector-uat.it.test.ts` (3/3 PASS — real UAT PG, real route stack, real signed JWT, read-only) + the SQLite integration suite | the integration layer uses the **real** adapter (pg / SQLite), the **real** Hono route factory and the **real** schema DDL — the DB is **not** mocked; the UAT suite refuses to run against any DB other than `sa4e_db_uat` | ✅ **SIGNED** — with the related red assertion **F-1** (1 of 254 suite cases) |

---

## 5. AC sign-off — SA4E-468 (AC-B)

> **Naming note.** The identifiers `D-1 … D-9` in TDD 467 are the TDD's own **delta findings** (§0), and the same labels are re-used inside TDD 467 for the rollback-drill steps (§4.8.4) and the drain steps (§11.2) — the TDD itself warns about this collision. QA therefore uses the prefix **Q-D-x** for its own deviations (§7) and **F-x** for its own findings (§8), so no QA identifier can be confused with a TDD one.

> **Signing rule (468).** An AC is signed when the mechanism is shipped **and** verifiable on the real UAT engine (`sa4e_db_uat`, PG 16.13 + pgvector 0.8.2) or by a real-engine automated test. **AC-B.2 is signed at the MECHANISM level only** — no worker UAT was executed, so QA never claims that the 14.886 `context_overflow` entries were re-enriched. Where the TDD itself marks an AC as `Designed` / `NOT IMPLEMENTED` / `DEFERRED`, QA does **not** sign it.

| AC | Requirement (short) | Evidence verified by QA | Measured value | Verdict |
|---|---|---|---|---|
| **AC-B.1** | Classify every failed task by its error, with an actionable verdict | code: `task-queue/dead-letter.ts` (`decideDeadLetter`) + migration 009 (`error_class`) + the **on-read** classification `backlog-metrics.ts:79`; QA's read-only UAT probe | UAT FAILED = **15.372** rows; the persisted `error_class` covers **70** rows (`duplicate_live` 49 · `symbol_not_found` 20 · `invalid_utf8` 1) and **15.302** rows still have `error_class IS NULL` ⇒ they are classified **on read** by the metrics CLI (code-verified), not persisted | ✅ **SIGNED (mechanism)** — the `GET /api/v1/enrichment/failures` payload extension (`errorClass` / `deadLettered`) is **NOT shipped** ⇒ explicitly out of the signed scope (TDD §19) |
| **AC-B.2** | Fix the **root cause** of the context overflow (the estimator + the routing), not the symptom | the knob proof on real data — `documents/KB-RAG-PIPELINE/RUN-LOG.md:2863` (PLAN, **read-only**) | project `3e268111b055`: `scanned=15.040` ⇒ `skippedContextOverflow=14.886` ⇒ `actionable=154` (91 `network` + 53 `provider_5xx` transient + 10 `symbol_not_found` terminal) ⇒ **0 LLM call** ⇒ the 14.886 rows are **not** re-queued | ✅ **SIGNED (MECHANISM ONLY)** — ⛔ QA explicitly does **not** claim that the 14.886 entries were re-queued/enriched (no worker UAT was run) |
| **AC-B.3** | Do **not** delete the failure rows | QA code scan of every `backend/scripts/kb-backlog/**/*.mjs` + the live UAT rows | **zero** `DELETE FROM` statements in the 468 scripts (the re-queue path only re-queues / dead-letters); the 70 dead-lettered rows are **still present** in the table (status `FAILED`, `dead_lettered_at` set) | ✅ **SIGNED** |
| **AC-B.4** | Dedupe on `(entry_id, task_type, content_hash)` enforced by the schema | UAT probe (`information_schema`, `pg_indexes`, `COUNT(*)`) + the R7 hash apply (RUN-LOG 2132/2247) | the `content_hash` column exists on UAT (**20** columns vs prod's 17); **8.666** live rows carry a hash; the partial unique index is exactly `UNIQUE (entry_id, task_type, content_hash) WHERE content_hash <> '' AND status IN ('PENDING','PROCESSING')`; **0 duplicate live groups** on the hashed live population | ✅ **SIGNED (scope)** — the **global** residual **712** is a documented, explained number (D28) and was **not** re-derived by QA (that would require re-running the R7 batch = a write) |
| **AC-B.5** | A real backoff (delay + jitter) + a backoff metric | code (`backoff.ts`, the claim gate) + migration 009 + the UAT index | `next_attempt_at` column present; `idx_pending_tasks_next_attempt ON pending_tasks(next_attempt_at) WHERE status='PENDING'` exists; **49** live rows currently sit in a backoff window | ✅ **SIGNED (the curve + the claim gate)** — the **metric names** of TDD §15.2 are `Designed` ⇒ not signed separately |
| **AC-B.6** | A dead-letter mechanism that **keeps** the row | code (`markDeadLettered`) + QA's UAT probe | status stays `FAILED`, `dead_lettered_at` is set, `error_class` is stored, `completed_at` is not used as the terminal marker; QA's probe: **70** dead-lettered rows, **all retained** (`duplicate_live` 49 · `symbol_not_found` 20 · `invalid_utf8` 1) | ✅ **SIGNED** |
| **AC-B.7** | Drain the backlog (the runner manages the **queue**) | the UAT drain run (RUN-LOG 2862) + code (`backlog-drain.ts`) | PLAN (read-only): `scanned=0 actionable=0`, `liveRowsWithoutHash=0`, `pendingByType={CODE:3.538, TAG:5.128}`; APPLY: `requeued=0 deadLettered=0` ⇒ **0 mutation**, **0 LLM call**, idempotent | ✅ **SIGNED (the runner + the report shape)** — the backlog itself is **NOT** drained (the UAT run is gated by TDD §16.5) |
| **AC-B.8** | Do **not** drain the tasks owned by SA4E-467 | code (`BACKLOG_TASK_TYPES`, `backlog-drain.ts:32`) + QA's UAT probe + RUN-LOG 2848 | the runner is restricted to `['TAG_ENRICHMENT','CODE_ENRICHMENT']`; the live rows without a hash are **exactly** those 2 types (CODE 373 + TAG 95); the 467-owned `VECTOR_EMBEDDING` queue is **3.416 COMPLETED / 0 PENDING** (drained by 467, not by 468) | ✅ **SIGNED** |
| **AC-B.9** | A target threshold for the backlog | TDD §8.5 / §8.6 (Q-1) | the threshold `PENDING <= 100 AND 0 non-terminal FAILED AND 0 context_overflow AND 0 duplicates` is a **proposal** for the SM; the current UAT snapshot is far above it (PENDING 9.134) | ⛔ **NOT SIGNED** — `Designed` (a proposal, out of the wave's acceptance scope) |
| **AC-B.10** | An explicit `include_worker_findings` flag, default = the old behaviour | **shipped at HEAD** (commit `09b1c7a7`, an ancestor of `2d067094`) + the real-engine tests re-run by QA | the fail-closed gate sits in the dispatcher **before any query** (`dispatchers/search.ts:24-28`); the MCP tool schema at HEAD advertises the flag (`definitions/search.ts:17-22`); the MCP server forwards the raw arguments verbatim (`server/mcpServer.ts:79-87`) ⇒ the gate applies at the exposed boundary; QA re-ran both test files: **2 files / 17 tests passed** (E-6, E-7, E-8, E-9 + the IM-3 leak test, against a **real SQLite** DB and the **real** dispatcher; a rejected request issues **0** DB queries — proved by the counting adapter) | ✅ **SIGNED (mechanism)** — ⛔ the **live MCP transcript** (E-6…E-9 via `tools/call`) could **not** be captured ⇒ see **Q-D-7** (the MCP instances on this machine are stale builds) |
| **AC-B.11** | Session isolation is **not** relaxed | the same commit + the same 17 tests | the mandatory session-shaped prefix `(worker-findings|worker-verdicts|temp-kb)/<uuid>/`; the `source LIKE` clause is **ANDed** and **escaped** (the SQL builder escapes `!`); `WORKER_TASK` stays excluded in every branch; the IM-3 leak test proves that session A never returns session B's rows and that a prefix-less request is rejected | ✅ **SIGNED (mechanism)** — same evidence gap as AC-B.10 (Q-D-7) |
| **AC-B.12** | A metric CLI + an admin-gated metric endpoint | `backend/package.json:61-69` (the shipped aliases) + QA's grep for a route caller | the CLI half is shipped: `npm run kb:backlog:metrics` (+ `drain:plan|apply`, `requeue:plan|apply`, `hash:plan|apply`); the HTTP half `GET /api/v1/enrichment/backlog-metrics` has **no route caller** (`backlog-metrics.ts` is imported only by the metrics module itself) | ✅ **SIGNED (CLI only)** — the HTTP endpoint is **DEFERRED** and is **not** a wave-0' deliverable |
| **AC-B.13** | The R7 dedupe batch (AC-B.13.1 … AC-B.13.5) | QA's read-only UAT probe + the TDD §7.4.5 transcript | **.1** the canonical live duplicate count = **0** (QA probe: 0 duplicate groups over the 8.666 hashed live rows) ✔ · **.2** the scope residual = 0 and the global residual = 712 is **explained** (D28) ✔ (not re-derived by QA — a re-run is a write) · **.3** the blocking index re-verified by QA with the exact partial-unique definition; the `23505` behaviour proof is the TDD-quoted transcript (a real failing INSERT inside a rolled-back transaction) — QA did **not** re-run the failing INSERT (a write, forbidden this round) ⇒ signed from the transcript + the re-verified index · **.4** the data is **real UAT** (`sa4e_db_uat`) ✔ · **.5** the row-count invariant `110.590 → 110.590` is quoted from the transcript; QA's live counter is now **111.171** (other work moved it afterwards) and no deletion is attributable to 468 | ✅ **SIGNED (with the two noted residuals: .2 and .3 not re-executed)** |

### 5.1 The 468 numbers QA re-measured on the live UAT (read-only, 2026-12-17)

| Metric | Value |
|---|---|
| `pending_tasks` rows | **111.171** (PENDING **9.134** · COMPLETED **86.665** · FAILED **15.372**) |
| `pending_tasks` columns | **20** (prod: **17**) ⇒ migration 009 is applied on UAT only |
| live rows with `content_hash <> ''` | **8.666** |
| live rows with an **empty** `content_hash` | **468** (CODE_ENRICHMENT 373 · TAG_ENRICHMENT 95) — all older than 24 h (0 created in the last 24 h) |
| duplicate live groups on the hashed population | **0** |
| rows with `next_attempt_at` in the future | **49** |
| dead-lettered rows | **70** (`duplicate_live` 49 · `symbol_not_found` 20 · `invalid_utf8` 1) — all retained |

---

## 6. D33 conformance — the normative DEV change list (TDD 467 §4.8.3.2, D33-1 … D33-11)

QA checked every item line-by-line against the **shipped code at HEAD** (not against the D33 commit messages). The D33 work in the tree is the 12-file set (10 `.mjs` under `backend/scripts/kb-vector-store/**` + `verify-v6prime.test.ts` + `verify-v6prime-checklist-tristate.test.ts`).

| # | D33 requirement (short) | Shipped code at HEAD (verified by QA) | Verdict |
|---|---|---|---|
| **D33-1** | `V6P_MISMATCH_FLOOR` 0.60 ⇒ **0.30** | `lib/verify/verify-v6prime-floor.mjs:19` → `export const V6P_MISMATCH_FLOOR = 0.30;` — the withdrawn `0.60`/**`0,60`** no longer appears in the shipped code (the only remaining occurrence is a **negative** assertion, `not.toContain('0,60')`, at `verify-v6prime.test.ts:116`) | ✅ |
| **D33-2** | `V6P_RELATIVE_FLOOR_MARGIN` = **0.1** (a new export) | `verify-v6prime-floor.mjs:22` → `= 0.1;` (exported from `verify-v6prime.mjs:26,30`) | ✅ |
| **D33-3** | the new `V6P_CRITERION` text, **verbatim** | `lib/verify/verify-v6prime-criterion.mjs:9` → the criterion string contains **0,30 / 0,10 / 0,90 / 0,95 / 1,96** and is re-exported (`verify-v6prime.mjs:29`) and published in the artefact (`verify-v6prime-artefact.mjs:101` → `criterion: V6P_CRITERION`) | ✅ |
| **D33-4** | `evaluateV6Prime(sample, options)`: read `options.drift.p05/p50`; `relativeFloor = Math.max(V6P_MISMATCH_FLOOR, p05_pop − V6P_RELATIVE_FLOOR_MARGIN)`; `partA` / `partB`; publish the new fields | `verify-v6prime.mjs:84` (`relativeFloorOf(p05Population, V6P_MISMATCH_FLOOR, V6P_RELATIVE_FLOOR_MARGIN)`), `:99-102` (`absolutePassed` + `relativePassed` + `medianPassed` ⇒ part A), `:123` (`state.p50Population >= V6P_MEDIAN_FLOOR` ⇒ part B's anti-collapse guard); the published fields (`p05_pop`, `p50_pop`, `populationPercentiles`, `absoluteFloor`, `floorMargin`, `relativeFloor`, `partA.*`, `partB.*`) are assembled in `verify-v6prime-artefact.mjs:58-82` | ✅ |
| **D33-5** | the populations differ **or** the percentiles are missing ⇒ `passed: null` + the label **"not measured"**, evaluated **before** the part (a) verdict | `verify-v6prime.mjs:41` (`POPULATION_NOT_EVALUABLE`), `:152` ⇒ `{ passed: null, label: 'not measured' }`, `:163` (the unchanged `r_pop` branch); the checklist maps `null` to **"not measured"** and never to a failure (`verify-v6prime-checklist.mjs:28`, `verify-checks.mjs:128,142`) | ✅ |
| **D33-6** | `measureDrift` publishes `p05/p50/min/max/mean` + `percentileMethod: 'PERCENTILE.INC'` + `reembeddedRows` + `percentilesMeasured: true` | `lib/verify/verify-drift-measure.mjs:56-58` (`percentileMethod`, `reembeddedRows: rowCount`, `percentilesMeasured: true`); the artefact confirms `percentileMethod=PERCENTILE.INC`, `reembeddedRows=2010`, `percentilesMeasured=true`, `p05=0.362802`, `p50=0.994678` | ✅ |
| **D33-7** | `verify-vectors.mjs` passes the population percentiles in the `drift` option | `verify-vectors.mjs:141` → `evaluateV6PrimeInRun(reembed, drift)`; the option carries `filter`, `count`, `driftedRate`, `p05`, `p50` (+ `min/max/mean/percentileMethod` — a superset of the v3.1 contract, `verify-v6prime-run.mjs:22-29`) | ✅ |
| **D33-8** | the `V-6-prime` **checklist row** must use the new criterion text — a reader of `checks[]` must never see the withdrawn `0,60` | the checklist row is built from `V6P_CRITERION` (`verify-v6prime-checklist.mjs` → `actual` from the tri-state verdict); QA's grep confirms **no** `0.60`/`0,60` literal remains in the shipped verify code | ✅ |
| **D33-9** | the tests: the **measured** fixture ⇒ PASS; the **wrong-space** fixture ⇒ FAIL on **both** parts; the criterion assertion ⇒ `'0,30'` (+ `'0,10'`); assert the new fields | `src/modules/memory/vector/__tests__/verify-v6prime.test.ts` — the measured fixture (`p05_sample=0.543728`, `p50_sample=0.994488`, `r_s=0.34`, `r_pop=0.4174`, `p05_pop=0.362802`, `p50_pop=0.994678`) and the wrong-space fixture (every cosine ≈ 0.20, `r_pop=1.0`) | ✅ (executed by QA in G-2: 35 files / 307 tests pass) |
| **D33-10** | the tri-state test: the new branch ⇒ `passed: null` ⇒ the row lands in `notMeasured[]` and **never** in `failed[]` | `src/modules/memory/vector/__tests__/verify-v6prime-checklist-tristate.test.ts` | ✅ (executed by QA in G-2/G-3) |
| **D33-11** | **NO CHANGE** to `percentile` / `toleranceBand` and to the suite list — both helpers are reused as they are | `lib/verify/verify-sampling.mjs` untouched by the D33 commits; `check-suite-467.mjs:55` already lists `verify-v6prime.test.ts` | ✅ |

### 6.1 The V-6′ verdict on the real corpus (as published, as re-read by QA)

| Quantity | Value | Source |
|---|---|---|
| `p05_sample` | **0.543728** | `kb-vector-verify-window-14835.report.json` → `v6prime` |
| `p50_sample` | **0.994488** | same |
| `p05_population` | **0.362802** | same (`kb-vector-drift.json`) |
| `p50_population` | **0.994678** | same |
| the absolute floor | **0.30** | D33-1 |
| the relative floor | `max(0.30 ; 0.362802 − 0.10)` = **0.30** | D33-4 |
| `r_s` / `r_pop` | **0.34** / **0.4174** ⇒ \|Δ\| = **0.0774** ≤ the band half-width **0.336689** | TDD §4.8.3.1 (b) |
| the anti-collapse guard | `p50_population = 0.994678 ≥ 0.90` ✔ | D33-4 (part B) |
| **verdict** | **PASS** (`label: "pass"`) — part A ✔, part B ✔ ⇒ the **drift never blocks** | artefact |

### 6.2 The wrong-space case is really detected (the reason D33 existed)

The wrong-space fixture (every cosine ≈ **0.20**, `r_pop = 1.0`) fails **both** parts ⇒ the artefact is **not admissible** ⇒ AC-A.1 / AC-A.4 / AC-A.5 stay unsigned. QA re-ran this through the shipped code in G-2 (**307 tests pass**, including the wrong-space case) — the withdrawn `p05 ≥ 0,60` floor (which sat **above** the measured `p05_pop = 0.362802` and made V-6′ unachievable on its own corpus) is gone.

---

## 7. QA deviations (Q-D-1 … Q-D-8) — reported, **not** repaired

> QA does **not** modify test code, production code or any TDD. Every item below is handed back to its owner (DEV / SA / SM) with the exact, reproducible evidence.

| # | Deviation | Severity | Evidence (reproducible) | Owner / requested action |
|---|---|---|---|---|
| **Q-D-1** | The 467 integration test asserts the **pre-v3.3 drift shape**: `backend/tests/integration/sa4e-467-kb-vector.it.test.ts:90` → `expect(drift.population).toBeGreaterThan(0)`, but the D33 v3.3 contract publishes `population = { filter, count }` (+ `populationRows = 2010`) ⇒ the assertion throws `TypeError: actual value must be number or bigint, received "object"` ⇒ the ticket's own no-silent-skip suite is **RED** (254 executed / **253 passed / 1 failed**). The **production** code is spec-compliant (the API capture returns the object shape and the verifier consumes it). | **MAJOR** (F-1) | the QA gate artefact `C:\Users\ASUS\AppData\Local\Temp\opencode\qa-evidence\kb-vector-suite-467.report.json` + the source line | **DEV**: update the assertion to the v3.3 contract (e.g. `drift.populationRows > 0` / `drift.population.count > 0`) and re-run the suite. **No production change is needed.** |
| **Q-D-2** | The **committed canonical suite evidence is stale**: `documents/SA4E-467/evidence/kb-vector-suite-467.report.json` was measured at **2026-12-17T07:22:45Z** (28 suites / 256 executed / 0 failed) — **before** the D33 commits and before the artefact refresh, ⇒ it no longer describes HEAD. | **MAJOR** (F-2, evidence) | the artefact's `measuredAt` vs the D33 commit dates | **SM/DEV**: re-issue the suite artefact **after** Q-D-1 is fixed; until then the artefact must not be cited as the green proof of HEAD |
| **Q-D-3** | The TDD names a **non-existent npm alias**: TDD 467 (line 1374) states the suite command is `npm run kb:vector:check-suite`, but `backend/package.json` defines no such script (the `kb:vector:*` aliases stop at `kb:vector:benchmark:explain`) ⇒ the real entry point is `node scripts/kb-vector-store/check-suite-467.mjs` (the evidence folder is redirected with `KB_VECTOR_EVIDENCE_DIR`). | MINOR (documentation) | `backend/package.json:46-60` vs TDD 467 line 1374 | **SA**: correct the command in the TDD/runbook |
| **Q-D-4** | The **prod deploy of 467/468 is not a zero-write deploy** (TDD §12.5 says so explicitly): the prod columns/indices are added by the migration. QA's read-only probe confirms prod is still **pre-467/468** (`knowledge_vectors` = 6 legacy columns, `pending_tasks` = 17 legacy columns) ⇒ the wave ships the **mechanism + the UAT state**, **not** a prod rollout. | scope note (no defect) | the prod probe (G-0) vs TDD §12.5 | **SM/DevOps**: the prod rollout (DDL → backfill → REINDEX HNSW → ANALYZE) still needs the chartered backup + maintenance window + operational notice |
| **Q-D-5** | The official benchmark artefact is a **write artefact** (`mode=apply`, 12.000 seeded rows, `corpus.cleanedUp=false`) ⇒ it is **not reproducible by a read-only QA re-run**; QA verified it by re-reading the artefact + probing the final state (2.835 rows). The seed removal happened in the separate T+3-9 cleanup step, which the artefact itself does not record. | traceable (no defect) | `kb-vector-benchmark-apply.report.json` + QA's UAT probe | **SM**: keep the benchmark artefact + the cleanup transcript together as one evidence chain |
| **Q-D-6** | **Two different benchmark numbers exist in the pipeline**: the RUN-LOG's first T+3-5 run reports `ratio_net=8.62` / `ratioServer=14.22` / `recall@10=0.9885`, while the **committed canonical artefact** reports `ratio_net=9.09` / `ratioServer=13.72` / `recall@10=0.9905` (efSearch=80). | MINOR (traceability) | RUN-LOG 2874 vs `kb-vector-benchmark-apply.report.json` | **SM**: the committed artefact is the admissible one (§9.3); this report uses the artefact everywhere |
| **Q-D-7** | **The MCP instances running on this machine are stale builds.** Both listeners (ports **9183** — started 2026-12-17 21:32 local — and **9185** — started 2026-12-16 21:54 local) advertise a **pre-468** `mem_search` schema (properties: `query, limit, tier, type, source_prefix, tags, scope, detail` — **no** `include_worker_findings`, **no** `module`, **no** `include_pending`) and they do **not** trigger the fail-closed rejection (a live call with `include_worker_findings: true` returned results instead of the error). Per the freshness rule QA **did not** use them as evidence ⇒ the **MCP-level** transcript for E-6…E-9 could not be captured. | MINOR (evidence gap) + **ENV note** | the two `tools/list` + `tools/call` probes recorded in the QA notes; the source of truth (`definitions/search.ts:17-22`, `dispatchers/search.ts:24-28`, `server/mcpServer.ts:79-87`) proves the gate applies on the current build | **SM/DEV**: restart the IDE-hosted MCP server so the shipped flag is visible to the agents; the gate itself is already covered by the 17 green tests |
| **Q-D-8** | **TDD 468 §19 is stale vs HEAD**: the status table still says AC-B.10/B.11 = *"Designed — NOT IMPLEMENTED (no `include_worker_findings` occurrence in `backend/src` today)"*. That was true at the v1.3 amend (2026-12-17 **13:12** +07) but the implementation landed later the same day (`09b1c7a7`, **18:39** +07, an ancestor of HEAD) ⇒ the wave's own "what is shipped" table is wrong for 2 ACs. | **MAJOR** (F-3, documentation/traceability) | `documents/SA4E-468/TDD.md:2715-2716` vs commit `09b1c7a7` + the 17 green tests | **SA**: amend TDD 468 §19 to mark AC-B.10/B.11 as **Shipped** (with the E-6…E-9 test references). **QA does not edit a TDD.** |

---

## 8. Defects and findings raised by QA (F-1 … F-6)

| ID | Severity | Priority | Finding | Where | Owner | Action |
|---|---|---|---|---|---|---|
| **F-1** | **MAJOR** | P1 | The 467 integration test asserts the **pre-v3.3 drift shape** (`drift.population` as a number) ⇒ the test throws ⇒ the ticket's own no-silent-skip suite is **RED** (254 executed / 253 passed / **1 failed**). The production behaviour is spec-compliant. | `backend/tests/integration/sa4e-467-kb-vector.it.test.ts:90` | **DEV** | update the assertion to the v3.3 contract (`populationRows` / `population.count`) — **no production change** (Q-D-1) |
| **F-2** | **MAJOR** | P1 | The **canonical suite evidence is stale** (measured 2026-12-17T07:22:45Z, 28/256/0) ⇒ it no longer describes HEAD and must not be cited as the green proof. | `documents/SA4E-467/evidence/kb-vector-suite-467.report.json` | **SM/DEV** | re-issue it **after** F-1 is fixed (Q-D-2) |
| **F-3** | **MAJOR** | P1 | **TDD 468 §19 is stale vs HEAD**: AC-B.10/B.11 are still marked *"Designed — NOT IMPLEMENTED"* although the feature shipped (`09b1c7a7`) and is covered by 17 green tests ⇒ the wave's "what is shipped" table is wrong for 2 ACs. | `documents/SA4E-468/TDD.md:2715-2716` | **SA** | amend §19 → mark AC-B.10/B.11 **Shipped** with the test references (Q-D-8) |
| **F-4** | MINOR | P3 | The two live MCP instances on this machine are **stale builds** (a pre-468 `mem_search` schema; the fail-closed rejection does not trigger) ⇒ the MCP-level transcript for E-6…E-9 cannot be captured, and the shipped flag is invisible to the agents until the server is restarted. | ports 9183 / 9185 (IDE-hosted) | **SM/DEV** | restart the IDE-hosted MCP server; the gate itself is already code-verified + covered by the 17 tests (Q-D-7) |
| **F-5** | MINOR | P3 | `src/engine/map/__tests__/repo-map-service.test.ts` — the perf budget "< 500 ms for 10k files" fails on this machine (**1.239 s** measured in the full run, **510 ms** isolated). The file is **not** in the 467/468 diff ⇒ environment-sensitive, pre-existing. | — | (owning ticket) | fix in its own ticket — **out of the wave's scope** |
| **F-6** | MINOR | P3 | `src/shared/__tests__/per-tool-base-dir.file-tools.test.ts` — TC-310 `drawio_export_png` times out under the parallel full-suite load (a 2.2 s draw.io export) but **passes in isolation** (2,246 ms). Also **not** in the 467/468 diff. | — | (owning ticket) | fix in its own ticket — **out of the wave's scope** |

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

**Defect lifecycle:** New → Open → In Progress → Fixed → Verified → Closed. **QA opened F-1 … F-6 in this round and fixed none of them** (fixing test code / TDDs is outside the QA role). F-1, F-2 and F-3 are the **blocking conditions** of §10.

---

## 9. Residual risks

| # | Risk | Impact | Likelihood | Mitigation / owner |
|---|---|---|---|---|
| **R-1** | The canonical suite artefact still says "256 executed / 0 failed" for a HEAD that is actually **253/254** ⇒ a downstream agent may cite a green proof that no longer holds | a false-green sign-off | Medium | **SM/DEV**: re-issue the artefact (F-2) **before** Wave 1 starts |
| **R-2** | The IDE-hosted MCP server runs a pre-468 build ⇒ the `include_worker_findings` flag is invisible to the agents and the fail-closed rejection does not trigger on that instance | the feature cannot be used until the server is restarted | High (already true today) | **SM/DEV**: restart the server (F-4); the gate is code-verified meanwhile |
| **R-3** | The **drift of 41.74 % (839/2.010)** is **REPORTING-ONLY** ⇒ those 2.010 entries keep a drifted vector for the semantic path | the retrieval quality of the drifted entries is not guaranteed | Medium (by charter) | out of 467 by design (U-18); needs a dedicated re-embed ticket in a later wave |
| **R-4** | The **prod deploy is not a zero-write deploy** (the migration adds the columns + the indices) | a prod write | Certain if deployed | the DPG runbook: validated backup → maintenance window → operational notice → DDL → backfill → **REINDEX HNSW** → ANALYZE (TDD §12.5) |
| **R-5** | The **14.886 `context_overflow` rows** (project `3e268111b055`) remain queued; the knob keeps them OFF by default (the safe default) | the backlog stays large; the enrichment of those entries does not progress | High | the Q-1 threshold decision + a **worker UAT** in a later wave — AC-B.2 is signed at the **mechanism** level only |
| **R-6** | The UAT database lives **inside the prod Postgres instance** ⇒ a UAT mistake can touch prod | prod data | Low (the write guards are triple-gated: `ALLOW_WRITE` + `BACKUP_VERIFIED` + the absence of `ALLOW_PROD`) | QA ran **zero** writes in this round; keep the triple gate mandatory |
| **R-7** | The repo-wide unit suite is **not green at HEAD** (2 environment-sensitive failures outside the diff) | a noisy global CI signal | Medium | fix F-5 / F-6 in their own tickets; they must **not** be attributed to this wave |

---

## 10. Release conditions — what is required before "Wave 0' closed"

**Wave 0' is NOT closed by this round.** The verdict is **APPROVED-CONDITIONED** until the following are closed:

| # | Condition | Owner | Acceptance |
|---|---|---|---|
| **C-1** | **F-1** fixed — the 467 integration assertion matches the D33 v3.3 contract | DEV | `node scripts/kb-vector-store/check-suite-467.mjs` ⇒ **254 executed / 254 passed / 0 failed / 0 skipped** |
| **C-2** | **F-2** closed — the canonical suite artefact re-issued from the green run | SM/DEV | `documents/SA4E-467/evidence/kb-vector-suite-467.report.json` with a `measuredAt` **after** C-1 and 0 failures |
| **C-3** | **F-3** closed — TDD 468 §19 marks AC-B.10/B.11 as **Shipped** | SA | the status table matches the code at HEAD (the commit `09b1c7a7` + the 17 tests) |
| **C-4** *(recommended)* | **F-4** closed — the IDE-hosted MCP server is restarted on the current build | SM/DEV | `tools/list` advertises `include_worker_findings` and a flag-without-prefix call is rejected |

**Then** the verdict becomes **APPROVED (Wave 0' đóng)** and the prod deploy of **1.56.0** may proceed under the DPG runbook (validated backup + maintenance window + operational notice; the rollout adds the columns and rebuilds the HNSW index ⇒ **it is not a zero-write deploy**).

**Version discipline (unchanged by this round):** the version stays **1.56.0**. QA performed **no** tag, **no** push, **no** merge, **no** VSIX publish and **no** version bump; the only file this round writes is this report.

---

## 11. Final verdict

# **APPROVED-CONDITIONED**

**Wave 0' (SA4E-467 + SA4E-468, Epic SA4E-459) is NOT closed.** The *behaviour* of both tickets is signed against real evidence (artefacts + the shipped code + independent re-execution + read-only state probes) — **all 24 acceptance criteria that are in scope are signed**, and the 2 that are not (AC-B.9 and the HTTP half of AC-B.12) are excluded **by the TDD itself**, not by an omission. The three blocking conditions **C-1 / C-2 / C-3** (§10) are documentation- and test-code-level, not runtime defects.

| Dimension | Result |
|---|---|
| Acceptance criteria signed | **AC-A.1, A.1b, A.1c, A.2 … A.10** (12) + **AC-B.1 … AC-B.8, B.10, B.11, B.12 (CLI), B.13** (12) = **24 ACs signed** |
| Acceptance criteria **not** signed (by design) | **AC-B.9** (`Designed` — a proposal for the SM) · the **HTTP half of AC-B.12** (`DEFERRED`) |
| Technical gates re-executed by QA | **8** ⇒ **7 PASS / 1 FAIL** (G-1) + the prod zero-write probe (G-0) PASS |
| D33 items (D33-1 … D33-11) | **11/11 conform** at HEAD |
| Prod write risk | **none** — the prod state is provably untouched (0 rows / 6 legacy columns / 0 HNSW / 17 legacy columns on `pending_tasks`) |
| Blocking findings | **F-1** (test code), **F-2** (stale evidence), **F-3** (TDD 468 §19) |
| Non-blocking findings | F-4 (stale MCP instances — env), F-5 / F-6 (out-of-scope flakes) |

### 11.1 Traceability matrix (QA's own)

| Requirement | Source | Signed by QA | Evidence | Verdict |
|---|---|---|---|---|
| AC-A.1 (migrate + provenance) | TDD 467 §15 | §4 | `kb-vector-migrate-apply.report.json` + the UAT probe | ✅ |
| AC-A.1b (one vector space) | TDD 467 §15 | §4 | the UAT probe + `kb-vector-verify.report.json` | ✅ |
| AC-A.1c (drift measured = 41,74 %) | TDD 467 §15 | §4 | `kb-vector-drift.json` + the live API capture | ✅ |
| AC-A.2 (drain 244) | TDD 467 §15 | §4 | the UAT provenance split + the drain plan artefact | ✅ |
| AC-A.3 / C-A.3-1…4 (HNSW really read) | TDD 467 §15 + §15.1a | §4 | `pg_indexes` + `kb-vector-real-shape-explain.report.json` + `/health` | ✅ |
| AC-A.4 (p95 on ≥ 10k) | TDD 467 §15 | §4 | `kb-vector-benchmark-apply.report.json` (`ratio_net=9.09`) | ✅ |
| AC-A.5 (recall@10) | TDD 467 §15 | §4 | the same artefact (`0.9905` @ ef=80) | ✅ |
| AC-A.6 (graceful degradation) | TDD 467 §15 | §4 | the SQLite fallback suite + `kb-vector-stats.ts` | ✅ |
| AC-A.7 (mismatch skip + log) | TDD 467 §15 | §4 | the model-space / write-guard suites + the verify checks | ✅ |
| AC-A.8 (idempotent migration) | TDD 467 §15 | §4 | the re-apply log + the rollback drill | ✅ |
| AC-A.9 (SQLite parity) | TDD 467 §15 | §4 | the real-SQLite integration suite | ✅ |
| AC-A.10 (tests on a real engine) | TDD 467 §15 | §4 | 28 suites + 307 unit tests + the real-UAT API suite | ✅ (F-1 noted) |
| AC-B.1 (error classification) | TDD 468 §19 | §5 | `decideDeadLetter` + the on-read histogram + the UAT class counts | ✅ (mechanism) |
| AC-B.2 (context-overflow root cause) | TDD 468 §19 | §5 | the knob proof (15.040 / 14.886 / 154 / 0 LLM) | ✅ (mechanism only) |
| AC-B.3 (no deletion) | TDD 468 §19 | §5 | 0 `DELETE` in the 468 scripts + the retained dead-lettered rows | ✅ |
| AC-B.4 (dedupe on the canonical hash) | TDD 468 §19 | §5 | the index definition + 8.666 hashed rows + 0 duplicate groups | ✅ |
| AC-B.5 (backoff) | TDD 468 §19 | §5 | `next_attempt_at` + the claim gate + the index | ✅ |
| AC-B.6 (dead-letter keeps the row) | TDD 468 §19 | §5 | `markDeadLettered` + the 70 retained rows | ✅ |
| AC-B.7 (bounded drain runner) | TDD 468 §19 | §5 | the UAT drain (0 mutation, 0 LLM) | ✅ (runner) |
| AC-B.8 (467 tasks untouched) | TDD 468 §19 | §5 | `BACKLOG_TASK_TYPES` + the VECTOR_EMBEDDING queue (3.416/0) | ✅ |
| AC-B.9 (target threshold) | TDD 468 §19 | §5 | TDD §8.5 (a proposal) | ⛔ not signed (by design) |
| AC-B.10 (the opt-in flag) | TDD 468 §19 | §5 | commit `09b1c7a7` + 17/17 tests (E-6…E-9, IM-3) | ✅ (mechanism; F-4) |
| AC-B.11 (session isolation) | TDD 468 §19 | §5 | the same tests + the escaped ANDed `LIKE` | ✅ (mechanism; F-4) |
| AC-B.12 (metric CLI + endpoint) | TDD 468 §19 | §5 | the npm aliases + the absent route caller | ✅ CLI only |
| AC-B.13 (the R7 dedupe batch) | TDD 468 §7.4.5 | §5 | the index + 0 duplicates + the TDD transcript | ✅ (2 residuals noted) |
| D33-1 … D33-11 | TDD 467 §4.8.3.2 | §6 | the shipped code at HEAD | ✅ 11/11 |
| The prod zero-write invariant | the Wave 0' charter | §3 (G-0) | QA's read-only prod probe | ✅ |
| The shared-tree safety (the other session's commit stays reachable) | the Wave 0' charter | §3 (G-8) | `git merge-base --is-ancestor fcb99842 HEAD` → 0 | ✅ |

### 11.2 Evidence index (read-only, as re-read by QA on 2026-12-17)

| Artefact | What it proves |
|---|---|
| `documents/SA4E-467/evidence/kb-vector-migrate-apply.report.json` · `kb-vector-migrate-reapply-after-rollback.log` · `kb-vector-rollback-drill-d2a.json` | the migration, its idempotency, the scoped rollback |
| `documents/SA4E-467/evidence/kb-vector-benchmark-apply.report.json` | the official benchmark (gates g1…g4, `ratio_net=9.09`, `ratioServer=13.72`, the recall sweep, the ANN/exact EXPLAIN) |
| `documents/SA4E-467/evidence/kb-vector-verify-window-14835.report.json` | the 14.835-row window (`failed[]` empty, `notMeasured[]` empty, V-6′ PASS) |
| `documents/SA4E-467/evidence/kb-vector-verify.report.json` | the final 2.835-row state (`failed[]` empty, `notMeasured[]` empty) |
| `documents/SA4E-467/evidence/kb-vector-drift.json` | the drift block in the v3.3 shape (`population{filter,count}` + `populationRows=2010`, p05/p50, PERCENTILE.INC) |
| `documents/SA4E-467/evidence/kb-vector-real-shape-explain.report.json` | the **real** query shape on the ≥10k corpus (the JOIN + the HNSW index scan) |
| `documents/SA4E-467/evidence/kb-vector-api-evidence.json` | the **live** `/api/v1/kb/vector/stats` + `/health` capture (and the 401) |
| `documents/SA4E-467/evidence/kb-vector-suite-467.report.json` | ⛔ **stale** (F-2) — the canonical suite proof must be re-issued |
| `documents/KB-RAG-PIPELINE/RUN-LOG.md:2862-2864` | the 468 drain, the knob proof, the prod zero-write invariant (read-only reference) |
| `C:\Users\ASUS\AppData\Local\Temp\opencode\qa-evidence\` | QA's own gate artefacts (never written under `documents/SA4E-467/evidence/`) |

### 11.3 QA's compliance statement

- **KB-first**: done before any conclusion (the lessons `SA4E-459/sa-tdd-467-v3-3`, `sm-runbook-t3-prod-reverify`, `sm-drain-468-knob-proof`, `ta-review-468-r1`).
- **Artefact-first**: every number in this report comes from a committed artefact, the shipped code, or a read-only probe re-run by QA on 2026-12-17 — none is quoted from a DEV/SM summary alone.
- **No forbidden command**: no `migrate:*`, no `drain:*`, no `benchmark:apply`, no `rollback:*`, no `db:uat:*` write, no `db:backup`; no `docker compose down -v`, no `volume rm`, no `prune`, no `docker rm -f sa4e-postgres`. **Zero DB writes** were executed in this round.
- **Scope discipline**: the **only** file this round writes is `documents/SA4E-467/TEST-REPORT.md`. No TDD, no source, no test, no canonical evidence, no `documents/KB-RAG-PIPELINE/**`, no `documents/SA4E-454/**`, no `documents/SA4E-445/**`, no `extension/**`.
- **Shared tree**: ~240 dirty paths pre-existed; **none** were staged, reset or modified by QA. The commit uses an **explicit pathspec** and `git diff --cached` is verified **empty** after it.

---

**Signed:** QA Agent · 2026-12-17 · baseline HEAD `2d067094` · version `1.56.0`
**Verdict:** **APPROVED-CONDITIONED** — the conditions **C-1 / C-2 / C-3** of §10 are open.
