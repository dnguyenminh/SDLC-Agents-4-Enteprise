# Technical Design Document (TDD)

## KB Vector Store v2 — SA4E-467: pgvector/HNSW ANN Index + Migrate Legacy Vectors + Drain VECTOR_EMBEDDING

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-467 |
| Title | [P0] KB Vector Store v2: Migrate 2.591 Vector Cũ + pgvector/HNSW ANN Index + Drain VECTOR_EMBEDDING |
| Author | SA Agent (Solution Architect) |
| Version | **3.3 (amendment round 6 — BLOCKER #2 closed: the V-6′ mismatch floor was an UNMEASURED assumption ⇒ the criterion was unachievable on its own corpus; V-6′ is re-specified as a drift-invariant relative floor + the absolute anti-collapse anchor — spec-only, the charter is untouched)** |
| Date | 2026-12-17 |
| Status | **Amended (v3.3)** — for SM / DEV / QA re-review. **v3.3 is a SPEC-ONLY amendment (round 6) that closes BLOCKER #2 — the V-6′ mismatch floor of v3.1 (`p05 ≥ 0,60`) was an UNMEASURED assumption ⇒ it sat above the measured `p05_pop = 0,362802` ⇒ V-6′ was unachievable on its own corpus ⇒ the chartered drift blocked (the real T+3-6 run: `failed: ["V-6-prime"]`).** **D33 (BLOCKER) re-specifies V-6′ as a drift-invariant criterion:** (a) `p05_sample ≥ max(0,30 ; p05_population − 0,10)` **AND** `p50_sample ≥ 0,90`; (b) `\|r_s − r_pop\| ≤ 0,20 + 1,96·√(r_pop(1−r_pop)/n)` (**unchanged**) **AND** the **NEW anti-collapse guard** `p50_population ≥ 0,90`; (c) V-10 stays **REPORTING-ONLY** and V-5 / V-9 / V-1d / V-2 / V-11 are unchanged. **The verdict on the real corpus: V-6′ PASSES** (`0,543728 ≥ 0,30` · `0,994488 ≥ 0,90` · `0,0774 ≤ 0,336689` · `0,994678 ≥ 0,90`) ⇒ **the drift never blocks**; **the wrong-space double detection is now REAL** (both parts fail ⇒ `failed: ["V-6-prime"]` ⇒ the artefact is **not admissible** ⇒ AC-A.1 / AC-A.4 / AC-A.5 stay unsigned). **The charter is UNTOUCHED** (§4.6.1b · §9.3 S-7 · AC-A.1c = **839/2.010 = 41,74 %** · U-18 · R-18 · P-1…P-9 · the T+3-10 thresholds). **The v3.1 / v3.2 structure was verified PASS by the SM** (`15552493`): V-6′ (D19) ✅ · V-5 float32 (D21) ✅ · drain scope+budget (D24) ✅ · one measurement protocol (D25) ✅ · the pinned population (D26) ✅ · S-3…S-6 ✅ · the M1…M10 backlog ✅ · **D30/D31/D32 (v3.2) ✅** · the charter intact ✅. **v3.3 adds §4.8.3.2 — the normative DEV change list (D33-1…D33-11, one DEV round).** |
| Epic | SA4E-459 (KB RAG Production) — Wave 0' |
| Parent plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §3.5.3, §6, §8 |
| Parallel ticket | SA4E-468 (Backlog Drain + Corpus Visibility) — ownership matrix §5.6 |
| Baseline source | Read-only measurement on prod PostgreSQL `sa4e_db` — see §3 |
| Diagrams | **None by SM instruction** (no draw.io, no Mermaid) — tables/text only |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | SA Agent – Solution Architect | Create document |
| Peer Reviewer | SM Agent – Scrum Master | Review, approve schema + threshold decisions |
| Peer Reviewer | DEV Agent | Implementation feasibility review of §5 / §6 |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-16 | SA Agent | Initial delta TDD. Replaces the assumptions in IMPLEMENTATION_PLAN.md §3.5.3 with read-only measured reality (prod `sa4e_db`, 2026-12-16). |
| **2.0** | **2026-12-16** | **SA Agent** | **Amendment — 7 repair groups after the TA review (`CHANGES_REQUESTED`, 32 gaps) + the SM's independent verification of the DEV commit `553c7076`.** N1 CLI `tsx` (§4.8.1) · N2 rollback scope + D-2 (§4.8.4) · N3 the 5 new env vars (§12.1) · N4 G-1 / protocol P-1…P-9 / query set / artefact contract / escape clause (§9.3) · N5 V-1 / V-5 / V-6 + the new V-11 (§4.8.3) · N6 the API contract + the re-embed & drain rules + the DDL order (§6.1, §6.2, §10.2, §4.3, §4.6.5, §7.2a, §12.5) · N7 the AC-A.3 sign-off criterion + the admin static-analysis risk + the prod-rollout (DDL-at-startup) risk (§15, §4.5, §5.1, §12.5, §14.1). See the amendment summary below. |
| **3.0** | **2026-12-17** | **SA Agent** | **Amendment round 3 — 7 repair groups after the TA review round 2 (`CHANGES_REQUESTED`, narrow: 25/32 gaps FIXED, 6 PARTIAL, 1 NOT FIXED + 2 new findings).** **G-1** the error code is the code's own — `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` (the TDD's `KB_VECTOR_CONTENT_HASH_UNAVAILABLE` is **retired**): feature-detect of `pending_tasks.content_hash`, abort **before** the first write ⇒ zero-write (§4.6.5 R-2, §7.2a RE-A-2 / RE-A-6, §5.6.5, §12.5). **G-2** RE-A-2 is **enumerated over EXACTLY THREE write paths** — (a) the migration backfill `applyRows` (the guard runs **before the first write**), (b) the drain / batch writer (keep the existing guard), (c) the **live writer `persistLiveEmbedding`** (compare the `modelId` with the **distinct model of the searchable corpus** ⇒ mismatch ⇒ **quarantine (no write)** + `warn` + `skipped.model_mismatch` + `KB_VECTOR_MODEL_MISMATCH`); `deriveLiveProvenance` extended to exclude **every** model other than the `ACTIVE_MODEL`; the acceptance = **an integration test per path — a mismatch ⇒ ZERO WRITE** (§4.6.5, §7.2a RE-A-2, §5.6.1). **G-3** the **artefact contract** gains `corpus.seededRows` + `corpus.cleanedUp`, the **evidence-acceptance rule** (`gates.passed === true` AND `provisional === false` AND `staleRows === 0` ⇒ otherwise **engineering data only**), and the **V-7 reader** reads the **M4** `explain` schema (`explain.ann.usesIndex` + `explain.exact.usesSeqScan`) and **rejects** a legacy artefact with `KB_VECTOR_V7_PROOF_INVALID` — the legacy `kb-vector-benchmark-apply.report.json` (false G-1 `g1:true` with `stale:581`, the pre-M4 `explain`, the pre-P-1…P-9 protocol) has **no evidentiary value** for AC-A.4/A.5, it is *orienting* only (§9.3.4, §4.8.3 V-7). **G-4** the protocol gains **P-6a** (the ANN arm's plan is **pinned** with `SET LOCAL enable_seqscan = off`, the plan published **per `ef_search`**), **P-4a** (the client timer is **sub-millisecond** — `performance.now()`, **never** `Date.now()`) and **P-8a** (the **server-side `Execution Time`** of both arms is published and the **server-side ratio is a co-primary metric**) (§9.3.1, §9.3 metric table). **G-5** the **reason** is **corrected** (the TA corrected the SM's record): at ~2,000 rows the **plan choice depends on the query shape** (the benchmark's ANN arm chose `Index Scan using idx_kv_embedding_hnsw`, `usesIndex:true`, server `Execution Time 0,652 ms`, while the same shape in `verify-vectors` chose a `Seq Scan`) ⇒ **below 10,000 rows the latency ratio is not interpretable** (unstable plan + the protocol floor + the 1 ms quantisation) — **NOT "the index is not used"**; the interim artefact shows `ratio_raw=2`, `ratio_net=3`, `bootstrap95CI=[2,33; 3,00]` while the **server-side** ratio was already **7,93×** ⇒ the defect was in the **client-side measurement + the corpus size**, not in HNSW (§0 D-4, §9.3, §9.3.1, §9.3 S-4, §9.3.3 QS-B). **G-6** the **startup-ensure does NOT create the extension** (⇒ a missing `vector` ⇒ **fail loudly** with `KB_VECTOR_EXTENSION_MISSING`) and **does NOT create the HNSW index** ⇒ the index is built / rebuilt by the **migrate / backfill script** in the order *columns → backfill → build/REINDEX HNSW → ANALYZE*; the prod runbook carries a **mandatory REINDEX after the backfill** with the **SM gate** (a validated backup + a maintenance window + an operational notice); **the prod deploy is still NOT a zero-write deploy** (it still adds the columns / the provenance columns) (§4.3, §4.8.2.1 P-3, §12.2, §12.5). **G-7** the **official AC measurement chain (T+3)** is written **verbatim** (the CLI contract K1/K2/K3 — no `npm run x -- --flag`): seed **12,000** real-ONNX synthetic chunks (recipe A, PRNG seed `20261216`) + the **2,591**-row real corpus ⇒ **14,591** searchable rows → rebuild the HNSW + `ANALYZE` → measure under **P-1…P-9** **without** `KB_VECTOR_BENCH_INTERIM` (⇒ G-1 must pass, else `KB_VECTOR_BENCH_STALE_CORPUS`) → **QS-A** (latency verdict) + **QS-B** (ranking only, `notMeaningful:true`) → **capture the EXPLAIN of the REAL query shape WITH the `JOIN knowledge_entries`** in the **same** run on ≥ 10,000 rows (**C-A.3-2** — the stored single-table EXPLAIN is insufficient) → cleanup / keep-seed **declared in the artefact** → the verdict thresholds (`ratio_net ≥ 5×` at the chosen `ef_search`, `recall@10 ≥ 0,95`, per-query min ≥ 0,80, the bootstrap CI lower bound ≥ 4,0×) → the **escape clause** (a quantified reason · the **100,000-chunk** UAT alternative with its thresholds and its cost ≈ 67 min CPU + ≈ 154 MB vectors + ≈ 55 MB HNSW · the explicit limits) → **T+3 runs AFTER slice C of 468** → **measure once**: if `ratio_net < 5×` go **straight** to the 100k alternative (§12.5 T+3, §15.1a C-A.3-2). **Plus the "Ngoài ra" notes:** `re-embed-guards.ts` becomes **dead code** (the drain is the **canonical re-embed path**, the model-space guard is **relocated** to `model-space-guard.ts`, not removed) · the timeout **rejects without cancelling** the server-side query (**accepted**, `pg_cancel_backend` not required at this step) · the **size gate must cover `backend/scripts/**/*.mjs`** (≤ 200) (§14.2 C-5, §7.4, §16 U-21). |
| **3.1** | **2026-12-17** | **SA Agent** | **Amendment round 4 — closes the 5 **spec** findings of the TA review of **batch 3** (the code was already approved: F1…F10 10/10 PASS · R1…R7 7/7 PASS · **0 code BLOCKER/MAJOR**) and records the 10 **code MINOR** findings as the normative **DEV batch-4 backlog**. **S-1 / D19 (BLOCKER) — V-6 is UNACHIEVABLE ⇒ the criterion is re-specified as V-6′** (a **drift-invariant** gate: (a) the mismatch floor `p05(cosine) ≥ 0,60` **AND** `median(cosine) ≥ 0,90`; (b) the **drift self-consistency** `\|r_s − r_pop\| ≤ 0,20 + 1,96·√(r_pop(1−r_pop)/n)`; (c) V-10 stays **REPORTING-ONLY** and the hard gates **V-5 / V-9 / V-1d / V-2 / V-11** are unchanged) — the reason: V-6 and V-10 measure the **same** quantity (`cosine(stored, fresh_onnx(current text))`), the population drift is **41,74 %** ⇒ a 50-row stratified sample contains **≈17** rows below 0,95 ⇒ V-6 could **never** pass on the corpus it measures, which contradicts the charter (the drift never blocks; the 2,010 are **not** re-embedded in 467 — U-18) (§4.8.3, §4.8.3.1, §9.3, §9.3.1, §12.5). **S-2 / D21 (MAJOR) — V-5 is re-specified** as a normative **float32 byte-identity over the whole population** (exact float32 comparison, `Math.fround`), **not** the SQL `embedding::bytea <> vector` — that cast **does not exist** on pgvector 0.8.2 (measured: `pg_cast` with `castsource='vector'` = `{vector, real[], halfvec, sparsevec}`; `SELECT '[1,2]'::vector::bytea` ⇒ **ERROR `cannot cast type vector to bytea`**) ⇒ the DEV substitution (`verify-population.mjs:40-84` + `verify-checks.mjs:61-80`) is confirmed as the **normative** form; V-5b stays as a secondary check (§4.8.3). **D24 (MAJOR) — the drain gets an EXPLICIT SCOPE + BUDGET** (`KB_VECTOR_DRAIN_SCOPE=all\|stale`): `scope=stale` claims **only** the tasks the re-enqueue created (discriminator `content_hash <> ''` — **244/244** old tasks carry `content_hash=''`, the 581 re-enqueued tasks carry the sha256 of the current text), the budget in `scope=stale` is **`KB_VECTOR_LIMIT=1000`** (≥ the 581 stale rows) instead of the default 244, the report publishes `scope` / `limit` / `candidates` (per scope) / `budgetExhausted`, the drain **never** claims a task with `next_attempt_at > now()` (the 468 backoff), and an invalid scope/budget **aborts before the first write** (zero-write). **Without this, T+3-3 ate its whole 244 budget on the 244 OLD tasks (ORDER BY `created_at ASC`) ⇒ the 581 re-embed rows were never processed ⇒ the T+3-3 gate FAILed and the benchmark REFUSED (`KB_VECTOR_BENCH_STALE_CORPUS`)** (§11.5, §12.1, §12.5). **D25 (MAJOR) — ONE corpus protocol**: the **official measurement window (T+3) contains ONLY the 581 re-embed tasks** ⇒ `expectedTotal = 2,591` and the measured corpus = **2,591 + 12,000 = 14,591**; the drain of the 244 (AC-A.2) is **separate evidence outside the window**; if the 244-drain has **already** run ⇒ `expectedTotal = 2,835` and the corpus = **14,835** — and every run publishes the **measured** corpus (`corpus.seededRows` + the measured searchable total), never a hardcoded "14,591" outside the T+3 context; the **2 tasks carrying a stale text** (entries 653486 / 653498) are refused by the drain (the payload text must hash-match the entry's current text) ⇒ no false-green `live_onnx` label (§12.4 FV-4, §12.5). **D26 (MAJOR) — the V-6′ population is PINNED** to the V-10 population (`provenance_source='legacy_bytea_converted'` ∧ `embedding IS NOT NULL` ∧ `needs_reindex=false` = **2,010**) because V-6′ and V-10 must measure **the same population** (the 581 freshly re-embedded rows have `cosine ≈ 1` by construction and would dilute `r_s`) ⇒ the artefact publishes `population:{filter,count}` for **both sides** (V-6′ and V-10); the alternative (re-defining V-10 over the 2,591 ⇒ the drift rate becomes 839/2,591 = **32,38 %**) is **REJECTED** because it breaks the chartered **AC-A.1c** number 41,74 % (§4.8.3.1, §14.1 R-18/R-19). **S-3 (spec MINOR)** — the startup-ensure **degrades** (`KB_VECTOR_EXTENSION_MISSING` **logged** + the exact-scan fallback; the server **still boots**) — the TDD's earlier *"a hard startup failure"* did not match the code (`kb-vector-schema-ensure.ts:28-30,41-44`) (§4.8.2.1 P-3, §12.2). **S-4 (spec MINOR)** — a **hard invariant**: **both** read paths (ANN **and** the exact-scan fallback) filter `needs_reindex = false` **AND** `model = activeModel` — the exact fallback reads the **bytea** column and would otherwise score the 581 hash-space rows in the wrong space (§4.9 Q-1/Q-2, §9.2). **S-5 (spec MINOR)** — `expectedTotal` is **per phase** (2,591 / 2,835) (§4.8.3 V-1, §12.4 FV-4). **S-6 (spec MINOR)** — the **official V-7 artefact** is named and the reader's **env override** is specified (`KB_VECTOR_V7_ARTIFACT`) — the reader reads **exactly one** file name today (`verify-explain.mjs:30`) ⇒ a run-labelled artefact was never read (§4.8.3 V-7, §9.3.4). **Backlog (not a code change here)** — the 10 **code MINOR** findings (M1…M10) are recorded normatively in **§14.4** for **DEV batch 4**; they do **not** extend the TA loop (the 467 charter allows exactly **one** TA round for batch 3). |
| **3.2** | **2026-12-17** | **SA Agent** | **Amendment round 5 — closes the 3 findings the SM raised after reading the SHIPPED drain code (the v3.1 structure was verified **PASS**).** **D30 (MAJOR) — the stale-text task now has a SPECIFIED TERMINAL STATE.** The v3.1 §11.5.1 specified only *"the task is NOT embedded; it is counted as `skipped.stale_text` … the task remains claimable later"* ⇒ **no terminal state** ⇒ against the shipped code (`claim` sets `status='PROCESSING'` — `drain-tasks.mjs:31-36`; `selectCandidates` selects **only** `status='PENDING'` — `:16-25`; `processOne` has **no** skip branch — `:54-101`) a skipped task would stay **`PROCESSING` forever**: invisible to the next drain **and** to FV-7, yet satisfying **neither** 467-D-1 (*"PENDING = 0 **or** every remaining row has `dead_lettered_at`"*) **nor** 467-D-2 (*"every entry that had a `VECTOR_EMBEDDING` task has a `knowledge_vectors` row"*) ⇒ **3 acceptance criteria became undecidable**. ⇒ **v3.2 chooses option (c) — embed the entry's CURRENT text** (§11.5.1a): the drain loads the current text (recipe A, §4.6.1c), compares `sha256(payload.text)` with `sha256(currentText)`; **equal** ⇒ embed `payload.text` (the v3.0 behaviour); **different** ⇒ embed **`currentText`** ⇒ the vector never describes a stale text (the false green is closed), `knowledge_vectors.content_hash` = `sha256(currentText)` (traceable), and the task ends **`COMPLETED`** ⇒ **FV-7 ✔ · 467-D-1 ✔ · 467-D-2 ✔ · 467-D-3 ✔** with **no change to any acceptance criterion**. The fallback uses the **existing 468 taxonomy** (`entry_not_found` / `invalid_payload` — `dead-letter.ts:44,46,65,66`) ⇒ **NO new error class and NO amendment to the SA4E-468 TDD**. A **no-orphan `PROCESSING`** invariant is added for **every** branch. The report gains **`payloadStale`** + **`payloadStaleRows[]`** (`{taskId, entry_id, payloadLen, currentLen, payloadHashPrefix, currentHashPrefix}`) ⇒ the 2 known rows (`653486` / `653498`) are the **expected proof that the guard works**. **D31 (LOW) — ONE canonical recipe A + ONE source of truth for the re-enqueue hash** (§4.6.1c): the canonical form is the **shipped helper** `buildEmbeddingText(summary, content)` (`backend/src/modules/memory/vector/provenance.ts:58-63`, `EMBEDDING_TEXT_LIMIT = 4000`); the **equivalent SQL** is `left(coalesce(e.summary,'') \|\| ' ' \|\| coalesce(e.content,''), 4000)` (the shipped `concat_ws` form is equivalent **iff both columns are NOT NULL**); `requeueStale` MUST compute the `content_hash` from **the same text** it puts in the payload ⇒ the invariant **`pending_tasks.content_hash` = `sha256(payload.text)` = `knowledge_vectors.content_hash`**. **Measured**: **0 / 2,591** mismatch (`summary_null = 0`, `content_null = 0`, `summary_empty = 0`, `content_empty = 0`) and **0 / 244** divergence ⇒ a **latent** risk, not a materialised one. **D32 (LOW) — the ordering is a PRECONDITION** (§12.5.1): `migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1` **MUST** run **before** `drain:apply` with `KB_VECTOR_DRAIN_SCOPE=stale` + `KB_VECTOR_LIMIT=1000`; a `scope=stale` drain **before** the re-enqueue is a **no-op** (HI-4) ⇒ the report shows **`candidates.stale = 0`**; the **verifiable precondition** is the read-only `SELECT count(*) FROM pending_tasks WHERE task_type='VECTOR_EMBEDDING' AND content_hash <> ''` = **581**. **Number correction (D30):** the corpus after the drain of the 244 is **2,835** (not 2,833) and the official-window corpus is **14,835** (not 14,833) ⇒ the figures 2,833 / 14,833 are **withdrawn** (the v3.1 text is kept, marked `SUPERSEDED (v3.1)`). **Charter unchanged.** |
| **3.3** | **2026-12-17** | **SA Agent** | **Amendment round 6 — closes BLOCKER #2 (a SPEC defect in v3.1's V-6′ mismatch floor). Spec-only — NO code change, NO charter change.** **THE DEFECT:** the v3.1 floor **`p05(cosine) ≥ 0,60`** was an **unmeasured assumption** ⇒ the measurement on the **pinned population** (2.010 rows, one run, the same recipe `summary_content_4000`, the same model) says **`p05_pop = 0,362802`** and the **sample** says **`p05_sample = 0,543728`** ⇒ the floor sat **above** the population's own tail ⇒ it could not distinguish a **drift** tail from a **wrong-space** tail ⇒ **V-6′ was unachievable on its own corpus** ⇒ the real T+3-6 run (2026-12-17, UAT `sa4e_db_uat`) produced **`failed: ["V-6-prime"]`** ⇒ the **chartered** drift blocked ⇒ a direct violation of *"the drift never blocks"* (§9.3 S-7 · AC-A.1c · U-18). **THE v3.1 CLAIM WAS ALSO STRUCTURALLY FALSE:** the detection argument said *"part (b) fails under a wrong space because `r_pop` keeps the intrinsic drift level"* ⇒ **FALSE** — `r_s` and `r_pop` share the **same** stored vectors and the **same** fresh embeddings ⇒ a corpus-wide collapse moves **both** to ≈1 ⇒ `\|r_s − r_pop\| ≈ 0` ⇒ part (b) did **not** fail ⇒ the charter's *double detection* was **not** real. **THE v3.3 CRITERION (D33):** (a) **`p05_sample ≥ max(0,30 ; p05_population − 0,10)`** **AND** **`p50_sample ≥ 0,90`**; (b) **`\|r_s − r_pop\| ≤ 0,20 + 1,96·√(r_pop(1−r_pop)/n)`** (**unchanged**) **AND** the **NEW anti-collapse guard `p50_population ≥ 0,90`**; (c) **V-10 stays REPORTING-ONLY** and V-5 / V-9 / V-1d / V-2 / V-11 are unchanged (**the `failed[]` / `notMeasured[]` mechanism — F-9/F-10 — is untouched**). **THE `max` IS MANDATORY (never a `min`)** — a `min` would let the population's level *relax* the floor ⇒ a wrong space would pass ⇒ vacuous. **THE VERDICT ON THE REAL CORPUS: V-6′ PASSES** — `p05_sample = 0,543728 ≥ max(0,30 ; 0,262802) = 0,30` (margin **0,243728**) · `p50_sample = 0,994488 ≥ 0,90` · `\|0,34 − 0,4174\| = 0,0774 ≤ 0,336689` · `p50_pop = 0,994678 ≥ 0,90` (**provable**: only 41,74 % of the rows are below 0,95 ⇒ 58,26 % are ≥ 0,95 ⇒ the population's median is ≥ 0,95) ⇒ **the drift does NOT block**. **THE WRONG-SPACE DOUBLE DETECTION IS NOW REAL:** every cosine ≈ 0,20 ⇒ (a) fails (`0,20 < 0,30` **and** `0,20 < 0,90`) **and** (b) fails on the guard (`p50_pop = 0,20 < 0,90`) ⇒ `failed: ["V-6-prime"]` ⇒ the artefact is **not admissible** ⇒ AC-A.1 / AC-A.4 / AC-A.5 stay **unsigned**. **THE CALIBRATION:** the absolute floor `0,30` is **0,062802** below the measured `p05_pop` and **0,10 above** the wrong-space level 0,20 (≈ 5,9σ above the theoretical σ = 0,0511); the relative margin `0,10` comes from the ladder's measured upward bias (**+0,18092614**). **THE REJECTED ALTERNATIVES (recorded, §4.8.3.1):** `0,35` (margin only 0,0128) · `≥ 0,40` (the population would fail its own gate) · the population's `p05` as a floor (breaks at a ≈ +2 % relative drift increase ⇒ violates the charter) · **REPORTING-ONLY** (deletes the detection power) · dropping part (b) (deletes the detection power) · a **relative-only** floor (**vacuous** against a wrong space). **WHAT ELSE CHANGED:** §4.8.3.1's expectation + failure tables, the artefact contract (the **new** published fields `p05_pop` · `p50_pop` · `populationPercentiles` · `absoluteFloor` · `floorMargin` · `relativeFloor` · `partA.absolutePassed` · `partA.relativePassed` · `partB.antiCollapseMedian` · `partB.antiCollapsePassed` + the new `criterion` string naming `0,30` / `0,10` / `0,90` / `0,95` / `1,96`), the **M-9** fixture (it now mirrors the measured distribution — the v3.1 fixture asserted an unachievable expectation), the **normative DEV change list §4.8.3.2 (D33-1…D33-11, one DEV round)**, §12.5's T+3-6 row + the **stop conditions** + the **admissibility** condition #7 (`failed: ["V-6-prime"]` ⇒ **not admissible** ⇒ AC-A.4/A.5 unsigned), §9.3's S-7 + the V-6′ metric row + the report contract, §15's evidence status, and **two new risks — R-20** (a floor that is not backed by a measurement on the pinned population ⇒ a criterion can be unachievable on its own corpus) **and R-21** (a purely **relative** floor is vacuous against a wrong model/space ⇒ any relative floor MUST be paired with an **absolute sanity floor**). **UNCHANGED (the charter):** AC-A.1c = **839 / 2.010 = 41,74 %** (the `r_pop` of V-6′, same run, same population) · U-18 (the 2.010 are **not** re-embedded) · R-18 (the pinned population + `populationsMatch` + `population{filter,count}` on **both** sides) · §9.3 S-7 · P-1…P-9 · the T+3-10 thresholds (`ratio_net ≥ 5×` · `recall@10 ≥ 0,95` · per-query ≥ 0,80 · CI ≥ 4,0×). **The v3.0 / v3.1 / v3.2 passages are KEPT and marked `SUPERSEDED (v3.0)` / `(v3.1)` / `(v3.2)`.** |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the technical design in this TDD |
| | ☐ I agree and confirm the technical design in this TDD |

---

## 0. Delta Summary — corrections against the IMPLEMENTATION_PLAN assumptions

The parent plan (§3.5.3) and the Jira description embed seven assumptions that direct measurement on prod `sa4e_db` (read-only SELECT, 2026-12-16) proves false or incomplete. This TDD is the **delta**: it keeps the ticket scope but replaces the wrong premises.

| # | Assumption in plan / Jira | Measured reality (2026-12-16) | TDD decision | Section |
|---|---------------------------|-------------------------------|--------------|---------|
| D-1 | *"backend là hash-fallback ⇒ `needs_reindex=true` ⇒ skip theo AC-A.7"* (IMPLEMENTATION_PLAN.md:886) | **PARTIALLY FALSE — corrected 2026-12-16 ~13:40 by the SM's full-population audit** (`documents/KB-RAG-PIPELINE/evidence/legacy-vector-provenance-audit.md`). The earlier SA conclusion ("400/400 sampled mixed-sign ⇒ 0/400 hash ⇒ 2.591/2.591 migratable, 0 skipped") was **sourced from a 400-row sample that fell entirely inside the ONNX group** — it was **not** representative. The **full 2,591-row** measurement splits the corpus into **2.010 ONNX (77.6 %)** and **581 hash (22.4 %)**. The hash group is proven by: **0/581** rows with a negative component (the hash backend emits only non-negative values, `HashEmbeddingBackend.ts:22-25`), L2 norm **exactly 1.0000000**, mean component **0.04412** vs the theoretical **0.0442**, max component **0.09586**, and a mean pairwise cosine of **0.7498 ≈ E[cos]=0.75** for two independent sin-hash vectors (the ONNX group's pairwise cosine is **0.5129**). | The **verdict function (§4.6.2) is unchanged and correct** — it skips the hash signature ⇒ the runtime behaviour is already right. What changes is the **measured outcome**: **2.010 rows migrate** as ONNX (`backend_kind='onnx'`, `needs_reindex=false`) and **581 rows are skipped** (`backend_kind='hash'`, `model='sin-hash-fallback'`, `needs_reindex=true`, `provenance_source='legacy_bytea_hash_space'`), then a **real ONNX re-embed pass** re-enqueues and re-embeds the 581 so the corpus ends with **2.591 rows in one vector space** (§4.6.4, §4.6.5). | §4.6, §4.6.4, §4.6.5 |
| D-2 | Plan assumed the existing `knowledge_vectors` UPSERT works on PostgreSQL | **FALSE (newly measured).** PG `knowledge_vectors` has **no UNIQUE on `entry_id`** — only `knowledge_vectors_pkey` (id) and a non-unique `idx_kv_entry`. `EXPLAIN INSERT ... ON CONFLICT(entry_id) DO UPDATE` → `ERROR: there is no unique or exclusion constraint matching the ON CONFLICT specification`. SQLite *does* have `entry_id INTEGER NOT NULL UNIQUE` (`schema/tables.ts:52`) so the same code works there. | Migration **must** create `CREATE UNIQUE INDEX ... ON knowledge_vectors(entry_id)` **before** any drain or backfill. Without it AC-A.1/A.2/A.8 are unreachable on PG. | §4.3, §4.8 |
| D-3 | *"PG có cột legacy còn SQLite không"* | Correct and **kept**. SQLite has no `knowledge_entries.vector` (see the SA4E-339 note at `code-summary.ts:110-114`); PG adds it via `pg-schema-ensure.ts:104`. | The ANN column is **PostgreSQL-only**. SQLite keeps `knowledge_vectors.vector BLOB` + brute-force cosine. Logical schema is identical across engines; only the ANN capability differs. | §4.2–§4.4 |
| D-4 | AC-A.4 measures p95 on ≥10,000 chunks | Prod has **2,591** legacy vectors and **0** rows in `knowledge_vectors`. A 2,591-row HNSW is not a meaningful benchmark, and the planner will pick Seq Scan at that size. | Benchmark is built on a **generated 12,000-row corpus** on the **UAT database `sa4e_db_uat`** (the same server as prod ⇒ PG 16.13 + pgvector 0.8.2, D-8). Prod EXPLAIN evidence is collected separately and documented as "index not chosen at 2,591 rows — planner cost, not a defect". **⛔ G-5 (v3.0) — THE REASON IS CORRECTED (the TA corrected the SM's record):** the earlier wording (*"the planner will pick Seq Scan at that size"*) was an over-generalisation. At ~2,000 rows the **plan choice depends on the SHAPE of the query**: the benchmark's ANN arm chose **`Index Scan using idx_kv_embedding_hnsw`** (`usesIndex: true`, server `Execution Time 0,652 ms`) while the EXPLAIN of the **same shape** in `verify-vectors` chose a **`Seq Scan`** ⇒ **below 10,000 rows the plan is NOT stable and the client-side latency ratio is NOT interpretable** (the plan is unstable + the client ratio is dominated by the protocol floor and the 1 ms quantisation of `Date.now()`) ⇒ **it is NOT "the index is not used"**. The benchmark is therefore built on the 12,000-row corpus — and the **server-side** ratio is a **co-primary** metric (P-8a, G-4) so that the verdict does not depend on the client-side measurement alone. The full correction text is in **§9.3.1 (G-5)** | §9.3, §9.3.1, §4.9 |
| D-5 | R8: pgvector available | **Confirmed on prod**: `pg_extension` has `vector` **0.8.2**; the server is **PostgreSQL 16.13**; the container image is `pgvector/pgvector:pg16`. The **UAT database `sa4e_db_uat` lives in that same instance** ⇒ the premise is satisfied for the UAT as well (D-8). | HNSW primary, ivfflat fallback (Jira decision 2026-12-16). The version is **verified at runtime**, not assumed (§4.8.2.1). | §4.7, §4.8.2.1 |
| D-6 | *"2.591 vector legacy không mang provenance"* | Partially true: the **bytea column** carries no provenance columns, but the **provenance is recoverable by measurement** (see D-1). | Migrate with a **measured** provenance verdict per row, plus a sampled re-embed verification gate (`cosine ≥ 0.95`, N=50 stratified by type). | §4.6 |
| D-7 | Baseline 34,564 / 34,631 entries; 28,562 / 28,590 WORKER_FINDING; 9,405 / 9,378 pending | **Re-measured**: snapshot A = 34,628 entries · 28,589 WORKER_FINDING; snapshot B (the SM's later re-measure) = **34,631 entries · 28,590 WORKER_FINDING** · `knowledge_entries.vector` stays at 2,591 · pending is a **live counter** (9,378 at 10:5x, 9,376 at 11:2x, 9,377 at 11:4x). | All baselines in this TDD are the **2026-12-16 snapshot** values in §3, with the snapshot drift recorded explicitly. Thresholds are evaluated against one point-in-time snapshot. | §3 |
| D-8 | The plan assumes the `sa4e-test` stack is a ready-made host for the AC-A.4/A.5 benchmark (a PostgreSQL with pgvector) and that the repo compose describes the runtime topology | **FALSE (SM report, independently re-verified by the SA on 2026-12-16).** (a) `npm run db:test:config` **fails** with 6 compose interpolation errors (`DATABASE_URL_SECRET_FILE`, `POSTGRES_PASSWORD_SECRET_FILE`, `POSTGRES_USER`, `POSTGRES_DB`, `PRIMARY_WORKSPACE`, `ORCA_WORKSPACE_1`): `backend/scripts/db/test-compose.mjs:30-35` spawns `docker compose -p sa4e-test -f docker-compose.yml -f docker-compose.test.yml` **without passing env**, while `backend/docker-compose.yml:4-5,45-46,68-70,105-107` uses `${VAR:?…}` ⇒ compose aborts; `backend/secrets/` holds only `.example` files. (b) The test stack **inherits `postgres:15-alpine`** from `docker-compose.yml:65` — `docker-compose.test.yml:19-28` overrides the container name / env / ports but **not the image** ⇒ **no pgvector** on the test stack. (c) Prod is a **different engine** from the repo compose: `docker inspect sa4e-postgres` → image `pgvector/pgvector:pg16`, **0 compose labels** (started manually with `docker run`, whereas the repo compose declares `container_name: postgres-sa4e` + `postgres:15-alpine`) ⇒ **the repo compose does not describe prod**. | **USER decision 2026-12-16 ~11:10 (chốt): the UAT does NOT run on the docker test stack.** The UAT is a dedicated database **`sa4e_db_uat`** inside the **prod Postgres instance** ⇒ **the same server as prod** ⇒ PG **16.13** + pgvector **0.8.2** ⇒ **true parity with prod**. The UAT is seeded with a full `pg_restore` of the prod dump (`backend/backups/sa4e_db_2026-12-16-10-40-49.dump`, 3.08 GB) ⇒ it carries the **real** corpus (34.6k entries · 2,591 legacy vectors · 15,372 FAILED + 9,378 PENDING · 1.46M `code_embedding`). The infrastructure premise is therefore **satisfied by the UAT DB**, not by the test stack. Consequences: every test/benchmark step in §9.3, §12.5 and §13 targets **`sa4e_db_uat`**; the fail-safe version gate **stays** (§4.8.2.1) — the engine is verified at runtime before any write; and the scripts gain a **target guard**: the target database must be `sa4e_db_uat` unless `KB_VECTOR_ALLOW_PROD=1` **and** a verified backup are present (§4.8.2.1 P-5). | §4.3, §4.8.2.1, §9.3, §12.1, §12.2, §12.5, §13.3 |
| **D-9** | **D30 (v3.2) — the plan/FSD assumed that a stale-text task *"stays claimable later"* ⇒ no information is lost.** The v3.1 §11.5.1 specified only option (a) (*"the task is NOT embedded; it is counted as `skipped.stale_text`"*) ⇒ **the terminal state of the task was NOT specified** ⇒ 3 implementations were admissible ⇒ the acceptance criteria became **undecidable**. | **MEASURED AGAINST THE SHIPPED CODE (the SM's read-only audit, 2026-12-17):** `claim` sets `status = 'PROCESSING'` (`backend/scripts/kb-vector-store/lib/drain/drain-tasks.mjs:31-36`) · `selectCandidates` selects **only** `status = 'PENDING'` (`:16-25`) · `processOne` has **NO skip branch** (`:54-101`) ⇒ a skipped task would stay **`PROCESSING` forever**: invisible to the next drain **and** to FV-7, yet satisfying **neither** 467-D-1 (*"PENDING = 0 **or** every remaining row has `dead_lettered_at`"*) **nor** 467-D-2 (*"every entry that had a `VECTOR_EMBEDDING` task has a `knowledge_vectors` row"*) **nor** 467-D-3. **Measured corpus:** 242 / 244 payloads == the entry's current text; **2 differ** — task `1219354` / entry **`653486`** (payload **1.829** vs current **1.446** chars) and task `1219378` / entry **`653498`** (payload **4.000** vs current **1.183**); **both entries have NO `knowledge_vectors` row**. | **v3.2 adopts option (c) — embed the entry's CURRENT text** (§11.5.1a): the guard compares `sha256(payload.text)` with `sha256(currentText)`; **equal** ⇒ embed `payload.text`; **different** ⇒ embed **`currentText`** ⇒ the vector never describes a stale text (the false green is closed), `knowledge_vectors.content_hash` = `sha256(currentText)` (traceable), and the task ends **`COMPLETED`** ⇒ **FV-7 / 467-D-1 / 467-D-2 / 467-D-3 all hold unchanged**. The fallback uses the **existing 468 taxonomy** (`entry_not_found`, `invalid_payload`) ⇒ **no new error class**. A **no-orphan `PROCESSING`** invariant covers **every** branch. | §11.4, §11.5.1a, §12.4, §12.5, §13.4, §13.5, §14.4.1 |
| **D-10** | **D31 (v3.2) — the plan implied ONE recipe A.** Two formulations shipped in parallel: the **SQL** `left(concat_ws(' ', e.summary, e.content), 4000)` (`backend/scripts/kb-vector-store/lib/migrate/migrate-apply.mjs:153-155`) and the **shipped JS** `` `${summary ?? ''} ${content ?? ''}`.slice(0, 4000) `` (`backend/src/modules/memory/vector/provenance.ts:58-63`, `EMBEDDING_TEXT_LIMIT = 4000` at `:29`). | They diverge **byte-for-byte** when `summary` **or** `content` is **NULL**: `concat_ws` **skips** a NULL argument (⇒ no separator), the JS template **always** keeps the **one space** (⇒ `''` + `' '` + `content`). **MEASURED on UAT (2026-12-17):** 2,591 entries ⇒ `summary_null = 0`, `content_null = 0`, `summary_empty = 0`, `content_empty = 0` ⇒ **0 / 2,591 mismatch**; the 244 tasks ⇒ **0** divergence ⇒ the risk is **latent, NOT materialised**. | **v3.2 fixes ONE canonical recipe A** (§4.6.1c): the **shipped helper** `buildEmbeddingText(summary, content)` (the **measurement side** — verify / benchmark — already uses it ⇒ **parity of the measurement**) + the **equivalent SQL** `left(coalesce(e.summary,'') \|\| ' ' \|\| coalesce(e.content,''), 4000)`, **equivalent iff both columns are NOT NULL**. **One source of truth for the re-enqueue hash:** `requeueStale` MUST compute `pending_tasks.content_hash` from **the same text** it puts in the payload ⇒ the invariant **`pending_tasks.content_hash` = `sha256(payload.text)` = `knowledge_vectors.content_hash`** after the drain (the hash is both the **dedupe key** and the **traceability proof**). | §4.6.1c, §11.5.1a, §12.5, §13.5, §14.4.1 |
| **D-11** | **D32 (v3.2) — the plan implied the re-enqueue and the drain run "in the same step".** Nothing stated the **order**, and the v3.1 step 6 wording did not make it a **precondition**. | **MEASURED on UAT (2026-12-17):** `VECTOR_EMBEDDING` rows with `content_hash <> ''` = **0** ⇒ the **581** re-enqueued tasks **DO NOT EXIST YET** — they are the **expected result** of `requeueStale` (it runs when `migrate:apply` carries `KB_VECTOR_REQUEUE_STALE=1`) ⇒ a `scope=stale` drain **before** the re-enqueue is a **no-op** (HI-4). | **v3.2 makes the order a HARD PRECONDITION** (§12.5.1): `migrate:apply` + `KB_VECTOR_REQUEUE_STALE=1` **MUST** run **before** `drain:apply` + `KB_VECTOR_DRAIN_SCOPE=stale` + `KB_VECTOR_LIMIT=1000` (UAT step 6 and prod step 14, and the T+3-3 leg). The **verifiable precondition** is the read-only `SELECT count(*) FROM pending_tasks WHERE task_type='VECTOR_EMBEDDING' AND content_hash <> ''` = **581**. A `scope=stale` run that reports **`candidates.stale = 0`** ⇒ the re-enqueue has **not** happened ⇒ the run is a **no-op** and **must not** be cited as evidence. | §12.5 (steps 6 / 14), §12.5.1, §12.4 (T+3-3), §13.4, §14.4.1 |

---

## 1. Introduction

### 1.1 Purpose

Turn the KB vector store from *"written but never read, and not indexed"* into a **readable, indexed** vector substrate for Hybrid RAG.

Today the KB has three broken facts, all measured:

1. `knowledge_entries.vector` holds **2,591** float32 blobs that **nothing reads** (§3).
2. `knowledge_vectors` — the only table with a write path (`code-summary.ts:129-137`) and a read path (`kb-embeddings.ts:72-79`) — holds **0 rows** and has **no ANN index**.
3. **244** `VECTOR_EMBEDDING` tasks are stuck PENDING; the only dense-retrieval code in the repo is a **full-table JS cosine scan** (`snapshot-retrieval.ts:94-127`), O(N) in RAM.

This TDD specifies the schema change, the bytea→vector conversion, the migration/backfill tooling, the indexed read path with a degrade-with-warning fallback, and the bounded drain of the 244 tasks.

### 1.2 Scope

**In scope**

| # | Item | Traces to |
|---|------|-----------|
| S-1 | Additive `embedding vector(384)` column on `knowledge_vectors` (PG only) + 7 provenance columns + UNIQUE index on `entry_id` | AC-A.1, AC-A.3, AC-A.8 |
| S-2 | Idempotent migration/backfill of the 2,591 legacy vectors with a measured provenance verdict and a full report (migrated / skipped / mismatch + reason) | AC-A.1, AC-A.8 |
| S-3 | HNSW (ivfflat fallback) ANN index + a read path that uses it, with exact-scan fallback **and a warning log** | AC-A.3, AC-A.6 |
| S-4 | Dimension/model mismatch → skip + log, never break the query | AC-A.7 |
| S-5 | Bounded drain of the **244** `VECTOR_EMBEDDING` tasks with dead-letter on terminal failure | AC-A.2 |
| S-6 | SQLite parity: identical logical schema, brute-force read path, same provenance columns | AC-A.9 |
| S-7 | Unit + integration tests per AC, executed against a real engine (no mocks for the DB layer) | AC-A.10 |
| S-8 | Benchmark harness on the **UAT database `sa4e_db_uat`** (same PG server as prod) with a generated ≥10,000-chunk corpus: p95 before/after and recall@10 vs exact-scan | AC-A.4, AC-A.5 |

**Out of scope** (explicitly, per the Jira "Out of scope" block)

- ANN for the code path's `code_embedding` (1,462,086 rows) — out of scope; `snapshot-retrieval.ts` is **not** modified by this ticket (§5.6).
- Reranker (SA4E-469), CRAG (SA4E-470), chunking (SA4E-460).
- Dropping the legacy `knowledge_entries.vector` column — deferred to a follow-up after migration is proven (§14, R-5).
- Hybrid RRF wiring of the vector path into `mem_search` — that is **SA4E-461** ("đường RRF của KB"), which lists SA4E-467 as a dependency (IMPLEMENTATION_PLAN.md:535). This ticket delivers the **readable + indexed** substrate that SA4E-461 consumes.

### 1.3 Technology Stack

| Layer | Technology | Version / evidence |
|-------|-----------|-------------------|
| Language | TypeScript (ESM) | `backend/package.json:9` (`"type": "module"`) |
| HTTP | Hono | `backend/package.json:63` (`hono ^4.13.14`) |
| DB driver | `pg` (node-postgres) | `backend/package.json:77` (`pg ^8.23.0`) |
| DB (prod) | PostgreSQL **16.13** + `pgvector` **0.8.2** | image `pgvector/pgvector:pg16`, measured 2026-12-16 (§3.2, Appendix A) |
| DB (UAT — the test/benchmark target) | **`sa4e_db_uat`** inside the **same** prod Postgres instance ⇒ PG **16.13** + pgvector **0.8.2**, i.e. **identical to prod** | USER decision 2026-12-16; seeded with a full `pg_restore` of the prod dump (D-8) |
| DB (alt) | SQLite via `sqlite3` / `@sqlite.org/sqlite-wasm` | `backend/package.json:79-80` |
| Embedding | `@huggingface/transformers` ONNX, q8, CPU, mean-pool + L2 | `backend/package.json:61`, `OnnxEmbeddingBackend.ts:56-66,87-90` |
| Vector size | **384** dims (float32) | `EmbeddingBackend.ts:13` (`EMBEDDING_DIMENSIONS = 384`) |
| Logging | pino | `backend/package.json:80` (`pino ^9.14.0`) |
| Tests | vitest 4 + Playwright | `backend/package.json:97,102` |
| Build | `tsc` | `backend/package.json:12` |

**No new runtime dependency is introduced.** pgvector is a PostgreSQL *extension* already installed on the instance; `pgvector` (the npm client package) is **not** required because the vector value is transported as a text literal and cast server-side (§4.5).

### 1.4 Design Principles

| # | Principle | Application in this design |
|---|-----------|-----------------------------|
| P-1 | **Additive schema changes only** | No `DROP`/`ALTER TYPE` on an existing column. The legacy `knowledge_entries.vector` bytea and `knowledge_vectors.vector` bytea stay untouched and readable. |
| P-2 | **One source of truth per row** | The vector store stays a **column set on one table**, not a second table. §4.1 |
| P-3 | **Degrade loudly, never silently** | Every fallback path emits a `logger.warn` with a machine-readable `fallback` reason. AC-A.6. |
| P-4 | **Measure before deciding** | The provenance verdict, the index type and the threshold are all backed by a recorded measurement, never by an assumption. |
| P-5 | **Idempotent by construction** | Re-running the migration produces zero new rows and zero new errors. AC-A.8. |
| P-6 | **Read-only first against prod** | Every script **defaults to PLAN mode** (read-only). The write mode (**APPLY**) is reachable **only** through an explicit signal — the `npm run kb:vector:*:apply` alias (K1) or `KB_VECTOR_MODE=apply` (K2) — **and** only when the **three simultaneous conditions** of §4.8.2.1 (target allow-list · `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1`) hold. Every prod-touching step has a SELECT-only preview. |
| P-7 | **Cross-engine parity at the logical level** | Same columns, same semantics, same error codes on SQLite and PostgreSQL; only the ANN capability differs. AC-A.9. |

### 1.5 Constraints

| # | Constraint | Source |
|---|-----------|--------|
| C-1 | **No writes to prod `sa4e_db` by the SA agent.** Backup already taken by SM: `backend/backups/sa4e_db_2026-12-16-10-40-49.dump`. | SM instruction; IMPLEMENTATION_PLAN.md:878 |
| C-2 | Guardrails on git/worktree/docker (no `git stash`, `reset`, `checkout --`, `restore`, `clean`, `worktree remove/add`, `rebase`, `merge`, `git add -A`, `commit -a`; no junction/symlink in the repo; no destructive docker volume commands). | `.opencode/rules/sdlc/guardrails.md`, IMPLEMENTATION_PLAN.md:918-924 |
| C-3 | The migration must run on a **UAT** target first and only reach prod after QA signs off. The UAT is **`sa4e_db_uat`** inside the prod Postgres instance (same engine ⇒ same parity) — **not** the docker test stack, which neither starts nor has pgvector (D-8). 467 must not patch the compose or the DB scripts (DevOps owns `db:uat:*`). | Jira Scope; USER decision 2026-12-16 ~11:10; D-8 |
| C-4 | No version bump, no push/tag/merge/publish. | Jira DoD |
| C-5 | Repo standards: files ≤ 200 lines, functions ≤ 20 lines, separate models. | `AGENTS.md` |
| C-6 | Do not touch `extension/src/pi-workflow/**` or `backend/src/modules/orchestration/__tests__/McpClientManager.connect-timeout.test.ts`. | SM instruction |
| C-7 | **SA4E-467 owns the 244 `VECTOR_EMBEDDING` tasks.** SA4E-468 must not drain them (double-drain). | IMPLEMENTATION_PLAN.md:905 |

### 1.6 References

| Document | Location |
|----------|----------|
| Parent implementation plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` (§3.5.3, §6, §8) |
| Parallel TDD | `documents/SA4E-468/TDD.md` |
| Jira SA4E-467 | Story, AC-A.1 … AC-A.10, decision R8 (2026-12-16) |
| Canonical vector writer | `backend/src/modules/memory/task-queue/code-summary.ts:107-139` |
| Canonical vector reader | `backend/src/admin/db/kb-embeddings.ts:65-83` |
| Exact-scan reference implementation | `backend/src/engine/retrieval/snapshot-retrieval.ts:94-127` |
| PG idempotent schema ensure | `backend/src/database/migration/pg-schema-ensure.ts:22-207` |
| SQLite schema | `backend/src/modules/memory/schema/tables.ts:50-58`, `backend/src/modules/memory/schema/indexes.ts` |
| Embedding backends | `backend/src/engine/parsers/embedding/EmbeddingService.ts`, `HashEmbeddingBackend.ts`, `OnnxEmbeddingBackend.ts`, `EmbeddingBackend.ts` |
| Migration runner | `backend/src/modules/memory/memory-db-bootstrap.ts:72-88` |

---

## 2. System Architecture

> **No diagram by SM instruction.** The architecture is expressed as a component table + an ordered flow. (Both draw.io and Mermaid are deliberately omitted so the design gate is not triggered; the architecture is fully reviewable from this table.)

### 2.1 Architecture overview

The change is deliberately **localised to one subsystem**: the KB memory module's vector storage. No new service, no new process, no new port, no new dependency.

| Layer | Before (measured) | After |
|-------|-------------------|-------|
| Write path | `processVectorEmbeddingTask` → `knowledge_vectors` UPSERT (`code-summary.ts:129-137`) — **fails on PG** (no UNIQUE on `entry_id`, D-2) | same path, **fixed** (UNIQUE index added) and extended to also write the `embedding vector(384)` column + provenance columns |
| Store | `knowledge_entries.vector` bytea (2,591, orphaned) + `knowledge_vectors` (0 rows, bytea) | one canonical table `knowledge_vectors` with **both** a bytea column (cross-engine, existing readers) and a pgvector column (PG, ANN-indexable) |
| Index | none | HNSW on `knowledge_vectors.embedding` (`vector_cosine_ops`), ivfflat fallback |
| Read path | none for KB (`snapshot-retrieval.ts:94-127` is the **code** path, untouched) | `KbVectorSearchService` — PG: ANN query; SQLite: brute-force cosine; **exact-scan fallback with a warning log** on any ANN failure |
| Tooling | none | `backend/scripts/kb-vector-store/` — migrate / verify / drain / rollback, all **PLAN by default** (the write mode needs the explicit signals of §4.8) |

### 2.2 Components

| Component | New/Modified | Responsibility | Technology | Key anchor |
|-----------|---------------|----------------|------------|------------|
| `KnowledgeVectorStore` (schema) | **new columns + index** | Canonical row per KB entry: bytea + pgvector + provenance | PG / SQLite DDL | §4.3, §4.4 |
| `migrate008KbVectorAnn` | **new** | Idempotent PG DDL ensure: extension check, columns, UNIQUE index, HNSW index | `backend/src/modules/memory/migrations/008-kb-vector-ann.ts` | §4.8 |
| `vector-migrate.mjs` | **new** | Backfill the 2,591 legacy vectors with the provenance verdict + report; also the `mark-stale` / `requeue-stale` modes (`KB_VECTOR_MARK_STALE=1` / `KB_VECTOR_REQUEUE_STALE=1`, the re-embed preparation, §4.6.5) | Node script run with **`tsx`** (the scripts import TypeScript modules — N1, §4.8.1), `pg` | §4.8 |
| `vector-store.ts` (model/helpers) | **new** | bytea↔vector conversion, content hash, provenance verdict, shared types | TypeScript module | §4.5, §4.6 |
| `KbVectorSearchService` | **new** | Indexed read path + degrade-with-warning fallback | TypeScript module | §5.2 |
| `vector-drain.ts` | **new** | Bounded drain of the 244 `VECTOR_EMBEDDING` tasks + dead-letter | TypeScript module | §5.2, §11 |
| `processVectorEmbeddingTask` | **modified** | Write bytea **and** pgvector + provenance; skip+log on mismatch | `code-summary.ts:107-139` | §4.6 |
| `ensurePostgresIndexSchema` | **modified** | Invoke the new migration on PG startup (idempotent) | `pg-schema-ensure.ts:22-190` | §4.8 |
| `getVectorEmbeddings` (admin) | **modified** | Prefer the pgvector column when present; keep the bytea path otherwise | `kb-embeddings.ts:65-83` | §4.9 |
| `KbVectorRoutes` | **new** | `GET /api/v1/kb/vector/stats` + `GET /api/v1/kb/vector/health` | Hono | §6 |
| `snapshot-retrieval.ts` | **NOT modified** | Code-path exact scan is a different corpus (1.46 M `code_embedding` rows) — out of scope | — | §1.2 |

### 2.3 End-to-end flow (ordered)

**Flow A — backfill of the 2,591 legacy vectors (offline, idempotent)**

1. `npm run kb:vector:migrate:plan` (the script `vector-migrate.mjs` in **PLAN** mode) → SELECTs the legacy rows, decodes each bytea, runs the provenance verdict, prints the report. **No DML.** *Expected on the current corpus: `migrated = 2,010`, `skipped = 581` (reason `hash_backend_signature_not_comparable`) — §4.6.2.*
2. `npm run kb:vector:migrate:apply` (the script in **APPLY** mode — the three conditions of §4.8.2.1 must hold) → for each eligible row: `INSERT ... ON CONFLICT (entry_id) DO UPDATE` into `knowledge_vectors` writing `vector` (bytea), `embedding` (pgvector), `model`, `dimensions`, `content_hash`, `source`, `backend_kind`, `needs_reindex`, `provenance_source`, `provenance_confidence`, `embedded_at`. **All 2,591 rows are written** (so the provenance is complete for every row); the 581 hash rows are written with `embedding = NULL`, `backend_kind='hash'`, `model='sin-hash-fallback'`, `needs_reindex=true`, `provenance_source='legacy_bytea_hash_space'` — the original bytes are preserved in the bytea column and the row is **quarantined** from the search space (§4.6.3).
3. Report written to the artefact directory (`KB_VECTOR_EVIDENCE_DIR`, default `documents/SA4E-467/evidence/` — **not** the SM-owned `documents/KB-RAG-PIPELINE/**`, §9.3.6): migrated / skipped / mismatch + reason per category.
4. `npm run kb:vector:verify` → re-reads the table, checks `vector_dims(embedding) = 384` for 100 % of the non-null rows, checks `embedding <=> embedding` ≈ 0 for a sample of 200 rows, and re-embed-verifies a stratified sample of 50 rows **from the ONNX group only** against the live ONNX backend (`cosine ≥ 0.95`) — the hash group is **not comparable** and is therefore excluded from that check (§4.8.3 V-6).

**Flow A2 — re-embed of the 581 quarantined hash rows into the ONNX space (offline, idempotent, §4.6.5)**

5. `npm run kb:vector:migrate:apply` with `KB_VECTOR_MARK_STALE=1` → the 581 rows are already `needs_reindex = true` from step 2; the mode exists for the **backend-switch** case and is a no-op here.
6. `npm run kb:vector:migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1` → inserts a `VECTOR_EMBEDDING` task per stale `entry_id` (the re-enqueue is **not bound** by `KB_VECTOR_LIMIT` — see the correction below). Reuses the existing task repository ⇒ the SA4E-468 dedupe applies. **⛔ S-7 code↔spec correction (v3.1): the v3.0 text said *"bounded by `KB_VECTOR_LIMIT`, default 581"* — the shipped code's `KB_VECTOR_LIMIT` default is **0 = NO bound** (`backend/scripts/kb-vector-store/migrate-vectors.mjs:42`) ⇒ the re-enqueue creates a task for **every** stale row ⇒ **all 581** tasks are created.** The `581` was a *measured count*, never a code default.
7. `npm run kb:vector:drain:apply` → claims those tasks, embeds them with the **real ONNX backend** (**never** the hash backend — a hash fallback ⇒ **abort**, §4.6.5 F-1), then UPSERTs: `backend_kind='onnx'`, `model=<active>`, `needs_reindex=false`, `provenance_source='onnx_reembed'`, `provenance_confidence='verified_recompute'`, `embedded_at=NOW()`, `embedding` = the new pgvector value.
8. `npm run kb:vector:verify` → **2,591** rows with `embedding IS NOT NULL`, **0** with `needs_reindex = true`, **1** distinct `model`, **0** hash vectors in the ONNX column (V-1b / V-1c / V-1d / V-9).
9. **Only now** may the benchmark (§9.3) and the recall/p95 measurement run — the gates G-1 … G-3 must pass first.

**Flow B — indexed read (runtime)**

5. Caller asks for a vector search (`KbVectorSearchService.search(queryVector, limit)`).
6. PG path → `SET LOCAL hnsw.ef_search = <ef>` → `SELECT ... ORDER BY embedding <=> $1::vector LIMIT $2`.
7. On any error from step 6 → `logger.warn({ err, fallback: 'exact_scan' })` → exact-scan path → same result contract. **Never silent** (AC-A.6).
8. Rows whose `dimensions <> 384` or whose `model <> activeModel` are **skipped with a log line** (AC-A.7), not scored.

**Flow C — drain of the 244 tasks**

9. `npm run kb:vector:drain:apply` (`KB_VECTOR_LIMIT=N`) claims tasks in bounded batches via the existing atomic claim (`PendingTaskRepositoryWrites.ts:57-72`), processes them through `processVectorEmbeddingTask`, and dead-letters terminal failures.

### 2.4 Deployment

| Aspect | Design |
|--------|--------|
| Process | No new process. The migration runs as an **offline Node script** (`backend/scripts/kb-vector-store/`); the DDL ensure runs inside the existing backend startup path (`pg-schema-ensure.ts`). |
| Container | The existing `sa4e-backend` image; the scripts are executed inside the same container image via `npm run kb:vector:*`. |
| Database | PG `sa4e_db` (prod) and the UAT database **`sa4e_db_uat`** (a dedicated database inside the **same** prod Postgres instance ⇒ identical engine/parity). The docker test stack is **not** used for this ticket (D-8). |
| Rollback | §4.8.4 — DDL-only rollback (drop the HNSW index + the added columns). The legacy bytea column is **never** dropped by this ticket, so rollback is data-loss-free for the pre-existing state. |
| Blast radius | One table's columns + three indexes. No row is deleted. |

### 2.5 Communication patterns

| Interaction | Pattern | Notes |
|-------------|---------|-------|
| Script → PostgreSQL | synchronous `pg` client, explicit transaction per batch (default 500 rows) | `pg ^8.23.0` |
| Backend → PostgreSQL | existing `DatabaseAdapter` (`PostgresAdapter` / `PostgresAsyncAdapter`) | `?` → `$n` conversion already handled by `pg-sql-utils.ts:81` |
| Backend → SQLite | existing `DatabaseAdapter` | cross-engine DDL must stay portable (see `DialectHelper.ts:17-24`) |
| Backend → embedding model | in-process ONNX (transformers.js, q8, CPU) | no network at runtime; model cache at `.code-intel/models-cache/` |
| Nothing is asynchronous / event-driven | — | the drain is a bounded batch loop, not a message queue |

---
## 3. Baseline — corrected measurements (đã đo lại 2026-12-16)

All values below are a **single read-only snapshot** of prod PostgreSQL `sa4e_db` taken on 2026-12-16 via `docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -t -A -F "|" -c "<SELECT>"`. **No DML was issued.**

### 3.1 Corpus

| Metric | Value (đã đo lại 2026-12-16) | Jira (2026-12-15) | Delta |
|--------|------------------------------|-------------------|-------|
| `knowledge_entries` total | **34,631** (snapshot B — SM re-measure; snapshot A was 34,628) | 34,564 | +67 (the corpus is live) |
| `WORKER_FINDING` rows | **28,590 (82.5 %)** (snapshot B; snapshot A was 28,589) | 28,562 | +28 |
| Searchable rows (excluding `WORKER_FINDING` + `WORKER_TASK`) | **5,439 (15.7 %)** (snapshot A) | 16,2 % (SM note) | — |
| `knowledge_entries.vector IS NOT NULL` | **2,591 (7.5 %)** | 2,591 | = |
| **The vector-space split of the 2,591 rows** | **2,010 ONNX (77.6 %) + 581 `sin-hash-fallback` (22.4 %)** — measured on the full population, 2026-12-16 ~13:40 | "2.591 vector legacy" | **the plan did not distinguish the two spaces** |
| Distinct `octet_length(vector)` | **1 value: 1536** (= 384 × float32) | 1536 | = |
| `knowledge_vectors` rows | **0** | 0 | = |
| Rows with `vector` by type | DOCUMENT 4 · DESIGN 1 · ERROR_PATTERN 5 · ARCHITECTURE 249 · PROCEDURE 312 · CONTEXT 1,205 · IMPLEMENTATION_SUMMARY 3 · SPECIFICATION 5 · LESSON_LEARNED 37 · DECISION 23 · IMPLEMENTATION 1 · REQUIREMENT 425 · PEGA_SCHEMA 321 | — | — |
| `knowledge_entries` rows with `(summary || ' ' || content) >= 4000` chars | **430** (max length 1,445,687) | — | — |
| `code_embedding` (the code path, **out of scope**) | **1,462,086** rows, bytea | — | — |

> **Snapshot drift (đã đo lại 2026-12-16).** The corpus is live: the SM re-measured `knowledge_entries` = **34,631** and `WORKER_FINDING` = **28,590** after this TDD's snapshot A (34,628 / 28,589). `knowledge_entries.vector` stays at **2,591** and `code_embedding` at **1,462,086** (bytea, out of scope). Every threshold in this TDD is evaluated against **one** point-in-time snapshot with its timestamp recorded (§4.9, §12.5).

### 3.2 Vector-store schema (prod)

| Object | Measured state |
|--------|----------------|
| `pg_extension` | `vector` **0.8.2** |
| `knowledge_vectors` columns | `id integer`, `entry_id integer`, `vector bytea`, `model text`, `dimensions integer`, `created_at timestamp` |
| `knowledge_vectors` constraints | **only** `knowledge_vectors_pkey PRIMARY KEY (id)` — **no FK, no UNIQUE on `entry_id`** |
| `knowledge_vectors` indexes | `knowledge_vectors_pkey` (unique btree on id), `idx_kv_entry` (non-unique btree on `entry_id`) |
| `knowledge_entries` vector column | `vector bytea`, default NULL (added by `pg-schema-ensure.ts:104`) |
| Other `vector bytea` columns in the schema | `embeddings` (0 rows), `mcp_tools` (101 rows) — **not KB vectors**, out of scope |
| Any HNSW / ivfflat / `USING vector` index in the whole database | **none** |

### 3.3 Task queue

| Metric | Value (đã đo lại 2026-12-16) |
|--------|------------------------------|
| `pending_tasks` PENDING | **9,377** (live counter: 9,378 → 9,376 → 9,377 across a 40-minute window) |
| · `TAG_ENRICHMENT` PENDING | **5,222** rows / **5,220** distinct `entry_id` → **2 duplicate rows** |
| · `CODE_ENRICHMENT` PENDING | **3,911** rows / 3,911 distinct `entry_id` |
| · `VECTOR_EMBEDDING` PENDING | **244** rows / 244 distinct `entry_id` |
| `pending_tasks` FAILED | **15,372** — all `CODE_ENRICHMENT`, covering only **369 distinct symbols** (≈ 41.7 rows/symbol) |
| `dead_lettered_at IS NOT NULL` | **0** (the column exists, unused — `migrations/003-pending-tasks.ts:51`) |
| `error_message IS NOT NULL` | **0** — the real text lives in `error` |
| FAILED with `retry_count >= max_retries` | **15,080 (98.1 %)** |
| `pending_tasks` unique indexes | only `pending_tasks_pkey` (id) — **no unique constraint on `(entry_id, task_type)`** |

> **Reading note.** The PENDING counter moves while the background worker runs (`task-dispatch.ts:48-73` re-creates CODE_ENRICHMENT tasks for symbols whose `enrichment_status` is still empty). Any threshold in §9 / §11 must therefore be evaluated against **one** point-in-time snapshot, and the snapshot timestamp recorded with the number.

---

## 4. Database Design

### 4.1 Decision — pgvector column on `knowledge_vectors` vs. a shadow table

Two candidate shapes were evaluated against the measured schema.

| Criterion | **A. Add `embedding vector(384)` column to `knowledge_vectors`** | B. Shadow table `kb_vector_ann` |
|-----------|------------------------------------------------------------------|------------------------------|
| Row lifecycle | Reuses the existing 1-row-per-entry model and the existing cleanup at `crud.ts:135-153` (`DELETE FROM knowledge_vectors WHERE entry_id = ?`, line 137) | Needs its own FK, its own delete cascade added to `crud.ts:137`, its own upsert, its own drain bookkeeping |
| Existing reader | `kb-embeddings.ts:72-79` keeps working **unchanged** (it reads the bytea column) | unchanged, but a second table to keep in sync |
| Existing writer | `code-summary.ts:129-137` writes **one** extra column | must write **two** tables in one task ⇒ partial-failure state |
| SQLite parity | Same table, same columns; only the column *type* differs | Same problem, plus a table that has no SQLite analogue |
| Source of truth | **one** | **two** (bytea copy + pgvector copy can drift) |
| Blast radius | additive `ALTER TABLE ... ADD COLUMN` + 3 indexes | new table + FK + backfill + cleanup + metrics + drain wiring |
| Storage cost | 1,536 B extra/row (bytea copy + pgvector copy) | identical |

**Decision: Option A — add `embedding vector(384)` to `knowledge_vectors`.**

Rationale:

1. `knowledge_vectors` is already **the** KB vector store: exactly one writer (`code-summary.ts:107-139`) and exactly one reader (`kb-embeddings.ts:65-83`). A shadow table creates a second store with a second lifecycle.
2. The change is **purely additive**: every existing query, reader and index keeps working. Option B forces a parallel write path with a partial-failure window.
3. The bytea column is **not** removed, so the SQLite engine (which has no vector type) keeps an identical logical schema and the existing bytea readers keep their contract.

**Accepted cost:** the row carries the vector twice (bytea + pgvector), 1,536 B extra per row. At the 10,000-row benchmark size that is 15 MB; at 1 M rows it is 1.5 GB plus the HNSW index. Mitigation: after the migration is proven, the legacy `knowledge_entries.vector` column is a candidate for removal in a **separate** ticket (§14, R-5) — **not** in this one, because `pg-schema-ensure.ts:104` recreates it on every startup.

### 4.2 Logical schema (engine-neutral)

The **same** logical columns exist on both engines; only the physical type of the ANN column differs.

| Column | Logical type | PG physical | SQLite physical | Purpose |
|--------|--------------|-------------|------------------|---------|
| `id` | int PK | `integer` (SERIAL) | `INTEGER PRIMARY KEY AUTOINCREMENT` | row id |
| `entry_id` | int, **UNIQUE**, FK → `knowledge_entries.id` | `integer` + unique index | `INTEGER NOT NULL UNIQUE` + FK | 1:1 with the KB entry |
| `vector` | blob(1536) | `bytea` | `BLOB` | canonical cross-engine vector (existing column) |
| `embedding` | vector(384) | **`vector(384)`** (pgvector) | *n/a — SQLite has no vector type; the bytea `vector` column is the ANN source there* | ANN-indexable column (new) |
| `model` | text | `text` | `TEXT` | embedding model id that produced the vector (existing column) |
| `dimensions` | int | `integer` | `INTEGER` | 384 (existing column) |
| `content_hash` | text | `text` | `TEXT` | sha256 of the exact embedding text (new) |
| `source` | text | `text` | `TEXT` | the `source` of the entry at embed time (new) |
| `backend_kind` | enum-ish text | `text` | `TEXT` | `'onnx' | 'hash' | 'unknown'` (new) — `unknown` = a row skipped for a reason other than the hash signature (e.g. a bad byte length) |
| `needs_reindex` | bool | `boolean` | `INTEGER` | true ⇒ the vector is stale and must not be served (new) |
| `provenance_source` | text | `text` | `TEXT` | `'legacy_bytea_converted' | 'legacy_bytea_hash_space' | 'onnx_reembed' | 'live_onnx' | 'live_hash'` (new) |
| `provenance_confidence` | text | `text` | `TEXT` | `'measured' | 'verified_recompute' | 'assumed'` (new) |
| `embedded_at` | timestamp | `timestamptz` | `TEXT` | when the vector was produced (new) |
| `created_at` | timestamp | `timestamp` | `TEXT` | row creation (existing column) |

> **Why `source` is denormalised onto the vector row.** AC-A.1/scope require the vector row to carry `source`. The KB entry's `source` can change after the vector was produced; the vector row must keep the provenance of *its own* embedding. The denormalised copy is a **snapshot at embed time**, not a live join.

### 4.3 PostgreSQL DDL (exact, idempotent)

Executed by `migrate008KbVectorAnn` (new file `backend/src/modules/memory/migrations/008-kb-vector-ann.ts`), invoked from `ensurePostgresIndexSchema` (`pg-schema-ensure.ts:22-190`) so it runs on every startup exactly like the existing PG DDL ensure.

> **⛔ G-6 (v3.0) / S-3 (v3.1) — WHAT THE STARTUP-ENSURE RUNS AFTER THIS AMENDMENT.** The ensure runs the **columns** (step 2), the **provenance columns** (step 3), the **UNIQUE index** (step 4) and the **operational indexes** (step 6). It **does NOT** run `CREATE EXTENSION` (⇒ it **feature-detects** the extension; if it is **absent** it **logs `KB_VECTOR_EXTENSION_MISSING` with a one-line reason and DEGRADES** — the **server still boots**, the vector feature falls back to the **exact-scan** path, §12.2) and it **does NOT** create the **HNSW index** (step 5 is executed by the **migrate / backfill script**, in the DDL order below). The full rationale is in the **G-6 note under the DDL block**. **⛔ S-3 (v3.1): the v3.0 wording (*"fails with `KB_VECTOR_EXTENSION_MISSING`"*) did NOT match the shipped code (`kb-vector-schema-ensure.ts:28-30,41-44` = log + degrade) and is withdrawn — the ensure never stops the whole server because of one feature.**

```sql
-- 008-kb-vector-ann (PostgreSQL). Idempotent. Wrapped by the caller's
-- IDEMPOTENT_SQLSTATES filter (42P07/42710/42701/42P01) in pg-schema-ensure.ts:193-207.

-- 1) pgvector extension. Already present on prod (measured extversion 0.8.2 on
--    PostgreSQL 16.13, 2026-12-16).
--    ⛔ G-6 (v3.0) — THE STARTUP-ENSURE MUST **NOT** CREATE THE EXTENSION.
--    Creating an extension needs superuser and is an **operator / DBA action**
--    (the pre-flight of §4.8.2.1 P-3 already states this for the scripts).
--    The startup-ensure therefore **feature-detects** the extension:
--      SELECT extversion FROM pg_extension WHERE extname = 'vector';
--    and if there is NO row it **LOGS** the dedicated code
--      KB_VECTOR_EXTENSION_MISSING (with a one-line reason) and **DEGRADES**:
--      the server STILL BOOTS and the vector feature falls back to the
--      exact-scan path (kb-vector-schema-ensure.ts:28-30,41-44).
--    It does NOT attempt `CREATE EXTENSION` and it does NOT stop the server.
--    ⛔ S-3 (v3.1): the v3.0 wording ("FAILS LOUDLY … does NOT degrade") did
--    NOT match the shipped code and is withdrawn — a missing extension is a
--    visible, recoverable degradation, not a whole-server outage.
--    VERSION GATE: the runner compares extversion against the minimum this
--    migration needs (>= 0.5.0 for `vector(N)` + HNSW) BEFORE any DDL runs and
--    refuses to continue on an older or missing extension (§4.8.2.1 — the
--    SCRIPTS abort there; the STARTUP-ENSURE only logs + degrades).
--    (The `CREATE EXTENSION IF NOT EXISTS vector;` statement is REMOVED from
--     the startup-ensure — SM decision, v3.0. The DBA / the operator creates
--     the extension once, out-of-band, before the first deploy.)
-- SELECT extversion FROM pg_extension WHERE extname = 'vector';  -- must return 1 row

-- 2) ANN column on the canonical KB vector store.
ALTER TABLE knowledge_vectors
  ADD COLUMN IF NOT EXISTS embedding vector(384);

-- 3) Provenance columns (AC-A.1: model + dimensions + content_hash; scope:
--    backend kind + needs_reindex + source + provenance).
ALTER TABLE knowledge_vectors
  ADD COLUMN IF NOT EXISTS content_hash          TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source                TEXT,
  ADD COLUMN IF NOT EXISTS backend_kind          TEXT NOT NULL DEFAULT 'onnx',
  ADD COLUMN IF NOT EXISTS needs_reindex         BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS provenance_source     TEXT,
  ADD COLUMN IF NOT EXISTS provenance_confidence TEXT,
  ADD COLUMN IF NOT EXISTS embedded_at           TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 4) UNIQUE on entry_id. REQUIRED before any ON CONFLICT(entry_id) write:
--    measured on prod 2026-12-16 -> the constraint did NOT exist and
--    EXPLAIN INSERT ... ON CONFLICT(entry_id) DO UPDATE failed with
--    "there is no unique or exclusion constraint matching the ON CONFLICT
--    specification" (see D-2). The SQLite schema already declares
--    entry_id INTEGER NOT NULL UNIQUE (schema/tables.ts:52) -> PG was the odd one out.
CREATE UNIQUE INDEX IF NOT EXISTS idx_kv_entry_uidx ON knowledge_vectors(entry_id);

-- 5) HNSW ANN index (Jira decision 2026-12-16: HNSW preferred, ivfflat fallback).
--    cosine distance <-> matches the cosine similarity used by the existing
--    exact-scan implementation (snapshot-retrieval.ts:117).
--    ⛔ G-6 (v3.0) — THIS STATEMENT IS **NOT** PART OF THE STARTUP-ENSURE.
--    After the v3.0 milestone the startup-ensure runs steps 1-4 + 6 ONLY:
--    it creates the columns, the UNIQUE index and the operational indexes, and
--    it **NEVER** creates the HNSW index. The HNSW index is created / rebuilt
--    by the **migrate / backfill script**, in the DDL order of the note below
--    (columns -> backfill -> build/REINDEX the HNSW index -> ANALYZE).
--    Rationale: an index created by the startup-ensure is created on an EMPTY
--    or half-filled table and is then filled row-by-row during the backfill =>
--    a weak graph => a pessimistic, non-comparable recall (see the N6 note
--    below). Creating it only where the backfill is orchestrated makes the
--    "build AFTER the backfill" rule enforceable rather than aspirational.
-- CREATE INDEX IF NOT EXISTS idx_kv_embedding_hnsw
--   ON knowledge_vectors USING hnsw (embedding vector_cosine_ops)
--   WITH (m = 16, ef_construction = 64);   -- <- executed by the migrate/backfill script

-- 6) Operational indexes for the drain + the stats endpoint.
CREATE INDEX IF NOT EXISTS idx_kv_needs_reindex ON knowledge_vectors(needs_reindex)
  WHERE needs_reindex;
CREATE INDEX IF NOT EXISTS idx_kv_model ON knowledge_vectors(model);
```

> **⛔ G-6 (v3.0) — TWO CONCRETE CHANGES TO THE STARTUP-ENSURE (`migrations/008-kb-vector-ann.ts`, invoked by `ensureKbVectorSchema()`).**
>
> | # | Change | The rule | The failure mode it closes |
> |---|--------|---------|----------------------------|
> | 1 | **the extension is NOT created by the startup-ensure** | the ensure **feature-detects** `SELECT extversion FROM pg_extension WHERE extname = 'vector'`; **no row ⇒ it LOGS `KB_VECTOR_EXTENSION_MISSING` (a one-line reason) and DEGRADES** — the **server still boots**, the vector feature falls back to the **exact-scan** path (`kb-vector-schema-ensure.ts:28-30,41-44`) — **no `CREATE EXTENSION` attempt**, no partial DDL. **⛔ S-3 (v3.1): the v3.0 wording (*"fail loudly … a hard startup failure … no bytea-only degradation"*) did NOT match the shipped code and is withdrawn** — the **scripts** (§4.8.2.1 P-3) still **abort** (`KB_VECTOR_NO_PGVECTOR`), the **startup-ensure** only **logs + degrades** | the shipped `CREATE EXTENSION IF NOT EXISTS vector;` needed **superuser** on every deploy: on a restricted prod role it failed with `42501` **inside** the idempotent-DDL filter, which could leave the schema **half-migrated** (the `embedding` column added, the HNSW index not) and the failure was swallowed as a "known SQLSTATE". The **pre-flight has already guaranteed** that the extension exists (it is an operator / DBA action) ⇒ the ensure only has to **verify** it, not create it |
> | 2 | **the HNSW index is NOT created by the startup-ensure** | the ensure creates the **columns** (step 2), the **provenance columns** (step 3), the **UNIQUE index** (step 4) and the **operational indexes** (step 6) — and **NOT** the HNSW index (step 5). The HNSW index is **created / rebuilt by the migrate / backfill script** | the index created by the ensure is built on an **empty** table and then filled **row by row** during the backfill ⇒ a **weak graph** ⇒ a **pessimistic** recall that is not comparable with a bulk-built index (§4.3's N6 order, §9.3 B-6). The DDL order becomes **enforceable**: *columns → backfill → build / REINDEX the HNSW index → `ANALYZE`* — and the **REINDEX after the backfill is a mandatory step of the prod runbook** (§12.5 steps 4b / 14b, G-6) |
>
> **⇒ the prod deploy is still NOT a "zero-write" deployment** (N7, §12.5): the startup-ensure still **adds the `embedding` column + the provenance columns + the UNIQUE index + the operational indexes** to the prod `knowledge_vectors` table. What changed in v3.0 is only **where the extension comes from** (the operator, not the deploy) and **who creates the HNSW index** (the migrate / backfill script, not the deploy).

> **⛔ N6 (v2.0) + G-6 (v3.0) — the DDL ORDER is binding: the HNSW index is built AFTER the backfill, or rebuilt after the last batch.** The **columns** of 008 run at the **backend startup** (§12.2, `ensureKbVectorSchema()`), i.e. **before** the 2,591-row backfill and **before** the 581-row re-embed — but **the HNSW index (step 5) is NOT part of the startup-ensure any more** (G-6) ⇒ the index is created / rebuilt **by the migrate / backfill script**, in the order below ⇒ **the rule is now enforceable, not aspirational**. (Under the v2.0 behaviour the index was created by the startup ensure — i.e. **before** the backfill — and then filled row-by-row ⇒ a **partially-built / weaker graph** ⇒ the recall measured on it is **lower** than the recall the same corpus gives with a **bulk-built** index ⇒ the published recall is **pessimistic** and is **not comparable** with a production index built in one pass (and with the 100,000-row alternative of §9.3.5).) ⇒ **the mandatory order is:**
>
> | # | Step | Detail |
> |---|------|--------|
> | 1 | the **columns** + the **UNIQUE index** + the operational indexes | the DDL of 008 above (the HNSW index is the only one deferred) |
> | 2 | the **backfill** | the 2,010 migrated rows (the migration of §4.8) |
> | 3 | the **re-embed** | the 581 rows (§4.6.5) |
> | 4 | **build / rebuild the HNSW index** | `CREATE INDEX IF NOT EXISTS idx_kv_embedding_hnsw ON knowledge_vectors USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);` — or, if the index already exists (e.g. it was created by a **previous** deploy, before the G-6 change), **`REINDEX INDEX idx_kv_embedding_hnsw;`**. **⛔ G-6 (v3.0): the startup-ensure does NOT create the index any more ⇒ the migrate / backfill script is the owner of the "build" step** — the operator therefore runs it **explicitly**, as a **mandatory step of the runbook** (§12.5 steps 4b / 14b), and the REINDEX-after-backfill is gated by the SM (a validated backup + a maintenance window + an operational notice) |
> | 5 | **`ANALYZE knowledge_vectors;`** | the planner statistics |
>
> ⇒ the **verification** of step 4 is a **query-plan** check, not a row-count check: the ANN arm's `EXPLAIN` must show the index scan (P-7) **and** the recall measured on the **rebuilt** index is the number that is published. The reindex step is **mandatory** in §12.5 (steps 4b and 14b).

**ivfflat fallback** (only if HNSW is unavailable on a target instance, e.g. pgvector < 0.5):

```sql
-- Requires >= ~10x rows per list to be competitive; lists=100 suits the 10k+ corpus.
CREATE INDEX IF NOT EXISTS idx_kv_embedding_ivfflat
  ON knowledge_vectors USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);
-- ivfflat needs ANALYZE to build usefully:
ANALYZE knowledge_vectors;
```

**Minimum engine / extension versions (this DDL depends on them).**

| Feature used by this migration | Minimum version | Why | Measured on prod (2026-12-16) | Margin |
|---|---|---|---|---|
| PostgreSQL server | **12** | `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` (9.6+) · `CREATE INDEX IF NOT EXISTS` (9.5+) · `CREATE EXTENSION IF NOT EXISTS` (9.1+) | **16.13** (`PostgreSQL 16.13 (Debian 16.13-1.pgdg12+1)`) | 4 major versions |
| pgvector `vector` type | **0.5.0** | the `vector(N)` type with an explicit dimension | **0.8.2** | 3 minor versions |
| pgvector HNSW index (`USING hnsw`) | **0.5.0** | HNSW was introduced in 0.5.0 | **0.8.2** | 3 minor versions |
| pgvector ivfflat index | **0.4.4** | the fallback index (§4.3) | **0.8.2** | — |
| pgvector `vector_dims()` · `<=>` · `vector_cosine_ops` | **0.4.4** | the verification queries (V-2, V-4, V-5) and the ANN operator | **0.8.2** | — |
| pgvector `halfvec` | **0.7.0** | **not used** by this design (a `float16` column would halve the storage at a recall cost) — listed only to complete the version table | n/a | n/a |

> **The version gate is enforced at runtime, never assumed** — see §4.8.2.1. A target that reports an older `extversion`, or no `vector` extension at all, makes the migration **refuse to run** with a clear log. It never silently downgrades to a bytea-only schema.

**Constraint notes**

| Constraint | PG | SQLite |
|-----------|----|--------|
| PK | `knowledge_vectors_pkey (id)` (already exists) | `id INTEGER PRIMARY KEY AUTOINCREMENT` (existing) |
| UNIQUE `entry_id` | **new** `idx_kv_entry_uidx` | existing `entry_id INTEGER NOT NULL UNIQUE` |
| FK `entry_id` → `knowledge_entries(id)` | **not added by this ticket** — prod has no FK today, and adding one would require a validation pass plus a new failure mode on delete. Deletion is handled in application code at `crud.ts:137`. Documented as a known gap (R-6). | existing `FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE` |
| CHECK `dimensions = 384` | not added — a CHECK would break the drain of pre-existing rows with a different dimension; the mismatch is handled at read time (AC-A.7) and at write time (skip + log) | same |

---
### 4.4 SQLite DDL (exact, idempotent)

Applied through the existing schema bootstrap (`schema/tables.ts` + `schema/indexes.ts`, executed by `memory-db-bootstrap.ts:46-69`) and the versioned migration runner (`memory-db-bootstrap.ts:72-88`).

The **executable** SQLite DDL is:

```sql
ALTER TABLE knowledge_vectors ADD COLUMN content_hash          TEXT NOT NULL DEFAULT '';
ALTER TABLE knowledge_vectors ADD COLUMN source                TEXT;
ALTER TABLE knowledge_vectors ADD COLUMN backend_kind          TEXT NOT NULL DEFAULT 'onnx';
ALTER TABLE knowledge_vectors ADD COLUMN needs_reindex         INTEGER NOT NULL DEFAULT 0;
ALTER TABLE knowledge_vectors ADD COLUMN provenance_source     TEXT;
ALTER TABLE knowledge_vectors ADD COLUMN provenance_confidence TEXT;
ALTER TABLE knowledge_vectors ADD COLUMN embedded_at           TEXT NOT NULL DEFAULT (datetime('now'));

-- entry_id is ALREADY UNIQUE in the SQLite schema (schema/tables.ts:52).
-- The bytea-equivalent BLOB column named vector already exists (tables.ts:53).
CREATE INDEX IF NOT EXISTS idx_kv_needs_reindex ON knowledge_vectors(needs_reindex);
CREATE INDEX IF NOT EXISTS idx_kv_model ON knowledge_vectors(model);
```

SQLite's `ALTER TABLE ... ADD COLUMN` has no `IF NOT EXISTS`; the migration runner therefore **probes `sqlite_master` / `PRAGMA table_info` first** and only issues the statement when the column is absent — the same "check then act" pattern as `migrations/003-pending-tasks.ts:11-32` and `migrations/007-add-instinct-tables.ts:9-26`.

**SQLite read path** = brute-force cosine over the `vector` BLOB, reusing the algorithm shape of `snapshot-retrieval.ts:114-119`:

```typescript
// backend/src/modules/memory/vector/vector-search.ts (new) — SQLite branch
const floats = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
// NB: the .slice() copy is REQUIRED — the pg/sqlite drivers may hand back a
// pooled Buffer whose byteOffset is not 4-byte aligned, and the Float32Array
// constructor throws on a misaligned offset. (Observed during the 2026-12-16
// legacy-vector probe.)
```

### 4.5 bytea → vector conversion mechanism (the core mechanism)

**Constraint.** PostgreSQL exposes no SQL function that converts a `bytea` holding IEEE-754 float32 into a `real[]`/`vector`. `float4send` is the reverse direction only. Therefore the decode happens **in the application**, and the result is transported as a **pgvector text literal** that PostgreSQL parses through the `vector` type's input function.

**Step 1 — decode (TypeScript, in the process).**

```typescript
// backend/src/modules/memory/vector/bytea-to-vector.ts (new)
export interface DecodedVector {
  readonly values: Float32Array;   // length 384
  readonly norm: number;
  readonly hasNegativeComponent: boolean;
  readonly isFinite: boolean;
}

export function decodeFloat32Vector(raw: Buffer, expectedDims = 384): DecodedVector | null {
  if (!Buffer.isBuffer(raw)) return null;
  if (raw.byteLength !== expectedDims * 4) return null;         // 1536 B exactly
  // COPY into a fresh, 4-byte-aligned buffer (pg may return a pooled Buffer).
  const copy = Buffer.from(raw);
  const values = new Float32Array(copy.buffer, copy.byteOffset, expectedDims);
  let sum = 0;
  let hasNegative = false;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) return null;                        // NaN / Infinity -> reject
    if (v < 0) hasNegative = true;
    sum += v * v;
  }
  return { values, norm: Math.sqrt(sum), hasNegativeComponent: hasNegative, isFinite: true };
}
```

**Step 2 — format as a pgvector literal.**

```typescript
// toPrecision(9) is the shortest precision that round-trips an IEEE-754
// float32 exactly; the shorter 7-digit form can shift a component by 1 ULP.
export function toPgVectorLiteral(values: Float32Array): string {
  return '[' + Array.from(values, (v) => v.toPrecision(9)).join(',') + ']';
}
```

**Step 3 — bind and cast server-side.**

```typescript
// The pg driver sends an untyped JS string as a text parameter; PostgreSQL
// resolves the parameter type from the INSERT target column and applies the
// vector type input function. The explicit ::vector cast removes any
// ambiguity about the parameter type.
await client.query(
  `INSERT INTO knowledge_vectors
     (entry_id, vector, embedding, model, dimensions, content_hash, source,
      backend_kind, needs_reindex, provenance_source, provenance_confidence, embedded_at)
   VALUES ($1, $2, $3::vector, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
   ON CONFLICT (entry_id) DO UPDATE SET
     vector = EXCLUDED.vector, embedding = EXCLUDED.embedding, model = EXCLUDED.model,
     dimensions = EXCLUDED.dimensions, content_hash = EXCLUDED.content_hash,
     source = EXCLUDED.source, backend_kind = EXCLUDED.backend_kind,
     needs_reindex = EXCLUDED.needs_reindex, provenance_source = EXCLUDED.provenance_source,
     provenance_confidence = EXCLUDED.provenance_confidence, embedded_at = EXCLUDED.embedded_at`,
  [entryId, buf, literal, model, dims, hash, source, backendKind, needsReindex, provSrc, provConf],
);
```

**Step 4 — verify the conversion in the database (the decisive check).**

```sql
-- (a) the stored vector has the right arity
SELECT vector_dims(embedding) AS dims FROM knowledge_vectors WHERE entry_id = $1;
-- (b) the stored vector is identical to the one we sent (cosine distance 0)
SELECT embedding <=> $2::vector AS self_distance FROM knowledge_vectors WHERE entry_id = $1;
-- (c) the bytea copy and the pgvector copy agree (bit-level for float32)
SELECT (SELECT COUNT(*) FROM knowledge_vectors
        WHERE entry_id = $1 AND vector = $3::bytea) AS bytea_matches;
```

- (a) must return **384**.
- (b) must return **0** (or a float32 rounding residue ≤ 1e-6).
- (c) must return **1** — the bytea written and the bytea decoded back from the pgvector column must be byte-identical. This is the strongest single assertion and it is what makes the migration trustworthy.

**Why not a pure-SQL conversion?** Three candidates were rejected:

| Candidate | Why rejected |
|-----------|--------------|
| `decode(vector::bytea,'hex')` + `string_to_array` + `::real[]` | Produces the raw float32 **bytes as text**, not the float values. Reinterpreting them needs a byte-order-aware decoder that SQL cannot express. |
| `float4recv()` | Internal function, `internal` argument type, not callable from SQL. |
| `unnest` + `get_byte()` | `get_byte` returns 0-255 per byte; reconstructing an IEEE-754 float32 needs exponent/mantissa arithmetic on 4 bytes — not expressible in portable SQL. |

The application-side decode is also **directly unit-testable** (no DB needed) and is the only approach that works identically for PG and SQLite.

> **⛔ N7 (v2.0) — the static-analysis caveat of the conversion path.** The **conversion** above lives in `backend/src/modules/memory/vector/bytea-to-vector.ts` (a **normal** module ⇒ ESLint + `tsc` apply). The **admin surface** that exposes it (`backend/src/admin/db/kb-embeddings.ts`) is **excluded from both ESLint and `tsc`** (`backend/eslint.config.js:29` ignores `src/admin/`; `backend/tsconfig.json:20` excludes `src/admin/**`) ⇒ the admin path is **statically unanalysed** and requires a **dedicated file-scoped type-check + a manual review** in the QA sign-off (§5.1, the N7 note; §14.1 R-16). **No shared-config change is proposed** — removing the exclusion would change the analysis of every admin module in the repo (a repo-wide effect owned by another ticket).

### 4.6 Legacy 2,591 vectors — provenance handling

#### 4.6.1 What was measured

> **Correction (2026-12-16 ~13:40).** The first version of this section extrapolated a **400-row sample** to the whole population. That extrapolation was **wrong**: the sample fell entirely inside the ONNX group. The numbers below are the **full 2,591-row** measurement performed by the SM (read-only on `sa4e_db_uat`), reproduced in `documents/KB-RAG-PIPELINE/evidence/legacy-vector-provenance-audit.md`. The SA's earlier 400-row figures are kept **only** where they are still valid, and are explicitly scoped to the ONNX group.

**Population-level facts (all 2,591 rows)**

| Test | Population | Result | Meaning |
|------|-----------|--------|---------|
| `octet_length(vector)` distinct values | **2,591 / 2,591** | **1 value: 1536** | every legacy vector is 384 × float32 |
| Dimensions | **2,591 / 2,591** | **384** | homogeneous |
| L2 norm | **2,591 / 2,591** | min 0.9999995 · max 1.0000005 · avg 1.0 | all vectors are L2-normalised |
| Components exactly `0` | **2,591 / 2,591** | **0** | no zero-padding |
| Non-finite components | **2,591 / 2,591** | **0** | every row decodes to a finite float32 vector |

**The two groups (the discriminator is the sign of the components)**

| Indicator | **ONNX group** | **hash group** | Theoretical value for a normalised sin-hash | Meaning |
|---|---|---|---|---|
| Row count | **2,010** (77.6 %) | **581** (22.4 %) | — | the population is **not** homogeneous |
| Rows with ≥ 1 negative component | **2,010** | **0** | the hash backend emits `x - Math.floor(x)` ∈ [0,1) ⇒ **no negative component** (`HashEmbeddingBackend.ts:22-25`) | the **sign test separates the two groups exactly** |
| L2 norm | 0.9999995 – 1.0000005 | **exactly 1.0000000** | a float64 L2-normalised hash vector is exactly 1 | a second, independent confirmation |
| min / max component | -0.23825 / 0.23155 | **0 / 0.09586** | the hash magnitude is bounded by ≈ 0.096 (the components are *not* re-centred) | the hash components are non-negative **and** small |
| mean component | 0.00005 | **0.04412** | **0.0442** ✔ | the theoretical mean of a uniform [0,1) draw is 0.5 ⇒ after L2 normalisation the mean lands at ≈ 0.0442 — **the measurement matches the theory** |
| std component | 0.05103 | 0.02565 | ≈ 0.0128 – 0.026 ✔ | consistent |
| mean pairwise cosine within the group (sampled) | **0.5129** | **0.7498** | **E[cos] = 0.75 for two independent sin-hash vectors** ✔ | the hash group's pairwise cosine is **exactly** the random-vector expectation ⇒ the group is a **pseudo space with no shared semantics**; the ONNX group's 0.5129 shows a real semantic structure |
| Norm of the corpus-mean vector | — | — | corpus-mean norm = **0.5566** (the random-vector threshold is 1/√N = 0.0196) | the corpus has a **shared semantic direction** — which is exactly what the hash group lacks |

**Reproducibility probe on the hash group (5 rows, SM).** Re-running the exact `HashEmbeddingBackend` algorithm over three recipes (`summary + ' ' + content`, `content` only, `summary` only) does **not** reproduce the stored bytes bit-exactly (max abs diff ≈ 0.08 — the text hashed at ingest time differs from the text now in the DB, or a different recipe was used). **But** the cosine between the *recomputed* hash vector and the *stored* vector is **0.72 – 0.77 ≈ E[cos] = 0.75** — precisely the cosine of two *independent* hash vectors. That is the decisive evidence: the stored rows and the recomputed rows are **the same kind of object** (a hash vector), not the same bytes.

**Recipe evidence — superseded by audit #2 (2026-12-16 ~15:40).** The 12-row probe below showed a high cosine for `summary + ' ' + content`, but it was **far too small a sample to establish a single recipe for the whole group**. Audit #2 measures the recipe on a **150-row id-stratified sample** and shows the recipe is **not uniform**. The 12-row figures are kept only as a historical note.

> **The 12-row probe (historical, ONNX-suspected set).** Cosine **mean 0.9975 / p50 0.9979 / min 0.9955** against a fresh ONNX embedding of `summary + ' ' + content` with `Xenova/paraphrase-multilingual-MiniLM-L12-v2`; `content`-only scored **0.9658**; the 4,000-char slice vs the full text was indistinguishable (the tokenizer truncates at 512 tokens). Audit #2 **confirms** the truncation observation but **contradicts** the "one single recipe" inference.

#### 4.6.1a Test #2 — the space separation, confirmed **without using text** (audit #2)

> **Source:** `documents/KB-RAG-PIPELINE/evidence/legacy-vector-text-drift-audit.md` §3 (SM, 2026-12-16 ~15:40, read-only on `sa4e_db_uat`). **Method:** build the **mean vector of the 2,010 ONNX rows**, then measure `cosine(row, mean_onnx)` for **all 2,591 rows**. A real ONNX vector shares a **common semantic direction** ⇒ the cosine is clearly positive; a hash vector is **orthogonal** to that direction ⇒ the cosine is ≈ 0. **This test uses no text ⇒ it is immune to text drift.**

| Indicator | **ONNX group (2,010)** | **hash group (581)** |
|---|---|---|
| mean | **0,6712** | 0,0035 |
| p05 | 0,3470 | −0,0375 |
| p50 | 0,7518 | 0,0047 |
| p95 | 0,8521 | 0,0371 |
| **min** | **0,1395** | −0,0657 |
| **max** | 0,9260 | **0,0918** |
| Bucket `< 0,20` | **5** | **581 (100 %)** |
| Bucket `≥ 0,60` | 1,323 | 0 |

⇒ **The two groups do not overlap**: `min(ONNX) = 0,1395 > max(hash) = 0,0918` ⇒ a **gap of 0,0477**. This is the **second, independent** confirmation of the 2,010 / 581 split (the first was the sign test + the norm + the mean component, §4.6.1 above). **The split and the verdict function of §4.6.2 are confirmed correct.**

> **The 5 borderline rows must NOT be skipped.** `601109` (411 chars, a security report) · `102366` (`"test"` / `"test"`, 8 chars) · `588564` · `588565` · `594816` — all are **genuine ONNX vectors** (mixed-sign, L2 = 1); they merely have very short / atypical text, so their embedding has a small component along the common semantic direction. **This is exactly why the runtime verdict (§4.6.2) must NOT use a `cosine-to-mean ≥ X` threshold** — that would skip 5 legitimate rows for no technical reason. The text-independent test above is a **verification of the conclusion**, **not** a runtime criterion (SM decision, 2026-12-16 ~15:40).

#### 4.6.1b Text drift — the recipe used at ingest time is **not uniform** (audit #2)

> **Source:** `documents/KB-RAG-PIPELINE/evidence/legacy-vector-text-drift-audit.md` §4 and §5. **Sample:** **150 ONNX rows, id-stratified** (deterministic `floor(i × 2010 / 150)`) ⇒ representative across the whole id range (the earlier 400-row sample bias is gone). **Recipe A** = the current production recipe: `` `${summary} ${content}`.slice(0, 4000) `` (`crud-ingest.ts:87`).

| Indicator (cosine of a fresh ONNX embedding vs the stored vector) | **Recipe A** | Recipe B (`content` only) | Recipe D (`content`, not truncated) |
|---|---|---|---|
| mean | **0,8561** | 0,8646 | 0,8646 (= B) |
| p10 | 0,5006 | 0,4285 | — |
| p50 | **0,9912** | 0,9550 | — |
| p90 | 0,9991 | 0,9858 | — |
| min | 0,0658 | 0,0842 | — |
| max | 1,0000 | 0,9963 | — |
| **≥ 0,95 (still "fresh")** | **88 / 150 = 58,7 %** | 90 / 150 = 60,0 % | — |
| **< 0,95 (drifted)** | **62 / 150 = 41,3 %** | 60 / 150 = 40,0 % | — |
| of which `< 0,50` | 15 / 150 = 10,0 % | 19 / 150 | — |
| of which `0,50 – 0,80` | 25 / 150 | 7 / 150 | — |
| of which `0,80 – 0,95` | 22 / 150 | 34 / 150 | — |

⇒ **58,7 %** of the ONNX rows still match their current text at `cosine ≥ 0,95`; **41,3 % have drifted** — the stored vector describes an **older version** of the content (the source files were edited after the ingest, roughly 2026-08-15 → 2026-12-16, ≈ 4 months).

⇒ **Recipe D = Recipe B** ⇒ truncating at **4,000 characters has no effect** (the tokenizer truncates at 512 tokens ⇒ a long `summary + content` and a long `content` are cut alike). This **confirms** the "4,000-char slice vs full text is indistinguishable" observation of §4.6.1 above.

**The recipe at ingest time was not uniform (the same 150-row sample):**

| Result | Rows | Share | Meaning |
|---|---|---|---|
| **Recipe A wins** (`summary + ' ' + content`) | 88 | **58,7 %** | the current production recipe |
| **Recipe B wins** (`content` only) | 21 | **14,0 %** | ⇒ **a second, historical recipe exists** |
| Tie (A ≈ B) | 6 | 4,0 % | short text ⇒ the two recipes are near-equivalent |
| **Neither recipe matches** | 35 | **23,3 %** | the text changed too much since the ingest (or a third recipe was used) |

Clear examples of "embedded with `content` only" (A low, B high): `592716` (`documents/SA4E-14/STP.md`, A 0,514 / B **0,971**) · `599487` (0,673 / **0,988**) · `594739` (`documents/SA4E-30/RUN-LOG.md`, 0,700 / **0,985**) · `594854` (`documents/SA4E-34/BRD.md`, 0,820 / **0,981**) · `596710` (`documents/SA4E-47/BRD.md`, 0,834 / **0,984**) · `591186` (`documents/SA4E-110/SECURITY-REVIEW.md`, 0,783 / **0,952**) · `539703` (`pega-schema/Rule-Application`, 0,878 / **0,954**).

**Conclusion (the corrected D-1, audit #2):** the 2,591 legacy vectors are **two different kinds of object**:

- **2,010 rows** are genuine ONNX vectors of the **currently configured model** (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`) — confirmed by a **text-independent test** (`cosine` to the ONNX mean direction: min **0,1395** > max of the hash group **0,0918** ⇒ **no overlap**, gap **0,0477**). Their provenance is **recoverable** — they can be migrated as they are. **But the text recipe used at ingest time is NOT uniform**: measured on the 150-row id-stratified sample ⇒ recipe A **58,7 %**, recipe B (`content` only) **14,0 %**, neither **23,3 %** ⇒ **the vector is not guaranteed to have been produced from `summary + ' ' + content`**, and **41,3 %** of the rows no longer describe their current text.
- **581 rows** are **`sin-hash-fallback`** vectors: a *pseudo* space, **not comparable** with the ONNX space (`EmbeddingService.ts:17-21` states the invariant explicitly: *"vectors from the two backends are NOT comparable … Switching backends invalidates stored vectors — run a full reindex"*). They must be **skipped** on migration (AC-A.7) and **re-embedded with the real ONNX backend** before they may join the searchable corpus (§4.6.4, §4.6.5).

> **The plan's assumption was half-right.** The plan said *"backend là hash-fallback ⇒ skip theo AC-A.7"*. The **skip rule is right** and the TDD's verdict function implements it correctly (§4.6.2). What was wrong was the claim that the **whole** corpus is ONNX.
>
> **Two corrections, two different scopes.** Audit #1 (the space split) **changes what is migrated**: 2,010 + 581. Audit #2 (this section) **does not change the split** — it corrects the **meaning of `content_hash`** (§4.6.3) and adds a **reported metric** for the text drift (§6.1, §10.2, AC-A.1c). Drift is a **property of the 4-month ingest history**, not a migration defect ⇒ it is **measured and reported, never a blocking gate** (SM decision, 2026-12-16 ~15:40; see §9.3).

#### 4.6.1c The canonical recipe A — ONE formula, ONE source of truth (v3.2 — D31)

> **⛔ D31 (v3.2) — WHY THIS SUBSECTION EXISTS.** The TDD has used the phrase *"recipe A"* for the current production embedding recipe since §4.6.1b, but **two different byte-level formulations of it shipped in parallel**, and the TDD never named the canonical one. The consequence is not cosmetic: the recipe is the **input of the content hash**, and the content hash is simultaneously the **dedupe key** of the re-enqueue (§4.6.5 R-2) **and** the **traceability proof** of the vector that was actually embedded (the `knowledge_vectors.content_hash` — `backend/src/modules/memory/vector/vector-writer.ts:119` + `provenance.ts:66`). ⇒ if the two formulations disagree by a single byte, the re-enqueued task's hash and the embedded text's hash disagree ⇒ the dedupe key and the traceability proof **both** become wrong, silently.

**The two shipped formulations (read from the code, 2026-12-17).**

| # | Formulation | Location | Behaviour on a **NULL** column |
|---|-------------|----------|------------------------------|
| **1** | `` `${summary ?? ''} ${content ?? ''}`.slice(0, 4000) `` | **shipped TS** — `backend/src/modules/memory/vector/provenance.ts:58-63` (`buildEmbeddingText`), the limit at `:29` (`EMBEDDING_TEXT_LIMIT = 4000`) | a NULL becomes **`''`** and the **separator space is ALWAYS kept** ⇒ `" content"` |
| **2** | `left(concat_ws(' ', e.summary, e.content), 4000)` | **shipped SQL** — `backend/scripts/kb-vector-store/lib/migrate/migrate-apply.mjs:153-155` (`requeueStale`) — used **twice** in the same statement (once for the payload text, once for the hash) | `concat_ws` **SKIPS** a NULL argument ⇒ **no separator is emitted** ⇒ `"content"` (**one byte less**) |

⇒ the two forms agree **iff `summary` IS NOT NULL AND `content` IS NOT NULL**. They differ by exactly **one space** when either column is NULL.

**The measured evidence (read-only, UAT `sa4e_db_uat`, 2026-12-17).**

| Population | `summary_null` | `content_null` | `summary_empty` | `content_empty` | **mismatches (form 1 vs form 2)** |
|---|---|---|---|---|---|
| the **2,591** legacy entries | **0** | **0** | **0** | **0** | **0 / 2,591** |
| the **244** `VECTOR_EMBEDDING` tasks | — | — | — | — | **0 / 244** |

⇒ **the divergence is a LATENT risk, not a materialised one.** It is recorded here so that a later corpus (or a future ingest that writes a NULL summary) does **not** turn it into a silent corruption: the risk is **0 today**, and the **cause** is now closed by the rules below.

**The normative rules (v3.2).**

| # | Rule | Detail |
|---|------|--------|
| **RA-1** | **ONE canonical recipe A — the shipped helper** | the canonical text is **`buildEmbeddingText(summary, content)`** (`backend/src/modules/memory/vector/provenance.ts:58-63`) ⇒ `` `${summary ?? ''} ${content ?? ''}`.slice(0, 4000) ``. **Rationale:** the **measurement side** (the V-6′ / V-10 drift verification, the benchmark seed, the re-embed) already calls this helper ⇒ choosing it keeps the **measurement parity** — the hash that is verified is the hash that is written. **Every** writer of the embedding text in 467 (the migration backfill, the re-enqueue, the drain guard of §11.5.1a) MUST use this helper or its SQL equivalent — never a third formulation |
| **RA-2** | **the equivalent SQL form** | `left(coalesce(e.summary, '') \|\| ' ' \|\| coalesce(e.content, ''), 4000)` — this is the SQL **equivalent of the canonical helper** under **all** NULL combinations (the `\|\|` operator is NULL-propagating, hence the two `coalesce`s). **The shipped `concat_ws` form is ACCEPTED only under the explicit condition "both columns are NOT NULL"** — that condition holds on the measured corpus (**0 NULLs / 2,591**) but it is **not** guaranteed ⇒ the normative form is the `coalesce` form, and the `concat_ws` form is **deprecated** |
| **RA-3** | **ONE source of truth for the re-enqueue hash** | **`requeueStale` MUST compute the `pending_tasks.content_hash` from the SAME text it puts into the payload.** In the shipped code the payload text and the hash are computed by **two independent expressions** (`:153` and `:155`) ⇒ a divergence between them is structurally possible. ⇒ **the implementation MUST derive both from ONE expression** (a CTE / a sub-select / a `LATERAL`, or a JS-side constant — the shape is DEV's choice, the **invariant** is not) |
| **RA-4** | **the invariant** | for **every** task created by the re-enqueue: **`pending_tasks.content_hash` = `sha256(the text in `payload.text`)`** ⇒ and after the drain, that same text is the one that is embedded ⇒ **`knowledge_vectors.content_hash` = `sha256(the text in `payload.text`)`** ⇒ the two hashes are **equal**. ⇒ the hash is simultaneously the **dedupe key** and the **traceability proof** — there is **no second** hash anywhere in the chain |
| **RA-5** | **the drain guard consumes the SAME recipe** | the stale-text guard of §11.5.1a compares `sha256(payload.text)` with `sha256(buildEmbeddingText(currentSummary, currentContent))` ⇒ the guard is meaningful **only** if the payload text was produced by the canonical recipe ⇒ RA-1 … RA-3 are a **precondition of the guard**, not an independent nicety |

**The implementation map (D31).**

| File | Function / lines | The change |
|------|------------------|------------|
| `backend/scripts/kb-vector-store/lib/migrate/migrate-apply.mjs` | **`requeueStale`** (`:148-168`) | the payload text (`:153`) and the hash source (`:155`) MUST be **one expression** built on the **canonical recipe** (RA-1/RA-2) ⇒ the `concat_ws` form is replaced by the `coalesce` form (or the row is fetched and the text is built with the shipped helper) |
| `backend/src/modules/memory/vector/provenance.ts` | `buildEmbeddingText` (`:58-63`), `contentHash` (`:66-68`) | **UNCHANGED** — this is the canonical helper; 467 does **not** edit it (it is the reference implementation the SQL must match) |

> **Cross-ticket note.** The known divergence between the **ingest-time** recipe (`crud-ingest.ts:87`, built from the in-memory values) and the **stored-row** recipe (this section) is **unchanged** and remains **out of scope** — it is the *ingest* path that must be aligned, and it is escalated in §16 (U-17 / U-18). **D31 does not touch it:** D31 is about the **one** recipe used **inside 467** (the re-enqueue + the drain guard), not about the 4-month ingest history.

#### 4.6.2 The verdict function

```typescript
// backend/src/modules/memory/vector/provenance.ts (new)
export type ProvenanceVerdict =
  | { kind: 'migratable'; backendKind: 'onnx'; model: string; confidence: 'measured' | 'verified_recompute' }
  | { kind: 'skip'; reason: string };

export function classifyLegacyVector(decoded: DecodedVector | null, activeModel: string): ProvenanceVerdict {
  if (!decoded) return { kind: 'skip', reason: 'byte_length_or_not_finite' };
  if (!decoded.hasNegativeComponent) {
    // Every component is non-negative -> sin-hash signature -> a DIFFERENT
    // vector space than the ONNX one. It must not be compared with ONNX
    // vectors, so it is skipped with needs_reindex=true (AC-A.7).
    return { kind: 'skip', reason: 'hash_backend_signature_not_comparable' };
  }
  if (Math.abs(decoded.norm - 1) > 1e-3) {
    return { kind: 'skip', reason: 'l2_norm_out_of_range:' + decoded.norm.toFixed(6) };
  }
  return { kind: 'migratable', backendKind: 'onnx', model: activeModel, confidence: 'measured' };
}
```

**Measured outcome for the current prod data (corrected 2026-12-16 ~13:40):**

| Verdict | Rows | `backend_kind` | `model` | `needs_reindex` | `embedding` (the pgvector column) |
|---------|------|---------------|---------|-----------------|-----------------------------------|
| `migratable` (confidence `measured`) | **2,010** | `onnx` | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` | `false` | **written** — the bytea decoded and converted (384 dims) |
| `skip` — `hash_backend_signature_not_comparable` | **581** (22.4 %) | `hash` | `sin-hash-fallback` | **`true`** | **NULL** — the row is **not** written into the ONNX space and is **not** in the HNSW index |

⇒ **`migrated = 2,010`, `skipped = 581` (each with the concrete reason `hash_backend_signature_not_comparable`), `mismatch = 0`.**

**The function above is unchanged and correct** — the sign test (`hasNegativeComponent`) is exactly the discriminator the full-population audit validated (2,010 rows with a negative component ↔ 2,010 ONNX; 581 rows without ↔ 581 hash). **The earlier error was in the measured conclusion, not in the verdict logic**: the first version of this TDD extrapolated a 400-row sample (which fell entirely inside the ONNX group) to the whole population and claimed *"2.591 / 2.591 → migratable, 0 skipped"*. **That claim is withdrawn.**

**What the skip means operationally.** A skipped row is **not** lost: its raw bytes are preserved in the legacy bytea column (`knowledge_vectors.vector`, the byte-identity path of §4.5), its provenance is recorded, and it is **excluded from every ANN and exact-scan result** until it is re-embedded (§4.6.4). It is also **counted and reported** — `stale_vectors` in the stats endpoint (§10.2) — so the 581 can never be silently forgotten.

> **Important for the implementer — `skip` does not mean "not written".** The verdict decides **what may be written into the `embedding` column**, not **whether the row exists**. A skipped row is still **inserted into `knowledge_vectors`** with its full provenance (Branch B of §4.6.3): `vector` (the original bytes), `model`, `dimensions`, `content_hash`, `source`, `backend_kind`, `needs_reindex`, `provenance_source`, `provenance_confidence`, `embedded_at` — and `embedding = NULL`. The `backend_kind` / `model` values for a skipped row are **derived from the skip reason** (the reason `hash_backend_signature_not_comparable` ⇒ `backend_kind='hash'`, `model='sin-hash-fallback'`); a skip with another reason (e.g. `byte_length_or_not_finite`) ⇒ `backend_kind='unknown'`, `model=NULL`, `needs_reindex=true`, `embedding=NULL`. This is what makes the **2,591 rows with a complete provenance** (AC-A.1) possible even though only **2,010** of them are searchable.

#### 4.6.3 Row-level provenance written by the migration

**Branch A — the 2,010 ONNX rows (migrated as they are).**

| Column | Value for a legacy ONNX row |
|--------|-----------------------|
| `model` | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (the active model id, `cfg.embeddingModelId`) |
| `dimensions` | `384` |
| `backend_kind` | `onnx` |
| `needs_reindex` | `false` |
| `content_hash` | sha256 hex of the entry's **current** text, recipe A: `` `${summary} ${content}`.slice(0, 4000) `` (the exact recipe of `crud-ingest.ts:87`). **Semantics (redefined, SM decision 2026-12-16 ~15:40): this is the RE-INDEX / DEDUPE KEY of the current text — NOT proof that the vector was produced from that text.** See the warning below. |
| `source` | `knowledge_entries.source` at migration time |
| `provenance_source` | `legacy_bytea_converted` |
| `provenance_confidence` | `measured`; upgraded to `verified_recompute` for rows included in the 50-row re-embed sample that passed `cosine ≥ 0.95` |
| `embedded_at` | migration timestamp (the vector was produced earlier, but the row was produced now; the original timestamp is not recoverable from the bytea) |
| `vector` (bytea) | the **original bytes**, copied verbatim (byte-identity preserved, §4.5) |
| `embedding` (pgvector) | the converted 384-dim vector |

**Branch B — the 581 hash rows (skipped, quarantined, re-embed pending).**

> **⚠️ For the implementer — `content_hash` is NOT a provenance proof.** The ingest history used **at least two different recipes** (recipe A `summary + ' ' + content` = **58,7 %**, recipe B `content` only = **14,0 %**, neither = **23,3 %**, measured on a 150-row id-stratified sample — §4.6.1b), and **41,3 %** of the rows no longer describe their current text (drift, ≈ 4 months of edits after the ingest). Therefore:
> - **Do NOT** use `content_hash` as evidence that a stored vector was produced from that text, and **do NOT** use it to *skip* or *accept* a row at runtime — the **space** verdict (§4.6.2) is the only runtime criterion.
> - **Do** use `content_hash` for what it is: the **identity key of the current text** ⇒ the key that says *"this entry's text has changed since the last time we embedded it"* ⇒ the key the **re-index** and the **dedupe** use to decide whether a re-embed is needed (and the key the write path of §4.5 / the task queue compare on).
> - The **drift** between the stored vector and the current text is a **separate, measured metric** (`legacy_text_drift_rate`, §6.1 / §10.2 / AC-A.1c) — **not** a column, **not** a gate.

| Column | Value for a legacy hash row |
|--------|-----------------------|
| `model` | **`sin-hash-fallback`** — the name of the pseudo space. **Not** the ONNX model id: a row must never claim a model whose space it does not belong to |
| `dimensions` | `384` (the shape is identical — only the **space** differs) |
| `backend_kind` | **`hash`** |
| `needs_reindex` | **`true`** |
| `content_hash` | sha256 hex of the entry's **current** text, **the same recipe A** as Branch A — so the two branches are comparable and the **re-embed pass** of §4.6.5 can reuse the key. **For these rows the hash is not a drift signal at all**: the stored vector is a hash-space vector, so it is **replaced** wholesale by the re-embed, not "refreshed" |
| `source` | `knowledge_entries.source` at migration time |
| `provenance_source` | **`legacy_bytea_hash_space`** |
| `provenance_confidence` | `measured` (the space classification is measured: sign + norm + mean + pairwise cosine, §4.6.1) |
| `embedded_at` | migration timestamp (the row was produced now; the original timestamp is not recoverable) |
| `vector` (bytea) | the **original bytes**, copied verbatim — the raw hash vector is **preserved** for forensics and is the fallback if the source text turns out to be unrecoverable |
| `embedding` (pgvector) | **NULL** |

> **The hard rule.** A hash-space vector is **never** written into the `embedding` column, and therefore **never** enters `idx_kv_embedding_hnsw` and **never** enters the exact-scan candidate set. If a future implementation chooses to write it into `embedding` anyway, the row **must** carry `needs_reindex = true` **and** be excluded from every query by the `WHERE needs_reindex = false` filter (AC-A.7) — **and** that implementation is **rejected by this design** because it would poison the ANN index with a foreign space and make the recall/p95 measurements meaningless.

#### 4.6.4 Re-index policy (when the backend changes)

`EmbeddingService.ts:17-21` states the invariant: *"vectors from the two backends are NOT comparable … Switching backends invalidates stored vectors — run a full reindex"*. The schema makes that enforceable:

| Trigger | Action |
|---------|--------|
| `embedding.backend` config switches `onnx → hash` (or the reverse) | Every row with `backend_kind <> <active>` is marked `needs_reindex = true` by a dedicated pass in the migration runner (the `mark-stale` mode — `KB_VECTOR_MARK_STALE=1`) and is **excluded from ANN results** (read-time filter) until re-embedded. |
| `embeddingModelId` config changes | Same as above — a model change is also a vector-space change. |
| `needs_reindex = true` row | Excluded from the ANN query (`WHERE needs_reindex = false`) **and** counted in the `stale_vectors` metric (§10.2). It is never silently scored. |
| **The 581 legacy hash rows (this ticket)** | They are `needs_reindex = true` **from the start** (they were produced by a different backend). The **re-embed pass** of §4.6.5 brings them back into the ONNX space. This is the *same* mechanism as a backend switch — the corpus is simply **born in a mixed state** and must be normalised **once**. |
| **A row that is in the RIGHT space but whose text has drifted** (the 2,010 ONNX rows of §4.6.1b — the vector no longer describes the current text) | `needs_reindex` **stays `false`** — the vector is in the **correct space**, therefore it is **safe for the ANN** and must keep being served. The row is **counted** in the `legacy_text_drift_rate` metric (§6.1 / §10.2 / AC-A.1c) and reported. **Recreating the vector is the job of a separate re-embed pass and is NOT part of AC-A.1** (SM decision 2026-12-16 ~15:40: the 2,010 are **not** re-embedded in this ticket — it is a change of the corpus's semantics, not a migration). |

#### 4.6.5 The re-embed pass for the 581 hash rows — bringing the corpus to a single vector space

> **Why this pass exists.** After the migration alone, the searchable corpus is **2,010 ONNX rows** and **581 rows are quarantined** (`needs_reindex = true`). AC-A.1, AC-A.5 and the benchmark (§9.3) require a corpus that is **homogeneous in one vector space** — mixing a pseudo space into the ANN index would make the recall/p95 numbers meaningless (the SM's audit §4: *"581 vector hash sẽ bị ghi vào cùng không gian ONNX … đầu độc ANN index"*). The pass is therefore **not optional** — it is the difference between a correct corpus and a poisoned one.

**The mechanism (4 steps, no new infrastructure).**

| # | Step | Detail | Guard |
|---|------|--------|-------|
| R-1 | **mark stale** | `npm run kb:vector:migrate:apply` with `KB_VECTOR_MARK_STALE=1` sets `needs_reindex = true` + `backend_kind = 'hash'` + `model = 'sin-hash-fallback'` for the 581 rows (already the migration's default for them) | the write guard: target = `sa4e_db_uat`, `KB_VECTOR_BACKUP_VERIFIED=1` + `KB_VECTOR_ALLOW_WRITE=1`; `KB_VECTOR_ALLOW_PROD=1` for prod |
| R-2 | **re-enqueue** | `npm run kb:vector:migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1` inserts a `VECTOR_EMBEDDING` task for each of the 581 `entry_id`s (`status='PENDING'`, `entry_id`, `task_type='VECTOR_EMBEDDING'`), reusing the existing task repository (`PendingTaskRepositoryWrites.create`) so the dedupe rules of 468 apply. **N6 (v2.0) — the INSERT MUST carry `content_hash` and `retry_count = 0`.** The shipped INSERT (`backend/scripts/kb-vector-store/lib/migrate/migrate-apply.mjs:81-99`) carries **neither** ⇒ the row lands with a **NULL `content_hash`** ⇒ the dedupe key `(entry_id, task_type, content_hash)` of 468 (§7.1 of the 468 TDD) is **broken** (a NULL key never matches, and the partial unique index of 468 explicitly excludes `content_hash IS NULL` rows) ⇒ the re-enqueue can create **duplicates** on every re-run. `content_hash` = the sha256 of the **canonical payload** (the same `computeContentHash` of 468, over the parsed payload) ⇒ the re-enqueued row is **comparable** with the rows the normal ingest path creates. `retry_count = 0` ⇒ a re-enqueued task starts with a **clean** retry budget | the same write guard; **⛔ S-7 code↔spec correction (v3.1): the v3.0 text said *"bounded by `KB_VECTOR_LIMIT` (default 581)"* — the shipped code's `KB_VECTOR_LIMIT` default is **0 = NO bound** (`backend/scripts/kb-vector-store/migrate-vectors.mjs:42`) ⇒ the re-enqueue is **unbounded** and creates a task for **every** stale row ⇒ **all 581** tasks are created; the `581` was a *measured count*, never a code default. The **drain** that consumes them **is** bounded — and its scope/budget is now explicit (§11.5, D24).** **N6: the re-enqueue MUST ABORT (exit ≠ 0, `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING`, zero writes) if the column `pending_tasks.content_hash` does not exist** — i.e. before the migration 009 of 468 has been applied. **⇒ the re-embed pass (T+3) runs AFTER the slice C of 468** (SM decision 7, §5.6.5). **⛔ G-1 (v3.0): the code's error code is `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING`** (`cli-error-codes.ts:20`) — the detection is a **feature-detect of the column**, the abort happens **before the first write** ⇒ **zero write** |
| R-3 | **drain (re-embed)** | `npm run kb:vector:drain:apply` processes the new tasks through the **real ONNX backend** (`EmbeddingService` → `OnnxEmbeddingBackend`), then UPSERTs into `knowledge_vectors` on `entry_id`: `backend_kind='onnx'`, `model='Xenova/paraphrase-multilingual-MiniLM-L12-v2'`, `needs_reindex=false`, `provenance_source='onnx_reembed'`, `provenance_confidence='verified_recompute'`, `embedded_at=NOW()`, `embedding` = the new pgvector value | the same write guard; the UPSERT requires `idx_kv_entry_uidx` (D-2) — already created by the migration |
| R-4 | **verify** | `npm run kb:vector:verify` re-runs V-1 … V-10; the expected state is now **2,591 rows with `embedding IS NOT NULL` and `needs_reindex = false`**, all in the ONNX space (V-10 reports the text drift — it **never fails** the verification) | read-only |

**Ordering (hard constraint).**

> **⛔ G-2 (v3.0) — RE-A-2 MUST be enforced on EXACTLY THREE write paths — the list is exhaustive.**
>
> The N6 (v2.0) wording said *"the guard MUST be invoked by **every** write path that can write the `embedding` column"* — an **open-ended** formulation that the implementation did **not** satisfy: the TA review round 2 established that the shipped guard covered **1 of 3** paths. ⇒ **the TDD now enumerates the three paths explicitly.** There is **no fourth path**: the drain is the single canonical re-embed path (§4.6.5, the `ReembedPass` direct write is removed — DEV batch 3), and the re-embed is **not** a second embedder loop.
>
> | # | Write path | Where it writes | What it writes | The guard it MUST run — and **when** | The evidence |
> |---|-----------|-----------------|----------------|----------------------------------------|----------|
> | **(a)** | the **migration backfill** — `applyRows` | `backend/scripts/kb-vector-store/lib/migrate/migrate-apply.mjs` (the `applyRows` batch writer) | `embedding` (the converted pgvector literal) + `model` + `dimensions` + the provenance columns, for the **2,010** migrated ONNX rows | **the model-space guard (RE-A-2) MUST run BEFORE the first write of the batch** — i.e. the corpus's distinct `model` is measured **once per run, before the first `applyRows` write**, and a mismatch **aborts the whole run with zero writes**. **The guard MUST NOT be evaluated lazily per row** (a per-row check that writes the earlier rows before discovering the mismatch would leave a **partially written** corpus) | an **integration test** that seeds a corpus whose distinct `model` ≠ the active model and asserts **zero rows written** in `knowledge_vectors` |
> | **(b)** | the **drain / batch writer** | `backend/src/modules/memory/vector/vector-drain.ts` (the `VECTOR_EMBEDDING` drain) → `persistLiveEmbedding` | the live pgvector `embedding` of the **drained** tasks (the 244 + the 581 re-embedded) | **the model-space guard (RE-A-2) already runs** ⇒ **keep it**, and keep its scope: the guard is re-evaluated **at each write** (RE-A-7), not once at the start | the existing IT (`kb-vector-write-guards.it.test.ts`) + the drain report |
> | **(c)** | the **live writer** — `persistLiveEmbedding` | `backend/src/modules/memory/vector/vector-writer.ts:106-148` (called by the normal ingest path, e.g. `backend/src/modules/memory/task-queue/code-summary.ts:133`) | the live pgvector `embedding` of a **freshly ingested** entry | **⛔ G-2 (v3.0) — THE FIX (SM decision, v3.0): `persistLiveEmbedding` MUST compare its `modelId` with the `model` values that are DISTINCT in the *searchable* corpus.** On a mismatch ⇒ **quarantine (DO NOT write the vector)** + a **`warn`** log + the counter **`skipped.model_mismatch`** + the code **`KB_VECTOR_MODEL_MISMATCH`**. **It is ABSOLUTELY forbidden to write a vector of a new model space.** The rationale is R-14 (Critical): before this fix the live writer only quarantined the **hash** backend ⇒ a *different ONNX model id* with the **same 384 dimensions** (e.g. another `Xenova/*` model) was **written** into the `embedding` column ⇒ the corpus silently grew a **second ONNX space** ⇒ every distance became meaningless — the exact failure the hash-space case was quarantined for | an **integration test** on the **live writer**: a write whose `modelId` ≠ the corpus model ⇒ **zero write** in the `embedding` column + `skipped.model_mismatch` incremented + the `KB_VECTOR_MODEL_MISMATCH` code raised |
>
> **⇒ the acceptance for RE-A-2 is now: "an integration test per path (a), (b), (c) — a model mismatch ⇒ ZERO WRITE on each of the three paths."** The unit test alone is **not** sufficient (N6's defect: `checkReembedPreconditions()` was called **only** from the test file).
>
> **The companion change — `deriveLiveProvenance` (`vector-writer.ts:84-97`).** Today it quarantines **only the hash backend** (`write.modelId === HASH_BACKEND_MODEL`); every other model id — including a **different ONNX model** — is treated as storable. ⇒ **it MUST be extended to exclude EVERY model other than the `ACTIVE_MODEL`** of the searchable corpus (the same decision the guard makes): the returned provenance MUST carry `needsReindex = true` (⇒ `embedding = NULL` on the write) and `backendKind` / `provenanceSource` consistent with the quarantine, **and** the write MUST raise `KB_VECTOR_MODEL_MISMATCH` + increment `skipped.model_mismatch`. The hash-specific branch remains (it is the `sin-hash-fallback` case of the same rule).

```
npm run kb:vector:migrate:plan  →  npm run kb:vector:migrate:apply     (2,010 ONNX + 581 quarantined)
   → REINDEX INDEX idx_kv_embedding_hnsw                               (§4.3 — the graph is rebuilt after the backfill)
      → npm run kb:vector:migrate:apply  +  KB_VECTOR_REQUEUE_STALE=1   (581 VECTOR_EMBEDDING tasks, WITH content_hash)
         → npm run kb:vector:drain:apply                               (real ONNX re-embed — the CANONICAL path)
            → REINDEX INDEX idx_kv_embedding_hnsw                       (§4.3 — after the last batch)
               → npm run kb:vector:verify  ⇒  2,591 rows, one space, 0 stale
                  → ONLY NOW: the benchmark (§9.3) and the recall/p95 measurement
```

> **⛔ N6 (v2.0) — the ordering now has an EXTERNAL dependency: the re-embed runs AFTER the slice C of SA4E-468.** The re-enqueue (R-2) writes `pending_tasks.content_hash`; that column only exists **after the migration 009 of 468** (`009-pending-task-backlog.ts`, the 468 TDD §7.1). ⇒ the re-enqueue **aborts** (zero write) when the column is absent, and the **T+3** re-embed is scheduled **after** 468's slice C. (SM decision 7; the 468 TDD §10.7.5 T+3 row records the same dependency from the 468 side.)
>
> **The canonical re-embed path is the DRAIN — one single source of truth.** The re-embed is **not** a second, parallel embedder loop: the 581 rows are re-embedded by the **same** `VECTOR_EMBEDDING` drain that processes the 244 live tasks, through the **same** writer (`persistLiveEmbedding`) ⇒ there is exactly **one** place where a vector is produced and written, and therefore exactly **one** place where the guards (the ONNX assertion, the model-mismatch guard RE-A-2) and the provenance columns are applied. The in-process `ReembedPass` class (`backend/src/modules/memory/vector/re-embed.ts`) is a **helper for the entry-level work**; it MUST NOT become a second write path — and today it **is** one (it calls `persistLiveEmbedding` directly, bypassing the task lifecycle ⇒ its dead-letter call passes the wrong id, §11.2 D-6). ⇒ **DEV removes the direct write from `ReembedPass`** and routes every row through the task queue + the drain.
>
> **⛔ G-2 / "Ngoài ra" (v3.0) — the drain is the CANONICAL re-embed path; there is NO second re-embed path, and `re-embed-guards.ts` becomes DEAD CODE.** Removing `ReembedPass` leaves `backend/src/modules/memory/vector/re-embed-guards.ts` **orphaned** — its only production caller was the `ReembedPass` class ⇒ it becomes **dead code** (a file whose exported `checkReembedPreconditions()` is referenced only by a test). **DEV batch 3 deletes it.** ⇒ the **model-space guard that survives is `backend/src/modules/memory/vector/model-space-guard.ts`** (`checkModelSpace` / `guardModelSpace` / `readCorpusModels`, the code `KB_VECTOR_MODEL_MISMATCH`) — it is **the** implementation of RE-A-2 and it MUST be the guard called by the three write paths of the table above (a) / (b) / (c). **The TDD records this so that a reviewer does not read the deleted file as a regression** — the guard is **relocated, not removed**.

**The re-embed pass runs on the UAT first and on prod only after the QA sign-off** (§12.5) — it is a **write**, so it obeys exactly the same target guard, `KB_VECTOR_BACKUP_VERIFIED=1` and `KB_VECTOR_ALLOW_WRITE=1` as the migration and the drain (§4.8.2.1 P-5/P-6).

**The recipe of the re-embed pass = recipe A (chốt by the SM, 2026-12-16 ~15:40).** The pass embeds with **exactly** the current production recipe: `` `${summary} ${content}`.slice(0, 4000) `` (`crud-ingest.ts:87`) — the same string the **production write path** uses, so the re-embedded rows are indistinguishable from a freshly ingested row.

> **What the corpus looks like after the pass — and why that is fine.** After the re-embed, the corpus contains **two historical recipes side by side**: the **2,010 migrated** vectors (recipe A 58,7 % / recipe B 14,0 % / neither 23,3 % — §4.6.1b) and the **581 re-embedded** vectors (recipe A, 100 %). **That does NOT break the ANN**: every vector — whatever recipe produced it — comes from the **same model** and therefore lives in the **same vector space**; what differs is only **which text version** each vector describes. The ANN index is a **space** structure, not a **recipe** structure: the nearest-neighbour ordering is computed inside one space, so the recipe heterogeneity is irrelevant to the index's correctness. The only consequence is **per-row semantic freshness**, which is measured and reported (`legacy_text_drift_rate`) and is **not** a gate (§9.3, AC-A.1c).

**Cost — measured (SM, 2026-12-16 ~15:40).** The numbers below were obtained with the **compiled production backend** (`backend/dist/engine/parsers/embedding/OnnxEmbeddingBackend.js`), the **local model cache**, `dtype=q8`, `device=cpu` — the same configuration as production (`documents/KB-RAG-PIPELINE/evidence/legacy-vector-text-drift-audit.md` §6).

| Item | Value | Basis |
|------|-------|-------|
| Inference calls | **581** (one ONNX embedding per stale entry) | the 581 quarantined rows |
| Text per call | **recipe A** — `` `${summary} ${content}`.slice(0, 4000) `` (the tokenizer then truncates at 512 tokens) | the same recipe as the production write path (`crud-ingest.ts:87`) |
| Warm latency | **35,6 ms / embed** (sample 150) · **42,2 ms** (sample 26) · **57,9 ms** (sample 30, longer texts) | SM's measurement on the production-compiled backend |
| Cold load (model load + the first embed) | **1,569 ms** / **1,824 ms** (two measurements) | SM's measurement |
| **Total wall-clock for the 581 rows (sequential, CPU)** | **≈ 21 – 34 s** | 581 × (35,6 – 57,9 ms) — **the SA's earlier "30 – 90 s" estimate was inside the right order of magnitude but slightly optimistic** |
| ONNX availability | ✅ **available** — the model loads **cache-first, no network needed** (`model_quantized.onnx` = 118.308.126 B, `tokenizer.json` = 17.082.913 B) | SM's measurement |
| Model id / dtype / device | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` · `q8` · `cpu` — **matches** `cfg.embeddingModelId` | SM's measurement |
| DB write volume | 581 UPSERTs on `knowledge_vectors` (1 row each) + 581 `pending_tasks` inserts + 581 task transitions | — |
| Model cache in the container | the model must be in the container's cache (`/app/models-cache`); a **cold cache** means a one-off download (~90 MB) | `precache-embedding-model.mjs`, `backend/scripts/precache-embedding-model.mjs` |

**The cost estimate above is now a MEASUREMENT, not an estimate** — the earlier U-15 entry (§16) has been closed with the SM's numbers. The DEV still records the real `durationMs` / task count in the drain report (the same field 468 uses), but the pass is **known to be cheap** (≈ 21–34 s for the corpus, plus a cold-load of < 2 s).

**The failure modes and their abort rules.**

| # | Failure mode | The rule |
|---|--------------|----------|
| **F-1** | ~~**The ONNX backend is unavailable / the model cache is empty / the model fails to load**~~ | **REMOVED as a live risk (SM, 2026-12-16 ~15:40).** The ONNX backend **loads successfully from the local cache with no network access** (cold load 1,569 / 1,824 ms) ⇒ the pass is **not** blocked by this. **The guard itself stays** (defence in depth): the drain still **asserts `backendKind === 'onnx'`** before it writes and **aborts** if the active backend is anything else — it must **never** fall back to the hash backend, because writing a hash vector into `embedding` would silently poison the ONNX space. A hash fallback ⇒ **abort the pass**, leave the 581 quarantined, and report them in `stale_vectors`. |
| F-2 | **A single entry fails to embed** (an empty body, an encoding error) | that task goes through the normal failure path: transient ⇒ backoff + retry, terminal ⇒ dead-letter (`dead_lettered_at`, §11.3). The pass is **resumable** — the remaining rows still complete. The final state is reported, not forced. |
| F-3 | **The text changed since the vector was produced** | the re-embed uses the **current** text ⇒ the new vector describes the current content. The old hash vector is not comparable anyway, so nothing is lost. The `content_hash` is recomputed from the current text (recipe A) ⇒ a `content_hash` change is the signal that the text moved. **Note:** for the 581 rows this is not a "refresh" — the hash-space vector is **replaced** wholesale. |
| F-4 | **The active ONNX model id differs from the model id of the target space** (the one recorded on the 2,010 migrated ONNX rows, e.g. `Xenova/paraphrase-multilingual-MiniLM-L12-v2`) | the pass refuses to run (`KB_VECTOR_MODEL_MISMATCH`) — re-embedding into a different space would create the very mixing this pass exists to remove. **The comparison is against the ONNX rows' model id, NOT against the hash rows' `sin-hash-fallback`** — the hash rows are the ones being *replaced*, so their own model id is expected to differ. |

**Acceptance for the re-embed pass (467-R).**

| # | Criterion |
|---|---------|
| 467-R-1 | `SELECT COUNT(*) FROM knowledge_vectors WHERE needs_reindex = true` = **0** (after the pass) |
| 467-R-2 | `SELECT COUNT(*) FROM knowledge_vectors WHERE embedding IS NOT NULL` = **2,591** |
| 467-R-3 | `SELECT COUNT(DISTINCT model) FROM knowledge_vectors WHERE embedding IS NOT NULL` = **1** (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`) |
| 467-R-4 | `SELECT COUNT(*) FROM knowledge_vectors WHERE backend_kind = 'hash' AND embedding IS NOT NULL` = **0** — no hash vector ever reaches the ONNX column |
| 467-R-5 | the re-embed pass is **re-runnable**: a second run reports `requeued = 0`, `re-embedded = 0` (the dedupe + the `needs_reindex = false` filter make it idempotent) |

---
### 4.7 Index strategy and rationale

| Index | Definition | Why |
|-------|------------|-----|
| `idx_kv_embedding_hnsw` | `USING hnsw (embedding vector_cosine_ops) WITH (m=16, ef_construction=64)` | HNSW has **no training step**, does not need `ANALYZE`, and gives high recall at `ef_search ≥ 40`. Chosen per the Jira decision of 2026-12-16. **⛔ G-6 (v3.0): it is created / rebuilt by the MIGRATE / BACKFILL script, NOT by the startup-ensure** — in the DDL order *columns → backfill → build / REINDEX the HNSW index → `ANALYZE`* (§4.3) ⇒ the graph is **bulk-built**, never filled row-by-row |
| `idx_kv_entry_uidx` | `UNIQUE (entry_id)` | Required by the `ON CONFLICT(entry_id)` upsert (D-2) and by idempotency (AC-A.8). |
| `idx_kv_needs_reindex` | partial `WHERE needs_reindex` | Keeps the "stale" query cheap as the table grows. |
| `idx_kv_model` | `(model)` | Supports the provenance/staleness sweeps and the model-mismatch skip (AC-A.7). |
| `idx_kv_entry` (existing) | non-unique `(entry_id)` | Pre-existing; becomes redundant once `idx_kv_entry_uidx` exists. **Dropping it is out of scope** (dropping an index on a prod table is a lock-taking operation). Documented as R-7. |

**Query-time knob.** `SET LOCAL hnsw.ef_search = <n>` per transaction. Default **100** (higher recall, still much less than exact-scan cost); the benchmark sweeps `ef_search ∈ {40, 80, 100, 200}` to find the knee (§9.3).

**Why cosine distance (`<=>`) and not L2 (`<->`).** The existing exact-scan implementation scores with cosine similarity (`snapshot-retrieval.ts:117` → `cosineSimilarity`). Using `vector_cosine_ops` keeps the ANN ranking identical in *ordering* to the exact-scan ranking, which is what makes the recall@10 comparison in AC-A.5 meaningful.

### 4.8 Migration script — idempotent, dry-run, rollback

#### 4.8.1 File layout (new)

| File | Purpose |
|------|---------|
| `backend/scripts/kb-vector-store/migrate-vectors.mjs` | Backfill + report. **PLAN** (default) / **APPLY** (`npm run kb:vector:migrate:plan` / `:apply`). |
| `backend/scripts/kb-vector-store/verify-vectors.mjs` | Post-migration verification (§4.8.3). |
| `backend/scripts/kb-vector-store/drain-vectors.mjs` | Bounded drain of the 244 tasks (§11). |
| `backend/scripts/kb-vector-store/rollback-vectors.mjs` | DDL rollback (§4.8.4). |
| `backend/scripts/kb-vector-store/README.md` | Operator runbook (commands, order, stop conditions). |
| `backend/src/modules/memory/migrations/008-kb-vector-ann.ts` | The DDL ensure, also invoked by `pg-schema-ensure.ts`. |

> **The internal layout of the scripts (N1/N2 note, v2.0).** The table above lists the **operator-facing entry points**, and they stay exactly as they are: `backend/scripts/kb-vector-store/<name>.mjs` (plus the `benchmark-ann.mjs` entry point of §9.3). Their **internals** are split into reusable modules under **`backend/scripts/kb-vector-store/lib/**`** (the shipped refactor: `lib/benchmark/**`, `lib/drain/**`, `lib/migrate/**`, `lib/verify/**`, `lib/kb-vector-evidence.mjs`, …) — that split is an **implementation detail** and does **not** change the CLI contract: every `npm run kb:vector:*` alias still points at the top-level `.mjs` entry point, and the **artefact contract** (§9.3.4) + the **rollback scope** (§4.8.4.1) are properties of the **behaviour**, not of the file split. The **file names quoted by the defect references in this TDD** (`rollback-vectors.mjs:46-60`, `lib/benchmark/benchmark-scan.mjs:114-133`, `lib/migrate/migrate-apply.mjs:81-99`, `lib/drain/drain-tasks.mjs:88-94`, `lib/verify/verify-embedding.mjs:49-75`) refer to the **shipped** layout and are the anchors of the repair instructions — DEV keeps those behaviours after the refactor.

New npm scripts in `backend/package.json` (owner: **SA4E-467**, §5.6). The **`:plan` / `:apply` alias pair is the primary operator surface**:

```json
"kb:vector:migrate":        "tsx scripts/kb-vector-store/migrate-vectors.mjs",
"kb:vector:migrate:plan":   "tsx scripts/kb-vector-store/migrate-vectors.mjs --dry-run",
"kb:vector:migrate:apply":  "tsx scripts/kb-vector-store/migrate-vectors.mjs --apply",
"kb:vector:verify":         "tsx scripts/kb-vector-store/verify-vectors.mjs",
"kb:vector:verify:drift":   "tsx scripts/kb-vector-store/verify-vectors.mjs --drift-measure",
"kb:vector:drain":          "tsx scripts/kb-vector-store/drain-vectors.mjs",
"kb:vector:drain:plan":     "tsx scripts/kb-vector-store/drain-vectors.mjs --dry-run",
"kb:vector:drain:apply":    "tsx scripts/kb-vector-store/drain-vectors.mjs --apply",
"kb:vector:rollback":       "tsx scripts/kb-vector-store/rollback-vectors.mjs",
"kb:vector:rollback:plan":  "tsx scripts/kb-vector-store/rollback-vectors.mjs --dry-run",
"kb:vector:rollback:apply": "tsx scripts/kb-vector-store/rollback-vectors.mjs --apply",
"kb:vector:benchmark":       "tsx scripts/kb-vector-store/benchmark-ann.mjs",
"kb:vector:benchmark:plan":  "tsx scripts/kb-vector-store/benchmark-ann.mjs --dry-run",
"kb:vector:benchmark:apply": "tsx scripts/kb-vector-store/benchmark-ann.mjs --apply"
```

> **⚠️ N1 (v2.0) — the alias runs `tsx`, NOT `node`.** The scripts are `.mjs`, but they **import TypeScript modules** — `../../src/modules/memory/vector/bytea-to-vector.ts` and `../../src/modules/memory/vector/cli-contract.ts` (and `provenance.ts`, `dead-letter.ts`, `pg-sql-utils.ts` in the shared libraries). A bare **`node`** invocation **cannot** load a `.ts` file: Node ≥ 22 only strips types behind an explicit flag, and the type-stripping is not enabled by default in the runtime image ⇒ the process dies with `ERR_UNKNOWN_FILE_EXTENSION` before the script's first line ⇒ the self-proving header is never printed ⇒ QA sees no evidence and cannot tell "the script refused" from "the script never started".
> ⇒ **Every `kb:vector:*` alias MUST use `tsx`** (`tsx ^4.0.0` is already a devDependency of `backend/package.json`) — exactly as the shipped implementation does (`backend/package.json`: `"kb:vector:migrate:apply": "tsx scripts/kb-vector-store/migrate-vectors.mjs --apply"`). `tsx` transpiles the imported `.ts` modules on the fly and runs the `.mjs` entry point unchanged.
> ⇒ **This does NOT relax the npm ≥ 11.12.0 CLI contract** (below): the flag still lives **inside** the alias string (never after a `--`), and a **direct** `tsx`/`node` invocation still needs **two** `--` when it goes through `npm run`.

> **⚠️ CLI contract — npm ≥ 11.12.0 (SM incident, 2026-12-16 ~15:40).** On the SM's machine **`npm run <script> -- --flag` swallows every flag**: the script receives `argv = []`. The SM proved it with an argv probe (`npm run probe -- --dry-run` ⇒ `[]`; `npm run probe -- -- --dry-run` ⇒ `["--dry-run"]`; `npm run probe -- apply` ⇒ `["apply"]`; an alias `"probe:apply": "node probe.mjs --apply"` ⇒ `["--apply"]`). ⇒ **Every command in this TDD is expressed as an `npm run` alias (K1), never as `npm run <script> -- --flag`** — otherwise DEV implements a CLI that silently runs in its default mode and QA cannot verify it.
>
> | Channel | Example | When |
> |---------|---------|------|
> | **K1 — the `package.json` alias** (canonical) | `npm run kb:vector:migrate:apply` | always, via `npm run` — **immune** to the npm bug (the flag lives inside the script string, npm never parses it) |
> | **K2 — an environment variable** | `KB_VECTOR_MODE=apply` | a dynamic value (target DB, limit, batch size) in CI / container exec |
> | **K3 — a command-line flag** | `tsx scripts/kb-vector-store/migrate-vectors.mjs --apply` | only when **`tsx`** is invoked **directly**; through `npm run` it needs **two** `--`: `npm run kb:vector:migrate -- -- --apply` |
>
> **Mode resolution inside the script (SA decision, fail-safe).** `mode = APPLY` only if an explicit mode signal is present (the alias's flag, or a direct `--apply`), else `KB_VECTOR_MODE`, else the default **`plan`**. If an explicit signal and `KB_VECTOR_MODE` **conflict**, the script **refuses** (exit `2`, `KB_VECTOR_MODE_CONFLICT`, **one** reason line, **zero writes**) — it never silently picks one. (The SM charter fixes the channels and the three conditions; the conflict case is the SA's safe default.)
>
> **The self-proving header (SM §2.6).** Every script prints, as its **first line**, the resolved inputs and the resolved mode:
>
> ```
> argv: ["--apply"] · env: KB_VECTOR_MODE=… KB_VECTOR_TARGET_DB=… KB_VECTOR_ALLOW_WRITE=… KB_VECTOR_ALLOW_PROD=… KB_VECTOR_BACKUP_VERIFIED=… · mode: PLAN
> ```
>
> The header is the evidence of *which* mode the script really ran in — a transcript that says "DRY RUN" while the process actually applied is exactly the failure this header prevents (the `db:uat:reset` incident of 2026-12-16).

#### 4.8.2 Modes and guarantees

**Modes are decided by an alias (K1) or an env var (K2), never by an ad-hoc flag passed through `npm run` (see the CLI contract above).**

| Mode | Canonical invocation (K1) | Env equivalent (K2) | Effect | Writes? |
|------|---------------------------|----------------------|--------|---------|
| **PLAN** (default) | `npm run kb:vector:migrate:plan` | `KB_VECTOR_MODE=plan` | SELECT the legacy rows, decode, classify, print the full report | **No** |
| **APPLY** | `npm run kb:vector:migrate:apply` | `KB_VECTOR_MODE=apply` | Perform the UPSERT in batches of 500 inside a transaction | Yes — **only** when the three conditions of §4.8.2.1 hold |
| **read-only — mode cố định PLAN** (verification) | `npm run kb:vector:verify` | *(none — the mode can not be changed)* | Read-only verification of the current table state (V-1 … V-10) | **No** |
| **read-only — mode cố định PLAN** (drift measurement) | `npm run kb:vector:verify:drift` | `KB_VECTOR_DRIFT_MEASURE=1` | The V-10 whole-population `legacy_text_drift_rate` measurement (§4.6.1b) | **No** |
| **read-only — mode cố định PLAN** (benchmark on the existing corpus) | `npm run kb:vector:benchmark:plan` | *(none — the mode can not be changed)* | Measure recall@10 + p95 over the **corpus that already exists** in the target (§9.3) | **No** |
| **APPLY** (benchmark: seed the 12,000-row real-ONNX corpus, then measure) | `npm run kb:vector:benchmark:apply` | `KB_VECTOR_MODE=apply` | Seed the **12,000** real-ONNX corpus and measure (§9.3) — **it is a write**, so it obeys the same three conditions as every other APPLY command | Yes — **only** when the three conditions of §4.8.2.1 hold |
| **APPLY** (mark stale) | `npm run kb:vector:migrate:apply` + `KB_VECTOR_MARK_STALE=1` | `KB_VECTOR_MARK_STALE=1` | Set `needs_reindex = true` for rows whose `backend_kind`/`model` differ from the active ones | Yes (guarded) |
| **APPLY** (re-enqueue) | `npm run kb:vector:migrate:apply` + `KB_VECTOR_REQUEUE_STALE=1` | `KB_VECTOR_REQUEUE_STALE=1` | **New (§4.6.5).** Insert a `VECTOR_EMBEDDING` task for every row with `needs_reindex = true` (the 581 hash rows) so the **real ONNX backend** re-embeds them. **⛔ S-7 code↔spec correction (v3.1): the v3.0 text said *"Bounded by `KB_VECTOR_LIMIT` (default 581)"* — the shipped code's `KB_VECTOR_LIMIT` default is **0 = NO bound** (`backend/scripts/kb-vector-store/migrate-vectors.mjs:42`) ⇒ the re-enqueue is **unbounded** and creates a task for **every** stale row ⇒ **all 581** tasks are created. The `581` was a *measured count*, never a code default. The **drain** that consumes them **is** bounded — and its scope/budget is now explicit (§11.5).** Never enqueues a row that already has an open task (the dedupe of §7.1 of SA4E-468 applies) | Yes (guarded) |

> **The two read-only commands have a FIXED mode = PLAN (SM charter §2.5, C-3).** `kb:vector:verify` and `kb:vector:verify:drift` have **no `:plan` / `:apply` pair** — their mode is **not selectable**. ⇒ If `KB_VECTOR_MODE=apply` (or an explicit `--apply` signal) reaches either of them, the script **refuses**: exit `2`, `KB_VECTOR_MODE_CONFLICT`, **one** reason line, **zero writes** — it has **no apply branch at all**. The same rule applies to `kb:vector:benchmark:plan` (§4.8.2, read-only). The env column of those rows therefore carries **no `MODE` variable**.

> **Mutual exclusion of the two migration sub-modes (SM charter C-1).** `KB_VECTOR_MARK_STALE` and `KB_VECTOR_REQUEUE_STALE` are **mutually exclusive**: setting **both** to `1` ⇒ the script **refuses** with exit `2`, the error code **`KB_VECTOR_MODE_CONFLICT`**, **one** reason line naming both variables, and **zero writes**. The two sub-modes mutate different things (`needs_reindex` vs the task queue) and running them together would make the report ambiguous (a row could be marked stale **and** enqueued in the same pass, with the `claimed` counter no longer attributable) ⇒ the combination is refused rather than ordered. The same rule applies to the direct-flag form: `--mark-stale --requeue-stale` ⇒ the same refusal. 467 is the **only** ticket that uses these two variables (§4.8.2, §6.3, §12.5).

**The remaining knobs** (K3 — a flag, usable when `node` is invoked directly; each has an env equivalent so the operator never needs a flag through `npm run`):

| Knob | Env equivalent | Effect |
|------|----------------|--------|
| `--limit N` | `KB_VECTOR_LIMIT` | Bound the work |
| `--batch-size N` | `KB_VECTOR_BATCH_SIZE` | Bound the work |
| `--concurrency N` | `KB_VECTOR_CONCURRENCY` | The drain's parallelism |
| `--sample N` | `KB_VECTOR_SAMPLE` | The verification sample size |
| `--reembed-sample N` | `KB_VECTOR_REEMBED_SAMPLE` | The re-embed probe sample size |
| `--database <name>` | `KB_VECTOR_TARGET_DB` | The **expected** target database. The script still re-reads `current_database()` after connecting and aborts on a mismatch — it is a guard, **not** a selector |
| `--allow-prod` | `KB_VECTOR_ALLOW_PROD=1` | Permit the target **`sa4e_db`** (prod). Without it, a prod target is refused (P-5) |

> **The three simultaneous conditions for APPLY (SM §2.3).** The mode alone never authorises a write. `mode = APPLY` **and** all three of the following must hold, otherwise the script **aborts** with its own error code, prints **one** reason line and performs **zero writes**:
>
> | # | Condition | 467 | Error code |
> |---|-----------|-----|------------|
> | 1 | **Target DB allow-list** | `current_database()` = `sa4e_db_uat`; prod `sa4e_db` only with `KB_VECTOR_ALLOW_PROD=1` | `KB_VECTOR_WRONG_DATABASE` / `KB_VECTOR_PROD_NOT_ALLOWED` |
> | 2 | **Write guard** | `KB_VECTOR_ALLOW_WRITE=1` | `KB_VECTOR_WRITE_NOT_ALLOWED` |
> | 3 | **Backup verified** | `KB_VECTOR_BACKUP_VERIFIED=1` (replaces the old `--i-have-a-backup` flag) | `KB_VECTOR_BACKUP_NOT_VERIFIED` |

**Idempotency (AC-A.8).** The UPSERT targets `(entry_id)` with a unique index. Running the **APPLY** mode twice yields **0** new rows and **0** errors; the second run reports `migrated=0` (the 2,010 ONNX rows are already present and unchanged) and `skipped=581` (the hash rows are still hash ⇒ still skipped — their bytes and provenance are already recorded, so nothing is rewritten). The script asserts this by comparing the row count and a checksum of `(entry_id, content_hash, model, dimensions, backend_kind, needs_reindex)` before and after.

**Safety.** The script **refuses** to write unless the target database is **`sa4e_db_uat`** (the UAT) — prod (`sa4e_db`) additionally requires `KB_VECTOR_ALLOW_PROD=1` **and** a verified backup — and unless `KB_VECTOR_ALLOW_WRITE=1` **and** `KB_VECTOR_BACKUP_VERIFIED=1` are both present (§4.8.2.1 P-5/P-6). It never issues `DELETE`, `TRUNCATE` or `DROP` except in `rollback-vectors.mjs`, which itself requires the same three conditions and prints the exact statements it will run.

#### 4.8.2.1 Pre-flight environment check — fail-safe (no silent fallback)

Every script in this directory (`migrate-vectors.mjs`, `verify-vectors.mjs`, `drain-vectors.mjs`, `rollback-vectors.mjs`) performs this check **before any DDL or DML**, in this order:

| # | Check | Query / action | On failure |
|---|-------|----------------|------------|
| P-1 | The target is PostgreSQL | `SELECT current_database()` + a dialect probe | **abort** — a SQLite target is not an error for 467 (SQLite is logical parity only), but the PG scripts refuse to run against it |
| P-2 | The **server** version | `SELECT version()` → parse the major/minor | **abort** if the major < 12 (`KB_VECTOR_UNSUPPORTED_PG_VERSION`) |
| P-3 | The `vector` **extension** exists | `SELECT extversion FROM pg_extension WHERE extname = 'vector'` | **abort** if there is no row (`KB_VECTOR_NO_PGVECTOR`). The script does **not** attempt `CREATE EXTENSION` on its own: creating an extension needs superuser and is an **operator/DBA action**, not a side effect of a migration script. **⛔ G-6 (v3.0) — the SAME rule now applies to the STARTUP-ENSURE, with its own code:** `migrations/008-kb-vector-ann.ts` **feature-detects** the extension and, when it is absent, **logs the code `KB_VECTOR_EXTENSION_MISSING` with a one-line reason and DEGRADES** instead of attempting `CREATE EXTENSION`. **⛔ S-3 (v3.1) — THE CORRECTED BEHAVIOUR: the server still BOOTS.** The shipped code (`backend/src/database/migration/kb-vector-schema-ensure.ts:28-30,41-44`) **logs the error code and continues the boot** — the vector feature degrades to the **exact-scan fallback**; the whole server is **NOT** stopped because of one feature. ⇒ the TDD v3.0's wording (*"a hard startup failure with a one-line reason"*) **did not match the code** and is **withdrawn**; the normative wording is now: *"log `KB_VECTOR_EXTENSION_MISSING` + degrade (the server still boots, the exact-scan fallback takes over); the whole server is **not** stopped because of one feature"*. ⇒ **two distinct codes, two distinct layers**: `KB_VECTOR_NO_PGVECTOR` = the **operator script** pre-flight (§4.8.2.1) — it **aborts** (non-zero exit, zero writes); `KB_VECTOR_EXTENSION_MISSING` = the **startup-ensure** (§4.3) — it **logs + degrades**, it does **not** abort the boot. |
| P-4 | The **extension** version | the same `extversion` vs the minimum **0.5.0** (§4.3) | **abort** if it is older (`KB_VECTOR_PGVECTOR_TOO_OLD`) |
| P-5 | The **target database** | `SELECT current_database()` vs `KB_VECTOR_TARGET_DB` (default `sa4e_db_uat`) | **abort** unless the target is **`sa4e_db_uat`**; the prod database `sa4e_db` is accepted **only** with `KB_VECTOR_ALLOW_PROD=1` **and** a verified backup (`KB_VECTOR_WRONG_DATABASE` / `KB_VECTOR_PROD_NOT_ALLOWED`) |
| P-6 | The **write guard** (only in **APPLY** mode) | `KB_VECTOR_ALLOW_WRITE=1` **and** `KB_VECTOR_BACKUP_VERIFIED=1` (the old `--i-have-a-backup` flag is replaced by the env var) | **abort** (`KB_VECTOR_WRITE_NOT_ALLOWED` / `KB_VECTOR_BACKUP_NOT_VERIFIED`) |
| P-7 | The advisory lock (only in **APPLY** mode) | `pg_try_advisory_lock(...)` | **abort** (`KB_VECTOR_LOCK_HELD`) |
| P-8 | The **endpoint** comes from the environment | `DATABASE_URL` or `PGHOST` + `PGPORT` + `PGUSER` + `PGDATABASE` — **never** a hardcoded host or port | **abort** (`KB_VECTOR_NO_DATABASE_URL`) |

**The fail-safe contract.** Every abort is: a **non-zero exit code**, a **single-line `reason` on stderr** carrying the measured values, and **zero writes**. The script never "tries anyway" and never downgrades to the bytea-only schema.

> **The CLI contract applies to the pre-flight too (npm ≥ 11.12.0).** The pre-flight reads the **mode** from the alias / the env var, **not** from an ad-hoc flag passed through `npm run` (the npm bug of 2026-12-16 swallows it — see the CLI contract of §4.8). ⇒ The pre-flight refuses **before** the first query when the mode cannot be resolved, and its **first** stdout line is the self-proving header (`argv: […] · env: … · mode: PLAN|APPLY`). A missing condition (target allow-list · `KB_VECTOR_ALLOW_WRITE` · `KB_VECTOR_BACKUP_VERIFIED`) ⇒ the matching error code, **one** reason line, **zero writes** — the same contract for PLAN and APPLY, except that PLAN has no write guard to check.

> **Why the version gate is mandatory even though the UAT and prod are the same server (D-8).** The gate is not about the *current* topology — it is about the **script being runnable against an arbitrary target**. A copy of the script (or a future environment: a CI container, a laptop, a restored snapshot) may point at an engine without pgvector; the gate makes that failure **explicit and harmless** instead of a partial DDL. The check is cheap (two catalog queries) and runs before the first write.

**The prod boundary — the accidental-damage guard (P-5).** The UAT lives in the **same** Postgres instance as prod, so a mis-pointed `DATABASE_URL` would write to **prod data**. The guard is therefore a hard rule, not a convention:

| Target database | Required signals | Backup | Effect |
|-----------------|------------------|--------|--------|
| `sa4e_db_uat` (the default) | `mode = APPLY` **and** `KB_VECTOR_ALLOW_WRITE=1` **and** `KB_VECTOR_BACKUP_VERIFIED=1` | the UAT backup (`npm run db:uat:backup`, DevOps) | the script proceeds |
| `sa4e_db` (prod) | `mode = APPLY` **and** `KB_VECTOR_ALLOW_PROD=1` **and** `KB_VECTOR_ALLOW_WRITE=1` **and** `KB_VECTOR_BACKUP_VERIFIED=1` | the prod dump must exist and be verified: `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` | the script proceeds **and** the report marks `target: "prod"` |
| anything else | — | — | **abort** (`KB_VECTOR_WRONG_DATABASE`) |

The script also **re-reads `current_database()` after connecting** — it never trusts the name in the connection string, and it never trusts the `--database` argument alone.

> **The DevOps layer can not write prod either — but 467 still needs its own prod guard.** The `db:uat:*` scripts (DevOps) have a **hard allow-list** of managed databases: `sa4e_db_uat`, `sa4e_db_uat_scratch` and their derived staging / retired names (`*_restore`, `*_old`) — the prod database **`sa4e_db` is NOT in that list** and is refused by `assertManagedName` (`backend/scripts/db/uat-db-lib.mjs:78-89`), on top of `assertNotLiveDatabase`, which refuses the live database of `database.json` (`uat-db-lib.mjs:62-67`). ⇒ The DevOps layer **can not** accidentally write prod. **But that guard does not cover 467's own scripts** (`kb:vector:*` talk to the database directly, they do not go through `db:uat:*`), so 467 keeps its **own** prod guard: `KB_VECTOR_ALLOW_PROD=1` **and** `KB_VECTOR_ALLOW_WRITE=1` **and** `KB_VECTOR_BACKUP_VERIFIED=1` (condition 1 of §4.8.2.1 P-5). **Two independent layers, each with its own allow-list** — a defect in one does not open the other.

**The version output is part of the report.** Every report (JSON + Markdown) carries the measured `pgVersion`, `pgvectorVersion`, `database`, `host` and the resolved `endpoint`, so the evidence of *which* engine produced the numbers is never ambiguous.

```javascript
// backend/scripts/kb-vector-store/preflight.mjs (new)
export const MIN_PG_MAJOR = 12;
export const MIN_PGVECTOR = '0.5.0';
export const UAT_DATABASE = 'sa4e_db_uat';
export const PROD_DATABASE = 'sa4e_db';

/** Thrown for every pre-flight abort; the CLI prints `reason` and exits non-zero. */
export class PreflightError extends Error {
  constructor(code, message, measured) {
    super(message);
    this.code = code;
    this.measured = measured;
  }
}

/** Compares two `major.minor.patch` strings; returns <0, 0, >0. Local helper (no new dependency). */
function compareSemver(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * Verifies the engine AND the target database BEFORE any DDL/DML.
 * Fail-safe: a missing/too-old pgvector aborts the run instead of silently
 * degrading to bytea-only; an unexpected target database aborts before prod
 * can be touched.
 */
export async function assertVectorPreFlight(client, { allowWrite, allowProd }) {
  const pg = await client.query('SELECT version() AS v, current_database() AS db');
  const raw = pg.rows[0].v;
  const database = pg.rows[0].db;

  const major = Number(/PostgreSQL (\d+)\./.exec(raw)?.[1] ?? 0);
  if (major < MIN_PG_MAJOR) {
    throw new PreflightError('KB_VECTOR_UNSUPPORTED_PG_VERSION', `PG ${major} < ${MIN_PG_MAJOR}`, raw);
  }
  const ext = await client.query("SELECT extversion FROM pg_extension WHERE extname = 'vector'");
  if (ext.rowCount === 0) {
    // Fail-safe: do NOT CREATE EXTENSION here - that needs superuser and is an operator action.
    throw new PreflightError('KB_VECTOR_NO_PGVECTOR', 'the vector extension is absent', raw);
  }
  const pgvectorVersion = ext.rows[0].extversion;
  if (compareSemver(pgvectorVersion, MIN_PGVECTOR) < 0) {
    throw new PreflightError('KB_VECTOR_PGVECTOR_TOO_OLD', `pgvector ${pgvectorVersion} < ${MIN_PGVECTOR}`, pgvectorVersion);
  }
  // The target guard: the UAT is the default; prod needs an explicit opt-in.
  if (database !== UAT_DATABASE) {
    if (database !== PROD_DATABASE) {
      throw new PreflightError('KB_VECTOR_WRONG_DATABASE', `unexpected database '${database}'`, database);
    }
    if (!allowProd) {
      throw new PreflightError('KB_VECTOR_PROD_NOT_ALLOWED', 'prod requires KB_VECTOR_ALLOW_PROD=1 + KB_VECTOR_BACKUP_VERIFIED=1', database);
    }
  }
  if (allowWrite && process.env.KB_VECTOR_ALLOW_WRITE !== '1') {
    throw new PreflightError('KB_VECTOR_WRITE_NOT_ALLOWED', 'the write guard env var is not set', 'read-only');
  }
  return { pgVersion: raw, pgvectorVersion, database, target: database === PROD_DATABASE ? 'prod' : 'uat' };
}
```

#### 4.8.3 Verification steps (`verify-vectors.mjs`)

| # | Check | Expected |
|---|-------|----------|
| V-1 | `SELECT COUNT(*) FROM knowledge_vectors` (provenance completeness) | **2,591** — every legacy row has `model`, `dimensions`, `content_hash`, `backend_kind`, `needs_reindex`, `source`, `provenance_source` (AC-A.1). **N5 (v2.0): the expected value is PARAMETERISED, not `> 0`** — the assertion is `count === expectedTotal`, where `expectedTotal` is a parameter of the verification (`2,591` for the current corpus; it is read from the run configuration, **not** hardcoded as a literal in the check). A `> 0` assertion is **rejected**: it passes on a partial migration (e.g. 2,010 rows after a half-run) and is exactly the defect the shipped `verify-vectors.mjs` had. **⛔ S-5 (v3.1) — THE EXPECTED TOTAL IS PER PHASE (D25), and the phase MUST be declared by the run.** The `expectedTotal` is **2,591** in the **official measurement window** (T+3 — the window contains **only** the 581 re-embed tasks) and **2,835** **after** the drain of the 244 — **unconditional** (⛔ D30, v3.2: every one of the 244 tasks produces a vector, **including** the 2 stale-text ones ⇒ §11.5.1a ST-3). **⛔ D30 (v3.2) — SUPERSEDED (v3.1), the v3.1 text kept for the trace:** *"**2,835** (the upper bound; **2,833** with the stale-text refusal of §11.5.1)"* ⇒ the verification MUST take it **as a parameter** (`KB_VECTOR_EXPECTED_TOTAL`) and the report MUST publish **which phase** it measured ⇒ a default of 2,591 against a 2,835 corpus would **fail** at T+3-6 for a reason that has nothing to do with the migration. **The normative phase table is in §12.4 (FV-4)** |
| V-1b | `SELECT COUNT(*) FROM knowledge_vectors WHERE embedding IS NOT NULL` | **2,010** right after the migration (the ONNX group) → **2,591** after the re-embed pass of §4.6.5 |
| V-1c | `SELECT COUNT(*) FROM knowledge_vectors WHERE needs_reindex = true` | **581** right after the migration (the quarantined hash group) → **0** after the re-embed pass |
| V-1d | `SELECT COUNT(*) FROM knowledge_vectors WHERE backend_kind = 'hash' AND embedding IS NOT NULL` | **0** — a hash vector must never reach the ONNX column (§4.6.3) |
| V-2 | `SELECT COUNT(*) FROM knowledge_vectors WHERE vector_dims(embedding) <> 384` | 0 |
| V-3 | `SELECT COUNT(*) FROM knowledge_vectors WHERE content_hash = '' OR model IS NULL OR dimensions IS NULL` | 0 |
| V-4 | self-distance: `embedding <=> embedding` over a 200-row sample | max ≤ 1e-6 |
| V-5 | **bytea / pgvector agreement — byte-identity over the WHOLE population** (N5 v2.0). **⛔ S-2 / D21 (v3.1) — THE CRITERION IS RE-SPECIFIED: the SQL variant `embedding::bytea <> vector` DOES NOT EXIST on pgvector 0.8.2 and MUST NOT BE USED.** | **⛔ S-2 / D21 (v3.1) — SUPERSEDED (v3.0) wording:** *"**0** — every row is **byte-identical** (pgvector ≥ 0.7 exposes `vector::bytea`)."* **This is FACTUALLY WRONG on the target engine.** **Measured on the target (UAT `sa4e_db_uat`, PG 16.13 + pgvector 0.8.2, 2026-12-17):** `SELECT castsource::regtype, casttarget::regtype FROM pg_cast WHERE castsource = 'vector'::regtype` ⇒ **{`vector`, `real[]`, `halfvec`, `sparsevec`}** — there is **NO** `vector → bytea` cast ⇒ `SELECT '[1,2]'::vector::bytea` ⇒ **ERROR `cannot cast type vector to bytea`**. ⇒ the v3.0 criterion was **not executable** on the target and **is withdrawn**. **Why the check matters at all (unchanged):** the **ANN** path reads the `embedding` (pgvector) column while the **exact-scan fallback** reads the `vector` (**bytea**) column ⇒ if the two representations ever diverge, the **two read paths return different rankings** for the same query ⇒ a silent, total recall failure of the fallback ⇒ a byte-identity assertion over the **whole population** is the **only** check that can prove the two paths are equivalent. The old 200-row sample with a `1e-6` tolerance could not see a **systematic** 1-ULP drift, nor a drift outside the sample. **⛔ S-2 / D21 (v3.1) — THE NORMATIVE FORM (v3.1):** the identity is measured **in the application**, per row, over the **whole searchable population** (**2,010** rows in the migration window), by decoding the legacy `bytea` into float32 and comparing it to the float32 values **read back from the pgvector column**, with an **exact float32 comparison** (`Math.fround` applied to both sides before the comparison — the pgvector literal is parsed from the text form, and the legacy side is the raw little-endian float32 buffer). **Expected result: `divergent = 0`, `compared = 2,010`, `maxDiff = 0`** (bit-exact). **The DEV's substitution is confirmed as the normative implementation** — `backend/scripts/kb-vector-store/lib/verify/verify-population.mjs:40-84` (the per-row decode + `Math.fround` normalisation, batched) + `backend/scripts/kb-vector-store/lib/verify/verify-checks.mjs:61-80` (`compareRepresentations`, the pure float32 comparison) ⇒ **the code is right and the TDD's SQL was wrong** ⇒ the v3.1 TDD adopts the code's form as the criterion. **A `divergent > 0` is a HARD FAIL** (the two read paths would disagree) |
| V-5b | **secondary** — the cosine sanity check over a **sample** of the same population | **kept as a secondary, tolerance-based sanity check, never as the gate** (the gate is V-5). The sample is drawn with the **same id-stratified ladder** as V-6′ (`floor(i × N / sampleSize)`), the tolerance is `1e-6`, and the distribution (min / p50 / mean) is published next to V-5's `maxDiff` |
| **V-6** | **⛔ S-1 / D19 (v3.1) — SUPERSEDED (v3.0) — the criterion is REPLACED by V-6′ (the normative spec is in §4.8.3.1).** **The v3.0 text, kept for the trace:** *"**re-embed verification**: **50** rows **stratified by `entry_id`** (not by type, not first-N) **from the ONNX group only**, re-embedded with the live ONNX backend, cosine vs the stored vector"* | **⛔ S-1 / D19 (v3.1) — the v3.0 expectation was *"**≥ 0.95 for every row**; min/p50 recorded in the report. **The hash group is excluded from this check** — a hash vector is not comparable with an ONNX embedding (§4.6.1)."* **Why it is withdrawn:** V-6 measured **the same quantity** as V-10 — `cosine(stored, fresh_onnx(current text))` — but as a **HARD GATE** (`≥ 0.95` for **every** row), while V-10 measured it over the **whole population** as **REPORTING-ONLY**. The population drift is **41,74 %** (839/2,010, measured) ⇒ a 50-row id-stratified sample contains **≈17** rows below 0,95 ⇒ **V-6 could never PASS on the corpus it measures** (the measured `17/50`, `min = 0,231309`, `p50 = 0,995016` is exactly the expected value, not an anomaly — `documents/SA4E-467/evidence/kb-vector-v6-text-drift-gap.md` §2). ⇒ the v3.0 criterion contradicted **three chartered decisions at once**: the drift **never** blocks AC-A.1/A.4/A.5 (§9.3 S-7, AC-A.1c), the **2,010 drifted rows are NOT re-embedded in 467** (U-18), and the corpus composition is **fixed** by the 581 re-embed (§4.6.5). ⇒ **V-6′ replaces it** — a **drift-invariant** gate that keeps a real detection power (a wrong model / a wrong space still fails) while **no longer** gating on the chartered text drift |
| V-7 | `EXPLAIN (ANALYZE, BUFFERS)` the ANN query on the ≥10k corpus | plan shows `Index Scan using idx_kv_embedding_hnsw` (or a Bitmap Index Scan), **not** `Seq Scan`. **⛔ G-3 (v3.0) — the V-7 reader MUST read the M4 `explain` schema and MUST REFUSE a legacy artefact.** (i) The reader reads **`explain.ann.usesIndex`** (a **boolean**) **and** **`explain.exact.usesSeqScan`** (a **boolean**) — the **M4** shape (`backend/src/modules/memory/vector/ann-plan-evidence.ts`, `executionTimeMs` + `usesIndex` / `usesSeqScan` per arm). The V-7 verdict is: **`explain.ann.usesIndex === true` AND `explain.exact.usesSeqScan === true`** — the first proves the ANN arm really used the HNSW path, the second proves the exact arm really was a sequential scan (otherwise the comparison degenerates into "index vs index", P-7). (ii) An artefact whose `explain` is the **legacy** shape — the pre-M4 contract, where `explain` is a **flat object** carrying a `plan` **string** + a single `usesIndex` boolean (e.g. `documents/SA4E-467/evidence/kb-vector-benchmark-apply.report.json`, whose `explain` = `{ "plan": "…Index Scan using idx_kv_embedding_hnsw…", "usesIndex": true }`) — **MUST BE REJECTED** with its **own** error code: **`KB_VECTOR_V7_PROOF_INVALID`** (the reader must not silently treat a missing `explain.ann.usesIndex` as `false`, and must not accept a flat legacy `explain` as if it were the M4 proof). The rejection is **explicit**: the reader states which field is missing and which schema it expects. (iii) The V-7 reader applies the **evidence-acceptance rule** of §9.3.4: the artefact it reads MUST satisfy **`gates.passed === true` AND `provisional === false` AND `staleRows === 0`** ⇒ a `provisional` artefact (or one with `gates.passed === false`) is **engineering data only** and **can never be the proof of V-7**. **⛔ S-6 (v3.1) — THE OFFICIAL ARTEFACT IS NAMED, AND THE READER GETS AN ENV OVERRIDE.** The shipped reader reads **exactly one** file name (`backend/scripts/kb-vector-store/lib/verify/verify-explain.mjs:30`) ⇒ a **run-labelled** artefact (e.g. `…-2026-12-17.report.json`) is **never read** ⇒ a run that produced a differently-named file would silently leave V-7 **unproven**. ⇒ **normative:** the **official** V-7 artefact is **`documents/SA4E-467/evidence/kb-vector-benchmark-apply.report.json`** (the canonical, un-suffixed name under `KB_VECTOR_EVIDENCE_DIR` — §9.3.6) and the reader MUST resolve it in this order: **(1)** the env override **`KB_VECTOR_V7_ARTIFACT`** (an absolute path or a path relative to `KB_VECTOR_EVIDENCE_DIR`) — this is the **only** way to point the reader at a run-labelled file; **(2)** the canonical name above; **(3)** otherwise ⇒ **V-7 is NOT MEASURED** (the check reports `not measured`, it never passes by default). The report MUST publish the **resolved path** it read (`v7.artifactPath`) ⇒ a reader can always tell **which file** produced the proof |
| V-8 | idempotency: run the **APPLY** mode twice (`npm run kb:vector:migrate:apply`), compare row count + checksum | identical |
| V-9 | **space homogeneity**: `SELECT COUNT(DISTINCT model) FROM knowledge_vectors WHERE embedding IS NOT NULL` | **1** — the searchable corpus lives in exactly one vector space (§4.6.5 467-R-3) |
| **V-10** | **text drift**: for **every** migrated ONNX row, compute `cosine(stored_embedding, fresh ONNX embedding of the current text, recipe A)`; count the rows with `cosine < 0.95` | the **exact** `legacy_text_drift_rate` over the **whole 2,010** population (not a sample) is written to the report artefact and served by `stats` (§6.1). **Expect ≈ 41 %** (the 150-row id-stratified sample measured **41,3 %** — §4.6.1b). **REPORTING-ONLY — this check NEVER fails the verification and NEVER gates AC-A.1 / AC-A.4 / AC-A.5** (the drift is a 4-month ingest-history consequence, not a migration defect — SM decision 2026-12-16 ~15:40). Cost ≈ 2,010 × 40 ms ≈ **80 s** |
| **V-11** | **N5 (v2.0) — the drift POPULATION is pinned**: `SELECT COUNT(*) FROM knowledge_vectors WHERE provenance_source = 'legacy_bytea_converted'` | **2,010** — the drift metric is computed **only** over the rows this ticket migrated (`legacy_bytea_converted`). **The shipped implementation measures the drift over EVERY searchable row** (`WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE` — `backend/scripts/kb-vector-store/lib/verify/verify-embedding.mjs:49-75`) ⇒ right after the migration the population is 2,010 (correct **by accident**) but **after the re-embed it becomes 2,591** ⇒ the reported `driftedRate` is then computed over a **different** population ⇒ the rate is **wrong** and the artefact is **not comparable** between the two states. ⇒ the drift query MUST filter on `provenance_source = 'legacy_bytea_converted'`, and the artefact MUST publish **`populationSource`** (the literal provenance filter used) next to `population` (the row count) ⇒ a reader can always tell **which** population the number describes |

#### 4.8.3.1 **V-6′ — the normative specification (v3.3, replaces V-6; revises the v3.1 floor)**

> **⛔ S-1 / D19 (v3.1) — WHY THIS SECTION EXISTS.** *(kept for the trace — **SUPERSEDED (v3.2)**, extended by **D33 (v3.3)** below)* The v3.0 criterion **V-6** was **unachievable on its own corpus**: it gated on `cosine(stored, fresh_onnx(current text)) ≥ 0,95` for **every** sampled row, while the **chartered** population drift is **41,74 %** (839/2,010 — the exact whole-population number, V-10, measured 2026-12-17) ⇒ a 50-row id-stratified sample contains **≈17** rows below 0,95 ⇒ V-6 could **never** PASS. That contradicts **three chartered decisions simultaneously**: the drift **never** blocks AC-A.1/A.4/A.5 (§9.3 S-7, AC-A.1c), the **2,010 drifted rows are NOT re-embedded in 467** (U-18), and the corpus composition is **fixed** by the 581 re-embed (§4.6.5). ⇒ **V-6′ is the normative criterion**; the v3.0 V-6 text is preserved above as `SUPERSEDED (v3.0)`. **The criterion is NOT weakened into vacuity** (that is what **O-4** was rejected for): it keeps a **real detection power** against a wrong model / a wrong space, and it additionally becomes a **self-consistency** test of the drift measurement itself.

> **⛔ D19 / D33 (v3.3) — THE BLOCKER, THE MEASURED EVIDENCE, AND WHY THIS IS A SPEC DEFECT (not a code defect).**
>
> **The blocker.** The SM's **T+3-6** run on the UAT `sa4e_db_uat` (**PLAN, read-only, 2026-12-17** — `KB_VECTOR_TARGET_DB=sa4e_db_uat KB_VECTOR_EXPECTED_TOTAL=14835 npm run kb:vector:verify` ⇒ **exit 1**) produced **12/13 PASS + 1 FAIL**: **`failed: ["V-6-prime"]`**. Every other check PASSED (V-1 · V-1b · V-1c · V-1d · V-3 · V-9 · V-5 · V-2 · V-4 · V-5b · V-7 · V-10) ⇒ **no code is wrong**; the defect is in **this specification**. The published reason was *"the mismatch floor failed (p05 < 0,60 or median < 0,90) — a wrong model / a wrong space"* — a **misdiagnosis**: the cause is the **chartered text drift**, not a wrong space.
>
> **The measurement #1 — the T+3-6 V-6′ block** (the pinned population `provenance_source='legacy_bytea_converted' ∧ embedding IS NOT NULL ∧ needs_reindex=false` = **2.010**, the id-stratified 50-row sample, the same run): `n = 50` · `p05 = 0,543728` · `p50 = 0,994488` · `r_s = 0,34` · `r_pop = 0,4174` (**839/2.010 = 41,74 %**, `nonComparable = 0`) · `\|r_s − r_pop\| = 0,0774` · the band **`[0,080711 ; 0,754089]`** ⇒ **part (b) PASSES** (the difference is inside the band — and even below its lower edge) ⇒ **part (a) FAILS**: **`p05 = 0,543728 < 0,60`** (the v3.1 absolute floor) while `p50 = 0,994488 ≥ 0,90` ✔.
>
> **The measurement #2 — the full cosine distribution of the pinned population** (a second **read-only** run, 2026-12-17: the same recipe `summary_content_4000`, the same ONNX model `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, the same pinned population, **all 2.010 rows re-embedded in one run**; `drifted(<0,95) = 839/2.010 = 0,4174` ⇒ it **reproduces V-10 exactly** ⇒ `r_pop = 0,4174` is confirmed, `nonComparable = 0`):
>
> | Region | n | min | p01 | **p05** | p10 | p25 | **p50** | p75 | p95 | max |
> |--------|---|-----|-----|---------|-----|-----|---------|-----|-----|-----|
> | **the pinned population (2.010)** | 2010 | −0,05199405 | 0,23582238 | **0,36280170** | 0,49437224 | 0,83790792 | **0,99467832** | 0,99842427 | 0,99932902 | 0,99999999 |
> | **the id-stratified ladder sample (50)** | 50 | 0,23130921 | 0,36995239 | **0,54372784** | 0,80542794 | 0,90560530 | **0,99448793** | 0,99827581 | 0,99928845 | 0,99994162 |
>
> **⇒ THREE CONCLUSIONS FROM THE MEASUREMENT #2 (they drive the v3.3 design — no floor is chosen blind).**
> **(1) The ladder is NOT representative of the lower tail**: `p05_sample = 0,543728` > `p05_pop = 0,362802` (a gap of **+0,18092614**) ⇒ the 50-row ladder under-samples the deep tail ⇒ **`p05_pop` must NOT be used as the yardstick that "proves" the sample is healthy**, and an absolute floor may **not** be placed at a level that only the sample clears while the population does not (**inconsistent**).
> **(2) A PURELY RELATIVE floor is VACUOUS against a wrong model / a wrong space.** A relative floor compares the sample's tail with the population's own tail; under a wrong space **both** collapse together ⇒ the comparison stays satisfied. The SM's simulation on the real corpus (every cosine ≈ **0,20** ⇒ `p05 = 0,2`, `p50 = 0,2`) proves it: `p05_sample ≈ p05_pop ≈ 0,20` ⇒ a relative-only criterion would **PASS a wrong space** ⇒ **⇒ ANY relative floor MUST be paired with an absolute sanity floor** (§14.1 R-21).
> **(3) The absolute floor must sit BETWEEN the two measured levels**: below the population's real `p05 = 0,362802` (with a safety margin) **and** above the wrong-space level (≈ **0,20**). ⇒ **`f = 0,30`**: the population `0,362802` ✔ (a margin of **0,062802**), the sample `0,543728` ✔ (a margin of **0,243728**), the wrong space `0,20` ✘ ⇒ **FAIL** (a separation of **0,10** above the wrong-space level; and ≈ **5,9σ** above the theoretical wrong-space level — the cosine of two random 384-d unit vectors is `N(0 ; 1/384)` ⇒ σ = **0,0511**). ⇒ **`f = 0,35` is REJECTED** (the margin to the population's p05 would be only **0,0128** — *"sát biên"*) and **`f ≥ 0,40` is REJECTED** (the population itself would FAIL ⇒ unusable).
>
> **⇒ WHY THE v3.1 FLOOR WAS A SPEC DEFECT (three independent proofs).**
> **(a) It was never measured.** `p05 ≥ 0,60` appears in **no** measurement on the pinned population: its only origin is the **M-9 fixture** (v3.1), which *assumed* a drift distribution with `p05 ≥ 0,60` ⇒ the fixture encoded the **wish**, not the **distribution** ⇒ the criterion was unachievable on its own corpus by construction.
> **(b) The v3.1 expectation table was falsified.** It predicted *"a pure text drift … `median = 0,995016 ≥ 0,90` while `p05` stays above the mismatch floor ⇒ PASS"* ⇒ the real corpus says `p05 = 0,543728` ⇒ the drift **was blocking** ⇒ a direct violation of the charter **"the drift never blocks"** (§9.3 S-7 · AC-A.1c · U-18).
> **(c) It is D19 again, in a new shape.** D19: V-6 demanded `≥ 0,95` for **every** row while 41,74 % of the rows drift; v3.1's V-6′: demanded `p05 ≥ 0,60` while the corpus's real `p05` is 0,5437 (and the population's is 0,3628) ⇒ **a criterion that cannot PASS on the corpus it measures** ⇒ **the same class of defect, twice**.
>
> **⇒ WHAT v3.3 CHANGES (and what it does NOT).** It changes **the floor**, **the fixture** and **the `criterion` string**, and it adds **one** anti-collapse conjunct to part (b) — **nothing else**: the population stays **pinned** (R-18), `populationsMatch` + `population{filter,count}` stay on **both** sides, V-10 stays **REPORTING-ONLY** with its chartered **839/2.010 = 41,74 %**, `r_pop` (the same run) stays the source of part (b), V-6′ stays a **HARD GATE** (`failed[]`), and the `passed: null` + `notMeasured[]` mechanism (F-9/F-10) is **untouched**.

**V-6′ — the three parts (a hard gate = all three must hold).**

| # | Part | Definition | Pass condition |
|---|------|------------|----------------|
| **(a)** | **Mismatch floor** (drift-invariant — detects a wrong *space*) | over the **sample**: `p05_s(cosine)` = the 5th percentile of the sampled cosines; `p50_s(cosine)` = the 50th percentile of the sampled cosines; over the **pinned population, the same run**: `p05_pop` = the 5th percentile of the **whole 2.010** cosine distribution (published by V-10 — the measurement #2 above) | **`p05_s ≥ max(0,30 ; p05_pop − 0,10)`** **AND** **`p50_s ≥ 0,90`** — i.e. the **absolute anti-collapse floor `f = 0,30`** (calibrated on the measured `p05_pop = 0,362802`, **0,062802** below it, and **0,10 above** the wrong-space level 0,20) **AND** the **relative floor** `p05_s ≥ p05_pop − 0,10` (the drift-invariant companion: the sample's tail vs the population's own tail). **The `max` is mandatory — never a `min`:** a `min` would let the population's level *relax* the floor ⇒ a wrong space (both sides ≈ 0,20) would relax it to ≈ 0,10 and **PASS** ⇒ vacuous (§14.1 R-21) |
| **(b)** | **Drift self-consistency + the anti-collapse guard** (same run, same population) | `n` = the number of rows **actually sampled**; `r_s` = (# sampled rows with `cosine < 0,95` **+ the non-comparable rows**, M9) / `n`; `r_pop` = the V-10 `driftedRate` measured **in the same run** over the **same population** (D26); `p50_pop` = the **population's** 50th percentile (the same run — the measurement #2 above) | **`\|r_s − r_pop\| ≤ 0,20 + 1,96 · √( r_pop · (1 − r_pop) / n )`** (the v3.1 formula, **unchanged**) **AND** **`p50_pop ≥ 0,90`** (the **anti-collapse guard**, **new in v3.3** — it is what makes the charter's *double detection* real: the v3.1 claim *"part (b) fails under a wrong space because `r_pop` keeps the intrinsic drift level"* is **structurally false** — `r_s` and `r_pop` share the SAME stored vectors and the SAME fresh embeddings ⇒ a corpus-wide collapse moves **both** to ≈1 ⇒ `\|r_s − r_pop\| ≈ 0` ⇒ part (b) did **not** fail) |
| **(c)** | **The rest of the gate set is unchanged** | — | **V-10 stays REPORTING-ONLY**; the hard gates **V-5 / V-9 / V-1d / V-2 / V-11** keep their v3.0 semantics, thresholds and severity |

**The population of V-6′ (D26 — PINNED, do not "fix" it).**

| Item | Value | Why it is pinned this way |
|------|-------|----------------------------|
| **The filter** | `provenance_source = 'legacy_bytea_converted'` **AND** `embedding IS NOT NULL` **AND** `needs_reindex = false` | this is **exactly** the V-10 population (V-11) ⇒ `r_s` and `r_pop` are computed over **the same rows** ⇒ the self-consistency test of part (b) is **meaningful** |
| **The count** | **2,010** rows (the migration window) | the 2,010 rows are the ones whose stored vector was produced by a **historical** recipe ⇒ they are the only rows where *stored vs fresh* is a **real** comparison |
| **Why NOT the 2,591 (after the re-embed)?** | the **581** freshly re-embedded rows have `cosine ≈ 1` **by construction** (they were computed by the very same backend, minutes earlier) ⇒ including them would **dilute** `r_s` with tautological rows ⇒ the test would become **both invalid and easy to loosen** | this is the D26 defect: the v3.0 V-6 population was `embedding IS NOT NULL AND needs_reindex = false` (**2,591** after the re-embed) while V-10's was **pinned** at 2,010 ⇒ two different denominators ⇒ a self-consistency formula over two different populations is **meaningless** |
| **Why NOT a wider population?** | the **benchmark seed** rows (`benchmark_seed`) are synthetic and carry no historical drift; the **live** rows (`live_onnx`) were written from the current text ⇒ they carry no drift either | they would **dilute** `r_s` towards 0 and break the comparison with `r_pop` |
| **⛔ THE PIN IS A RISK-REGISTER ENTRY (R-18)** | the population of V-6′ **MUST** equal the population of V-10 | a later reader must **not** "widen" V-6′ to the whole searchable set ⇒ the pin is recorded in **§14.1 R-18** with the **reason** and the **rejected alternative** |
| **The rejected alternative** | redefine **V-10** over the 2,591 rows ⇒ the reported drift rate becomes **839 / 2,591 = 32,38 %** | **REJECTED** — it **breaks the chartered AC-A.1c number (41,74 %)** and it changes a **reported, already-published** metric ⇒ the charter (§4.6.1b, §9.3 S-7, AC-A.1c, U-18) wins over the convenience |

**⛔ D33 (v3.3) — WHAT CHANGED, ELEMENT BY ELEMENT (the trace).**

| Element | ⛔ **SUPERSEDED (v3.2)** wording (kept for the trace) | **v3.3 (normative)** | Why |
|---------|-----------------------------------------------|---------------------|-----|
| the lower-tail floor of (a) | *"`p05(cosine) ≥ 0,60`"* (the v3.1 text) | **`p05_s ≥ max(0,30 ; p05_pop − 0,10)`** | the v3.1 floor was an **unmeasured assumption** ⇒ it sat **above** the drift's own `p05` (**0,543728** on the sample, **0,362802** on the population) ⇒ it could not distinguish a drift tail from a wrong-space tail ⇒ **it blocked the drift**. v3.3 keeps an **absolute** floor (**0,30** — measured, **0,062802** below the population's real `p05`, **0,10 above** the wrong-space level) **AND** adds the **relative** floor (the sample's tail vs the population's own tail ⇒ drift-invariant by construction) |
| the median anchor of (a) | *"`median(cosine) ≥ 0,90`"* (the v3.1 text) | **UNCHANGED — `p50_s ≥ 0,90`** | the measured `p50_s = 0,99448793` ⇒ it is the **stable** anchor (the median of 50 rows is far less noisy than its 5th percentile) and it is **provably** satisfied (only 41,74 % of the rows are below 0,95 ⇒ 58,26 % are ≥ 0,95) |
| the drift self-consistency of (b) | *"`\|r_s − r_pop\| ≤ 0,20 + 1,96·√(r_pop(1−r_pop)/n)`"* (the v3.1 text) | **UNCHANGED** (the formula, the band, the source of `r_pop`) | the measured `\|0,34 − 0,4174\| = 0,0774 ≤ 0,336689` ⇒ **part (b) already PASSES** on the real corpus ⇒ it needed no change |
| the anti-collapse guard of (b) | **absent in v3.1** | **`p50_pop ≥ 0,90`** (NEW) | the v3.1 detection argument claimed part (b) breaks under a wrong space *"because `r_pop` keeps the intrinsic drift level"* — **structurally false** (`r_s` and `r_pop` are computed from the SAME stored vectors and the SAME fresh embeddings — `verify-embedding.mjs:84-89` for the sample, `:143-149` for the population ⇒ a corpus-wide collapse moves **both** to ≈1 ⇒ `\|r_s − r_pop\| ≈ 0`) ⇒ the wrong-space detection was carried **only** by (a) ⇒ the charter's *double detection* was **not** actually true ⇒ the guard makes it **true** |
| the M-9 fixture | *"the drift fixture ⇒ V-6′ PASSES (part (a): `p05 ≥ 0,60` and `median ≥ 0,90` …)"* (the v3.1 text) | the drift fixture must **mirror the measured distribution** (`p05_sample = 0,543728`, `p05_population = 0,362802`, `r_s = 0,34` ≈ `r_pop = 0,4174`) ⇒ **PASS**; the wrong-space fixture (every cosine ≈ 0,20) ⇒ **FAIL** on **both** parts | a fixture that asserts an unachievable expectation is what produced this blocker |
| the `criterion` string | the v3.1 text (naming `0,60`) | the v3.3 text (naming `0,30`, `0,10`, `0,90`, `0,95`, `1,96` and the two population percentiles) | the criterion string is what a reader reads first — it must not be readable as the withdrawn V-6 **nor** as the withdrawn v3.1 floor |

**The verdict on the REAL corpus (the measured evidence — T+3-6 + the measurement #2).**

| # | The conjunct | The measured value | The v3.3 condition | Verdict |
|---|--------------|-------------------|-------------------|---------|
| a1 | the **absolute** lower-tail floor | `p05_s = 0,54372784` | `p05_s ≥ 0,30` — the effective floor = `max(0,30 ; p05_pop − 0,10 = 0,26280170)` = **0,30** | **PASS** — margin **0,24372784** (45 % relative) |
| a2 | the **relative** lower-tail floor | `p05_s = 0,54372784` · `p05_pop = 0,36280170` | `0,54372784 ≥ 0,26280170` | **PASS** — margin **0,28092614** |
| a3 | the sample's median anchor | `p50_s = 0,99448793` | `≥ 0,90` | **PASS** — margin **0,09448793** |
| b1 | the drift self-consistency | `r_s = 0,34` · `r_pop = 0,4174` · `\|diff\| = 0,0774` · `hw = 0,336689` · the band `[0,080711 ; 0,754089]` | `0,0774 ≤ 0,336689` | **PASS** (the difference is even **below** the band's lower edge) |
| b2 | the population's anti-collapse guard | `p50_pop = 0,99467832` — **PROVEN**, not assumed: only **839/2.010 = 41,74 %** of the rows are below 0,95 ⇒ **58,26 %** are ≥ 0,95 ⇒ the 50th percentile of the population is **≥ 0,95** | `≥ 0,90` | **PASS** (provable) |
| — | **the verdict** | — | all five conjuncts | **V-6′ PASSES** ⇒ the drift does **not** block ⇒ `failed[]` is empty ⇒ the artefact is **admissible** ⇒ AC-A.1 / AC-A.4 / AC-A.5 may be signed |

**The WRONG-SPACE scenario — the double detection, with the arithmetic** (the SM's simulation on the real corpus: every cosine ≈ **0,20** ⇒ `p05 = 0,20`, `p50 = 0,20`).

| # | The conjunct | The wrong-space value | The condition | Verdict |
|---|--------------|----------------------|-------------|---------|
| a1 | the **absolute** lower-tail floor | `p05_s = 0,20` | `0,20 ≥ max(0,30 ; 0,20 − 0,10 = 0,10) = 0,30` | **FAIL** ✔ (the separation to the wrong-space level is **0,10**) |
| a2 | the **relative** lower-tail floor | `p05_s = 0,20` · `p05_pop = 0,20` | `0,20 ≥ 0,10` | **PASS** — ⛔ **the relative term alone is VACUOUS** ⇒ it must **never** carry the verdict; the **absolute** floor is the anchor (§14.1 R-21) |
| a3 | the sample's median anchor | `p50_s = 0,20` | `≥ 0,90` | **FAIL** ✔ |
| b1 | the drift self-consistency | `r_s → 1,00` · `r_pop → 1,00` ⇒ `\|diff\| ≈ 0` · `hw = 0,20` | `0 ≤ 0,20` | **PASS** — ⛔ **the structural truth**: the sample and the population share the same vectors ⇒ they collapse **together** ⇒ the band can **never** catch a corpus-wide collapse on its own ⇒ the guard (b2) is what makes the double detection **real** |
| b2 | the population's anti-collapse guard | `p50_pop = 0,20` | `≥ 0,90` | **FAIL** ✔ |
| — | **the verdict** | — | (a) fails **and** (b) fails | **V-6′ FAILS** ⇒ `failed: ["V-6-prime"]` ⇒ the artefact is **not admissible** ⇒ AC-A.1 / AC-A.4 / AC-A.5 stay unsigned ⇒ the hard-gate mechanism is **untouched** (F-9/F-10) |

> **A partial contamination (≈ 3-5 % of the population in a wrong space).** The contaminated rows sit at the **bottom** of the distribution ⇒ the id-stratified ladder (which samples proportionally) picks them up in its 3rd-4th order statistic ⇒ `p05_s ≈ 0,20 < 0,30` ⇒ **part (a) FAILS** ⇒ the gate fails. A contamination **clustered** in a block of `entry_id`s that the ladder misses is **not** detected by V-6′ — a **stated limitation**; the *hash-space* and *wrong-model* variants (this ticket's actual threat model — R-3 / R-14) remain caught by **V-1d** (`backend_kind='hash' AND embedding IS NOT NULL` = 0) and **V-9** (`COUNT(DISTINCT model)` = 1).
>
> **The drift headroom of the absolute floor `f = 0,30` (why the drift still cannot block it).** `f` is evaluated on the **sample's** `p05` (0,54372784 ⇒ a margin of **0,24372784**), **not** on the population's (0,362802 ⇒ a margin of only **0,062802**) ⇒ for the sample's `p05` to fall below 0,30, **more than ~50 % of the sampled rows would have to drift** — at which point the **median** anchors (a3 / b2) break first, and a > 50 % drift rate is a **charter-level** event, not a routine one. ⇒ **the absolute floor is drift-robust in substance**; the population's `p05` is published as the **calibration basis** and as the **relative reference**, and it is **deliberately not** a floor (a floor there would be broken by ≈ a 2 % relative increase of the drift rate — the D19 lesson again).

**The sampling ladder (unchanged from v3.0, now normative for V-6′).**

| Item | Rule |
|------|------|
| The sample | **50** rows by default (`KB_VECTOR_REEMBED_SAMPLE`), drawn with the **deterministic id-stratified ladder** `floor(i × N / sampleSize)` over the **pinned population** (the v3.0 rule — a `first-N` sample takes the lowest ids only, a **biased** slice of a corpus whose id order correlates with the ingest history) |
| `n` | the number of rows **actually sampled** — if the population is smaller than the requested sample, `n` = the population size and the report MUST say so (`n < requested`) |
| Every sampled row is published | `scores[]` carries **every** sampled row (its `entry_id` + its cosine) — the reviewer can recompute `p05`, `median` and `r_s` by hand |
| The comparison is over the **same** population | V-10's `driftedRate` is read from the **same run's** drift artefact (the population filter + the count are both published) — **never** from a previous run |

**The detection argument (why V-6′ still catches a wrong space) — and its limits.**

| Scenario | What the numbers do | Verdict |
|----------|--------------------|---------|
| **A wrong model / a wrong space** (e.g. the stored vectors are hash-space, or the live backend is a different model) — the SM's simulation on the real corpus: every cosine ≈ **0,20** | **every** cosine of the **sample AND of the population** collapses ⇒ `p05_s ≈ p05_pop ≈ 0,20` and `p50_s ≈ p50_pop ≈ 0,20` ⇒ **part (a) fails** (`0,20 < max(0,30 ; 0,10) = 0,30` **and** `0,20 < 0,90`) ⇒ `r_s → ≈1` **and** `r_pop → ≈1` ⇒ `\|r_s − r_pop\| ≈ 0` ⇒ the band **passes** — ⛔ but **part (b) fails** on the **anti-collapse guard** (`p50_pop = 0,20 < 0,90`) ⇒ **both** parts fail | **FAIL** — double detection (a) **and** (b) |
| **⛔ SUPERSEDED (v3.2) — the v3.1 wording of the wrong-space row** (kept for the trace) | *"`p05 → ≈0` and `median → ≈0` ⇒ **part (a) fails** (`p05 < 0,60`, `median < 0,90`) **and** `r_s → ≈1` while `r_pop` keeps the intrinsic drift level ⇒ `\|r_s − r_pop\|` blows up ⇒ **part (b) fails** too"* — **the clause "*while `r_pop` keeps the intrinsic drift level*" is FALSE** ⇒ `r_pop` is measured over the **same** stored vectors with the **same** fresh embeddings ⇒ it collapses **together** with `r_s` ⇒ part (b) did **not** fail ⇒ the double detection was **not** real | *(superseded — corrected above)* |
| **A pure text drift** (the chartered 41,74 %) | the drift affects the sampled rows and the population **in the same way** ⇒ `r_s` and `r_pop` move **together** ⇒ the difference stays inside the tolerance band (the measured `0,0774 ≤ 0,336689`); the **medians** of both sides stay high (the measured `p50_s = 0,99448793`, `p50_pop = 0,99467832` — the latter **provably** ≥ 0,95); and the **relative** lower-tail floor compares the sample's tail with the population's own tail ⇒ they move **together** ⇒ **the drift cannot trip the floor** (the measured `p05_s = 0,54372784 ≥ max(0,30 ; 0,26280170)`) | **PASS** — the charter is respected |
| **A partial wrong space** (≈ 3-5 % of the population contaminated) | the contaminated rows sit at the bottom of the distribution ⇒ the ladder picks them up in its 3rd-4th order statistic ⇒ `p05_s ≈ 0,20 < 0,30` ⇒ **part (a) fails** | **FAIL** (the gate fails) |
| **A systematic 1-ULP / near-1 drift** (the V-5 failure mode) | `p05` and `p50` stay at ≈1 ⇒ part (a) passes ⇒ **V-5 is the detector for that case**, not V-6′ | V-5 fails ⇒ the run stops |

> **The false-negative risk of each part (stated, not hidden).**
> - **Part (a) is a floor, not an equality.** A corpus where **every** vector is *slightly* off (e.g. a systematic 0,01 shift) still passes `p05_s ≥ max(0,30 ; p05_pop − 0,10)` / `p50_s ≥ 0,90` ⇒ part (a) alone is weak. That is why part (b) exists.
> - **The sample's `p05` is a noisy statistic** (at n = 50 it is essentially the 3rd-4th order statistic) **and it is biased upward** (the measured `p05_s = 0,543728` vs the population's `0,362802` ⇒ a gap of **+0,18092614**) ⇒ that is exactly why the criterion is **relative** (the floor follows the population's own tail ⇒ a further drift moves both sides together) **and** why the absolute floor is evaluated on the **sample** (whose tail is the more drift-robust of the two) — but the **relative** term is only a **companion**: it is **vacuous** against a wrong space and must never carry the verdict (§14.1 R-21).
> - **Part (b)'s band is wide at n = 50.** With `r_pop = 0,4174` the band is `0,20 ± 0,136` ⇒ `r_s ∈ [0,28 ; 0,56]` ⇒ a **10 % shift** of the drift rate is **invisible** at n = 50. ⇒ **the band tightens with n**: `KB_VECTOR_REEMBED_SAMPLE` may be **raised** (e.g. 200 ⇒ the half-width becomes `0,20 ± 0,068`) to tighten the test; the **default stays 50** for cost reasons (50 × ≈40 ms ≈ 2 s). The **measured** `n` is always published, so the band is never implicit.
> - **Part (b) is only as good as V-10's population.** ⇒ the population pin (D26) is a **precondition** of the test, not a detail.
> - **The absolute floor `f = 0,30` separates the two regimes by only 0,10** (the wrong-space level measured ≈ 0,20; the theoretical level ≈ 0 ± 0,0511 ⇒ ≈ 5,9σ). ⇒ the **hash-space / wrong-model** variants remain primarily detected by **V-1d** and **V-9** (§14.1 R-22).

**The V-6′ artefact contract (mandatory fields).**

| Field | Requirement | Why |
|-------|-------------|-----|
| `r_s` | the number | the sample-side drift rate — the left-hand side of part (b) |
| `r_pop` | the number | the population-side drift rate (V-10, same run, same population) — the right-hand side |
| `toleranceBand` | an **object with BOTH ends**: `{ lower, upper }` | a reader must see the band, not recompute it from the formula |
| `p05` / `p50` | the percentiles of the **sampled** cosines (the sample side) | the part (a) evidence |
| **`p05_pop` / `p50_pop`** | **NEW (v3.3) — MANDATORY**: the percentiles of the **whole pinned population's** cosines (the same run; published by the V-10 block) | the part (a) **relative** floor and the part (b) **anti-collapse guard** are **not evaluable** without them ⇒ they are a **contract obligation**, not a diagnostic |
| **`populationPercentiles`** | **NEW (v3.3) — MANDATORY**: `{ p05, p50, min, max, mean, method, count }` — the population's distribution, **copied into the V-6′ block** | the V-6′ block must be **self-contained** ⇒ a reviewer never has to join two blocks to check the floor |
| **`absoluteFloor` / `floorMargin` / `relativeFloor`** | **NEW (v3.3) — MANDATORY**: `0,30` (the absolute anti-collapse floor) · `0,10` (the relative margin) · `max(absoluteFloor ; p05_pop − floorMargin)` (the floor **actually applied**) | the reader sees the floor that was applied — never a formula to re-derive |
| **`partA.absolutePassed` / `partA.relativePassed`** | **NEW (v3.3)** — the two booleans | a reader sees **which** conjunct of part (a) failed |
| **`partB.antiCollapseMedian` / `partB.antiCollapsePassed`** | **NEW (v3.3)** — `p50_pop` + its boolean | the charter's *double detection* must be **visible in the artefact**, not only in the prose |
| `scores[]` | **every** sampled row (`entry_id` + `cosine`) | the full distribution — a reviewer can recompute `p05` / `median` / `r_s` by hand |
| `criterion` | a **new string** that states **all three** parts (a), (b) and (c) in full — it MUST name the thresholds (`0,30`, `0,10`, `0,90`, `0,95`, `0,20`, `1,96`), the **two population percentiles** (`p05_population`, `median_population`), the formula, and the statement that V-10 is reporting-only and that V-5/V-9/V-1d/V-2/V-11 are unchanged | the criterion string is what a reader reads first — it must not be able to be misread as the withdrawn V-6 **nor** as the withdrawn v3.1 floor (`0,60`) |
| `driftInvariant` | **`true`** | the machine-readable marker of the new criterion |
| **`population`** | `{ filter, count }` — for **V-6′** | the population V-6′ sampled from |
| **`population`** (the V-10 side) | `{ filter, count }` — for **V-10** | the reviewer must be able to check that the **two denominators are the same** (D26) — a different `count` ⇒ V-6′ is **not measured** |
| **`populationsMatch`** | **`true` / `false`** — **KEPT UNCHANGED (R-18, D26)**: the shipped code already computes it (`verify-v6prime.mjs:84` — `Boolean(population && drift && …)`) and publishes it (`:119`) ⇒ the artefact MUST keep publishing it ⇒ a reviewer sees the **pin** as a **machine-readable boolean**, not only as two `count`s to compare by hand | it is the **single** boolean that says *"the two sides are the same population"* ⇒ it is the **precondition** of part (b) (`partBEvaluable`, `:89`) ⇒ **it MUST NOT be dropped** by the v3.3 change (which only **adds** fields) |
| `n` | the number of rows **actually sampled** | part (b)'s denominator |
| `measured` / `passed` | `passed: true` only when (a) **and** (b) hold; **`passed: null`** + the label **`"not measured"`** when the sample is **empty** (e.g. `KB_VECTOR_REEMBED_SAMPLE=0`, or no ONNX row is available) **or** when the **population percentiles are missing** **or** when the **two populations differ** (D26) — **an empty sample is NOT a failure** (M8, §14.4) | a `null` never equals `false` ⇒ the "not measured" case is distinguishable from a real failure; the `failed[]` / `notMeasured[]` mechanism (F-9/F-10) is **untouched** |
| `nonComparable` | the count of rows whose cosine is **NaN / non-finite** — a non-finite cosine is **NOT comparable** ⇒ **fail-closed** (it is counted as a failure of the comparison, **not** as "not drifted") | M9, §14.4 — a NaN must never be silently counted as "fresh" |

**The consequences of the change (mandatory, and they change the chain).**

| # | Consequence | Detail |
|---|-------------|--------|
| 1 | **The verify artefact MUST be regenerated** | the criterion changed ⇒ an artefact produced under the withdrawn V-6 is **not evidence** (its `criterion` string says `≥ 0.95 for every row`) ⇒ it **must** be regenerated before it can be cited |
| 2 | **T+3-6 must be re-run** | the verification step of the official chain carries V-6′ ⇒ the artefact of T+3-6 is **re-issued** |
| 3 | **T+3-5 → T+3-6 → T+3-7 are a CHAIN** | the benchmark (T+3-5) is useless without the verification (T+3-6) and the real-shape EXPLAIN (T+3-7) ⇒ they are run **together, in that order, in the same session**; an artefact generated **before** the re-issue **may NOT** be used to sign **AC-A.4 / AC-A.5** |
| 4 | **AC-A.4 / AC-A.5 stay unsigned until the chain is re-run** | no criterion may be signed with an artefact produced under the withdrawn V-6 |
| 5 | **The charter is untouched** | V-6′ is **not** a drift gate: it does **not** gate on the drift level itself (the drift is still reported, never blocking — §9.3 S-7, AC-A.1c, U-18) |
| 6 | **⛔ D33 (v3.3) — the T+3-6 artefact MUST be RE-ISSUED** | the v3.1 criterion string (`p05 ≥ 0,60`) is **withdrawn** ⇒ the artefact of 2026-12-17 (the `failed: ["V-6-prime"]` run) is **engineering data only** ⇒ after the DEV batch of §4.8.3.2 lands, **T+3-6 must be re-run** and the **new** artefact must carry `failed: []` ⇒ only then may AC-A.1 / AC-A.4 / AC-A.5 be signed |

**The options that were considered (from `documents/SA4E-467/evidence/kb-vector-v6-text-drift-gap.md` §7) and the decision.**

| # | Option | Decision | Reason |
|---|--------|----------|--------|
| **O-1** | Re-scope V-6 to the rows **the re-embed pass wrote** (the 581 ⇒ `cosine ≈ 1`) and keep V-10 as the reporting-only drift metric over the 2,010 | **REJECTED** | it is a **vacuous gate**: the re-embed has **not run yet** at the time the criterion is evaluated ⇒ the check would pass on an **empty** set ⇒ a **false green**. It also proves nothing about the 2,010 rows that the migration wrote |
| **O-2** | Make the check **text-independent** on the model / space and add a **drift-consistency** test | **CHOSEN** (as **V-6′**) | it keeps a **real** detection power (a wrong space collapses the whole distribution — the detection argument above) **and** it is consistent with the charter (the drift is reported, never gated). The "text-independent model/space check" of O-2 is realised by the **mismatch floor** (a) and the **self-consistency** test (b) |
| **O-3** | Schedule the corpus re-index (U-18 — 2,010 × ≈40 ms ≈ 80 s) **before** T+3 | **REJECTED** | it is **outside the scope of 467** and it **breaks U-18** (the 2,010 are **not** re-embedded in this ticket — a corpus-semantics change, the SM/BA's decision, §14.3) |
| **O-4** | Declare V-6 **reporting-only** (like V-10) | **REJECTED** | it **deletes the detection power** — the vector space becomes unverified ⇒ a wrong model / a wrong space would ship undetected. V-6′ keeps the gate, and makes it **drift-invariant** instead of **drift-dependent** |
| **⛔ O-5** | **Lower the absolute floor** to a measured value below the real `p05` (e.g. `p05 ≥ 0,45` or `0,50`) and publish the population p05 | **REJECTED as the primary form** | it is verifiable **today** (the measured `p05_s = 0,543728` clears it) but it is **not drift-invariant** (the floor is a guess about *where* the drift stops) and — with the measurement #2 — a floor of 0,45/0,50 would sit **above** the population's real `p05 = 0,362802` ⇒ the **population** would fail its own gate ⇒ inconsistent. It survives **only** as the absolute term inside (a), at **0,30** |
| **⛔ O-6** | **The relative floor** `p05_s ≥ p05_pop − margin` **+** the absolute floor **+** the median anchors **+** the anti-collapse guard | **CHOSEN (as the v3.3 criterion)** | it is **drift-invariant by construction** (the sample's tail is compared with the population's own tail ⇒ a further drift moves both sides ⇒ the drift can never block) **and** the **absolute** floor `0,30` — calibrated on the **measured** `p05_pop = 0,362802` and **0,10 above** the wrong-space level — keeps the **wrong-space** detection, which the relative term alone **cannot** provide (§14.1 R-21) |
| **⛔ O-7** | Apply the absolute floor to the **population's** `p05` (0,362802) instead of the sample's | **REJECTED** | the population's `p05` is the **drift-exposed** statistic (between the measured `p01 = 0,235822` and `p10 = 0,494372` the density is high ⇒ a ≈ +2 % relative increase of the drift rate would reach a floor of 0,30) ⇒ the drift could block ⇒ a violation of the charter. The population's `p05` is therefore **published** (the calibration basis + the relative reference) but it is **not** a floor |
| **⛔ O-8** | Make V-6′ **REPORTING-ONLY** · or drop part (b) · or keep only a relative floor | **REJECTED** | it deletes the detection power — the vector space becomes unverified ⇒ a wrong model / a wrong space would ship undetected; a relative-only floor is **vacuous** against a wrong space (both sides collapse together). The charter forbids all three (the SM's constraint 2) |

#### 4.8.3.2 **The normative DEV change list (v3.3 — ONE DEV round, no further review loop)**

> **⛔ D33 (v3.3) — HOW TO READ THIS TABLE.** It is the **complete** list of the code changes the new criterion requires. The DEV implements it **as written** — no design decision is left open. **No code outside this table is touched**; the **charter**, the **T+3-10 thresholds**, the **population pin** (R-18) and the chartered **41,74 %** (AC-A.1c) are **not** in scope.

| # | File:line (the shipped code) | Symbol | The change (normative) |
|---|------------------------------|--------|------------------------|
| **D33-1** | `backend/scripts/kb-vector-store/lib/verify/verify-v6prime.mjs:30` | `V6P_MISMATCH_FLOOR` | `0.6` ⇒ **`0.30`** — the absolute anti-collapse floor (calibrated on the measured `p05_pop = 0,362802`, **0,062802** below it, and **0,10 above** the wrong-space level 0,20) |
| **D33-2** | `verify-v6prime.mjs` — a **new export** (after `:33`) | `V6P_RELATIVE_FLOOR_MARGIN` | **`0.1`** — the relative floor's margin |
| **D33-3** | `verify-v6prime.mjs:50-60` | `V6P_CRITERION` | the **new** text — **verbatim** in the code block below |
| **D33-4** | `verify-v6prime.mjs:70-124` | `evaluateV6Prime(sample, options)` | read the population percentiles from `options.drift` (`options.drift.p05` / `options.drift.p50`); compute `relativeFloor = Math.max(V6P_MISMATCH_FLOOR, p05_pop − V6P_RELATIVE_FLOOR_MARGIN)`; `partA = p05_s >= relativeFloor && p50_s >= V6P_MEDIAN_FLOOR`; `partB = Math.abs(r_s − r_pop) <= band.halfWidth && p50_pop >= V6P_MEDIAN_FLOOR`; publish the **new** fields (`p05_pop`, `p50_pop`, `populationPercentiles`, `absoluteFloor`, `floorMargin`, `relativeFloor`, `partA.absolutePassed`, `partA.relativePassed`, `partB.antiCollapseMedian`, `partB.antiCollapsePassed`) |
| **D33-5** | `verify-v6prime.mjs:136-169` | `decideVerdict(...)` + the reason at `:151` | (a) the **new** reason strings (the table below); (b) **the populations differ (D26) OR the population percentiles are missing** ⇒ `passed: null` + the label **`"not measured"`** — evaluated **before** the part (a) verdict (a comparison against another population is **not measurable**, and the D26 stop-condition of §12.5 already aborts such a run) |
| **D33-6** | `backend/scripts/kb-vector-store/lib/verify/verify-embedding.mjs:136-165` | `measureDrift(conn, options)` | **the cheapest change**: the loop at `:143-149` **already computes** the cosine of **every** row of the pinned population and then **discards** it (only `driftedRate` is kept) ⇒ **collect** the values and publish **`p05`**, **`p50`**, **`min`**, **`max`**, **`mean`**, **`percentileMethod: 'PERCENTILE.INC'`**, **`reembeddedRows`** (the number of rows re-embedded in the run = the population size) and **`percentilesMeasured: true`** in the drift block — via the **existing** `percentile()` helper (`verify-sampling.mjs:70-79`, the PERCENTILE.INC definition) ⇒ **the two sides use the same percentile definition by construction**, and **the cost is 0** (the same run ⇒ **no second re-embed**, no extra ONNX inference) |
| **D33-7** | `backend/scripts/kb-vector-store/verify-vectors.mjs:137-143` | the `evaluateV6Prime` call | pass the population percentiles in the `drift` option (`:141`): `drift: drift.measured ? { filter: drift.population.filter, count: drift.population.count, driftedRate: drift.driftedRate, p05: drift.p05, p50: drift.p50 } : null` |
| **D33-8** | `backend/scripts/kb-vector-store/verify-vectors.mjs:147-155` | the `V-6-prime` **checklist row** | the row **hardcodes** `p05 >= 0.60 AND p50 >= 0.90` (`:149` and `:151`) ⇒ replace **both** with the **new** criterion text (the same numbers as `V6P_CRITERION`) ⇒ a reader of `checks[]` must **never** see the withdrawn `0,60` |
| **D33-9** | `backend/src/modules/memory/vector/__tests__/verify-v6prime.test.ts` | the tests | (a) the **drift fixture** ⇒ the **measured** distribution (`p05_sample = 0,543728`, `p50_sample = 0,994488`, `r_s = 0,34`, `r_pop = 0,4174`, `p05_pop = 0,362802`, `p50_pop = 0,994678`) ⇒ **PASS**; (b) the **wrong-space fixture** (every cosine ≈ **0,20**, `r_pop = 1,0`) ⇒ **FAIL** on **both** parts; (c) the criterion assertion at `:154` (`toContain('0,60')`) ⇒ **`'0,30'`** (+ assert `'0,10'`); (d) assert the **new** published fields |
| **D33-10** | `backend/src/modules/memory/vector/__tests__/verify-v6prime-checklist-tristate.test.ts` | the tri-state test | add the **new branch**: the populations differ **or** the population percentiles are missing ⇒ `passed: null` ⇒ the row lands in **`notMeasured[]`** and **never** in `failed[]` (F-9/F-10 unchanged) |
| **D33-11** | `backend/scripts/kb-vector-store/lib/verify/verify-sampling.mjs` · `backend/scripts/kb-vector-store/check-suite-467.mjs:55` | `percentile`, `toleranceBand` · the suite list | **NO CHANGE** — both helpers are reused as they are (the PERCENTILE.INC definition + the band), and `verify-v6prime.test.ts` is **already** in the 467 suite |

**The new `criterion` string (copy it verbatim).**

```js
export const V6P_CRITERION = [
  "V-6' (TDD §4.8.3.1, v3.3) — the drift-invariant replacement of the withdrawn V-6.",
  '(a) mismatch floor: p05(cosine) >= max(0,30 ; p05_population - 0,10) AND median(cosine) >= 0,90',
  '(over the id-stratified sample; the percentiles use the linear interpolation of PERCENTILE.INC;',
  'p05_population is the 5th percentile of the WHOLE pinned population measured in the SAME run;',
  'the absolute floor 0,30 is the anti-collapse anchor — it is calibrated on the measured',
  'p05_population = 0,362802 and it is 0,10 above the wrong-space level 0,20;',
  'the relative term p05(cosine) >= p05_population - 0,10 is a companion only — it is vacuous',
  'against a wrong space, where both sides collapse together).',
  '(b) drift self-consistency: |r_s - r_pop| <= 0,20 + 1,96 * sqrt(r_pop * (1 - r_pop) / n)',
  'AND median_population >= 0,90 (the anti-collapse guard)',
  'where n = the rows actually sampled, r_s = the sampled share of cosine < 0,95 and',
  'r_pop = the V-10 driftedRate measured in the SAME run over the SAME population.',
  '(c) V-10 is reporting-only and V-5 / V-9 / V-1d / V-2 / V-11 are unchanged',
  '(same thresholds, same severity). A non-finite cosine is NOT comparable: it is counted',
  'as a failure of the comparison (never as "not drifted") and published in nonComparable.',
].join(' ');
```

**The new reason strings (`decideVerdict`).**

| The branch | The `reason` text (verbatim) |
|------------|------------------------------|
| part (a) failed | `'the mismatch floor failed (p05 < max(0,30 ; p05_pop - 0,10) or median < 0,90) — a wrong model / a wrong space'` |
| part (b) — the band failed | `'the drift self-consistency failed — |r_s - r_pop| is outside the tolerance band'` |
| part (b) — the guard failed | `'the drift self-consistency failed — the population median p50_pop < 0,90 (a collapsed population: a wrong model / a wrong space)'` |
| not measured — the population | `'the criterion is not evaluable — the population percentiles are missing or the two populations differ (D26)'` |

**The acceptance of this change (one DEV round).**
1. The **467 suite** (`npm run kb:vector:check-suite` → `check-suite-467.mjs`) is **green**; the new M-9 fixture passes.
2. The **T+3-6 re-run** on the UAT (`KB_VECTOR_TARGET_DB=sa4e_db_uat KB_VECTOR_EXPECTED_TOTAL=14835 npm run kb:vector:verify`) publishes `failed: []`, `notMeasured: []`, `v6prime.passed: true`, `v6prime.p05 = 0,543728`, `v6prime.p50 = 0,994488`, `v6prime.p05_pop = 0,362802`, `v6prime.p50_pop = 0,994678`, `v6prime.relativeFloor = 0,30`, `drift.p05 = 0,362802`, `drift.p50 = 0,994678`, `drift.reembeddedRows = 2010` ⇒ the artefact is **admissible** ⇒ AC-A.1 / AC-A.4 / AC-A.5 may be signed.
3. The **new** `criterion` string contains `0,30`, `0,10`, `0,90`, `0,95`, `1,96` and **does not** contain `0,60`.

#### 4.8.4 Rollback

> **⛔ N2 (v2.0) — BLOCKER: the rollback MUST be SCOPED to the rows of this ticket.** The shipped implementation (`backend/scripts/kb-vector-store/rollback-vectors.mjs:46-60`, verified on `553c7076`) starts its statement list with **`'DELETE FROM knowledge_vectors'` — with NO `WHERE` clause**. That deletes **every** row of the table, including the rows written by the **live** write path (`persistLiveEmbedding` → `provenance_source = 'live_onnx'`), i.e. the vectors of the entries that were embedded *after* the migration ⇒ **permanent loss of live vectors**, with no way to recompute them (the text may have drifted, §4.6.1b). The TDD's old §4.8.4 listed **only DDL** while its own drill criterion D-2 demanded **0 rows** — that internal contradiction is what pushed the implementer towards the unscoped `DELETE`. **The contradiction is removed in this amendment** (the D-2 criterion is rewritten in the same edit), and the rollback's row scope is now **explicit, auditable and bounded**.

#### 4.8.4.1 The row scope of the rollback (the rule)

| Item | Rule |
|------|------|
| **Which rows are deleted** | **only** the rows whose `provenance_source ∈ { 'legacy_bytea_converted', 'legacy_bytea_hash_space', 'onnx_reembed', 'benchmark_seed' }` — i.e. the rows this ticket produced (the 2,010 migrated + the 581 re-embedded + the benchmark seed rows) |
| **Which rows are preserved** | **every other row** — in particular `provenance_source = 'live_onnx'` (the live write path) and `provenance_source = 'live_hash'`. The pre-existing legacy bytea columns (`knowledge_entries.vector`, `knowledge_vectors.vector`) are **never** dropped either |
| **If an out-of-ticket row is present** | the rollback **REFUSES**: exit code **≠ 0**, the error code **`KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT`**, **one** reason line on stderr, and **ZERO writes** — the DDL is not executed either. The only way to proceed is the explicit flag **`KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1`** (N3, §12.1), which means *"delete the ticket's rows, **keep** the out-of-ticket rows, and continue with the DDL"* |
| **The report MUST carry** | `preservedLiveRows` (the number of out-of-ticket rows that were kept) and `deletedBySource` (the per-`provenance_source` breakdown of the deleted rows) — the plan-mode report carries the same fields so the operator sees the scope **before** the write |
| **The `DELETE` is scoped, never a `TRUNCATE`** | `TRUNCATE` cannot be scoped ⇒ it is **forbidden** in 467. The rollback never issues `TRUNCATE` |

#### 4.8.4.2 The exact statements

```sql
-- npm run kb:vector:rollback:apply   (with KB_VECTOR_ALLOW_WRITE=1 + KB_VECTOR_BACKUP_VERIFIED=1)
-- STEP 0 — the SCOPED row cleanup (N2, §4.8.4.1). Only the rows produced by
-- THIS ticket are deleted. The live rows (provenance_source='live_onnx') are
-- PRESERVED. If any out-of-ticket row is present and
-- KB_VECTOR_ROLLBACK_PRESERVE_LIVE is NOT set, the script REFUSES before
-- executing anything (exit != 0, KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT,
-- zero writes).
DELETE FROM knowledge_vectors
 WHERE provenance_source IN ('legacy_bytea_converted',
                              'legacy_bytea_hash_space',
                              'onnx_reembed',
                              'benchmark_seed');
-- STEP 1 … N — the DDL (unchanged). The pre-existing bytea columns
-- (knowledge_entries.vector, knowledge_vectors.vector) are NEVER dropped,
-- so the pre-migration state is fully restorable by re-running the migration.
DROP INDEX IF EXISTS idx_kv_embedding_hnsw;
DROP INDEX IF EXISTS idx_kv_embedding_ivfflat;
DROP INDEX IF EXISTS idx_kv_needs_reindex;
DROP INDEX IF EXISTS idx_kv_model;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS embedding;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS content_hash;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS source;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS backend_kind;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS needs_reindex;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS provenance_source;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS provenance_confidence;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS embedded_at;
-- NOTE: idx_kv_entry_uidx is intentionally NOT dropped — the ON CONFLICT
-- upsert in code-summary.ts:130-137 depends on it (D-2).
```

> **The order matters.** The scoped `DELETE` runs **first**, inside the same transaction as the DDL, because the `DELETE` is what the `provenance_source` predicate needs — and the column is dropped by the DDL. ⇒ the transaction either deletes the ticket's rows **and** drops the columns, or it does neither (a failed `DELETE` rolls the whole rollback back ⇒ **no partial state**).

**Rollback safety.** The DDL part is metadata-only in PostgreSQL (the space is reclaimed later by `VACUUM`) and takes a short `ACCESS EXCLUSIVE` lock; the row part is a bounded `DELETE` on the ticket's own rows. **The backup remains mandatory as a matter of policy (C-1)** and as a hard pre-flight condition (`KB_VECTOR_BACKUP_VERIFIED=1`) — and, after this amendment, it is no longer the *only* thing standing between an operator and a destructive write: the **row scope** and the **refusal rule** are.

**The UAT is the rollback drill (the decisive advantage of the DB-UAT approach).** Because the UAT is a **separate database on the same server**, the full rollback → re-apply cycle can be executed at production fidelity **before** prod is touched:

> **Naming note (N2, v2.0).** The **D-1 … D-4** below are the **rollback-drill** criteria of §4.8.4. They are **not** the same identifiers as the **D-1 … D-6** *delta findings* of §0 (e.g. §0's D-2 = the missing PG UNIQUE index) nor the **D-1 … D-4** *drain steps* of §11.2. Whenever this document says **"the D-2 criterion"**, it means the **rollback-drill** criterion of this table.

| # | Drill step | Environment | Pass criterion |
|---|-------------|-------------|-----------------|
| D-1 | migrate in **APPLY** mode on the UAT: `npm run kb:vector:migrate:apply` (with `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) | `sa4e_db_uat` | V-1 … V-6 pass (§4.8.3): **2,591** rows with full provenance, **2,010** searchable, **581** quarantined |
| **D-2** | `npm run kb:vector:rollback:apply` (with `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) | `sa4e_db_uat` | the `embedding` column and the provenance columns are gone; **0 rows OF THE TICKET** — i.e. `SELECT COUNT(*) FROM knowledge_vectors WHERE provenance_source IN ('legacy_bytea_converted','legacy_bytea_hash_space','onnx_reembed','benchmark_seed')` = **0** (**NOT** "0 rows in total" — the `live_onnx` rows, if any, **must still be there**); the **legacy bytea columns are untouched**; the report carries `preservedLiveRows` + `deletedBySource` |
| **D-2a** | **The live-row preservation drill (mandatory — 3 assertions)** | `sa4e_db_uat` | **①** insert a synthetic **live** row (`provenance_source = 'live_onnx'`, a real ONNX vector) into `knowledge_vectors`; **②** run `npm run kb:vector:rollback:apply` ⇒ the live row **is still there** (`preservedLiveRows ≥ 1`) and the ticket's rows are gone; **③** run the rollback a **second** time ⇒ the script **REFUSES** (exit **≠ 0**, `KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT`, **zero writes**) because an out-of-ticket row is present; then **re-apply** the migration ⇒ the corpus is back to **2,591** rows with full provenance. *This drill is what proves that the live vectors are not destroyed — the exact defect that the unscoped `DELETE` caused.* |
| D-3 | re-run the migration in **APPLY** mode: `npm run kb:vector:migrate:apply` | `sa4e_db_uat` | **2,010** rows migrated + **581** quarantined again; the report is identical to D-1 (**idempotent** — AC-A.8) |
| D-4 | `npm run db:uat:reset` (the **PLAN** mode of the DevOps script) then `npm run db:uat:reset:apply` | `sa4e_db_uat` | the UAT returns to the seeded prod dump state — the last-resort recovery of the UAT itself |

> **Prod is not part of the drill.** The rollback on prod remains available (§4.8.4) but is only exercised if a prod step fails, and the prod backup (`backend/backups/sa4e_db_2026-12-16-10-40-49.dump`, validated: `pg_restore --list` → 672 TOC entries) is the recovery path.

> **The DevOps `db:uat:*` contract — MEASURED, not assumed (SM charter C-5, closed 2026-12-16 ~17:00).** 467 only **references** these scripts; it never modifies `backend/scripts/db/**` (DevOps owns them). The contract was read from the shipped code:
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
> ⇒ **Consequence for 467:** the UAT can be rebuilt with `npm run db:uat:reset` (PLAN) → `npm run db:uat:reset:apply` (APPLY), and torn down with `npm run db:uat:down:apply` — **never** `db:uat:down:yes`. And because the prod database is **outside** the DevOps allow-list, the `kb:vector:*` layer keeps its **own** prod guard (`KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) — two independent layers.

### 4.9 Query patterns

**Q-1 — ANN top-k (PostgreSQL, the new indexed path).**

> **⛔ S-4 (v3.1) — the same predicate set as the exact fallback (§4.9 Q-2).** The ANN path and the exact fallback MUST read **the same population**: `needs_reindex = false` **AND** `model = activeModel` **AND** `dimensions = 384`. Otherwise the two paths return **different rankings** for the same query — the exact failure mode the fallback exists to avoid (AC-A.6).

```sql
-- Caller supplies the query vector as a pgvector literal (same formatter as §4.5).
SET LOCAL hnsw.ef_search = 100;
SELECT v.entry_id,
       v.embedding <=> $1::vector AS distance,
       e.source, e.type, e.summary
FROM knowledge_vectors v
JOIN knowledge_entries e ON e.id = v.entry_id
WHERE v.embedding IS NOT NULL
  AND v.needs_reindex = false
  AND v.dimensions = 384
  AND v.model = $2
ORDER BY v.embedding <=> $1::vector
LIMIT $3;
```

Notes: the `model = $2` predicate is what enforces AC-A.7 at the query level (a vector from another space is not scored at all); the read path additionally validates the returned rows in the application and skips + logs any mismatch (defence in depth).

**Q-2 — exact-scan fallback (PostgreSQL and SQLite).**

> **⛔ S-4 (v3.1) — THE HARD INVARIANT: BOTH read paths filter `needs_reindex = false` AND `model = activeModel`.** The exact-scan fallback reads the **`vector` (bytea)** column — a **different** column from the ANN path's `embedding` (pgvector) ⇒ the bytea column contains the **581 hash-space rows** (their original bytes are preserved verbatim, §4.6.3 Branch B) ⇒ **without the `needs_reindex = false` filter the fallback would score 581 hash-space vectors against an ONNX query vector ⇒ a silent correctness bug** (wrong space, meaningless distances, wrong ranking — and no error is raised). ⇒ the predicate set is **mandatory** on **both** paths, and it is **not** optional per-path tuning.

```sql
SELECT v.entry_id, v.vector, v.model, v.dimensions, v.content_hash
FROM knowledge_vectors v
WHERE v.needs_reindex = false          -- ⛔ S-4 (v3.1): MANDATORY on BOTH read paths
  AND v.dimensions = 384
  AND v.model = $1                      -- ⛔ S-4 (v3.1): the ACTIVE model — MANDATORY on BOTH read paths
ORDER BY v.entry_id;
```

The application then computes the cosine exactly as `snapshot-retrieval.ts:114-119` does and sorts. This path is **O(N) in RAM** and is therefore only acceptable as a fallback (§9.2 sets the circuit-breaker threshold). **The invariant of S-4 is asserted by a dedicated verification** (V-12 in §4.8.3's successor — the read-path predicate check) and by an integration test (§13.5) that puts a hash-space row in the corpus and asserts the fallback **does not return it**.

**Q-3 — provenance/staleness sweep.**

```sql
SELECT backend_kind, model, dimensions, needs_reindex, COUNT(*)
FROM knowledge_vectors GROUP BY 1,2,3,4 ORDER BY 5 DESC;
```

**Q-4 — drain candidate selection.**

```sql
SELECT id, entry_id, payload, retry_count, max_retries
FROM pending_tasks
WHERE task_type = 'VECTOR_EMBEDDING' AND status = 'PENDING'
ORDER BY priority DESC, created_at ASC
LIMIT $1;
```

(mirrors `PendingTaskRepositoryWrites.ts:57-62`)

**Measured EXPLAIN evidence on prod (read-only, 2026-12-16).** With `knowledge_vectors` empty, `EXPLAIN` on Q-1 cannot produce an index scan — there is nothing to scan. The AC-A.3 evidence is therefore produced on the ≥10k test corpus (§9.3). On prod, the **plan-shape** evidence is the `EXPLAIN` of the UPSERT, which **failed** with *"there is no unique or exclusion constraint matching the ON CONFLICT specification"* — this is the D-2 evidence and it is recorded verbatim in the migration report.

### 4.10 Data volume estimates

| Quantity | Formula | Value |
|----------|---------|-------|
| Legacy vectors to migrate | measured | **2,591** (2,010 ONNX → migrated; 581 hash → quarantined, then re-embedded) |
| Rows after the drain (if every pending task succeeds) | 2,591 (2,010 migrated + 581 re-embedded) + 244 | **2,835** |
| Vector payload per row | 384 × 4 B | 1,536 B |
| pgvector column size | 384 × 4 B + header | ~1,540 B |
| Bytea column size (already present) | 1,536 B | 1,536 B |
| HNSW index size (m=16) | ~1.3-1.6 × the vector data for 384 dims | ~5-6 MB at 10k rows; ~0.6 GB at 1 M rows |
| 10,000-row benchmark corpus | 10,000 × 1,536 B | 15.4 MB vectors + ~5.6 MB HNSW |
| `code_embedding` (code path, **out of scope**) | measured | 1,462,086 rows |

---
## 5. Class / Module Design

### 5.1 Package structure (new)

```text
backend/src/modules/memory/vector/
  models.ts                 (new)  — shared types: DecodedVector, ProvenanceVerdict, VectorSearchHit, MigrateReport
  bytea-to-vector.ts        (new)  — decodeFloat32Vector(), toPgVectorLiteral()   [§4.5]
  provenance.ts             (new)  — classifyLegacyVector(), contentHash(), backendKind detection  [§4.6]
  vector-store.ts           (new)  — KbVectorStore: upsert/read/verify against the adapter
  vector-search.ts          (new)  — KbVectorSearchService: ANN + degrade-with-warning fallback
  vector-drain.ts           (new)  — bounded drain of the 244 VECTOR_EMBEDDING tasks
  __tests__/
    bytea-to-vector.test.ts        (new)
    provenance.test.ts             (new)
    vector-migrate.it.test.ts      (new)
    kb-ann-search.it.test.ts       (new)
    vector-drain.test.ts           (new)

backend/src/modules/memory/migrations/
  008-kb-vector-ann.ts      (new)  — idempotent PG DDL ensure  [§4.3]

backend/scripts/kb-vector-store/
  migrate-vectors.mjs       (new)
  verify-vectors.mjs        (new)
  drain-vectors.mjs         (new)
  rollback-vectors.mjs      (new)
  README.md                 (new)
```

**Modified files** (467 scope only): `pg-schema-ensure.ts`, `schema/tables.ts`, `schema/indexes.ts`, `task-queue/code-summary.ts` (only `processVectorEmbeddingTask`), `admin/db/kb-embeddings.ts`, `server/routes/kb-vector-routes.ts` (new), `server/HttpRouteRegistrar-routes.ts` (one line), `backend/package.json` (4 scripts).

> **⛔ N7 (v2.0) — STATIC-ANALYSIS RISK: `backend/src/admin/db/kb-embeddings.ts` is EXCLUDED from both ESLint and `tsc`.** The file is modified by this ticket (§5.1, the admin surface of the vector store), but:
>
> | Fact | Evidence (verified on `553c7076`) |
> |------|--------------------------------|
> | ESLint **ignores** the whole `src/admin/` tree | `backend/eslint.config.js:29` — the `ignores` list contains `src/admin/` |
> | `tsc` **excludes** the whole `src/admin/` tree | `backend/tsconfig.json:20` — the `exclude` array contains `src/admin/**` |
> | ⇒ the file is **statically unanalysed** | no lint rule, no type check, no unused-variable / unsafe-cast / implicit-any detection ⇒ a defect in it surfaces **only at runtime** |
>
> **Consequences for this ticket.** (a) the admin file's correctness **cannot** be asserted by the usual `npm run lint` + `npm run typecheck` gates; (b) an error in it can reach prod **unnoticed by CI**; (c) the file is therefore a **manual-review item** of the QA sign-off (§12.5).
>
> **The required mitigation (and its boundary — SM decision).** The ticket **does NOT change any shared configuration**: removing `src/admin/**` from `eslint.config.js` / `tsconfig.json` would change the analysis of **every** admin module in the repo (a repo-wide effect owned by another ticket) ⇒ **no shared-config change is proposed here**. Instead:
> 1. a **dedicated, file-scoped type-check** of `backend/src/admin/db/kb-embeddings.ts` (e.g. `tsc --noEmit` with the admin path explicitly re-included, run as a **separate** command in the ticket's verification step — it does not mutate the shared config);
> 2. a **manual review** of the file's diff by a second pair of eyes, recorded in the QA sign-off (§12.5, step 9) — the file is listed **by name** in the sign-off checklist;
> 3. the file is listed in the risk register (§14.1, R-16) so the gap is **visible**, not hidden.

### 5.2 Key interfaces

```typescript
// backend/src/modules/memory/vector/models.ts (new)
export type VectorBackendKind = 'onnx' | 'hash';

export interface VectorSearchHit {
  readonly entryId: number;
  readonly score: number;          // cosine similarity in [0,1]; higher is better
  readonly source: string | null;
  readonly type: string;
  readonly summary: string;
  readonly retrievalMode: 'ann' | 'exact_scan_fallback';
}

export interface VectorSearchOptions {
  readonly limit?: number;          // default 10
  readonly efSearch?: number;        // default 100 (hnsw.ef_search)
  readonly model?: string;           // active model id; rows with another model are skipped
  readonly projectId?: string;       // scope filter, same convention as the KB engine
}

export interface VectorSearchResult {
  readonly hits: VectorSearchHit[];
  readonly mode: 'ann' | 'exact_scan_fallback';
  readonly degraded: boolean;       // true when the fallback was used -> MUST be logged
  readonly skipped: { dimension: number; model: number };  // AC-A.7 counters
}

// backend/src/modules/memory/vector/vector-search.ts (new)
export interface KbVectorSearchService {
  search(queryVector: Float32Array, options?: VectorSearchOptions): Promise<VectorSearchResult>;
}

// backend/src/modules/memory/vector/vector-store.ts (new)
export interface KbVectorStore {
  upsert(row: KnowledgeVectorRow): Promise<void>;
  countByProvenance(): Promise<Record<string, number>>;
  findByEntryId(entryId: number): Promise<KnowledgeVectorRow | undefined>;
}

// backend/src/modules/memory/vector/vector-drain.ts (new)
export interface VectorDrainOptions {
  readonly limit: number;          // max tasks to process in this run
  readonly batchSize: number;      // default 50
  readonly concurrency: number;    // default 2
  readonly dryRun: boolean;        // default true
}
export interface VectorDrainReport {
  readonly claimed: number;
  readonly completed: number;
  readonly failed: number;
  readonly deadLettered: number;
  readonly skipped: number;
  readonly errors: Array<{ taskId: number; error: string }>;
}
```

### 5.3 Design patterns used

| Pattern | Where | Why it matches the codebase |
|---------|-------|------------------------------|
| **Strategy** | Embedding backend selection | Already used: `EmbeddingBackend` / `OnnxEmbeddingBackend` / `HashEmbeddingBackend` (`EmbeddingService.ts:113-126`). 467 does not add a backend. |
| **Adapter / dialect port** | `KbVectorStore` over `DatabaseAdapter` | The repo already abstracts SQL behind `DatabaseAdapter` with `DialectHelper` (`DialectHelper.ts:7-24`). |
| **Facade** | `KbVectorSearchService` | The memory module already exposes a facade (`MemoryEngine`, `core.ts:24-32`). |
| **Repository** | Reads of `knowledge_vectors` / `pending_tasks` | Existing: `PendingTaskRepositoryBase` / `...Reads` / `...Writes`. |
| **Strategy — ANN vs exact scan** | `vector-search.ts` | Two interchangeable strategies behind one interface; the selection is by engine + availability, never by silent guessing. |
| **Circuit breaker** | Fallback to exact scan | New in 467: after N consecutive ANN failures in a process, the breaker opens for M seconds (§9.2). |
| **Batch / bounded loop** | Drain runner | Existing precedent: `claimBatch` (`PendingTaskRepositoryWrites.ts:57-72`), `retryAllFailed` 500-row bound (`PendingTaskRepositoryWrites.ts:134-153`). |

### 5.4 Dependency injection

| Dependency | Provided by | Injection style |
|-----------|-------------|-----------------|
| `DatabaseAdapter` | the memory module builder | constructor (existing convention, e.g. `MemoryEngine` constructor `core.ts:28-32`) |
| `EmbeddingService` | singleton `EmbeddingService.getInstance()` (`EmbeddingService.ts:34-39`) | injected via the constructor so tests can `setBackend` (`EmbeddingService.ts:45-48`) |
| `Logger` (pino) | module builder | constructor (existing convention) |
| `PendingTaskRepository` | the memory module | constructor (existing convention: `TaskWorker`) |
| Config (active model id, active backend kind) | `loadConfig()` (`EmbeddingService.ts:117-123`) | read at call time, not cached, so a model swap is picked up immediately |

No service locator, no global mutable state beyond the existing `EmbeddingService` singleton.

### 5.5 Error handling strategy

| Situation | Handling | Log level | Caller sees |
|-----------|----------|-----------|-------------|
| ANN query fails (index missing, extension missing, planner error) | catch → switch to the exact-scan strategy; set `degraded = true` | **warn** with `{ err, fallback: 'exact_scan' }` | the same result shape; `degraded: true` |
| Vector row has wrong dimension / wrong model | skip the row, count it in `skipped` | **warn** per row (aggregated per query to avoid log floods) | the row is simply absent |
| Stored bytea length ≠ 1536 | treat as non-decodable | warn | row absent, `skipped` |
| Legacy row is not ONNX-signature | skip with reason `hash_backend_signature_not_comparable` | info | row absent, reported in the migration report |
| Task fails terminally during the drain | `markFailed` + `dead_lettered_at = NOW()` | warn | dead-letter report |
| Task fails transiently during the drain | `markFailed` + retry within `max_retries` | debug | retry report |

**Exception hierarchy:** no new exception classes are introduced for the read path (the failure modes are *degradations*, not exceptions). The migration scripts use plain `Error` with a machine-readable `code` prefix (e.g. `KB_VECTOR_BACKUP_NOT_VERIFIED`, `KB_VECTOR_WRONG_DATABASE`, `KB_VECTOR_WRITE_NOT_ALLOWED`, `KB_VECTOR_MODE_CONFLICT`) so the operator can grep them.

### 5.6 File ownership matrix — SA4E-467 vs SA4E-468 (parallel execution)

Both tickets are **In Progress** at the same time (Jira, 2026-12-16). The table below is the contract that prevents merge conflicts. **A ticket MUST NOT edit a file owned by the other ticket.**

#### 5.6.1 Files owned exclusively by SA4E-467

| File | Action |
|------|--------|
| `backend/src/modules/memory/vector/**` (all new files) | create |
| `backend/src/modules/memory/vector/__tests__/**` | create |
| `backend/src/modules/memory/migrations/008-kb-vector-ann.ts` | create |
| `backend/scripts/kb-vector-store/**` | create |
| `backend/src/database/migration/pg-schema-ensure.ts` | modify — add **one** call to the new migration |
| `backend/src/modules/memory/schema/tables.ts` | modify — `knowledge_vectors` columns only |
| `backend/src/modules/memory/schema/indexes.ts` | modify — `knowledge_vectors` indexes only |
| `backend/src/modules/memory/task-queue/code-summary.ts` | modify — **only** `processVectorEmbeddingTask` (lines 107-139) |
| `backend/src/admin/db/kb-embeddings.ts` | modify — prefer the `embedding` column |
| `backend/src/server/routes/kb-vector-routes.ts` | create |
| `backend/src/server/HttpRouteRegistrar-routes.ts` | modify — **one** line, inside `mountCoreApiRoutes` |
| `backend/package.json` | modify — 4 `kb:vector:*` scripts (hotspot H-1, §5.6.4) |
| `backend/src/modules/memory/vector/re-embed-guards.ts` | **DELETE (G-2, v3.0)** — the file becomes **orphaned / dead code** once the direct write of `ReembedPass` is removed (§4.6.5): its only production caller was the `ReembedPass` class. **The model-space guard is NOT removed — it is RELOCATED**: `backend/src/modules/memory/vector/model-space-guard.ts` (`checkModelSpace` / `guardModelSpace` / `readCorpusModels`, the code `KB_VECTOR_MODEL_MISMATCH`) is **the** implementation of RE-A-2 and is called by the **three** write paths (a) / (b) / (c) of §4.6.5 |
| `backend/src/modules/memory/vector/vector-writer.ts` | modify (G-2, v3.0) — `persistLiveEmbedding` MUST compare its `modelId` with the **distinct `model` of the searchable corpus** ⇒ a mismatch ⇒ **quarantine (no write)** + `warn` + `skipped.model_mismatch` + `KB_VECTOR_MODEL_MISMATCH`; and `deriveLiveProvenance` MUST exclude **every** model other than the `ACTIVE_MODEL` (not only the hash backend) |

#### 5.6.2 Files owned exclusively by SA4E-468

| File | Action |
|------|--------|
| `backend/src/modules/memory/task-queue/backlog-drain.ts` | create |
| `backend/src/modules/memory/task-queue/dead-letter.ts` | create — **the shared dead-letter contract**. **The exact exports 467 imports** (canonical, as implemented in the 468 T+0 slice — commit `a605290d`): `markDeadLettered(db: DatabaseAdapter, taskId: number, errorClass: string, error: string): Promise<void>` · `decideDeadLetter(error: string \| null \| undefined): DeadLetterDecision` · `interface DeadLetterDecision { errorClass; action: 'dead_letter' \| 'retry_with_backoff' \| 'requeue_after_fix'; terminal; reason }` · the `DeadLetterAction` union type |
| `backend/src/modules/memory/task-queue/PendingTaskRepositoryWrites.ts` | modify — dedupe, dead-letter, `retryAllFailed` exclusion |
| `backend/src/modules/memory/task-queue/PendingTaskRepositoryReads.ts` | modify — stats per task_type |
| `backend/src/modules/memory/task-queue/task-lifecycle.ts` | modify — dead-letter on terminal failure |
| `backend/src/modules/memory/task-queue/models.ts` | modify — add `dead_lettered_at` to `PendingTask` |
| `backend/src/modules/memory/metrics/corpus-metrics.ts` | create |
| `backend/src/modules/memory/search-filters.ts` | modify — `include_worker_findings` |
| `backend/src/modules/memory/engine/search-filter-sql.ts` | modify |
| `backend/src/modules/memory/dispatchers/search.ts` | modify |
| `backend/src/modules/memory/definitions/search.ts` | modify — `mem_search` tool schema |
| `backend/src/engine/enrichment/CodeEnrichmentPromptBuilder/token-budget.ts` | modify — the overflow root-cause fix |
| `backend/src/engine/enrichment/CodeEnrichmentHandler.ts` | modify |
| `backend/src/server/routes/enrichment-status-routes.ts` | modify — metric + drain endpoints (already mounted) |
| `backend/package.json` | modify — 3 `kb:backlog:*` scripts (hotspot H-1) |

#### 5.6.3 Files owned by NEITHER ticket (must not be touched in wave 0')

| File | Why |
|------|-----|
| `backend/src/modules/memory/engine/core.ts` | 467 exposes the vector read path as a **service**; 468 changes only the filter builder. The wiring of the vector path into `mem_search` is **SA4E-461** ("đường RRF của KB", which lists SA4E-467 as a dependency — IMPLEMENTATION_PLAN.md:535). |
| `backend/src/engine/retrieval/snapshot-retrieval.ts` | The code-path exact scan over 1,462,086 `code_embedding` rows is a **different corpus**; ANN for it is explicitly out of scope (Jira "Out of scope"). |
| `extension/src/pi-workflow/**` | SA4E-445 lane; C-6 guardrail. |
| `backend/src/modules/orchestration/__tests__/McpClientManager.connect-timeout.test.ts` | C-6 guardrail. |

#### 5.6.4 Shared hotspots and their resolution rules

| # | Hotspot | Risk | Resolution rule |
|---|---------|------|-----------------|
| H-1 | `backend/package.json` (both add `scripts`) | Low — same file, different hunks if 467 inserts after `db:uat:info` and 468 inserts after `kb:vector:rollback` | On conflict: **keep both** entries; order = 467 first, then 468. Never resolve by dropping a script. |
| H-2 | `backend/src/modules/memory/task-queue/models.ts` | 468 adds `dead_lettered_at` to the `PendingTask` interface | 467 does not touch this file. 467's drain reads the column through 468's `dead-letter.ts` helper. |
| H-3 | The dead-letter SQL + the error classification | 467's drain and 468's retry path both need it | **Single source of truth**: `backend/src/modules/memory/task-queue/dead-letter.ts`, owned by 468. 467 **imports** `decideDeadLetter(rawError)` and `markDeadLettered(db, taskId, decision.errorClass, rawError)` — **the 4-parameter signature** (`error_class` = the classification, `error` = the raw text — **two different columns**). 467 **never** writes its own dead-letter SQL and **never** classifies the errors itself. **No duplication.** (§11.3.1) |

#### 5.6.5 Ordering constraints

| Order | Item | Reason |
|-------|------|--------|
| **T+0** | 468 lands `dead-letter.ts` + the `models.ts` change | 467's drain runner imports `decideDeadLetter` + `markDeadLettered` from it (H-3). **Status: already done** — the 468 T+0 slice was implemented and committed as `a605290d` (SM-verified: 16/16 unit tests pass, build 0, lint 0) ⇒ **T+0 is satisfied**, and the canonical signature is the **4-parameter** one (§11.3.1). |
| **T+0** | 467 lands the DDL migration + `bytea-to-vector.ts` + `provenance.ts` | No dependency on 468 — fully parallel. |
| **T+1** | 467 lands the drain runner | Depends on T+0 (468 `dead-letter.ts`). |
| **T+1** | 468 lands the drain runner, dedupe and the overflow root-cause fix | Independent of 467. |
| **T+2** | 467 runs the migration **after** 468's dedupe lands | Otherwise the drain can re-create duplicate `VECTOR_EMBEDDING` tasks. 468's dedupe key is `(entry_id, task_type, content_hash)` — see the SA4E-468 TDD §6. |
| **T+3** | **N6 (v2.0) — the re-embed pass of the 581 hash rows runs AFTER 468's slice C** (the `pending_tasks.content_hash` column — the migration 009 of the 468 TDD §7.1) | The **re-enqueue** (R-2, §4.6.5) writes `pending_tasks.content_hash` + `retry_count = 0`; without the column the dedupe key `(entry_id, task_type, content_hash)` of 468 cannot be honoured ⇒ a re-run of the re-enqueue creates **duplicate** `VECTOR_EMBEDDING` tasks ⇒ the queue is polluted and the drain embeds the same entry twice. ⇒ the re-enqueue **aborts** (zero write, `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING`) while the column is absent. **Consequence for the acceptance:** the **official** AC-A.4 / AC-A.5 artefact is the post-re-embed run (§12.5 steps 14b / 15) ⇒ **AC-A.4 / AC-A.5 stay unevidenced until 468's slice C has landed** (SM decision 7). |

> **Task-ownership rule (C-7).** `SA4E-467` owns the **244** `VECTOR_EMBEDDING` tasks. `SA4E-468` drains **only** `TAG_ENRICHMENT` (5,222) + `CODE_ENRICHMENT` (3,911) and **must not** claim `VECTOR_EMBEDDING`. Both drain runners filter explicitly by `task_type`; neither uses a type-agnostic "drain all pending" query.

---

## 6. API Design (SA4E-467 surface)

The vector store is an **internal** substrate: the user-facing search surface is not changed by this ticket (that is SA4E-461). 467 therefore exposes only **operational** endpoints and a **CLI**.

### 6.1 `GET /api/v1/kb/vector/stats`

- **Auth**: JWT (`jwtAuth`), same as the KB API family (`kb-api.ts:37`).
- **Response**: the repo's KB envelope `{ data, error }` (`kb-api.ts:46`).

Request: no body, no query params.

Response `200`:

```json
{
  "data": {
    "engine": "postgresql",
    "pgvector": { "installed": true, "extversion": "0.8.2" },
    "annIndex": {
      "type": "hnsw",
      "name": "idx_kv_embedding_hnsw",
      "present": true,
      "opclass": "vector_cosine_ops",
      "parameters": { "m": 16, "ef_construction": 64 }
    },
    "vectors": {
      "totalRows": 2835,
      "withEmbedding": 2835,
      "withBytea": 2835,
      "staleNeedsReindex": 0,
      "byModel": { "Xenova/paraphrase-multilingual-MiniLM-L12-v2": 2835 },
      "byBackendKind": { "onnx": 2835 },
      "byProvenanceSource": { "legacy_bytea_converted": 2010, "onnx_reembed": 581, "live_onnx": 244 }
    },
    "legacyPool": {
      "knowledgeEntriesWithVector": 2591,
      "migrated": 2010,
      "skipped": 581,
      "skippedByReason": { "hash_backend_signature_not_comparable": 581 },
      "reembedded": 581
    },
    "distinctModels": 1,
    "hashRowsInOnnxColumn": 0,
    "legacyTextDrift": {
      "measured": true,
      "population": 2010,
      "populationSource": "legacy_bytea_converted",
      "recipe": "summary_content_4000",
      "threshold": 0.95,
      "drifted": 824,
      "driftedRate": 0.41,
      "measuredAt": "2026-12-16T15:40:00.000Z"
    },
    "measuredAt": "2026-12-16T11:40:00.000Z"
  },
  "error": null
}
```

> **N6 (v2.0) — `skippedByReason` is keyed by the SKIP REASON, never by `provenance_source`.** `skippedByReason` is the breakdown of the **skip decision of §4.6.2** — its keys are the **reason codes** of the verdict function (`hash_backend_signature_not_comparable`, `byte_length_or_not_finite`, `l2_norm_out_of_range:<value>`), **not** the provenance columns. The two vocabularies must not be mixed: `provenance_source` describes **where a row came from** (`legacy_bytea_converted`, `legacy_bytea_hash_space`, `onnx_reembed`, `live_onnx`, `live_hash`) and is already exposed separately as **`vectors.byProvenanceSource`**; `skippedByReason` describes **why a row was skipped**. ⇒ the `stats` payload exposes **both** breakdowns, and each one is keyed by its own vocabulary. (The reason of a skipped row and the provenance of a skipped row happen to coincide in the current corpus — `hash_backend_signature_not_comparable` ⇔ `legacy_bytea_hash_space` — but that is a **coincidence of this corpus**, not a contract: a row skipped for `byte_length_or_not_finite` has `provenance_source = 'legacy_bytea_converted'` — the branch of §4.6.3.)

> **The example is the state AFTER the re-embed pass** (§4.6.5). **Between the migration and the re-embed** the same endpoint reports `withEmbedding: 2010`, `staleNeedsReindex: 581`, `byModel` with **two** entries (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`: 2010 + `sin-hash-fallback`: 581), `byProvenanceSource.legacy_bytea_hash_space: 581`, `legacyPool.migrated: 2010`, `legacyPool.skipped: 581`, `reembedded: 0`, `distinctModels: 1` (the ONNX space only — the hash rows have no `embedding`) and `hashRowsInOnnxColumn: 0`. The **transition is observable**, so the 581 can never be silently forgotten.

**`legacyTextDrift` — the text-drift metric (reported, never a gate).**

| Field | Meaning |
|---|---|
| `measured` | `true` when the metric has actually been computed; `false` (and `drifted: null`) when it has not — the endpoint must **never** present an unmeasured value as a number |
| `population` | the number of rows the metric was computed over — the **2,010 migrated ONNX rows** (the 581 re-embedded rows are fresh by construction: they were embedded from the current text) |
| **`populationSource`** | **N6 (v2.0)** — the **provenance filter** the population was computed over: the literal **`"legacy_bytea_converted"`**. It is **mandatory** because the population must be **pinned**: if the drift query were allowed to run over *every* searchable row, the population would silently change from 2,010 to 2,591 after the re-embed ⇒ the same field name would carry two different populations ⇒ the rate would be **not comparable** across the two states (V-11, §4.8.3). The endpoint **MUST** expose it so a reader can always tell **which** population the number describes |
| `recipe` | the recipe used for the comparison — `summary_content_4000` = recipe A (`` `${summary} ${content}`.slice(0, 4000) ``, `crud-ingest.ts:87`) |
| `threshold` | the drift threshold — `0,95` (cosine of the stored vector vs a fresh recipe-A embedding) |
| `drifted` / `driftedRate` | the count and the rate of rows with `cosine < 0.95` |
| `measuredAt` | when the measurement ran |

**How it is measured (and why it is affordable).** The metric compares the **stored** vector with a **fresh** ONNX embedding of the entry's **current** text (recipe A) — the same computation as the re-embed, but **read-only** (no write, no task, no column). On the **whole 2,010 rows** the cost is ≈ 2,010 × 40 ms ≈ **80 s** — cheap enough that **the exact number is reported, not a sample estimate**. The measurement runs **once** after the migration (on the UAT), and its result is stored in the **report artefact**; the endpoint then serves that stored value (the endpoint stays a cheap read — it must **not** re-embed 2,010 vectors on every call). The **current expectation** is **≈ 41 %** (the 150-row id-stratified sample measured **41,3 %** — §4.6.1b); the full-population number supersedes it.

> **The metric is REPORTING-ONLY.** It **does not gate** AC-A.1, AC-A.4 or AC-A.5 (SM decision, 2026-12-16 ~15:40): the ANN needs a homogeneous **space** (achieved — §9.3 G-1 … G-3), not a homogeneous **text** (§9.3). Drift is a consequence of a 4-month ingest history, **not** a migration defect.

Error responses: `401` (no/invalid JWT — handled by `jwtAuth`), `500` with `{ "data": null, "error": { "code": "INTERNAL_ERROR", "message": "..." } }` (`kb-api.ts:49`).

### 6.2 `GET /api/v1/kb/vector/health`

A cheap liveness probe for the ANN path (used by the E2E suite and by the deploy gate).

Response `200`:

```json
{
  "data": {
    "annAvailable": true,
    "mode": "ann",
    "probeLatencyMs": 3,
    "degraded_total": 0,
    "breaker": { "state": "closed", "consecutiveFailures": 0, "openedAt": null },
    "skipped": { "undecodable": 0, "dimension_mismatch": 0, "model_mismatch": 0 },
    "notes": []
  },
  "error": null
}
```

**The N6 (v2.0) contract additions to `/health`.** The health endpoint is the **only** place an operator can see that the ANN path is degrading; it must therefore expose the **degradation counters** and the **breaker state**, not just a boolean:

| Field | Meaning | Why (N6) |
|-------|---------|-----------|
| `degraded_total` | the number of searches that have used the exact-scan fallback **since the process started** (the process counter of §9.2 / §10.2 `kb_vector_search_degraded_total`) | a boolean `annAvailable` is a **snapshot**; a **counter** shows the *rate* — "the ANN failed 37 times in the last hour" is the actionable signal, "the ANN is currently up" is not |
| `breaker.state` | **`closed`** \| **`open`** \| **`half_open`** — the state of the circuit breaker of §9.2 | the breaker is per-process and in-memory; without its state an operator cannot tell "the ANN is broken but the breaker is masking it" from "the ANN is healthy" |
| `breaker.consecutiveFailures` | the current failure counter (reset to 0 on a success in `half_open`) | the number that decides the next state transition (5 ⇒ `open`) |
| `breaker.openedAt` | the ISO timestamp of the transition to `open` (`null` when closed) | the age of the open breaker = how long the degradation has lasted |
| `skipped.undecodable` | the rows whose stored bytea could **not** be decoded (a length ≠ 1,536 B, a non-finite component, a misaligned buffer) | a separate cause from the dimension/model skips: an undecodable row means a **corrupted bytea**, not a space mismatch |
| `skipped.dimension_mismatch` | the rows skipped because `dimensions <> 384` | AC-A.7 |
| `skipped.model_mismatch` | the rows skipped because `model <> <activeModel>` | AC-A.7 |

> The three `skipped` counters are **separate** because they have **different causes and different fixes**: a dimension mismatch is a legacy row with another vector width, a model mismatch is a vector from another space (AC-A.7), and an undecodable bytea is **data corruption**. Collapsing them into one counter (as the shipped `VectorSearchResult.skipped = { dimension, model }` does) hides the corruption case.

When the ANN path is unavailable, the endpoint still returns `200` with `annAvailable: false` and `mode: "exact_scan_fallback"` plus a `notes[]` entry — it is a **diagnostic**, not an outage. (A `500` is reserved for a total DB failure.)

### 6.3 CLI contract (the primary operator surface)

**Every command below is an `npm run` alias (K1) — never `npm run <script> -- --flag` (see the CLI contract of §4.8).**

| Command (K1 — the alias) | Mode | Env (K2) / knobs | Exit code | Output |
|-----------------------|------|------------------|-----------|--------|
| `npm run kb:vector:migrate:plan` | **PLAN** (default) | `KB_VECTOR_MODE=plan` · `KB_VECTOR_LIMIT` · `KB_VECTOR_BATCH_SIZE` | 0 ok · 1 verification failure · 2 refused | JSON report on stdout + a Markdown report under the artefact directory (`KB_VECTOR_EVIDENCE_DIR`, default `documents/SA4E-467/evidence/` — §9.3.6) |
| `npm run kb:vector:migrate:apply` | **APPLY** | `KB_VECTOR_MODE=apply` · `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1` · `KB_VECTOR_ALLOW_PROD=1` (prod only) · `KB_VECTOR_LIMIT` · `KB_VECTOR_BATCH_SIZE` · `KB_VECTOR_MARK_STALE=1` **or** `KB_VECTOR_REQUEUE_STALE=1` (**mutually exclusive — never both**, §4.8.2) | 0 ok · 1 verification failure · 2 refused (a condition of §4.8.2.1 is missing) | the same reports + the write counters |
| `npm run kb:vector:verify` | **read-only — mode cố định PLAN** | `KB_VECTOR_SAMPLE` · `KB_VECTOR_REEMBED_SAMPLE` — **no MODE env**: the mode can not be changed; `KB_VECTOR_MODE=apply` ⇒ refuse, exit 2, `KB_VECTOR_MODE_CONFLICT`, zero writes | 0 ok · 1 check failed (**V-10 never fails it**) | The V-1 … V-10 checklist (§4.8.3) with actual numbers |
| `npm run kb:vector:verify:drift` | **read-only — mode cố định PLAN** | `KB_VECTOR_DRIFT_MEASURE=1` (the V-10 whole-population drift measurement) — **no MODE env**: the mode can not be changed; `KB_VECTOR_MODE=apply` ⇒ refuse, exit 2, `KB_VECTOR_MODE_CONFLICT`, zero writes | 0 ok · 1 check failed (**V-10 never fails it**) | the `legacyTextDrift` block (§6.1) |
| `npm run kb:vector:drain:plan` | **PLAN** (default) | `KB_VECTOR_MODE=plan` · `KB_VECTOR_LIMIT` · `KB_VECTOR_BATCH_SIZE` · **`KB_VECTOR_DRAIN_SCOPE`** | 0 ok · 1 partial failure | The `VectorDrainReport` — **⛔ D24 (v3.1): it publishes `scope` / `limit` / `candidates{all,stale}` / `budgetExhausted`** |
| `npm run kb:vector:drain:apply` | **APPLY** | `KB_VECTOR_MODE=apply` · `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1` · `KB_VECTOR_ALLOW_PROD=1` (prod only) · `KB_VECTOR_LIMIT` · `KB_VECTOR_BATCH_SIZE` · `KB_VECTOR_CONCURRENCY` · **`KB_VECTOR_DRAIN_SCOPE`** | 0 ok · 1 partial failure · **2 refused** (an invalid scope ⇒ `KB_VECTOR_DRAIN_SCOPE_INVALID`; an invalid budget ⇒ `KB_VECTOR_DRAIN_BUDGET_INVALID` — **zero-write**) | The `VectorDrainReport` — **⛔ D24 (v3.1): `scope` / `limit` / `candidates{all,stale}` / `budgetExhausted` are mandatory** |
| `npm run kb:vector:rollback:plan` | **PLAN** | `KB_VECTOR_MODE=plan` | 0 ok | the DDL it **would** run |
| `npm run kb:vector:rollback:apply` | **APPLY** | `KB_VECTOR_MODE=apply` · `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1` · `KB_VECTOR_ALLOW_PROD=1` (prod only) | 0 ok · 2 refused | The exact DDL it executed |
| `npm run kb:vector:benchmark:plan` | **read-only — mode cố định PLAN** | *(no MODE env — the mode can not be changed; `KB_VECTOR_MODE=apply` ⇒ refuse, exit 2, `KB_VECTOR_MODE_CONFLICT`, zero writes)* | 0 ok · 1 a gate failed (G-1 … G-4) | the benchmark artefact over the **corpus that already exists** in the target (§9.3) |
| `npm run kb:vector:benchmark:apply` | **APPLY** — it **seeds** the 12,000-row real-ONNX corpus before measuring | `KB_VECTOR_MODE=apply` · `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1` · `KB_VECTOR_ALLOW_PROD=1` (prod only) | 0 ok · 1 a gate failed (G-1 … G-4) · 2 refused | the benchmark artefact (§9.3) + the seed counters |

> **The two migration sub-modes are mutually exclusive (SM charter C-1).** `KB_VECTOR_MARK_STALE=1` **and** `KB_VECTOR_REQUEUE_STALE=1` at the same time ⇒ **refused**: exit `2`, `KB_VECTOR_MODE_CONFLICT`, **one** reason line naming both variables, **zero writes** (§4.8.2). 467 is the only ticket that uses these two variables.
>
> **The read-only commands have no apply branch.** `kb:vector:verify` · `kb:vector:verify:drift` · `kb:vector:benchmark:plan` are **mode-fixed to PLAN** — they carry **no MODE env** and they **refuse** an apply signal (exit `2`, `KB_VECTOR_MODE_CONFLICT`, zero writes). `kb:vector:benchmark:apply` is the only benchmark form that writes (it seeds the corpus) ⇒ it obeys the same three conditions as the other APPLY commands.

> **The exit code `2` (refused) means:** one of the three conditions of §4.8.2.1 is missing (target DB not allow-listed · `KB_VECTOR_ALLOW_WRITE` ≠ 1 · `KB_VECTOR_BACKUP_VERIFIED` ≠ 1) ⇒ the script prints **one** reason line on stderr and performs **zero writes**.
>
> **Every script prints the self-proving header first** (§4.8): `argv: [...] · env: KB_VECTOR_MODE=… KB_VECTOR_TARGET_DB=… KB_VECTOR_ALLOW_WRITE=… KB_VECTOR_ALLOW_PROD=… KB_VECTOR_BACKUP_VERIFIED=… · mode: PLAN|APPLY`.

**Migration report shape (AC-A.1 — "migrated / skipped / mismatch with a concrete reason"):**

```json
{
  "mode": "dry-run",
  "scanned": 2591,
  "migrated": 2010,
  "skipped": 581,
  "mismatch": 0,
  "skippedByReason": { "hash_backend_signature_not_comparable": 581 },
  "mismatchByReason": {},
  "byType": { "CONTEXT": 1205, "ARCHITECTURE": 249, "REQUIREMENT": 425, "PEGA_SCHEMA": 321 },
  "checksumBefore": "sha256:…",
  "checksumAfter": "sha256:…",
  "durationMs": 8421,
  "measuredAt": "2026-12-16T11:40:00.000Z"
}
```

> **This example is the measured outcome for the current corpus** (§4.6.2). The `skipped` rows are **not lost**: they keep their original bytes, their provenance is recorded, and they are re-embedded by the pass of §4.6.5. The report also carries the **engine** fields (`pgVersion`, `pgvectorVersion`, `database`) so an artefact produced on the wrong engine is visible (§4.8.2.1).

**Re-embed report shape (§4.6.5):**

```json
{
  "mode": "apply",
  "staleFound": 581,
  "requeued": 581,
  "reembedded": 581,
  "failed": 0,
  "deadLettered": 0,
  "backendKind": "onnx",
  "model": "Xenova/paraphrase-multilingual-MiniLM-L12-v2",
  "remainingStale": 0,
  "durationMs": 41230,
  "measuredAt": "2026-12-16T12:05:00.000Z"
}
```

> The pass **aborts** (exit code 1, one-line reason) if `backendKind !== "onnx"` — a hash vector must never be written into the ONNX column (§4.6.5 F-1, §7.2a RE-A-1).

---
## 7. Integration Design

### 7.1 Integration inventory

| System | Direction | Protocol | Component | Failure behaviour |
|--------|-----------|----------|-----------|-------------------|
| PostgreSQL `sa4e_db` | bidir | TCP / `pg` | `KbVectorStore`, `KbVectorSearchService` | ANN failure → exact-scan fallback + warn (§5.5) |
| SQLite (local / VS Code extension mode) | bidir | in-process `sqlite3` | same | brute-force cosine; no ANN — degraded by design, reported as `mode: 'exact_scan_fallback'` |
| ONNX embedding backend | in-process | transformers.js | `EmbeddingService` | If the model cannot be loaded, the **read** path still works (the query vector is supplied by the caller); the **write/drain** path fails and the task is dead-lettered (§11). |
| LLM provider (OpenAI-compatible) | outbound | HTTPS | not touched by 467 | — |
| Knowledge entries | internal | `DatabaseAdapter` | `knowledge_entries` join | — |
| Task queue | internal | `DatabaseAdapter` | `pending_tasks` | claim/lease semantics unchanged (§11) |

### 7.2 Migration sequence (external interaction)

| # | Step | Interaction | Timeout | Retry |
|---|------|-------------|---------|-------|
| M-1 | `SELECT id, summary, content, source, type FROM knowledge_entries WHERE vector IS NOT NULL AND id NOT IN (SELECT entry_id FROM knowledge_vectors)` | PG read | 30 s per batch | 3 x exponential (1 s, 2 s, 4 s) |
| M-2 | Decode + classify + format the pgvector literal | in-process | n/a | n/a |
| M-3 | `INSERT ... ON CONFLICT (entry_id) DO UPDATE` (batch of 500) | PG write | 60 s per batch | 3 x exponential; a batch failure aborts the run and leaves earlier batches committed (the operation is idempotent, so a re-run resumes) |
| M-4 | `COMMIT` | PG | 30 s | — |
| M-5 | Verification SELECTs (§4.8.3 V-1 … V-5) | PG read | 30 s | 1 x |

**Transaction policy.** One transaction per batch, **not** one transaction for the whole migration: a 2,591-row transaction would hold locks for minutes. Because the write is an idempotent UPSERT on a unique index, a crash mid-run leaves a consistent partial state that a re-run completes (§4.8.2, AC-A.8).

### 7.2a The re-embed sequence (the 581 hash rows → the ONNX space)

This is the second external interaction of the ticket and it is a **write** sequence (§4.6.5).

| # | Step | Interaction | Timeout | Retry / abort |
|---|------|-------------|---------|---------------|
| RE-1 | `SELECT entry_id FROM knowledge_vectors WHERE needs_reindex = true` (the re-embed scope; **⛔ S-7 code↔spec correction (v3.1): the v3.0 text said *"bounded by `--limit`, default 581"* — the shipped `KB_VECTOR_LIMIT` default is **0 = NO bound** for the re-enqueue (`migrate-vectors.mjs:42`); the **drain**'s default budget is **244** and its scope/budget is now explicit (§11.5, D24)**) | PG read | 30 s per batch | 3 x exponential |
| RE-2 | the `requeue-stale` mode (`KB_VECTOR_REQUEUE_STALE=1`): `INSERT` a `VECTOR_EMBEDDING` task per `entry_id` (`status='PENDING'`, **`content_hash` = the canonical payload hash**, **`retry_count = 0`**) | PG write | 60 s per batch | 3 x exponential; the dedupe rules of SA4E-468 prevent a double enqueue. **N6 (v2.0): the INSERT MUST abort before the first row if the column `pending_tasks.content_hash` does not exist** (i.e. before the migration 009 of 468) — `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING`, **zero writes** |
| RE-3 | the drain claims the tasks and calls the **real ONNX backend** | in-process (transformers.js) or the ONNX server | **30 s per embedding** | a transient failure ⇒ the standard backoff (§11.2 D-5); a terminal failure ⇒ dead-letter (§11.3) |
| RE-4 | the drain UPSERTs the new vector: `backend_kind='onnx'`, `model=<active>`, `needs_reindex=false`, `provenance_source='onnx_reembed'`, `provenance_confidence='verified_recompute'`, `embedded_at=NOW()` | PG write | 60 s per batch | the UPSERT requires `idx_kv_entry_uidx` (D-2) — already created by the migration |
| RE-5 | `COMMIT` + the verification SELECTs (V-1b, V-1c, V-1d, V-9) | PG | 30 s | — |

**The abort rules are the critical part.**

| # | Condition | Behaviour |
|---|-----------|-----------|
| RE-A-1 | The active embedding backend is **not** `onnx` (the model failed to load, the cache is empty, or the config switched to the hash backend) | **abort the whole pass** — exit code ≠ 0, one-line reason. **Never** write a hash vector into `embedding`. The 581 stay quarantined and are reported in `stale_vectors` (§4.6.5 F-1) |
| RE-A-2 | The active ONNX model id ≠ the model id of the target space (the one recorded on the 2,010 migrated ONNX rows) | **abort** (`KB_VECTOR_MODEL_MISMATCH`) — re-embedding into a different space would recreate the mixing this pass removes (F-4). The hash rows' own `sin-hash-fallback` id is **not** part of the comparison. **⛔ N6 (v2.0): the guard MUST be WIRED INTO THE RUNTIME PATH — not only into the unit test.** The shipped `checkReembedPreconditions()` (`backend/src/modules/memory/vector/re-embed-guards.ts:54`) is called **only** from `backend/src/modules/memory/vector/__tests__/re-embed.test.ts` (verified by grep: 10 hits, **9** in the test file, **1** the definition) ⇒ **RE-A-2 is not enforced anywhere in production** ⇒ a model-id change silently creates a second vector space inside the `embedding` column ⇒ the corpus is poisoned exactly like the hash-space case. **⛔ G-2 (v3.0) — the guard MUST be invoked by the EXACTLY THREE write paths that can write the `embedding` column, and by nothing else** (the full table with the per-path behaviour is in §4.6.5): **(a)** the migration backfill `applyRows` — the guard runs **BEFORE the first write of the run** ⇒ a mismatch ⇒ **zero write** (never a partial write); **(b)** the drain / batch writer — the guard **already runs**, keep it, re-evaluated at each write (RE-A-7); **(c)** the **live writer `persistLiveEmbedding`** (`backend/src/modules/memory/vector/vector-writer.ts:106-148`) — it MUST compare its `modelId` with the **distinct `model` of the searchable corpus**; on a mismatch ⇒ **quarantine (DO NOT write)** + **`warn`** + the counter **`skipped.model_mismatch`** + **`KB_VECTOR_MODEL_MISMATCH`**. **Writing a vector of a new model space is ABSOLUTELY forbidden** (R-14 Critical: a second ONNX 384-dim model id would have created a second vector space). **⇒ the acceptance: an integration test per path (a), (b), (c) — a model mismatch ⇒ ZERO WRITE.** The companion change: **`deriveLiveProvenance`** (`vector-writer.ts:84-97`) currently excludes **only** the hash backend ⇒ it MUST be extended to exclude **every** model other than the `ACTIVE_MODEL` |
| RE-A-3 | The target database is not `sa4e_db_uat` (or an explicitly allowed prod) | **abort** — the same target guard as the migration (§4.8.2.1 P-5) |
| RE-A-4 | `KB_VECTOR_ALLOW_WRITE` / `KB_VECTOR_BACKUP_VERIFIED` is missing | **abort** (P-6) |
| RE-A-5 | A single entry fails to embed | that task alone fails (backoff / dead-letter); the pass continues and is **resumable** (F-2) |
| **RE-A-6** | **N6 (v2.0)** — the column `pending_tasks.content_hash` does **not** exist (the migration 009 of 468 has not been applied) | **abort the re-enqueue** — `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING`, **zero writes**. Without the column the dedupe key `(entry_id, task_type, content_hash)` of 468 cannot be honoured (and 468's partial unique index explicitly excludes `content_hash IS NULL` rows) ⇒ a re-run of the re-enqueue creates **duplicate** `VECTOR_EMBEDDING` tasks ⇒ the queue is polluted and the drain processes the same entry twice. **⛔ G-1 (v3.0) — the error code is the one the code emits: `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING`** (the machine-readable constant `CONTENT_HASH_COLUMN_MISSING` of `backend/src/modules/memory/vector/cli-error-codes.ts:20`). The **detection is a feature-detect** of the column (`information_schema.columns` / `pg_attribute` for `pending_tasks.content_hash`) and the **abort happens BEFORE the first write** ⇒ **zero write**, never a partial INSERT. The earlier TDD text used the name `KB_VECTOR_CONTENT_HASH_UNAVAILABLE`; that name is **retired** — the code's name is **more specific** (it names the *missing column*, not a generic "unavailable" condition) and the SM's decision of 2026-12-17 is to **keep the code's name** ⇒ **TDD and code are now identical**. |
| **RE-A-7** | **N6 (v2.0)** — the active backend is **not** `onnx` **at the moment of the write** (not only at the start of the pass) | **abort, zero writes**. The F-1 assertion MUST be re-evaluated **at each write**, not once at the beginning of the run: a model evicted from the cache / a config reload mid-run would otherwise fall back to the hash backend and write hash vectors into the ONNX column |

**Concurrency policy.** The migration script refuses to start if another instance holds the advisory lock:

```sql
SELECT pg_try_advisory_lock(hashtext('sa4e_kb_vector_migration')) AS acquired;
```

(`hashtext` is a built-in PostgreSQL function — no new dependency. If `acquired` is false, the script exits with code `2` and a `KB_VECTOR_MIGRATION_ALREADY_RUNNING` message.)

### 7.3 ANN read-path sequence (runtime)

| # | Step | Component | Notes |
|---|------|-----------|-------|
| R-1 | The caller embeds the query (ONNX, 384 dims) | `EmbeddingService` | the caller supplies the vector; the service does not embed |
| R-2 | `KbVectorSearchService.search(queryVector, options)` | `vector-search.ts` | validates `queryVector.length === 384` |
| R-3 | Engine check: PG + pgvector present + HNSW index present? | `vector-store.ts` | SQLite ⇒ straight to the exact-scan strategy |
| R-4 | `SET LOCAL hnsw.ef_search = ?` then the ANN SELECT | `vector-store.ts` | one transaction per search |
| R-5 | Validate each returned row: `dimensions === 384 && model === activeModel` | `vector-search.ts` | mismatch ⇒ skip + count (§5.5) |
| R-6 | On any thrown error in R-3/R-4 | `vector-search.ts` | `logger.warn({ err, fallback: 'exact_scan' })` → exact-scan strategy → same result contract, `degraded: true` |
| R-7 | Return `VectorSearchResult` | caller | `mode` tells the caller whether it is ANN or the fallback |

### 7.4 Timeout / retry / circuit-breaker configuration

| Concern | Value | Rationale |
|---------|-------|-----------|
| ANN query timeout | **2,000 ms** | a vector top-k over <=10 k rows must answer in single-digit ms; 2 s is a generous ceiling that still protects the caller |
| Exact-scan fallback timeout | **10,000 ms** | the fallback reads the whole table; a ceiling is mandatory |
| Migration batch timeout | 60 s | — |
| ANN retry | **0 retries** inside one search | an ANN failure is a configuration/schema problem, not a transient one; retrying only delays the fallback |
| Circuit breaker (§9.2) | 5 consecutive ANN failures ⇒ open for 60 s | prevents log-flooding and repeated slow failures while the operator fixes the schema |
| Model load timeout | not applicable — the model is loaded once per process | `EmbeddingService` is a singleton (`EmbeddingService.ts:34-39`) |

> **⛔ "Ngoài ra" (v3.0) — the CURRENT timeout behaviour is ACCEPTED and is recorded here as a KNOWN LIMITATION, not as a defect to fix in this ticket.** `withTimeout()` (`backend/src/modules/memory/vector/vector-timeout.ts:9-20`) is a **`Promise.race`**: when the budget is exceeded it **rejects the promise** with `<label>_timeout_after_<ms>ms` ⇒ the caller degrades to the exact-scan fallback (§9.2) — **but the query keeps running on the server**: the guard **does NOT cancel** it. ⇒ after an ANN timeout, the server may still be executing the abandoned ANN query (and, after the fallback, the exact scan too) ⇒ the connection's server-side work is not bounded by the client-side timeout.
>
> | Aspect | Decision (v3.0) |
> |--------|----------------|
> | Is the behaviour acceptable **at this step**? | **YES** — it is accepted and recorded. A cancelled query would need `pg_cancel_backend` (or a statement timeout at the server), i.e. a change of the **connection / transaction** layer — **out of scope** for 467 |
> | Is `pg_cancel_backend` required? | **NO** — it is **not** required at this step. It is a **candidate follow-up**, to be evaluated with the DBA / DevOps (a per-session `statement_timeout` is the lighter alternative) |
> | What the TDD commits to | the timeout **rejects** the caller **within the budget** (the circuit breaker of §9.2 counts the failure) and the caller **degrades**; the **residual server-side work** is an accepted trade-off, documented in §16 (U-2x) |
> | What a reviewer must NOT conclude | a timeout in the logs does **not** mean the query stopped — it means the **caller** stopped waiting |

### 7.5 Fallback strategies summary

| Failure | Fallback | Observable signal |
|---------|----------|-------------------|
| pgvector extension missing | exact scan | `stats` endpoint reports `pgvector.installed: false`; `health` reports `annAvailable: false` |
| HNSW index missing | exact scan | `health` reports `annIndex.present: false` |
| ANN query error | exact scan | warn log + `degraded: true` |
| SQLite engine | exact scan (by design) | `mode: 'exact_scan_fallback'` (the engine is reported in `stats.engine`) |
| Wrong-dimension / wrong-model rows | skipped, not scored | `skipped` counters in the result + an aggregated warn |

---

## 8. Security Design

### 8.1 Authentication & authorization

| Surface | Control | Evidence |
|---------|---------|----------|
| `GET /api/v1/kb/vector/stats` | JWT (`jwtAuth`), same as the KB API family | `backend/src/server/routes/kb-api.ts:37` (pattern) |
| `GET /api/v1/kb/vector/health` | JWT | same |
| Migration / drain / rollback CLIs | **OS + DB credential only** — no HTTP exposure, no network listener | the scripts are run inside the container / on the host by an operator |
| Direct DB access | the existing `sa4e_user` role; **no new role, no new grants** are introduced by this ticket | §4.3 introduces only DDL on tables the role already owns |

**Least privilege.** The migration scripts require exactly what they use: `SELECT` on `knowledge_entries`/`knowledge_vectors`/`pending_tasks` and `INSERT/UPDATE` on `knowledge_vectors` plus `UPDATE` on `pending_tasks`. The **APPLY** guard (§4.8.2) refuses to run when the DB name is not in the allow-list, which prevents an accidental run against an unintended database.

### 8.2 Data protection

| Aspect | Control |
|--------|---------|
| Data at rest | unchanged — the embedding is a derived representation of already-stored content; no new encryption requirement is introduced |
| Data in transit | unchanged — the scripts connect to PostgreSQL over the existing connection string. **If the production connection string is not already TLS**, the migration must be run inside the container network (`docker exec`) rather than from an operator laptop — recorded as a deployment precondition in §12.2 |
| Secrets | no new secret; the scripts reuse `PGHOST`/`PGUSER`/`PGPASSWORD`/`PGDATABASE` from the environment |
| PII | the vector is a non-reversible representation of already-classified KB content; the provenance columns carry the entry `source` path, which is already stored in `knowledge_entries.source` |

### 8.3 Input validation & sanitization

| Input | Validation | Where |
|-------|-----------|-------|
| Query vector | `length === 384`, every component finite | `vector-search.ts` R-2 |
| `efSearch` | integer in `[10, 1000]`, default 100 | `vector-search.ts` |
| `limit` | integer in `[1, 100]`, default 10 | `vector-search.ts` |
| CLI flags | parsed by an allow-list; unknown flags ⇒ exit code 2. **The same allow-list governs the env vars** — an unknown `KB_VECTOR_*` variable is ignored with a warning line, never silently honoured | `backend/scripts/kb-vector-store/*.mjs` |
| `--limit` / `--batch-size` (or `KB_VECTOR_LIMIT` / `KB_VECTOR_BATCH_SIZE`) | positive integer; `--batch-size` capped at 5,000 | ditto |
| The pgvector literal | built **only** from a validated `Float32Array` via `toPrecision(9)` — never from user input; the value is bound as a **parameter**, not concatenated into SQL | §4.5 |
| `KB_VECTOR_MARK_STALE` model/backend strings | taken from the server config, never from the CLI | §4.6.4 |

**SQL-injection posture.** Every query uses bound parameters (`?` placeholders converted to `$n` for PG by `pg-sql-utils.ts:81`). The only dynamic SQL fragment in 467 is the **column type** in the DDL (`vector(384)`) — a compile-time constant, not user input.

### 8.4 Audit logging

| Event | Log | Level | Fields |
|-------|-----|-------|--------|
| Migration start / end | pino | info | `mode`, `scanned`, `migrated`, `skipped`, `mismatch`, `durationMs` |
| A row is skipped | pino | info | `entry_id`, `reason`, `byteLength` |
| A row fails the re-embed verification | pino | warn | `entry_id`, `cosine`, `model` |
| The ANN fallback is taken | pino | **warn** | `err`, `fallback: 'exact_scan'`, `corpusSize` |
| A drain task is dead-lettered | pino | warn | `taskId`, `entry_id`, `error`, `retry_count` |
| The migration refuses to run | console + exit 2 | error | `code` (e.g. `KB_VECTOR_BACKUP_NOT_VERIFIED`) |

The migration also writes a **durable** report under the artefact directory (`KB_VECTOR_EVIDENCE_DIR`, default `documents/SA4E-467/evidence/` — §9.3.6) so the outcome survives a log rotation.

### 8.5 Threat considerations specific to this ticket

| Threat | Mitigation |
|--------|-----------|
| A rogue **APPLY** against prod | the target allow-list + `KB_VECTOR_BACKUP_VERIFIED=1` + `KB_VECTOR_ALLOW_WRITE=1` + the advisory lock + the **PLAN default** |
| Resource exhaustion from an unbounded drain | `KB_VECTOR_LIMIT` / `KB_VECTOR_BATCH_SIZE` / `KB_VECTOR_CONCURRENCY` bounds; the drain never writes without the explicit **APPLY** signal |
| Vector-space poisoning (a hash vector mixed with ONNX vectors) | the `backend_kind` column + the `model = ?` predicate + the read-time skip (§4.6.4) prevent cross-space comparisons |
| Silent data loss | the **only** `DELETE` in 467 is the **scoped** one of the rollback (§4.8.4.1): it deletes **only** the rows whose `provenance_source` belongs to this ticket, **preserves** the live rows (`live_onnx`), and **refuses** (exit ≠ 0, **zero writes**) when an out-of-ticket row is present unless `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1`. `TRUNCATE` is **forbidden** in 467. The rollback drops only the columns/indexes created by this ticket |
| A stale model being served after a config switch | `needs_reindex` filter + the `mark-stale` sweep (`KB_VECTOR_MARK_STALE=1`) (§4.6.4) |

---

## 9. Performance & Scalability

### 9.1 Caching strategy

| What | Where | TTL | Invalidation | Rationale |
|------|-------|-----|-------------|-----------|
| The query vector | caller side (not in 467) | n/a | n/a | 467 exposes a service, not an HTTP search endpoint |
| The active model id / backend kind | read at call time from `loadConfig()` | none (no cache) | n/a | a model swap must take effect immediately (§4.6.4) — caching it would serve vectors from the wrong space |
| The ANN index metadata (index present? extension version?) | **not cached**; one cheap `pg_catalog` lookup per `stats`/`health` call | n/a | n/a | these endpoints are operational, not hot-path |
| The vector corpus | **not cached** | n/a | n/a | the exact-scan fallback already materialises the corpus in RAM; caching it would duplicate 1.5 KB × N and could serve stale vectors |
| `hnsw.ef_search` | per-transaction `SET LOCAL` | transaction | n/a | avoids a session-level state leak between pooled connections |

**No new cache dependency is introduced.** The repo has no Redis/Caffeine layer for the memory module (verified during the source review); introducing one would be a new dependency and is explicitly out of scope.

### 9.2 ANN path, fallback path and the circuit breaker

| Mode | Cost | When it is used | Guard |
|------|------|------------------|-------|
| `ann` | `O(log N)` graph traversal + distance computation; target p95 < 50 ms at 10 k rows | PG + pgvector + HNSW present | 2,000 ms query timeout (§7.4) |
| `exact_scan_fallback` | `O(N)` in RAM — 2,591 rows ≈ 4 MB today; 10,000 rows ≈ 15 MB | SQLite engine, missing extension, missing index, or an ANN error | 10,000 ms timeout; a circuit breaker opens after 5 consecutive ANN failures and stays open for 60 s |

**Circuit-breaker state machine**

| State | Enter when | Behaviour | Exit |
|-------|-----------|-----------|------|
| `closed` | start | ANN is attempted | 5 consecutive failures ⇒ `open` |
| `open` | 5 consecutive ANN failures | ANN is skipped; the exact-scan strategy is used immediately; one warn log per 60 s | after 60 s ⇒ `half_open` |
| `half_open` | 60 s elapsed | exactly one ANN probe is allowed | success ⇒ `closed` (reset the counter); failure ⇒ `open` again |

The breaker is **per process**, in-memory, and resets on restart. It is deliberately simple: the failure mode it guards against (a missing index) is fixed by an operator, not by a transient blip.

**Why the fallback is acceptable.** The corpus is small (2,591 today, ~2,835 after the drain). An exact scan over 2,835 × 384 float32 multiplications is ~1 M FLOPs — sub-millisecond in JS. The fallback therefore costs almost nothing today; it becomes expensive only if the KB grows to 100 k+ vectors, which is tracked as risk R-8 (§14).

> **⛔ S-4 (v3.1) — THE FALLBACK IS NOT A "READ EVERYTHING" PATH: it carries the SAME predicate set as the ANN path.** The exact-scan fallback reads the **`vector` (bytea)** column, which — unlike the `embedding` column — **still contains the 581 hash-space rows** (their original bytes are preserved verbatim, §4.6.3 Branch B). ⇒ the fallback MUST filter **`needs_reindex = false`** **AND** **`model = activeModel`** (and `dimensions = 384`) — **the same three predicates as the ANN path** (§4.9 Q-1 / Q-2). **Without the `needs_reindex` filter the fallback would score 581 hash-space vectors against an ONNX query vector ⇒ a silent correctness bug** (wrong space, meaningless distances, wrong ranking, **no error raised**) — it is worse than a latency regression because it is invisible. ⇒ the predicate set is a **hard invariant**, asserted by the integration test of §13.5 (a hash-space row is planted in the corpus and the fallback **must not** return it).

### 9.3 Benchmark plan — AC-A.4 / AC-A.5 (p95 and recall@10 on >= 10,000 chunks)

**Why not on prod.** Prod holds only 2,591 legacy vectors and 0 rows in `knowledge_vectors` (measured 2026-12-16, §3). A 2,591-row HNSW is smaller than the planner's cost threshold for an index scan, so a prod benchmark would measure the planner's statistics, not the index. The benchmark therefore runs on the **UAT database `sa4e_db_uat`**, and the prod numbers are recorded as a *plan-shape* observation only.

> **⛔ G-5 (v3.0) — THE PREMISE OF THIS PARAGRAPH IS CORRECTED (the TA corrected the SM's record; the correction is accepted by the SM on 2026-12-17).** The sentence *"the planner will pick Seq Scan at that size"* was **an over-generalisation** and the SM's earlier record (*"ở 2.010 dòng planner **chưa** dùng index ⇒ latency ratio vô nghĩa"*) is therefore **not** the correct reason. The correct reason is in **§9.3.1 (G-5)** and is repeated here in short: **at ~2,000 rows the plan choice depends on the SHAPE of the query** (the benchmark's ANN arm chose the **index**, the `verify-vectors` EXPLAIN of the same shape chose a **`Seq Scan`**) ⇒ the plan is **unstable** at that scale, and the **client-side** ratio is additionally dominated by the **protocol floor** and by the **1 ms quantisation** of `Date.now()` ⇒ **the latency ratio is not interpretable below 10,000 rows — but NOT because "the index is not used".** The **server-side** ratio of the same run was already **7,93×** ⇒ the defect was in the **client-side measurement + the corpus size**, not in HNSW. The **conclusion** (the benchmark runs on the 12,000-row UAT corpus) **stands**; only the **reason** is corrected, and the **server-side ratio becomes a co-primary metric** (P-8a, G-4) so that the verdict no longer depends on the client-side measurement alone.

**The benchmark target (D-8 — the UAT decision).** The UAT is a dedicated database **inside the prod Postgres instance** ⇒ **the same server as prod** ⇒ PG **16.13** + pgvector **0.8.2** ⇒ the measurement runs on the **exact** engine prod uses. There is no test-stack dependency left:

| # | Property of the UAT target | Value | Why it matters |
|---|------------------------------|-------|----------------|
| T-1 | The database | **`sa4e_db_uat`** (owner `sa4e_user`) in the prod PG container `sa4e-postgres` | a dedicated database ⇒ the UAT writes never touch prod's tables |
| T-2 | The engine | PostgreSQL **16.13** · `vector` **0.8.2** · `max_connections = 100` | **identical to prod** ⇒ the plan shape and the operator classes are the ones prod will use |
| T-3 | The seed | a full `pg_restore` of the prod dump (`backend/backups/sa4e_db_2026-12-16-10-40-49.dump`, 3.08 GB) ⇒ `knowledge_entries` ~34.6k · `knowledge_entries.vector` 2,591 · `knowledge_vectors` 0 · `pending_tasks` 15,372 FAILED + 9,378 PENDING · `code_embedding` 1.46M | the UAT holds the **real** corpus ⇒ the migration and the drain are exercised against production-shaped data, not a toy |
| T-4 | The connection | the credentials come from `backend/.code-intel/database.json` (`engines[activeEngine]` → `username` / `password` / `database` / `host` / `port`) via the DevOps `db:uat:*` scripts — **no hardcoded host/port/password**; only the database **name** `sa4e_db_uat` is fixed | the scripts cannot drift from the real endpoint |
| T-5 | The safety boundary | every command targets `sa4e_db_uat`; **no** script may `DROP DATABASE sa4e_db` — and the DevOps layer **enforces** it: `db:uat:*` refuses every target outside `sa4e_db_uat` / `sa4e_db_uat_scratch` / `*_restore` / `*_old` (`assertManagedName`) and the live database of `database.json` (`assertNotLiveDatabase`), audited **8/8 PASS** in `documents/KB-RAG-PIPELINE/evidence/uat-db/db-uat-safety-audit-2026-12-16-16-45.log`; the prod backup exists and is validated (`pg_restore --list`: 672 TOC entries) | a mistake is recoverable; and the `kb:vector:*` layer keeps its **own** prod guard (`KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) — **two independent layers** |

> **The premise is now satisfied** — `vector` 0.8.x on PG 16.x (§4.3) — **but the runtime gate stays** (§4.8.2.1): the scripts still verify `version()` and `extversion` before the first write and refuse to run on a missing/older extension. The UAT and prod being the same server today is a **property of the current setup**, not a guarantee for the next environment.

**Prerequisite — the corpus must be homogeneous in ONE vector space (hard gate).**

> The 2,591 legacy rows are **two spaces**: 2,010 ONNX + 581 `sin-hash-fallback` (§4.6.1). The benchmark **must not** run on a mixed corpus: a hash vector in the index is a vector from a foreign space, and every distance to it is meaningless — the recall and the p95 would be **garbage numbers**. Therefore:

| # | Gate | Condition |
|---|------|-----------|
| G-1 | The re-embed pass of §4.6.5 has completed | **`SELECT COUNT(*) FROM knowledge_vectors WHERE needs_reindex = true` = `0`** (467-R-1) — i.e. **no stale row exists**, full stop |
| G-2 | The searchable corpus lives in one space | `SELECT COUNT(DISTINCT model) FROM knowledge_vectors WHERE embedding IS NOT NULL` = **1** (V-9) |
| G-3 | No hash vector is in the ANN column | `SELECT COUNT(*) FROM knowledge_vectors WHERE backend_kind = 'hash' AND embedding IS NOT NULL` = **0** (V-1d) |
| G-4 | The **synthetic** seed uses the **real ONNX backend** | never random noise, never the hash backend — a hash-seeded corpus would make the whole measurement meaningless |

> **⛔ N4 (v2.0) — IMPLEMENTATION DEFECT: G-1 is implemented with the WRONG predicate ⇒ FALSE GATE PASS.** The shipped `measureGates()` (`backend/scripts/kb-vector-store/lib/benchmark/benchmark-scan.mjs:114-133`, verified on `553c7076`) computes **`g1: r.stale_in_onnx === 0`** — i.e. it checks *"no stale row carries an `embedding`"* — **NOT** *"no stale row exists"*. On the current corpus it therefore publishes **`gates: { g1: true, stale: 581, staleInOnnxColumn: 0, passed: true }`** ⇒ **G-1 passes while 581 rows are still quarantined** ⇒ the benchmark runs on a **mixed corpus** and the artefact says **`passed: true`**. This is the exact failure the TDD's G-1 was written to prevent ⇒ **the predicate MUST be `COUNT(*) WHERE needs_reindex = true = 0`** (the condition above). **Two hardening rules follow:**
> 1. the artefact MUST publish the **raw** `staleRows` **next to** `gates.g1` — a gate that can pass while `staleRows > 0` must be visible in the artefact itself, not only in the source code (N4, the artefact contract of §9.3.4);
> 2. `gates.g1` MUST be **derived from `staleRows === 0`**, never from a second, different count.
> DEV fixes `measureGates()`; QA asserts the predicate itself (§13.4 E-17) and the artefact shape (§13.4 E-18).

**If G-1 … G-3 fail, the benchmark does not run and AC-A.4/A.5 stay unevidenced** — they are never reported from a mixed corpus.

> **The provisional measurement (`KB_VECTOR_BENCH_INTERIM=1`) — SM decision 2026-12-16 (N3, N4).** A measurement on a corpus that still has stale rows is **useful for engineering** (it shows the shape of the numbers, the recall of the ANN arm, the EXPLAIN) but it is **NOT evidence of AC-A.4 / AC-A.5**. ⇒ the benchmark is **refused** by default when `staleRows > 0` (exit code ≠ 0, `KB_VECTOR_BENCH_STALE_CORPUS`, zero writes / no measurement published). The operator may force a **PROVISIONAL** measurement with **`KB_VECTOR_BENCH_INTERIM=1`**, and then the artefact **MUST** carry:
> | Field | Value |
> |-------|-------|
> | `provisional` | **`true`** |
> | `provisionalReason` | a human-readable reason, e.g. `"staleRows=581 > 0 — the re-embed pass of §4.6.5 has not completed"` |
> | `gates.g1` | **`false`** — the gate **failed**; it is never "reinterpreted" as passed because the operator forced the run |
> | `staleRows` | the raw count (581) |
> | `interim` | **`true`** |
> | the banner | the literal string **`"KHÔNG PHẢI BẰNG CHỨNG AC-A.4/A.5"`** (plus its English twin `"NOT EVIDENCE FOR AC-A.4/A.5"`) — printed **on stdout** by the CLI **and** embedded in the artefact |
>
> ⇒ **A provisional artefact may never be used to sign AC-A.4 / AC-A.5.** The **official** artefact is the run **after** the re-embed pass (P-9, §12.5).

**Dataset generation (deterministic, seeded) — on the UAT only.**

> **Hard boundary.** Every step below writes to **`sa4e_db_uat` only**. The script refuses any other target (§4.8.2.1 P-5). **Prod is never seeded.**

| # | Step | Detail |
|---|------|--------|
| B-0 | **Normalise the corpus** | run the migration **and** the re-embed pass of §4.6.5 → the corpus holds **2,591 ONNX rows** (2,010 migrated + 581 re-embedded), all in one space (G-1 … G-3) |
| B-1 | Select the UAT target | resolve the connection from the environment / `backend/.code-intel/database.json`; assert `current_database() = 'sa4e_db_uat'` (P-5) |
| B-2 | Seed the schema | run the new `008-kb-vector-ann` migration against the UAT DB |
| B-3 | Generate 12,000 rows | 12,000 synthetic `knowledge_entries` rows (type = `CONTEXT`, scope = `PROJECT`, deterministic summary/content from a seeded PRNG — **the fixed seed `20261216`**) + 12,000 `knowledge_vectors` rows with 384-dim vectors generated by the **real ONNX backend** over the synthetic text (not random noise — random vectors do not exercise the ANN ordering, and **never** the hash backend — G-4). **⛔ G-7 (v3.0): the seed is added to the ALREADY-NORMALISED corpus ⇒ the measured corpus is `12,000 + 2,591 = 14,591` searchable rows** (the 2,591 real rows of B-0 + the 12,000 synthetic ones) ⇒ the artefact publishes **`corpus.seededRows = 12000`** **and** **`corpus.corpusRows = 14591`** (G-3). The official run is therefore **above** the AC-A.4 threshold of ≥ 10,000 chunks **with margin** |
| B-4 | Generate 200 query vectors | 200 held-out texts; each is embedded with the same backend; the ground-truth top-10 is computed by the **exact scan** over all 12,000 rows |
| B-5 | Build the index | `CREATE INDEX ... USING hnsw (embedding vector_cosine_ops) WITH (m=16, ef_construction=64)` + `ANALYZE` |
| **B-6** | **Rebuild the graph after the last batch (N6, §4.3)** | after the **final** backfill / re-embed batch: `REINDEX INDEX idx_kv_embedding_hnsw;` (or `DROP INDEX` + `CREATE INDEX` again). **An HNSW index that is created before the backfill and never rebuilt holds a weak / partially-built graph** ⇒ the recall measured on it is **lower** than the recall the same corpus would give with a bulk-built index ⇒ the published number would be **pessimistic** and not comparable with a production index built in one pass. **The DDL order is therefore: columns + UNIQUE index → backfill → build/rebuild the HNSW index → `ANALYZE`** (§4.3) |

**Synthetic data — what it proves and what it does not.** This is the honest limit of the AC-A.4/A.5 measurement, and it is recorded in the benchmark artefact:

| # | Claim | Does the synthetic corpus support it? |
|---|-------|----------------------------------------|
| S-1 | **"The ANN path is >= 5x faster than the exact scan"** | **YES.** The comparison is **relative** (HNSW vs brute-force over the *same* corpus — **12,000 seeded + 2,591 real = 14,591 rows in the official T+3 run** (G-7), the *same* queries, the *same* server). Both methods are measured on the same hardware and the same data, so the speed-up ratio is a property of the **index**, not of the data distribution. |
| S-2 | **"The ANN path does not reduce recall"** (recall@10 >= 0.95 vs the exact scan) | **YES.** The ground truth is the exact scan **over the same corpus**, so the metric answers exactly the question the AC asks: *does the approximate index return (almost) the same neighbours as the exact scan?* |
| S-3 | **"The ANN path preserves production ranking quality"** | **NOT PROVEN by synthetic data alone.** Synthetic vectors have no semantic structure, so the ANN may look *better* than it is on the real distribution (or worse, if the synthetic vectors are pathologically clustered). |
| S-4 | How S-3 is mitigated | the UAT also holds the **2,591 real vectors — all ONNX after the re-embed pass** (T-3, B-0). The benchmark is re-run **on the real corpus** and the recall@10 on the real 2,591 rows is recorded alongside the synthetic result. It is reported as a **secondary, weaker** measurement (2,591 rows is below the planner's index-scan threshold, so the *latency* number there is not meaningful — only the *ranking agreement* is) — **⛔ G-5 (v3.0): the reason is corrected — it is not "the planner picks a Seq Scan there" as a rule, but "the plan choice at that scale is NOT stable (the same shape chose the index in one EXPLAIN and a `Seq Scan` in another) and the client-side ratio is dominated by the protocol floor + the 1 ms quantisation" ⇒ the latency ratio is not interpretable there.** See §9.3.1 (G-5) |
| S-5 | If the synthetic corpus is suspected of skewing the measurement | the artefact must state the limitation explicitly and the 12,000-row synthetic corpus must be generated with the **real ONNX backend over realistic text** (B-3), never with random vectors — random vectors make the ANN/exact comparison meaningless because no semantic neighbourhood exists. **⛔ G-7 (v3.0): the seed is fixed at `20261216`** ⇒ the synthetic corpus is **reproducible** |
| S-6 | **A hash-space vector must never enter any measurement** | the 581 quarantined rows are excluded from the corpus by G-1/G-3; a hash vector in the index would make every distance meaningless and the recall@10 a coin toss |
| **S-7** | **The text drift of the 2,010 migrated rows (≈ 41 %, §4.6.1b) does NOT invalidate the recall@10 measurement** | **The metric compares the ANN against the exact scan over the SAME corpus.** A drifted vector is a stale *description* of its text, but it is **still a vector in the correct space**, and **both** methods (ANN and exact scan) rank the **same** vectors ⇒ drift affects **both sides equally** ⇒ it **cannot bias the comparison**. Drift affects the **per-row semantic quality** of the corpus; it does **not** affect the **correctness of the ANN** (which is what recall@10 measures). ⇒ **No drift gate is added** — G-1 … G-4 (homogeneous **space**) are sufficient (SM decision, 2026-12-16 ~15:40). The drift is reported separately as `legacy_text_drift_rate` (§6.1 / §10.2 / AC-A.1c) and the artefact records it as a **known limitation of the corpus's semantic freshness**, not of the index. **⛔ S-1 / D19 (v3.1) — THE CHARTER IS UNCHANGED AND IS NOW EXPLICITLY COMPATIBLE WITH THE VERIFICATION GATE.** V-6′ (the criterion that replaced the unachievable V-6, §4.8.3.1) is **drift-invariant**: it does **not** gate on the drift level (part (a) is a **floor** on the cosine distribution, part (b) is a **self-consistency** test between the sample and the population) ⇒ the drift **still never blocks** AC-A.1 / AC-A.4 / AC-A.5, and the 2,010 drifted rows are **still NOT re-embedded in 467** (U-18). **⛔ D33 (v3.3) — THE CHARTER IS STILL UNCHANGED, AND THE COMPATIBILITY IS NOW PROVEN BY A MEASUREMENT.** The v3.3 criterion (§4.8.3.1) is **still drift-invariant**: part (a) is a **floor** on the cosine distribution (`p05_sample ≥ max(0,30 ; p05_population − 0,10)` — the **sample's** tail vs the **population's** own tail ⇒ a further drift moves **both** sides ⇒ the drift can never trip it) and part (b) is a **self-consistency** test between the sample and the population **plus an anti-collapse guard** (`p50_population ≥ 0,90`). **⛔ THE PROOF (the measurement #2, the whole pinned population, one run):** the sample's `p05 = 0,543728 ≥ max(0,30 ; 0,362802 − 0,10 = 0,262802) = 0,30` (a margin of **0,243728**), the sample's `p50 = 0,994488 ≥ 0,90`, the population's `p50 = 0,994678 ≥ 0,90` (provably ≥ 0,95, because only **41,74 %** of the rows are below 0,95) and `\|0,34 − 0,4174\| = 0,0774 ≤ 0,336689` ⇒ **V-6′ PASSES on the real corpus** ⇒ the drift **still never blocks** AC-A.1 / AC-A.4 / AC-A.5, and the 2,010 drifted rows are **still NOT re-embedded in 467** (U-18). **What changed is only the criterion, not the charter.** |

#### 9.3.1 The measurement protocol — **P-1 … P-9 (MANDATORY)**

> **N4 (v2.0).** The AC-A.4 wording ("p95 on ≥ 10,000 chunks") does not define **how** the p95 is measured, and the shipped harness measured it in a way that is **not comparable** across the two arms (it did not interleave, it did not remove the transaction overhead from the verdict, it did not repeat, and it did not cross-check server-side). ⇒ **the protocol below is binding**. A measurement that does not follow P-1 … P-9 **is not evidence of AC-A.4 / AC-A.5**, whatever number it prints.

> **⛔ G-5 (v3.0) — THE CORRECTION OF THE REASON (the TA corrected the SM's record; the SM accepted the correction on 2026-12-17).** The record said: *"ở 2.010 dòng planner **chưa** dùng index ⇒ latency ratio vô nghĩa"*. **That is the wrong reason.** The correct statement, which this TDD now carries:
>
> > **Ở ~2.000 dòng, lựa chọn plan của planner là phụ thuộc shape câu hỏi**: vế ANN của benchmark chọn **`Index Scan using idx_kv_embedding_hnsw`** (`usesIndex: true`, server `Execution Time 0,652 ms`) trong khi EXPLAIN cùng shape ở `verify-vectors` chọn **`Seq Scan`** ⇒ **dưới 10.000 dòng, latency ratio không diễn giải được** (plan không ổn định + client ratio bị floor giao thức và lượng tử 1 ms chi phối) — **KHÔNG phải "index không được dùng"**. Artefact interim đo trên corpus thật 2.010 dòng có `ratio_raw=2`, `ratio_net=3`, `bootstrap95CI=[2,33; 3,00]`, nhưng **server-side** ratio đã là **7,93×** ⇒ chứng minh lỗi nằm ở **phép đo phía client + quy mô corpus**, không phải ở HNSW.
>
> **The measured evidence behind the correction** (artefact `documents/SA4E-467/evidence/kb-vector-benchmark-plan-interim-d2a.report.json`, the interim run on the real 2,010-row corpus):
>
> | Measurement | Value | What it shows |
> |------------|-------|---------------|
> | `explain.ann.usesIndex` | **`true`** — `Index Scan using idx_kv_embedding_hnsw` | the ANN arm **did** use the HNSW path at 2,010 rows ⇒ the earlier *"the planner does not use the index"* claim is **false** for this shape |
> | `explain.ann.executionTimeMs` | **0,652 ms** | the server-side cost of the ANN arm |
> | `explain.exact.usesSeqScan` | **`true`** | the exact arm was really a sequential scan (P-7) |
> | `explain.exact.executionTimeMs` | **5,173 ms** | the server-side cost of the exact arm |
> | **server-side ratio** | **5,173 / 0,652 = 7,93×** | **the index was already > 5× on the server side** ⇒ the HNSW is **not** the defect |
> | `ratio_raw` / `ratio_net` (client-side) | **2** / **3** | the client-side ratio is **3× lower** than the server-side one ⇒ the **protocol floor + the 1 ms quantisation** dominate the client measurement (P-4a, P-8a) |
> | `bootstrap95CI` | **[2,33 ; 3,00]** | the interval of the **client-side** ratio |
> | `provisional` / `gates.passed` | **`true`** / **`false`** (`staleRows = 581`) | the artefact is **engineering data only** (the evidence-acceptance rule of §9.3.4) ⇒ it signs **nothing**, but it **is** the evidence of this correction |
>
> **⇒ the three design consequences, now binding in this TDD:** (1) the **ANN arm's plan is pinned** with `SET LOCAL enable_seqscan = off` and **published per `ef_search`** (P-6a, G-4) — a measurement must never depend on the planner's whim; (2) the **client timer is sub-millisecond** (`performance.now()`, **not** `Date.now()`) (P-4a, G-4); (3) the **server-side ratio is a co-primary metric** (P-8a, G-4) ⇒ a verdict below 10,000 rows that rests on the client-side ratio alone is a **weak verdict** and MUST be reported as such. **And the operational consequence:** the official measurement MUST run on a corpus **≥ 10,000 rows** (§12.5 T+3, G-7) — where the plan is stable and the client-side ratio is not dominated by the floor.

| # | Rule | Detail | Why |
|---|------|--------|-----|
| **P-1** | **Interleave the two arms per query** | for every query: `exact → ANN → exact → ANN` (a fixed, seeded alternation), never "all exact first, then all ANN" | removes the **cold/warm bias**: a serial run measures a cold ANN arm against a warm exact arm (or the reverse) and the ratio is an artefact of the order, not of the index |
| **P-2** | **Warm-up 20 queries per arm** | 20 queries per arm are executed and **discarded** before the measurement starts (they are counted in the report as `warmupQueries: 20` per arm) | the first queries pay the plan-cache / buffer-cache / JIT costs; they must not enter the statistics |
| **P-3** | **R = 5 repetitions per query per arm**; the per-query statistic is the **median of the 5** | the **corpus** p95 is then the **p95 over the 200 per-query medians** | one outlier query must not decide the verdict; the median of 5 is the robust per-query estimator |
| **P-4** | **Separate the fixed overhead** | measure the empty transaction: `BEGIN; SET LOCAL hnsw.ef_search = <ef>; SELECT 1; COMMIT` → `T_overhead` (the p95 of that shape, per arm). The artefact publishes **both** `p95_raw` (with the overhead) **and** `p95_net = p95_raw − T_overhead`; **the verdict uses the NET ratio**. **The raw `p95Ratio` is kept** — it is never deleted, never replaced, never renamed away | the per-query overhead is the same absolute cost in both arms; subtracting it isolates the **search** cost. The raw number is still published because the AC speaks about the **observable** latency |
| **P-4a** | **⛔ G-4 (v3.0) — the CLIENT timer MUST be SUB-MILLISECOND: `performance.now()`, NEVER `Date.now()`** | the per-query client-side timing is taken with **`performance.now()`** (a fractional-millisecond clock) — **`Date.now()` is FORBIDDEN** in the benchmark harness | **`Date.now()` has a 1 ms quantum**: when the p95 is only **5 – 8 ms** (the measured range of the ANN arm), a 1 ms quantisation is **12 – 20 % of the measured value** and it lands **directly on the p95 ratio** (the numerator and the denominator are quantised independently) ⇒ the ratio is dominated by the **clock**, not by the **index**. The harness MUST assert the clock it uses (the measured `clockResolutionMs` is published next to the numbers) | 
| **P-5** | **Server-side cross-check** | run `EXPLAIN (ANALYZE, FORMAT JSON)` for the ANN arm **and** for the exact arm and read **`Execution Time`** from the JSON | the client-side timer measures the round trip; the server-side number is the ground truth of the query cost. **Both** are published (N4, the artefact contract) |
| **P-6** | **One connection, one transaction shape** | the same connection for both arms; the same `LIMIT 10`; `ANALYZE` **after** the seed; `SET LOCAL hnsw.ef_search` **inside the same transaction** as the SELECT | removes the pool-routing artefact and the statistics artefact; `SET LOCAL` outside the transaction would leak to the next borrower |
| **P-6a** | **⛔ G-4 (v3.0) — the ANN arm MUST have its PLAN PINNED: `SET LOCAL enable_seqscan = off`** | the ANN arm is executed with **`SET LOCAL enable_seqscan = off`** (inside the same transaction as the SELECT, P-6) ⇒ the planner **cannot** fall back to a `Seq Scan` ⇒ the measured ANN arm is **provably** the HNSW path. **The plan of the ANN arm MUST be published FOR EACH swept `ef_search`** (not only for the winner) — the artefact carries `explainByEf[]`, one entry per swept `ef`, each with its `plan` + `usesIndex` + `usesSeqScan` + `executionTimeMs` | without the pin, the **ANN arm may silently be a `Seq Scan`** — which is exactly what happened at ~2,010 rows in the `verify-vectors` EXPLAIN while the benchmark's own EXPLAIN (same shape, same session settings) chose the index ⇒ the plan of a measurement is **not stable** ⇒ the comparison is not reproducible. **The exact arm keeps the opposite pin** (P-7: `enable_indexscan = off` + `enable_bitmapscan = off`) ⇒ the two arms are pinned to **opposite** plans, symmetrically and provably |
| **P-7** | **The exact arm MUST be a real exact scan** | the exact arm keeps **`SET LOCAL enable_indexscan = off`** and **`SET LOCAL enable_bitmapscan = off`** (so the planner cannot use the HNSW index) — and the **EXPLAIN of the exact arm is stored in the artefact** as the proof that the plan really was a `Seq Scan` | without the two `enable_*` switches the "exact" arm may silently use the index and the comparison degenerates into "index vs index"; without the stored EXPLAIN nothing proves which plan ran |
| **P-8** | **Publish the full distribution + a CI** | per arm: `p50 / p95 / p99 / max / mean`; plus `ratio_raw` and `ratio_net`; plus the **bootstrap 95 % confidence interval** of the ratio (≥ 10,000 bootstrap resamples of the 200 paired per-query medians) | a single p95 is not a verdict; the CI says whether the ≥ 5× result is **robust** or a sampling artefact |
| **P-8a** | **⛔ G-4 (v3.0) — the SERVER-SIDE ratio is a CO-PRIMARY metric** | the **`Execution Time`** of **both** arms (from `EXPLAIN (ANALYZE, FORMAT JSON)`, P-5) MUST be published, **per swept `ef_search`**, and the **server-side ratio** (`executionTimeMs(exact) / executionTimeMs(ann)`) MUST be published next to the client-side `ratio_raw` / `ratio_net` — as a **CO-PRIMARY metric**, i.e. **both** ratios are reported and **both** are read by the reviewer | the **client-side** ratio is dominated by the **protocol floor** at a corpus < 10,000 rows (the round trip + the `BEGIN` / `SET LOCAL` / `COMMIT` overhead is the same absolute cost in both arms and it is a large share of a 5 – 8 ms p95) ⇒ the client-side ratio **understates** the index's real advantage. The **server-side** ratio isolates the query cost. **Neither ratio replaces the other**: the client-side ratio is the AC's wording (the observable latency), the server-side ratio is the ground truth of the index (P-5). **A verdict that relies on the client-side ratio alone is a weak verdict below 10,000 rows** and MUST be reported as such |
| **P-9** | **Repeat the whole benchmark after the re-embed** | the **entire** protocol (P-1 … P-8) is executed **again**, on the **normalised corpus** (§12.5), after the re-embed pass of §4.6.5 | **only that run is the evidence of AC-A.4 / AC-A.5**; the pre-re-embed run is provisional at best (SM decision 1) |

**The metric table (P-1 … P-9 applied).**

| Metric | Definition | Pass criterion (AC-A.4 / AC-A.5) |
|--------|-----------|--------------------------------|
| p95 latency — exact scan | the p95 over the **200 per-query medians** (each the median of R = 5) of the exact arm, after the 20-query warm-up | baseline (recorded) |
| p95 latency — ANN | the same estimator on the ANN arm at `hnsw.ef_search ∈ {40, 80, 100, 200}` | — |
| **`p95_raw`** | the exact p95 / the ANN p95 **as observed** (the overhead included) | recorded |
| **`p95_net`** | `p95_raw − T_overhead` per arm | recorded |
| **`ratio_raw`** / **`ratio_net`** | `p95_raw(exact) / p95_raw(ann)` and `p95_net(exact) / p95_net(ann)` | **the verdict uses `ratio_net` ≥ 5×**; `ratio_raw` is published next to it, never replaced |
| **⛔ G-4 (v3.0) `ratio_server`** (**co-primary**) | `executionTimeMs(exact) / executionTimeMs(ann)` — the **server-side** ratio, from `EXPLAIN (ANALYZE, FORMAT JSON)` of both arms (P-5, P-8a), published **per swept `ef_search`** | **a CO-PRIMARY metric** — reported **next to** the client-side ratio, never instead of it. The client-side ratio is the AC's wording (the observable latency); the server-side ratio is the ground truth of the index. **A verdict that relies on the client-side ratio alone is a weak verdict below 10,000 rows** and MUST be reported as such |
| **⛔ D33 (v3.3) — the V-6′ verification metrics** (published by `npm run kb:vector:verify`, **not** by the benchmark — they are listed here so that the reader of the official chain sees the **complete** metric set in one place) | `r_s` (the sample-side drift rate) · `r_pop` (the V-10 population-side drift rate, same run, same population) · `toleranceBand {lower, upper}` · `p05` / `p50` of the sampled cosines · **`p05_pop` / `p50_pop`** (the population's percentiles, same run — **NEW in v3.3**) · **`populationPercentiles {p05,p50,min,max,mean,method,count}`** · **`absoluteFloor` / `floorMargin` / `relativeFloor`** · **`partA.absolutePassed` / `partA.relativePassed`** · **`partB.antiCollapseMedian` / `partB.antiCollapsePassed`** (all **NEW in v3.3**) · `n` (the rows actually sampled) · `scores[]` · `population {filter, count}` **for both sides** (V-6′ and V-10) · `driftInvariant: true` · `criterion` | **V-6′ passes ⇔ (a) `p05_sample ≥ max(0,30 ; p05_population − 0,10)` AND `p50_sample ≥ 0,90` AND (b) `|r_s − r_pop| ≤ 0,20 + 1,96·√(r_pop(1−r_pop)/n)` AND `p50_population ≥ 0,90`.** It is a **drift-invariant** gate — it **never** gates on the drift level itself (the charter, S-7 below) ⇒ **V-10 stays REPORTING-ONLY** and the hard gates **V-5 / V-9 / V-1d / V-2 / V-11** are unchanged. **⛔ SUPERSEDED (v3.2) — the v3.1 wording of this row (kept for the trace):** *"**V-6′ passes ⇔ (a) `p05 ≥ 0,60` AND `median ≥ 0,90` AND (b) the band**"* ⇒ the floor `0,60` was an **unmeasured assumption** ⇒ it sat **above** the measured `p05_pop = 0,362802` ⇒ it could not distinguish a drift tail from a wrong-space tail ⇒ it **blocked the drift** (the real T+3-6 run: `failed: ["V-6-prime"]`) ⇒ **withdrawn** (D33). The full normative spec is **§4.8.3.1** (+ the DEV change list **§4.8.3.2**) |
| bootstrap CI | the 95 % CI of `ratio_net` (10,000 resamples of the 200 paired medians) | the CI lower bound is published; it is **not** a pass criterion on its own, but a CI whose lower bound is far below 5× is reported as a **weak result** |
| recall@10 | for each of the 200 queries: `|top10_exact(q) ∩ top10_ann(q)| / 10` | **≥ 0.95** (mean) at the chosen `ef_search` **and** no single query below **0.80** |
| per-query recall distribution | **min / p5 / p50 / mean** of the 200 per-query recalls (N4: the p5 was **missing** from the shipped artefact) | recorded; the p5 is reported next to the min so a tail regression is visible even when the mean passes |
| `ef_search` selection | the smallest swept value whose recall@10 ≥ 0.95 **and** whose per-query min ≥ 0.80 | recorded in the benchmark report; becomes the production default (start at 100) |
| plan shape | the `EXPLAIN (ANALYZE, FORMAT JSON)` of **both** arms (P-5, P-7), in the **M4** schema (`explain.ann.usesIndex` / `explain.exact.usesSeqScan` + the per-arm `executionTimeMs`), published **per swept `ef_search`** (P-6a) | the ANN arm shows an index scan on `idx_kv_embedding_hnsw` (**`explain.ann.usesIndex === true`**), **not** a `Seq Scan`; the exact arm **shows** a `Seq Scan` (**`explain.exact.usesSeqScan === true`** — the proof that the exact arm really was exact). **⛔ G-3 (v3.0): a legacy (pre-M4) `explain` shape is REJECTED** — `KB_VECTOR_V7_PROOF_INVALID` (§4.8.3 V-7) |
| index build time | the `CREATE INDEX` / `REINDEX` wall time at 12,000 rows | recorded (acceptance: < 60 s) |

#### 9.3.2 The recall@10 definition and the query set (AC-A.5)

| Aspect | Definition |
|--------|------------|
| The formula | for a query set `Q` of `n` queries: `recall@10 = (1/n) * Σ_{q ∈ Q} | top10_exact(q) ∩ top10_ann(q) | / 10`, where `top10_exact(q)` is the exact-scan result (brute-force cosine over the **whole** corpus) and `top10_ann(q)` is the HNSW result for the **same** query vector, at the same `ef_search` |
| The threshold | **recall@10 >= 0.95** averaged over the query set, **and** no single query below **0.80** (an average can hide a pathological query; the per-query minimum is recorded) |
| The query set | **TWO query sets — both are mandatory (N4, v2.0).** See the dedicated subsection **§9.3.3**. (i) the **synthetic held-out** set — 200 texts generated by the same seeded PRNG as the corpus, **held out** (never part of the corpus rows); (ii) the **real** set — 200 rows sampled from `knowledge_entries` (**excluding** the rows used as corpus vectors), embedded with the **same ONNX backend**. **The query vector must be ONNX** in both sets — a hash-space query vector would be compared against an ONNX corpus and produce meaningless distances. The **contradiction** the amendment removes: the shipped harness uses `syntheticEntry(...)` (**set (i)**) while this table claimed "200 rows taken from the real content" (**set (ii)**) ⇒ the artefact did not describe what it measured |
| Why 200 | 200 queries x 10 neighbours = 2,000 ranked-pair observations. A binomial 95 % confidence interval on a recall of 0.95 with that sample size is roughly **±1.5 points**, which is enough to distinguish 0.95 from a regression to 0.90 while staying cheap to run. Fewer than 100 queries gives an interval of roughly ±2.2 points and is recorded as **insufficient** for a pass verdict |
| The ground truth | computed **once** per corpus with the exact scan and cached in the artefact, so the ANN and the exact scan are compared against an **identical** ground truth (not two separately computed ones) |
| The report | per-query recall (min / p5 / p50 / mean), the aggregated recall@10, the `ef_search` sweep, the p50/p95/p99 per mode, and the EXPLAIN output |

#### 9.3.3 The two query sets (N4, v2.0 — the contradiction that is removed)

> **The contradiction.** The shipped harness builds its queries with `syntheticEntry(...)` (`backend/scripts/kb-vector-store/lib/benchmark/benchmark-corpus.mjs`) ⇒ the measured query set is **synthetic**. The TDD's table claimed *"200 queries taken from the **real** content of the UAT database"*. The artefact therefore described a measurement it had **not** performed. ⇒ **both sets are now mandatory**, and the artefact declares **which** set produced each number.

| # | Set | Composition | What it proves | How it is reported |
|---|-----|-------------|----------------|-------------------|
| **QS-A** | **synthetic held-out** (the **primary** measurement) | **200** texts generated by the **same seeded PRNG** as the corpus, but **held out** — they are **never** inserted as corpus rows, so they are genuinely unseen neighbours | the **index behaviour**: the ANN-vs-exact comparison is **relative** (same corpus, same queries, same server) ⇒ the speed-up ratio and the recall are properties of the **index**, not of the data distribution | the **full** protocol P-1 … P-9 applies; the artefact **MUST** declare it in `querySets[].kind = "synthetic"` and list the limitation in **`limits[]`** |
| **QS-B** | **real** (the **mandatory second** measurement) | **200** rows sampled from **`knowledge_entries`** — stratified by `type`, **excluding** every row used as a corpus vector — each embedded with the **same ONNX backend** over its `summary` (and, for a second slice, over its `content` truncated to the prompt budget) | the **ranking agreement on the production distribution** — the part QS-A cannot show (§9.3 S-3) | **supplementary evidence only.** At 2,591 rows the **latency** is not meaningful (**⛔ G-5 (v3.0): the reason is corrected — the plan choice at that scale is NOT stable, the same query shape chose `Index Scan using idx_kv_embedding_hnsw` in the benchmark's EXPLAIN (`usesIndex: true`, server `Execution Time 0,652 ms`) and a `Seq Scan` in the `verify-vectors` EXPLAIN, and the client-side ratio is dominated by the protocol floor + the 1 ms quantisation ⇒ the ratio is not interpretable — it is NOT "the index is never used")** ⇒ QS-B is used **only to cross-check the RANKING** (the recall@10 and the per-query recall), **never** for the 5× latency verdict. The artefact declares `querySets[].kind = "real"` and marks its latency figures as `notMeaningful: true` |

**The rules that bind the two sets.**

| Rule | Detail |
|------|--------|
| The same protocol on both | P-1 … P-8 apply to QS-A **and** QS-B; only the **verdict** is taken from QS-A (the latency verdict) and from QS-B (the ranking cross-check) |
| The query vectors are **ONNX** in both sets | a hash-space query vector compared against an ONNX corpus produces meaningless distances (§9.3 S-6) |
| The seed is declared | the artefact carries the PRNG seed **and** the query-set construction rule, so the set is **reproducible** |
| The **ground truth** is cached, not recomputed | the `top10_exact` of every query is computed **once** per corpus and **stored in the artefact** — it is the offline ground truth used to verify the ANN (N4, the artefact contract) |
| The artefact **declares** the sets | `querySets: [{ kind, count, construction, seed, limitations[] }]` — a reader can always tell which set produced which number |

#### 9.3.4 The artefact contract (N4, v2.0 — the mandatory shape)

> The artefact is the **evidence**. A measurement whose artefact does not carry the fields below is **not** evidence of AC-A.4 / AC-A.5, whatever the console printed.

| Field | Requirement | Why (the defect it closes) |
|-------|-------------|----------------------------|
| `provisional` (`boolean`) | **`true`** for a `KB_VECTOR_BENCH_INTERIM=1` run, **`false`** otherwise | the provisional artefact must be self-identifying (SM decision 1) |
| `provisionalReason` (`string`) | present **iff** `provisional === true`; names the cause (e.g. `"staleRows=581 > 0"`) | a provisional artefact without a reason is indistinguishable from a broken one |
| `interim` (`boolean`) + the banner | `true` + the literal **`"KHÔNG PHẢI BẰNG CHỨNG AC-A.4/A.5"`** (printed on stdout **and** embedded) | the operator / the reviewer sees the caveat at the point of use |
| `staleRows` (`number`) | the **raw** `COUNT(*) WHERE needs_reindex = true` | the shipped artefact published `stale: 581` **next to** `g1: true` ⇒ a reader could not tell the gate had passed on a stale corpus |
| **`corpus.seededRows`** (`number`) | **MANDATORY** — the number of **synthetic** rows the run seeded (the real-ONNX corpus of B-3; **12,000** for the official T+3 run). **A `null` / absent value ⇒ the artefact is invalid** | **G-3 (v3.0)** — without it a reader cannot tell a **seeded 14,591-row** measurement from a measurement of the **2,010-row** real corpus ⇒ the two are not comparable and the "≥ 10,000 chunks" condition of AC-A.4 is unverifiable |
| **`corpus.cleanedUp`** (`boolean`) | **MANDATORY** — `true` when the seeded rows were **removed** at the end of the run, `false` when they were **kept** (the keep-seed mode). **A `null` / absent value ⇒ the artefact is invalid** | **G-3 (v3.0)** — the reader must know whether the corpus it measured is still in the database (⇒ a later run would measure a **different** corpus) or has been restored. The official run states it explicitly **either way** (G-7 step 6) |
| `gates.g1` (`boolean`) | **`staleRows === 0`** — never a different count (N4, the G-1 defect) | the false gate pass |
| `gates.g2` / `gates.g3` / `gates.passed` | as defined in §9.3 | — |
| **`top10_exact`** (the **cache**) | the exact-scan top-10 **entry ids** of every query, stored in the artefact | the **offline ground truth** — without it the recall cannot be re-verified by a third party after the fact |
| **`perQueryRecall`** | **one value per query** (200 values — **never `null`**) + the distribution **min / p5 / p50 / mean** | the shipped artefact published **200 `null` entries** and **no p5** ⇒ the recall was unverifiable and a tail regression was invisible |
| `breakdown.provenanceSource` | the **per-`provenance_source`** breakdown of the measured corpus — `legacy_bytea_converted` (2,010) · `onnx_reembed` (581) · `live_onnx` · `benchmark_seed` — so the reader can separate the **synthetic** rows from the **real** ones | the artefact did not say **which** rows it measured |
| `explain.ann` **and** `explain.exact` | the `EXPLAIN (ANALYZE, FORMAT JSON)` of **both** arms (P-5, P-7) | the shipped artefact stored only one EXPLAIN ⇒ nothing proved the exact arm was really a `Seq Scan` |
| `p95_raw` / `p95_net` | both, per arm (P-4) | the verdict is the **net** ratio; the raw number is published, **never replaced** |
| `ratio_raw` / `ratio_net` | both (P-4, P-8) | the old `p95Ratio` is kept as `ratio_raw`; it is **not** deleted |
| `bootstrap95CI` | the 95 % CI of `ratio_net` (P-8) | a single ratio without an interval is not a verdict |
| `p50 / p95 / p99 / max / mean` | per arm (P-8) | the full distribution, not only the p95 |
| `querySets[]` | the **declaration** of both sets (§9.3.3): `kind`, `count`, `construction`, `seed`, `limitations[]` | the synthetic-vs-real contradiction (N4) |
| `limits[]` | the explicit limitations — at minimum: *"the corpus is synthetic"*, *"the query set is synthetic (held-out)"*, *"the real query set is supplementary (ranking only)"* | the shipped artefact's `limits[]` did not declare the query set |
| `engine` | the measured `pgVersion` / `pgvectorVersion` / `database` / `host` | the engine that produced the numbers is never ambiguous (§4.8.2.1) |
| **`corpus.searchableRows`** (`number`) | **⛔ D25 (v3.1) — the MEASURED searchable total of the corpus the run measured.** It is **read from the target**, never assumed: in the T+3 window it is **14,591** (2,591 real + 12,000 seeded); after the 244-drain it is **14,835** — **unconditional** (⛔ D30, v3.2: every one of the 244 tasks produces a vector, **including** the 2 stale-text ones ⇒ §11.5.1a ST-3). **⛔ D30 (v3.2) — SUPERSEDED (v3.1), the v3.1 text kept for the trace:** *"after the stale-text refusal it is **14,833**"*. **⇒ the corpus figure is NEVER a hardcoded constant** — the reader of an artefact always sees the corpus that was actually measured | without it, the reader cannot tell a **14,591-row** measurement from a **2,010-row** one ⇒ the "≥ 10,000 chunks" condition of AC-A.4 stays unverifiable, and the D25 contradiction (three places, three corpus numbers) comes back |
| **`v7.artifactPath`** (`string`) | **⛔ S-6 (v3.1) — the RESOLVED path of the artefact the V-7 reader actually read** (resolved through `KB_VECTOR_V7_ARTIFACT`, else the canonical `kb-vector-benchmark-apply.report.json`). **If no artefact was resolved ⇒ V-7 is `not measured`** — never a default pass | the reader reads **exactly one** file name today (`verify-explain.mjs:30`) ⇒ a run-labelled artefact was never read ⇒ the V-7 proof was silently absent |
| **`v6prime`** (the V-6′ block) | the **complete** V-6′ contract of §4.8.3.1: `r_s`, `r_pop`, `toleranceBand{lower,upper}`, `p05`, `p50`, `scores[]`, `criterion`, `driftInvariant: true`, `n`, `nonComparable`, `measured`, `passed` **+ `population{filter,count}` for BOTH V-6′ and V-10** **+ — ⛔ D33 (v3.3) — `p05_pop`, `p50_pop`, `populationPercentiles{p05,p50,min,max,mean,method,count}`, `absoluteFloor`, `floorMargin`, `relativeFloor`, `partA.absolutePassed`, `partA.relativePassed`, `partB.antiCollapseMedian`, `partB.antiCollapsePassed`** — and **`populationsMatch`** (the boolean, **KEPT**, R-18) | the V-6′ block is published by the **verification** run (§4.8.3.1) and **referenced** by the chain — the two counts MUST match (D26) ⇒ a mismatch ⇒ V-6′ is `not measured` (§12.5 stop conditions) ⇒ **⛔ D33 (v3.3): the population percentiles are a CONTRACT OBLIGATION, not a diagnostic** — without them the **relative** floor and the **anti-collapse guard** are **not evaluable** ⇒ `passed: null` + `"not measured"` ⇒ the artefact is **not admissible** |
| `measuredAt` / `durationMs` / `seed` | as in every other artefact of this ticket | — |

**⛔ G-3 (v3.0) — THE EVIDENCE-ACCEPTANCE RULE (the artefact is admissible only if it passes this test).**

> A benchmark artefact may be used **as the evidence of AC-A.4 / AC-A.5** (or **as the proof of V-7**, §4.8.3) **only when ALL of the following hold**:
>
> | # | Condition | Why |
> |---|-----------|-----|
> | 1 | **`gates.passed === true`** | the corpus gates G-1 … G-3 must have been evaluated and **passed** — a run whose gates failed is not a measurement of a homogeneous corpus |
> | 2 | **`provisional === false`** | a provisional / interim artefact (`KB_VECTOR_BENCH_INTERIM=1`) is **engineering data only** — it exists to show the *shape* of the numbers on a corpus that is **not** yet normalised. **It may NEVER sign an AC.** |
> | 3 | **`staleRows === 0`** | the corpus must carry **no** quarantined row — a stale row means a hash-space vector is inside the measured corpus (§9.3 S-6) |
>
> ⇒ an artefact that is `provisional === true` **or** `gates.passed === false` **or** `staleRows > 0` is **explicitly classified as `engineering-data-only`** and MUST be labelled as such **inside the artefact itself** (a `evidenceClass: "engineering-data-only"` field + the existing banner). **QA's job is to reject such an artefact** when it is offered as the AC-A.4 / AC-A.5 evidence; the TDD makes the rejection mechanical, not a matter of judgement.
>
> **⛔ The legacy artefact `documents/SA4E-467/evidence/kb-vector-benchmark-apply.report.json` has NO evidentiary value for AC-A.4 / AC-A.5.** Its measured defects, for the record:
>
> | Defect | Measured value |
> |--------|----------------|
> | the **false G-1 pass** | `gates.g1 = true` **next to** `gates.stale = 581` (the wrong predicate of N4) — the corpus was **not** normalised |
> | the **legacy `explain` schema** | `explain` is the **flat pre-M4** shape (`{ plan: "<string>", usesIndex: true }`) — it has **no** `explain.ann.usesIndex` **and no** `explain.exact.usesSeqScan` ⇒ it is **not** a valid V-7 proof ⇒ the V-7 reader **rejects** it (`KB_VECTOR_V7_PROOF_INVALID`, §4.8.3) |
> | the **protocol** | the run predates the binding protocol **P-1 … P-9** (no interleaving guarantee, no R = 5 repetitions, no `ratio_raw` / `ratio_net` separation, no bootstrap CI, no two query sets) |
> | the **corpus** | 12,000 synthetic rows were seeded **and then cleaned up**; the measured corpus was **14,010** rows, of which only **2,010** were real ⇒ the numbers mix a synthetic corpus with a stale real corpus |
> | **no** `corpus.cleanedUp` | the field does not exist in the legacy schema ⇒ the artefact does not declare whether the seed survived |
>
> ⇒ **the legacy artefact is *orienting* only**: it shows that the index **can** be **> 5×** at a ~14k-row scale (its `p95RatioNet` = 8,8 on that run) — but it **cannot** be cited as the proof of AC-A.4 / AC-A.5, and it **cannot** be the proof of V-7. **Only an artefact produced under the contract above qualifies.**
>
> **The artefact that DOES have the M4 schema today is `documents/SA4E-467/evidence/kb-vector-benchmark-plan-interim-d2a.report.json`** — it carries `explain.ann.usesIndex = true` / `explain.exact.usesSeqScan = true`, `explain.ann.executionTimeMs = 0,652` / `explain.exact.executionTimeMs = 5,173` (a **server-side ratio of 7,93×**), `ratio_raw = 2`, `ratio_net = 3`, `bootstrap95CI = [2,33 ; 3,00]`, `staleRows = 581`, `provisional = true`, `gates.passed = false` ⇒ it is **engineering data** (fails conditions 1, 2 and 3 above) ⇒ **it is the evidence of the *correction* of §9.3.1 (G-5), not of AC-A.4 / AC-A.5.**

#### 9.3.5 The escape clause (Jira AC-A.4) — what a report that does not reach 5× MUST contain

> **SM decision 1.** The escape clause of the Jira AC-A.4 is used **only** when the number, **measured under the correct protocol (P-1 … P-9)**, is still **< 5×**. A number produced without the protocol (no interleaving, no repetition, no overhead separation, no CI) **does not** open the escape clause — it only opens a re-measurement.

If the **official** run (P-9 — after the re-embed) does **not** reach `ratio_net ≥ 5×`, the report **MUST contain all three** of the following, and the AC is **not** signed:

| # | Mandatory content | Detail |
|---|-------------------|--------|
| **(i)** | **A quantified reason** | *why* the ratio is below 5× — with the **measured** numbers that show it: the corpus size, the row width, the `ef_search`, the `p95_raw` / `p95_net` of both arms, the server-side `Execution Time` of both arms, the bootstrap CI, and the plan shape. Typical causes to be quantified, not asserted: *"the exact arm's `Seq Scan` over 12,000 × 384 float32 rows is already served from the shared buffer cache (0.3 ms) while the ANN arm pays the `SET LOCAL` + plan-cache lookup (1.2 ms) ⇒ the ratio is capped at ≈ 4.8×"* — a quantified claim, not "the index is slow" |
| **(ii)** | **A concrete alternative** | the **specific** alternative measurement that would demonstrate the property, with its parameters — the SA's recommendation is below |
| **(iii)** | **The limits of the measurement** | the explicit list of what the measurement does **not** prove: the synthetic corpus, the corpus size (12,000 vs a production corpus of 34k+ entries), the single-machine / single-tenant conditions, the warm cache, the held-out query set, etc. **⛔ D25 (v3.1): the numbers of the OFFICIAL run are stated with their MEASURED corpus — never with a hardcoded "14,591".** The escape clause MUST quote the corpus **as measured by the run**: **`corpus.seededRows`** (the synthetic rows the run seeded) **+ the measured searchable total** (the sum the run read from the target). The only place where the figure **14,591** may appear is the **T+3 context** (§12.5) — and even there it is *"the expected value of the official window"*, the **artefact always carries the measured value** (§12.4 FV-4, §12.5 T+3-5). **If the drain of the 244 has already run, the measured corpus is 14,835 — and the escape clause MUST quote 14,835** |

**The alternative measurement the SA recommends (N4).** Measure the ratio on a **larger corpus**, where the HNSW graph actually differentiates itself: seed **100,000 chunks with the real ONNX backend** (the same recipe A, the same seeded PRNG) on the UAT database and repeat P-1 … P-9. At that size the exact arm's `O(N)` scan grows linearly while the ANN arm grows as `O(log N)` ⇒ the ratio separates. **The acceptance thresholds of the alternative measurement** (they are the thresholds that make the alternative a *proof*, not a bigger number):

| Threshold | Value |
|-----------|-------|
| `ratio_net` at the **chosen** `ef_search` | **≥ 5×** |
| recall@10 (mean) | **≥ 0.95** |
| per-query recall (min) | **≥ 0.80** |
| the bootstrap 95 % CI of `ratio_net` | the **lower bound ≥ 4.0×** (a CI whose lower bound is below 4× does not support the 5× claim) |

**The cost.** 100,000 real-ONNX embeddings ≈ 100,000 × 40 ms ≈ **67 min** of CPU inference on the same machine as the 581-row measurement (§4.6.5) + ≈ 154 MB of vectors + ≈ 55 MB of HNSW ⇒ it is an **offline, UAT-only, one-off** exercise. It is **not** part of the ticket's default path — it is the **fallback** when the 12,000-row run does not reach 5× under the correct protocol.

#### 9.3.6 The artefact location

The artefact is written under **`KB_VECTOR_EVIDENCE_DIR`** (N3, §12.1). The **default** is the repository path `documents/SA4E-467/evidence/` (the implementation's `EVIDENCE_DIR`), **not** `documents/KB-RAG-PIPELINE/evidence/...` — the KB-RAG-PIPELINE tree is **SM-owned** and must not be written by the 467 scripts. The variable **must** exist because the **production container image does not contain a `documents/` directory** ⇒ without an override the artefact write fails on the prod container. The drift artefact (`kb-vector-drift.json`) uses the same directory.

#### 9.3.7 The two forms of the benchmark command

The benchmark script itself is `backend/scripts/kb-vector-store/benchmark-ann.mjs` (owner: 467). It has **two** forms, and the difference is a **write**, not a convenience (SM charter C-4):

| Form | Alias (K1) | What it does | Writes? | Guard |
|------|-------------|--------------|---------|-------|
| **Measure the existing corpus** | `npm run kb:vector:benchmark:plan` | reads the corpus that **already exists** in the target and measures recall@10 + p95 | **No** | none needed — the mode is **fixed to PLAN**: `KB_VECTOR_MODE=apply` ⇒ refuse, exit 2, `KB_VECTOR_MODE_CONFLICT`, zero writes |
| **Seed + measure** | `npm run kb:vector:benchmark:apply` | **seeds the 12,000 real-ONNX corpus** and then measures | **Yes** | the same **three conditions** as every other APPLY command: target allow-list + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1` (+ `KB_VECTOR_ALLOW_PROD=1` for prod) |

Both forms **must** print the same self-proving header as the other scripts (§4.8), so the artefact records the mode it really ran in — a benchmark that seeds 12,000 rows while claiming to be read-only would be exactly the failure the header prevents. It is invoked **only** through those aliases (or `tsx backend/scripts/kb-vector-store/benchmark-ann.mjs` when `tsx` is invoked directly — N1, §4.8.1) — **never** as `npm run <script> -- --flag` (the npm ≥ 11.12.0 bug, §4.8 CLI contract).

### 9.4 Query optimization notes

| Note | Detail |
|------|--------|
| Partial predicate | `WHERE needs_reindex = false AND dimensions = 384 AND model = ?` — the model predicate is the selectivity lever; it also prevents cross-space comparisons |
| Join order | the ANN query joins `knowledge_entries` on the PK; the planner keeps the vector table as the outer relation because the index scan drives the row fetch |
| `LIMIT` | always bounded (default 10, max 100) — an unbounded ANN query is an unbounded heap fetch |
| `SET LOCAL` vs `SET` | `SET LOCAL` scopes the knob to the transaction so a pooled connection does not leak `hnsw.ef_search` to the next borrower |
| No index on `created_at` | not needed — the vector table is keyed by `entry_id` and queried by distance |

### 9.5 Horizontal scaling

The vector store is a **shared PostgreSQL table**, so scaling is horizontal at the database level: add read replicas for the ANN read path. The design constraint is that `hnsw.ef_search` and the index are per-instance; a replica must have the same data. No application-level change is required beyond the existing pool configuration, because the vector store uses the same `DatabaseAdapter` as the rest of the KB. **No sharding, no partitioning** is designed — the corpus is 3 orders of magnitude below the point where either becomes necessary.

### 9.6 Connection-pool interaction

The ANN query runs on the existing pool. The `SET LOCAL hnsw.ef_search` statement requires the search to run inside an explicit transaction on the **same** connection as the SELECT — therefore the service must acquire **one** client for both statements (not two pool checkouts). This is an explicit implementation constraint on `vector-store.ts`, because a naive "run `SET`, then run `SELECT`" on a pool can land on different connections and silently lose the setting.

---

## 10. Monitoring & Observability

### 10.1 Logging standards

| Aspect | Convention | Evidence |
|--------|-----------|----------|
| Format | structured JSON via pino | `backend/package.json:80` (pino ^9.14.0) |
| Correlation | the existing request-id middleware is reused; the migration scripts generate a `migrationId` (uuid) and stamp every line | `backend/src/server/middleware/` |
| Levels | `info` for lifecycle events, `warn` for degradations and skips, `error` for refusals and aborts | — |
| Health endpoint noise | the request logger skips `/health` | `backend/src/server/middleware/request-logger.ts:20` |

**Log field contract (vector subsystem).**

| Field | Type | Always present |
|-------|------|----------------|
| `component` | `'kb-vector'` | yes |
| `operation` | `'migrate' | 'search' | 'drain' | 'verify'` | yes |
| `mode` | `'ann' | 'exact_scan_fallback' | 'dry_run' | 'apply'` | when relevant |
| `fallback` | `'exact_scan'` | only on a degradation |
| `entry_id` / `task_id` | number | when relevant |
| `reason` | string | on every skip/dead-letter |
| `durationMs` | number | on every operation |

### 10.2 Metrics

The repo has no metrics registry (no prom-client dependency). 467 therefore exposes the counters through the **`stats` endpoint** (§6.1) and a **CLI report** rather than inventing a metrics stack. The counters are:

| Metric | Definition | Where |
|--------|-----------|--------|
| `kb_vector_rows_total` | rows in `knowledge_vectors` | `stats` |
| `kb_vector_rows_with_embedding` | rows with a non-null `embedding` | `stats` |
| `kb_vector_rows_needing_reindex` | rows with `needs_reindex = true` — **581 right after the migration**, **0 after the re-embed pass** (§4.6.5) | `stats` |
| `kb_vector_legacy_migrated` | rows with `provenance_source = 'legacy_bytea_converted'` — **2,010** on the current corpus | `stats` |
| `kb_vector_legacy_skipped` | rows skipped by the migration (reason breakdown) — **581** × `hash_backend_signature_not_comparable` on the current corpus | the migration report |
| `kb_vector_reembedded_total` | rows re-embedded by the pass of §4.6.5 (`provenance_source = 'onnx_reembed'`) — **581** on the current corpus | `stats` |
| `kb_vector_distinct_models` | `COUNT(DISTINCT model)` over the rows with `embedding IS NOT NULL` — must be **1** (the corpus is homogeneous in one space, V-9) | `stats` |
| `kb_vector_hash_rows_in_onnx_column` | rows with `backend_kind = 'hash' AND embedding IS NOT NULL` — must be **0** (a hash vector must never reach the ONNX column) | `stats` |
| **`legacy_text_drift_rate`** (`drifted_text_vectors`) | the share of the **migrated** rows whose stored vector no longer matches their current text: `cosine(stored_vector, fresh_recipe_A_embedding) < 0.95`. Measured over the **whole 2,010** population (not a sample) ⇒ an **exact** number. **Expected ≈ 0.41** (the 150-row id-stratified sample measured **41,3 %** — §4.6.1b). **REPORTING-ONLY: it never gates AC-A.1 / AC-A.4 / AC-A.5** (the ANN needs a homogeneous **space**, not a homogeneous **text** — §9.3). It is **not** a column: it is computed once by the verification step and stored in the report artefact, then served by `stats` | `stats` (`legacyTextDrift`, §6.1) + the verification report |
| `kb_vector_ann_index_present` | 1/0 | `health` |
| `kb_vector_search_degraded_total` | count of searches that used the fallback | process counter, exposed via `health` as **`degraded_total`** (N6, §6.2) |
| **`kb_vector_breaker_state`** | the circuit-breaker state — `closed` \| `open` \| `half_open` — with the consecutive-failure counter and the `openedAt` timestamp | process state, exposed via `health` as **`breaker`** (N6, §6.2, §9.2) |
| `kb_vector_search_skipped_dimension` | rows skipped for a dimension mismatch | process counter, exposed via `health` as **`skipped.dimension_mismatch`** (N6, §6.2) |
| `kb_vector_search_skipped_model` | rows skipped for a model mismatch | process counter, exposed via `health` as **`skipped.model_mismatch`** (N6, §6.2) |
| **`kb_vector_search_skipped_undecodable`** | rows whose stored bytea could **not** be decoded (a length ≠ 1,536 B, a non-finite component) — a **third**, separate skip cause (data corruption), not folded into the dimension/model counters (N6) | process counter, exposed via `health` as **`skipped.undecodable`** (N6, §6.2) |
| **`kb_vector_drift_population_source`** | the provenance filter the drift metric was computed over — the literal `"legacy_bytea_converted"` (N6, V-11) — so the drift rate is never read without its population | `stats` (`legacyTextDrift.populationSource`) + the verification report |
| `kb_vector_drain_dead_lettered_total` | tasks dead-lettered by the 467 drain | the drain report |
| `kb_vector_drain_remaining_total` | `VECTOR_EMBEDDING` tasks still PENDING | `stats` (queried from `pending_tasks`) |

### 10.3 Health check endpoints

| Endpoint | Purpose | Success | Degraded (still `200`) | Failure |
|----------|---------|---------|----------------------|---------|
| `GET /health` | the existing global health probe (backend status, version, uptime, module health) | `200` with `status: 'healthy'` | `503` with `status: 'starting'` | — |
| `GET /api/v1/kb/vector/health` | the ANN-path diagnostic (§6.2) | `200` `annAvailable: true` | `200` `annAvailable: false`, `mode: 'exact_scan_fallback'` | `500` only on a total DB failure |
| `GET /api/v1/kb/vector/stats` | corpus + provenance counters (§6.1) | `200` | — | `500` on a DB failure |

The global `/health` endpoint is at `backend/src/server/routes/health.ts:15` and is **not modified** by 467.

### 10.4 Alerting thresholds

| Alert | Condition | Severity | Rationale |
|-------|-----------|----------|-----------|
| ANN index missing | `kb_vector_ann_index_present = 0` while rows > 0 | **P2** | the feature silently degrades to an exact scan |
| Fallback rate high | `kb_vector_search_degraded_total` increases on > 20 % of searches over 15 min | **P2** | an operator must fix the schema |
| Stale vectors | `kb_vector_rows_needing_reindex > 0` | **P3** during the re-embed window (581 expected), **P2** after it (the count must be 0 — a residual means the corpus is still mixed, §9.3 G-1) | the re-embed pass of §4.6.5 must bring it to 0 |
| Mixed vector spaces | `kb_vector_distinct_models > 1` or `kb_vector_hash_rows_in_onnx_column > 0` | **P2** | the corpus would be poisoned; the ANN measurements would be meaningless (§9.3 S-6, R-14) |
| Migration drift | `kb_vector_rows_with_embedding < kb_vector_legacy_migrated + expected live rows` | **P3** | the drain or the migration did not complete |
| Drain not progressing | `kb_vector_drain_remaining_total` unchanged for 30 min while the drain is enabled | **P2** | the drain is stuck |

**No new alerting platform is introduced** — these thresholds are evaluated by the operator against the `stats` output until a metrics stack exists (out of scope).

---

## 11. Drain of the 244 VECTOR_EMBEDDING Tasks (SA4E-467 scope)

> **Ownership (C-7).** The 244 `VECTOR_EMBEDDING` tasks are owned **exclusively** by SA4E-467. SA4E-468 drains only `TAG_ENRICHMENT` (5,222) and `CODE_ENRICHMENT` (3,911) and must never claim a `VECTOR_EMBEDDING` row. Both drain runners filter explicitly by `task_type`; neither uses a type-agnostic "drain all pending" query.

### 11.1 Current state (measured 2026-12-16)

| Metric | Value |
|--------|-------|
| `VECTOR_EMBEDDING` PENDING | **244** rows / 244 distinct `entry_id` |
| `knowledge_vectors` rows | **0** |
| Legacy vectors still only in `knowledge_entries.vector` | **2,591** (2,010 ONNX + 581 `sin-hash-fallback`, §4.6.1) |
| Rows expected after a successful migration + drain + **re-embed** | 2,591 (2,010 migrated + 581 re-embedded) + up to 244 (live embeddings) = **2,835** |
| **The 581 stale rows are NOT part of the 244** | their `VECTOR_EMBEDDING` tasks are already **COMPLETED** (2,591 completed = the number of legacy vectors) ⇒ the drain of the 244 **does not cover them**; they need the separate re-embed pass of §4.6.5 |

### 11.2 Drain algorithm

| # | Step | Detail | Evidence |
|---|------|--------|----------|
| D-1 | Select candidates | `SELECT ... WHERE task_type = 'VECTOR_EMBEDDING' AND status = 'PENDING' ORDER BY priority DESC, created_at ASC LIMIT ?` | mirrors `PendingTaskRepositoryWrites.ts:57-62` |
| D-2 | Claim atomically | reuse `claimBatch` — the task moves to `PROCESSING` under a lease | `PendingTaskRepositoryWrites.ts:57-72` |
| D-3 | Process | `processVectorEmbeddingTask` → embed → UPSERT into `knowledge_vectors` (bytea **and** pgvector + provenance) | `code-summary.ts:107-139` |
| D-4 | Success | `markCompleted` | existing lifecycle |
| D-5 | Transient failure | `markFailed` + the **backoff of §7.2** — the row goes to `status = 'FAILED'` **with `next_attempt_at = NOW() + <backoff>`** (the curve of the **SA4E-468** `backoff.ts`: **5 s → 15 min**, exponential, **±20 % jitter**) and **WITHOUT `completed_at`**. **N6 (v2.0) — the shipped implementation sets `completed_at = NOW()` on the `FAILED` row and never sets `next_attempt_at`** (`backend/scripts/kb-vector-store/lib/drain/drain-tasks.mjs:88-94`) ⇒ the backoff is **never executed**: the row is `FAILED` with a **completed** timestamp ⇒ the retry path treats it as finished ⇒ the task is **silently lost**. ⇒ the `FAILED` transition **MUST NOT** set `completed_at` (`completed_at` means *"the work finished"*, and a failed task's work did **not** finish) and **MUST** set `next_attempt_at`. **The backoff gate is a `WHERE` predicate on the claim, not a sleep** — a task inside its backoff window is simply not a candidate | the SA4E-468 TDD §7.2 (`backoff.ts`, the `next_attempt_at` column of migration 009); the shipped defect is at `drain-tasks.mjs:88-94` and `vector-drain.ts:187-188` |
| D-6 | Terminal failure | `decideDeadLetter(rawError)` ⇒ if `terminal`, **`markDeadLettered(db, taskId, decision.errorClass, rawError)`** — the **task_id**, **never** the `entry_id`. **N6 (v2.0): the shipped `re-embed.ts:121` calls `markDeadLettered(this.deps.db, row.entryId, …)` ⇒ it marks the wrong row** (`pending_tasks.id` is the task id; `entry_id` is the KB entry id) ⇒ the dead-letter marker lands on an arbitrary task (or on nothing) and the real failing task is left in `FAILED` without a terminal marker ⇒ the queue is left in an inconsistent state. The `taskId` is available on the claimed task row (`task.id`) ⇒ the fix is to thread it through. The helper sets `dead_lettered_at = NOW()`, keeps `status = 'FAILED'`, stores the classification in `error_class`, the raw text in `error`, and clears `next_attempt_at`. **`context_overflow` is NOT dead-lettered** (`requeue_after_fix`) | `backend/src/modules/memory/task-queue/dead-letter.ts` (owned by 468, H-3, §11.3.1); the shipped defect is at `backend/src/modules/memory/vector/re-embed.ts:121` |
| D-7 | Report | claimed / completed / failed / dead-lettered / skipped + the error list | `VectorDrainReport` (§5.2) |

**Bounded execution.** `--limit` (default 244, i.e. all of them), `--batch-size` (default 50), `--concurrency` (default 2). The drain is a **bounded batch loop**, not a daemon.

**Why the drain can fail today.** The writer uses `INSERT ... ON CONFLICT (entry_id) DO UPDATE` (`code-summary.ts:130-137`) and prod has **no unique constraint on `entry_id`** (measured 2026-12-16 — D-2). On PostgreSQL that statement fails with *"there is no unique or exclusion constraint matching the ON CONFLICT specification"*. **Therefore `008-kb-vector-ann` must be applied before the drain is run.** This is an ordering constraint, not an optional recommendation.

### 11.3 Dead-letter semantics (shared with SA4E-468)

The full dead-letter contract, the error classification and the retry policy are specified in the **SA4E-468 TDD** (§5, §6). 467 only **consumes** the shared helpers — it never re-implements them (H-3).

#### 11.3.1 The shared API that 467 imports (canonical signature)

> **Corrected 2026-12-16 (SM, after the 468 T+0 slice was implemented and committed as `a605290d`).** The earlier draft of this section referenced a **3-parameter** `markDeadLettered(adapter, taskId, reason)`, which does **not** match the implemented contract. The **canonical signature is 4 parameters** — `error_class` (the **classification**) and `error` (the **raw text**) are **two different columns**, so both must be passed.

```ts
// backend/src/modules/memory/task-queue/dead-letter.ts   (owned by SA4E-468 — 467 IMPORTS, never edits)
export function markDeadLettered(
  db: DatabaseAdapter,
  taskId: number,
  errorClass: string,
  error: string
): Promise<void>;

export function decideDeadLetter(error: string | null | undefined): DeadLetterDecision;

export interface DeadLetterDecision {
  readonly errorClass: string;
  readonly action: 'dead_letter' | 'retry_with_backoff' | 'requeue_after_fix';
  readonly terminal: boolean;
  readonly reason: string;
}
```

**The correct usage inside the 467 drain (and the re-embed pass of §4.6.5):**

```typescript
import { decideDeadLetter, markDeadLettered } from '../task-queue/dead-letter';

const decision = decideDeadLetter(rawError);            // 1) classify
if (decision.terminal) {
  await markDeadLettered(db, taskId, decision.errorClass, rawError);  // 2) dead-letter
} else {
  // 'retry_with_backoff'   -> the standard backoff path (§11.2 D-5)
  // 'requeue_after_fix'    -> leave the task alive for the post-fix re-queue (468's slice C)
}
```

> **Rules for 467 (H-3).** 467 **does not write its own dead-letter SQL** — the statement exists in **exactly one place** (`dead-letter.ts`). 467 **does not** import the helper from any other path: the import specifier is **always** `backend/src/modules/memory/task-queue/dead-letter.ts`. 467 does **not** classify the errors itself either — it delegates to `decideDeadLetter`, so the classification stays **identical** to 468's.

#### 11.3.2 The classification (as implemented in the 468 T+0 slice)

| `errorClass` | `decideDeadLetter` action | `terminal` | Consequence for the 467 drain |
|---|---|---|---|
| `symbol_not_found` · `entry_not_found` · `invalid_payload` · `invalid_json` · `invalid_utf8` · `auth` · `budget` | **`dead_letter`** | **true** | `markDeadLettered(db, taskId, decision.errorClass, rawError)` ⇒ the row stays `FAILED`, `dead_lettered_at` is set, `error_class` = the classification, `error` = the raw text, `next_attempt_at` is **cleared** |
| `network` · `provider_5xx` · `timeout` · `rate_limit` · `unknown` | **`retry_with_backoff`** | false | the standard backoff path (§11.2 D-5); **not** dead-lettered |
| **`context_overflow`** | **`requeue_after_fix`** | false | **NOT dead-lettered** — the root cause is fixed in 468's slice C, so the task must **stay alive** to be re-enqueued after the fix. 467 must **not** dead-letter an overflow task |

#### 11.3.3 The persisted semantics (unchanged, 100 %)

| Rule | Value | Rationale |
|------|-------|-----------|
| The status stays | `FAILED` — **no 5th `TaskStatus`** | `TaskStatus` has exactly 4 values (`models.ts:13-18`) and `PendingTaskRepositoryReads.ts:132-142` aggregates only those 4 — adding a 5th status would silently break every stats query |
| The dead-letter marker | `dead_lettered_at TIMESTAMP` — the column **already exists** and is 100 % NULL today | `backend/src/modules/memory/migrations/003-pending-tasks.ts:51` |
| Where the error text lives | `error` (not `error_message` — 0 non-null values across all 15,372 FAILED rows) | measured 2026-12-16 |
| Where the classification lives | `error_class` — a **separate column** from `error` ⇒ hence the **4-parameter** signature | 468's T+0 slice |
| The row is kept | the row is **NOT deleted** — it stays for inspection | dead-letter = "terminal, retained" |
| `next_attempt_at` | **cleared** on dead-letter | a dead-lettered task must not re-enter the retry path |
| Terminal detection | `retry_count >= max_retries` (15,080 of 15,372 FAILED rows) **and** the error class is non-retryable | `PendingTaskRepositoryWrites.ts:141-143` (the existing terminal filter) |
| `retryAllFailed` | must **exclude** `dead_lettered_at IS NOT NULL` | a dead-lettered row is terminal by definition |
| `resetForRetry` | must **clear** `dead_lettered_at` | the row is being revived |

### 11.4 Drain acceptance criteria (467)

| # | Criterion |
|---|-----------|
| 467-D-1 | After the drain, `VECTOR_EMBEDDING` PENDING = 0 **or** every remaining row has `dead_lettered_at IS NOT NULL` with a concrete reason |
| 467-D-2 | `knowledge_vectors` contains a row for every entry that had a `VECTOR_EMBEDDING` task, with `embedding IS NOT NULL` and `dimensions = 384` |
| 467-D-3 | The drain is re-runnable: a second run reports `claimed=0` and changes nothing |
| 467-D-4 | No `CODE_ENRICHMENT` or `TAG_ENRICHMENT` row is touched (verified by comparing the counts before/after) |

> **⛔ D30 (v3.2) — THE CRITERIA ARE UNCHANGED AND REMAIN DECIDABLE.** The v3.1 rule left the **terminal state** of a `stale_text` task unspecified ⇒ three implementations were admissible ⇒ these criteria were **not decidable**. **v3.2 fixes the terminal state** by adopting **option (c) — embed the entry's CURRENT text** (§11.5.1a) ⇒ **not one criterion is re-worded, relaxed or added**: the decidability is restored *by the behaviour*, not by editing the acceptance criteria. The proof, criterion by criterion:
>
> | Criterion | How option (c) makes it decidable |
> |-----------|-------------------------------------|
> | **467-D-1** (*PENDING = 0 **or** every remaining row has `dead_lettered_at`*) | the stale-text branch ends the task in **`COMPLETED`** (the success path) ⇒ the row is **neither** PENDING **nor** an un-dead-lettered leftover ⇒ the criterion is satisfied by the **count alone**, and a **second run** confirms it |
> | **467-D-2** (*a `knowledge_vectors` row for every entry that had a `VECTOR_EMBEDDING` task*) | the stale-text branch **writes a vector** (of the current text) ⇒ **every** one of the 244 entries has a row ⇒ the criterion holds **unconditionally** (the v3.1 refusal made it FAIL for the 2 known rows) |
> | **467-D-3** (*a second run reports `claimed=0` and changes nothing*) | the stale-text tasks are `COMPLETED`, not `PENDING` ⇒ `selectCandidates` (which selects **only** `status='PENDING'`) does not see them ⇒ `claimed = 0` on the second run |
> | **467-D-4** (*no other task type is touched*) | unchanged — the scope filter is on `task_type` (§11.5 SC-1…SC-5) |
> | **FV-7** (`VECTOR_EMBEDDING` PENDING = 0) | unchanged and satisfied — the 2 stale-text tasks end `COMPLETED`, **not** PENDING |
> | **FV-4 / FV-4b / FV-4c / FV-4d / FV-6** | unchanged — with option (c) the corpus after the drain of the 244 is **2,835** (not 2,833): 2,591 + **all 244** ⇒ `distinct model` = 1, `hash in embedding` = 0, `needs_reindex` = 0 |
>
> ⇒ **the acceptance surface is identical to v3.1** — only the **implementation rule** changed. The only **number** that changes is the corpus figure: **2,833 → 2,835** and **14,833 → 14,835** (the full list of the changed figures is in §12.4, the phase table).

### 11.5 The drain SCOPE and the BUDGET (v3.1 — D24, MAJOR)

> **⛔ D24 (v3.1) — WHY THIS SUBSECTION EXISTS (the chain was impossible as written).** The T+3-3 step of §12.5 *"re-embed the 581"* could **not** run as v3.0 specified it. The measurement:
>
> | Fact | Value | Source |
> |------|-------|--------|
> | the drain's budget default | **`KB_VECTOR_LIMIT` = 244** | `backend/scripts/kb-vector-store/drain-vectors.mjs:39` |
> | the candidate selection | `task_type='VECTOR_EMBEDDING' AND status='PENDING'` · `ORDER BY priority DESC, created_at ASC` · `LIMIT $1` — **no scope filter**, **no `next_attempt_at` filter** | `backend/scripts/kb-vector-store/lib/drain/drain-tasks.mjs:16-25` |
> | the 244 **old** tasks | `priority = 0`, `created_at` = 2026-12-04 … 12-05, `content_hash = ''` | measured on UAT, 2026-12-17 |
> | the 581 **re-enqueued** tasks | `priority = 0`, `created_at = NOW()` (⇒ **later**), `content_hash` = sha256 of the entry's **current** text (recipe A) | measured on UAT, 2026-12-17 |
> | ⇒ the **consequence** | the `ORDER BY created_at ASC` puts the **244 old tasks FIRST** ⇒ one `drain:apply` consumes the **whole 244 budget** on the old tasks ⇒ **the 581 re-embed rows are never processed** ⇒ the T+3-3 gate (*0 stale · 2,591 searchable*) **FAILS** ⇒ the benchmark **REFUSES** (`KB_VECTOR_BENCH_STALE_CORPUS`) ⇒ **the official measurement chain cannot run** | — |
>
> ⇒ the drain MUST have an **explicit scope** and an **explicit budget**. The rules below are **normative** (SM-chartered).

**The scope.**

| # | Rule | Detail |
|---|------|--------|
| **SC-1** | **The scope is EXPLICIT, never inferred** | the drain reads **`KB_VECTOR_DRAIN_SCOPE`** — `all` (the **default**, the v3.0 behaviour) or `stale`. **There is no heuristic**: the drain never "infers" which tasks are the re-embed ones from their age, their priority or their absence of a vector row |
| **SC-2** | **`scope = all`** | claims **every** `VECTOR_EMBEDDING` PENDING task (the v3.0 behaviour) ⇒ this is the scope of the **244** drain (AC-A.2, §12.5 step 5) |
| **SC-3** | **`scope = stale`** | claims **only** the tasks the **re-enqueue** created ⇒ the **discriminator** is **`content_hash <> ''`**: the 244 old tasks carry `content_hash = ''` (**244/244**, measured) and the re-enqueued tasks carry the sha256 of the entry's current text (recipe A) ⇒ the filter separates them **exactly** on the current corpus |
| **SC-4** | **Why the hash discriminator and not a timestamp / a priority / a "no vector row" test** | (a) a timestamp test is **fragile** (a re-enqueue that lands in the same second, or a clock skew, breaks it); (b) a priority test is **meaningless** (both populations carry `priority = 0`); (c) a *"no `knowledge_vectors` row"* test is **wrong for 244 of the 244** — the 244 tasks have **no** `knowledge_vectors` row, so it would select them **too** ⇒ the exact defect D24 describes. The `content_hash` predicate is the **only** one of the four that separates the two populations on the measured corpus. **A stronger variant is possible and is OPTIONAL for DEV**: additionally require that the task's `content_hash` **matches the sha256 of the entry's CURRENT text** (§11.5.1, the stale-text refusal) — it costs one hash per candidate and it closes the false-green path of D25 |

> **⛔ D30 (v3.2) — A CLARIFICATION (SC-4 is NOT the guard, and the reference moves to §11.5.1a).** The **optional** strengthening described in SC-4 would **EXCLUDE** a candidate whose `content_hash` does not match the current text — i.e. the task would **not be claimed** and would **not be touched**. That is **NOT** the same rule as the **mandatory** guard of §11.5.1a (**ST-1**), which compares the **payload text** with the **current text** and **embeds the current text** ⇒ the task **always** reaches a terminal state (the no-orphan invariant, **ST-5**). ⇒ the two rules are complementary, and **if DEV implements the optional SC-4 strengthening, it MUST still implement ST-1 for every task it claims** — otherwise the excluded tasks remain exactly in the orphan state that D30 found. **The normative stale-text rule is §11.5.1a** (the reference to §11.5.1 in SC-4 is a pointer to the superseded subsection; the rule itself is ST-1…ST-7).
| **SC-5** | **The scope is part of the report** | the report publishes `scope` ⇒ a reader can always tell **which** population the run touched |

**The budget.**

| # | Rule | Detail |
|---|------|--------|
| **BU-1** | **`scope = stale` requires a budget ≥ the number of stale rows** | the hard ceiling of a `scope=stale` run is the number of rows with `needs_reindex = true` **at the start of the run** ⇒ the drain may loop until the scope is exhausted, but it **may never** claim more than that |
| **BU-2** | **The declared value for T+3-3** | **`KB_VECTOR_LIMIT=1000`** — **≥ 581** ⇒ the whole re-embed scope fits in one run, and the value leaves headroom for a partial retry. **This value MUST be declared explicitly in the T+3-3 command** — the v3.0 protocol did **not** declare it ⇒ the default (244) silently applied ⇒ the defect |
| **BU-3** | **`scope = all` keeps the v3.0 budget** | `KB_VECTOR_LIMIT` default **244** for the `scope=all` drain of the 244 tasks (AC-A.2). The default **244** is the count of the population, **not** a coincidence: the default equals the population of that scope. **⇒ the two scopes have DIFFERENT defaults — and the operator MUST declare the budget of a `scope=stale` run explicitly** |
| **BU-4** | **`budgetExhausted` is published** | the report publishes `budgetExhausted` (**boolean**) ⇒ a run that was **cut short** by the budget is **visible**, never silent. `budgetExhausted = true` ⇒ the scope was **not** fully processed ⇒ the T+3-3 gate is **not** satisfied |

**The report contract (mandatory fields).**

| Field | Requirement |
|-------|-------------|
| `scope` | `"all"` \| `"stale"` — the scope the run actually used |
| `limit` | the effective budget of the run (the declared `KB_VECTOR_LIMIT`, or the hard ceiling of BU-1 when the scope is exhausted first) |
| `candidates` | **the candidate count per scope** — an object `{ all: <n>, stale: <n> }` measured **before** the claim ⇒ the reader sees both populations and can verify that the run touched only the selected one |
| `claimed` / `completed` / `failed` / `deadLettered` / `skipped` | the existing counters (§11.2 D-7) |
| `budgetExhausted` | **`true`** when the budget stopped the run before the scope was exhausted |
| **`payloadStale`** | **(D30, v3.2) — the count of the tasks whose `payload.text` did NOT hash-match the entry's current text.** Under option (c) (§11.5.1a) such a task is **COMPLETED** (it is embedded from the **current** text) ⇒ it is counted in **`completed`**, **NOT** in `skipped` ⇒ `skipped` keeps its v3.1 meaning unchanged. The counter is published **in every mode** (PLAN and APPLY) — in PLAN mode it is the **predicted** count (the guard runs on the candidates without any write) |
| **`payloadStaleRows[]`** | **(D30, v3.2) — the DETAIL of every stale-text task.** One object per row: **`{ taskId, entry_id, payloadLen, currentLen, payloadHashPrefix, currentHashPrefix }`** — the two lengths (chars) and the two **hash prefixes** (the first 8 hex chars of the sha256) so that a reader can identify the divergence **without** the full text. **The 2 known rows (`653486` / `653498`) are the EXPECTED content of this array on the current corpus** ⇒ their presence is the **proof that the guard works**, not a regression |

> **⛔ D30 (v3.2) — the report contract is EXTENDED, not rewritten.** The v3.1 fields (`scope` · `limit` · `candidates{all,stale}` · `claimed` · `completed` · `failed` · `deadLettered` · `skipped` · `budgetExhausted`) are **all unchanged** ⇒ the **D24 report contract** and every consumer of it (the T+3-3 gate, the stop conditions of §12.5) keep working. The two new fields are **additive**.

**The hard invariants (new in v3.1).**

| # | Invariant | Why |
|---|-----------|-----|
| **HI-1** | **The drain MUST NOT claim a task with `next_attempt_at > now()`** | it must **respect the backoff** of SA4E-468 (§11.2 D-5) — a task inside its backoff window is **not** a candidate. The shipped `selectCandidates` has **no** such predicate (`drain-tasks.mjs:16-25`). **On the current corpus this changes nothing** (the 581 re-enqueued tasks carry `next_attempt_at = NULL`) — it is stated now so that a future re-enqueue under backoff is not stolen |
| **HI-2** | **An invalid scope or budget ABORTS BEFORE THE FIRST WRITE (zero-write)** | an unknown `KB_VECTOR_DRAIN_SCOPE` value (not `all` / `stale`), a non-numeric / negative `KB_VECTOR_LIMIT`, or a `scope=stale` run whose budget is **0** ⇒ **exit ≠ 0**, **one** reason line on stderr, the error code **`KB_VECTOR_DRAIN_SCOPE_INVALID`** (scope) / **`KB_VECTOR_DRAIN_BUDGET_INVALID`** (budget), and **zero writes**. The check runs **before** the candidate selection |
| **HI-3** | **The scope filter is part of the `SELECT`, not a post-filter** | the candidate query MUST carry the scope predicate (and `HI-1`) **in the same statement** ⇒ the budget is spent **only** on the selected scope. A post-filter would spend the budget on the wrong rows (the exact D24 defect) |
| **HI-4** | **`scope=stale` on a corpus with 0 stale rows is a no-op, not a failure** | it reports `candidates.stale = 0`, `claimed = 0`, `budgetExhausted = false` ⇒ it is idempotent (§11.4 467-D-3) |

#### 11.5.1 The stale-text refusal (D25 — the false-green path) — **SUPERSEDED (v3.1) ⇒ the normative rule is §11.5.1a**

> **⛔ D25 (v3.1) — the measured defect.** The **244** `VECTOR_EMBEDDING` tasks carry a `payload.text` that is the text at the time the task was created. Measured on UAT (2026-12-17): **242 / 244** payloads match the entry's **current** text; **2 do not** — entry **`653486`** (payload 1,829 chars vs current 1,446) and entry **`653498`** (payload 4,000 vs current 1,183). If the drain embeds the **payload** text, those 2 rows receive an embedding computed from a **stale** text while the writer labels them **`provenance_source = 'live_onnx'`** — because the shipped writer sets `'onnx_reembed'` only when the row already exists **and** `needs_reindex === true` (`backend/scripts/kb-vector-store/lib/drain/drain-tasks.mjs:54-71`), and these entries have **no** `knowledge_vectors` row yet ⇒ `stale = false` ⇒ the label is `'live_onnx'` ⇒ **a false green**: the row looks freshly embedded, but it describes the old text.
>
> ⇒ **the normative rule (chosen option (a)):** the drain of a `VECTOR_EMBEDDING` task **MUST verify that the task's payload text still describes the entry's current text** — by comparing the **sha256 of the payload text** with the **sha256 of the entry's current text** (recipe A) — **before** it embeds. If they differ ⇒ the task is **NOT embedded**; it is counted as **`skipped.stale_text`** and it is **not** labelled `live_onnx`. The drain continues with the other candidates (the 2 rows are **not** a stop condition — they are a **reported, non-blocking** outcome).
>
> **Why (a) and not (b).** The alternative (b) — *"label it differently and report it as incomplete"* — would write a vector computed from a text that is **no longer the entry's text**, into the searchable corpus, with a special label ⇒ the vector **pollutes the ANN corpus** with a known-stale description, and a second read path (the exact fallback) would then return it as a valid neighbour. Option (a) writes **nothing** for those rows ⇒ the corpus stays clean, the defect stays visible in the report, and the task remains claimable later (after the text is reconciled) ⇒ **no information is lost**.
>
> ⇒ the report publishes **`skipped.stale_text`** (the count) and, for each, the `entry_id` + the two lengths ⇒ the 2 known rows (`653486`, `653498`) are **expected** in the UAT run ⇒ their presence in the report is the **proof that the guard works**, not a regression.

> **⛔ D30 (v3.2) — SUPERSEDED (v3.1).** The **whole** of §11.5.1 above is **SUPERSEDED (v3.1)** and is **kept verbatim, for the trace**. It is replaced by **§11.5.1a** (the option (c) rule). **Why it had to be replaced:** the v3.1 rule specified **no terminal state** for the stale-text task ⇒ against the **shipped** code (`claim` ⇒ `status='PROCESSING'`, `drain-tasks.mjs:31-36` · `selectCandidates` ⇒ **only** `status='PENDING'`, `:16-25` · `processOne` ⇒ **no** skip branch, `:54-101`) the task would stay **`PROCESSING` forever** ⇒ it is invisible to the next drain **and** to FV-7, yet it satisfies **neither** 467-D-1 **nor** 467-D-2 ⇒ **three acceptance criteria became undecidable**. **What survives from v3.1 (and is carried into §11.5.1a):** the **guard** itself (compare the sha256 of the payload text with the sha256 of the entry's **current** text, recipe A — §4.6.1c), the **non-blocking** character of the outcome, and the **visibility** of the 2 known rows in the report.

#### 11.5.1a The stale-text handling — embed the entry's **CURRENT** text (v3.2 — D30, MAJOR)

> **⛔ D30 (v3.2) — THE DECISION (option (c)), and why the space of v3.1 was incomplete.** The v3.1 §11.5.1 compared only two options: **(a)** *"refuse"* vs **(b)** *"embed the payload with a different label"*. The **third** option was missing:
>
> | Option | Behaviour | Verdict in v3.2 |
> |--------|-----------|-----------------|
> | **(a)** refuse the task | write nothing for the row; the task stays alive "for later" | **REJECTED** — it has **no terminal state** ⇒ against the shipped code it leaves a **`PROCESSING`** orphan ⇒ 467-D-1 / 467-D-2 / 467-D-3 / FV-7 become **undecidable** |
> | **(b)** embed the payload with a different provenance label | write a vector computed from a text that is **no longer** the entry's text | **REJECTED** — the vector **pollutes the ANN corpus** with a known-stale description, and the second read path (the exact fallback) would return it as a valid neighbour |
> | **(c)** **embed the entry's CURRENT text** | the vector always describes the entry's **current** text; the task completes normally | **ADOPTED (v3.2)** — see below |
>
> **The technical argument for (c).** The `knowledge_vectors` row is a **cache of the entry's current text**, not a historical artefact: its `content_hash` is defined as the sha256 of **the text that was embedded** (`backend/src/modules/memory/vector/vector-writer.ts:119` + `provenance.ts:66`) and the row is **overwritten** on every re-embed ⇒ a row that describes an **older** text has **no** legitimate representation in the schema. ⇒ when the payload text and the current text diverge, the **only** value that keeps the invariant *"the vector describes the entry's current text"* is the **current text**. ⇒ **no new provenance label is needed**: `provenance_source = 'live_onnx'` remains **truthful** (the row was produced by the live ONNX backend **from the entry's current text**), and `provenance_confidence = 'measured'` remains truthful (the embedding was measured, not copied). ⇒ **the false green is closed** without inventing a label, without a taxonomy change, and **without touching the 468 TDD**.

**The normative rules (v3.2).**

| # | Rule | Detail |
|---|------|--------|
| **ST-1** | **the guard — MANDATORY** | **before** it embeds anything, the drain **MUST** load the **current text** of the entry — **`buildEmbeddingText(summary, content)`** (the canonical recipe A of §4.6.1c: `` `${summary ?? ''} ${content ?? ''}`.slice(0, 4000) ``) — and compare **`sha256(payload.text)`** with **`sha256(currentText)`**. The comparison is **byte-exact** (two sha256 hex digests). The **current** side **MUST** be built with the canonical recipe (§4.6.1c RA-1); the **payload** side is the task's stored text, taken **as it is** (it may originate from a different historical recipe — §4.6.1b — which is precisely **why** the two can diverge). The guard runs **per candidate, before the embedding**, in **every** mode (PLAN included, where it only **predicts**) |
| **ST-2** | **the hashes are EQUAL ⇒ the v3.0 behaviour** | the drain embeds **`payload.text`** (which **is** `currentText`) ⇒ the row is `live_onnx` / `measured` and the task ends **`COMPLETED`** ⇒ **242 / 244** of the current corpus take this path |
| **ST-3** | **the hashes DIFFER ⇒ embed the CURRENT text** | the drain embeds **`currentText`** — **NOT** `payload.text`. ⇒ (a) the vector **never** describes a stale text ⇒ the **false green is closed**; (b) `provenance_source = 'live_onnx'` + `provenance_confidence = 'measured'` stay **truthful** ⇒ **no new label** ⇒ **no taxonomy change**; (c) `knowledge_vectors.content_hash` = **`sha256(currentText)`** ⇒ the row is **traceable** to the text it actually describes; (d) the task ends **`COMPLETED`** — the **ordinary success path** ⇒ **FV-7 ✔ · 467-D-1 ✔ · 467-D-2 ✔ · 467-D-3 ✔**; (e) the report publishes **`payloadStale`** + **`payloadStaleRows[]`** (§11.5) ⇒ the **2 known rows (`653486` / `653498`) are the EXPECTED content** of that array on the current corpus ⇒ their presence is the **proof that the guard works**, **not** a regression. **The 2 rows are NOT a stop condition** — the drain continues with the other candidates |
| **ST-4** | **the fallbacks — the 468 taxonomy, NO new class** | (a) the **`knowledge_entries` row no longer exists** ⇒ **dead-letter `entry_not_found`**; (b) **the current text carries no content** — the canonical text contains **no non-whitespace character** (`currentText.trim() === ''`; note that the canonical recipe of a NULL/empty pair yields the single separator space `" "`, so the test is `trim()`, **not** `length === 0`) ⇒ **dead-letter `invalid_payload`**. Both use the **existing** helpers of SA4E-468 — **`decideDeadLetter(rawError)`** + **`markDeadLettered(db, taskId, errorClass, rawError)`** (`backend/src/modules/memory/task-queue/dead-letter.ts` — the classes are already in the taxonomy at `:44` and `:46`, the terminal verdicts at `:65` and `:66`) ⇒ **`backend/src/modules/memory/task-queue/dead-letter.ts` is NOT modified** (it is the 468 hotspot H-3) ⇒ **no amendment to the SA4E-468 TDD is required for this ticket** |
| **ST-5** | **the NO-ORPHAN `PROCESSING` invariant — applies to EVERY branch** | the drain **MUST NOT** end a run while a claimed task is still at `status = 'PROCESSING'`. Every claimed task **MUST** end in exactly one of: **(i)** `COMPLETED` (a vector was written) · **(ii)** `FAILED` + `dead_lettered_at` (terminal) · **(iii)** `FAILED` + `retry_count + 1` (transient, per `decideDeadLetter`) · **(iv)** — if a branch cannot write anything at all — **returned to `PENDING`** with **`started_at = NULL`** and `next_attempt_at` set per the **backoff of SA4E-468** (§11.2 D-5). ⇒ **never** `PROCESSING`. This invariant is **not** limited to the stale-text branch: it covers **every** exit of `processOne` |
| **ST-6** | **the consequence on the numbers** | under (c) **every** one of the 244 tasks produces a vector ⇒ the corpus after the drain of the 244 = **2,591 + 244 = 2,835** ⇒ the figures **2,833** and **14,833** are **WITHDRAWN** ⇒ the correct figures are **2,835** and **14,835** (the full list of the changed figures is in §12.4, the phase table). The **`expectedTotal` mechanism per phase is UNCHANGED** (S-5) |
| **ST-7** | **the decidability is restored WITHOUT touching the acceptance criteria** | §11.4 467-D-1 … 467-D-4 and FV-7 keep their **exact v3.1 wording**; the proof per criterion is in §11.4. ⇒ **the acceptance surface of v3.1 is unchanged** |

**The implementation map (D30) — file + function, implementation-ready.**

| File | Function / lines | The change |
|------|------------------|------------|
| `backend/scripts/kb-vector-store/lib/drain/drain-tasks.mjs` | **`selectCandidates`** (`:16-25`) | add the **scope** predicate (`KB_VECTOR_DRAIN_SCOPE` = `all` \| `stale`, the discriminator `content_hash <> ''` — §11.5 SC-1…SC-3) **and** the **backoff** predicate (`next_attempt_at IS NULL OR next_attempt_at <= now()` — §11.5 HI-1) **in the SAME statement** (HI-3); and **join / load the current text** of the entry (`knowledge_entries.summary` + `.content`) so that the guard has it (§11.5.1a ST-1) |
| `backend/scripts/kb-vector-store/lib/drain/drain-tasks.mjs` | **`claim`** (`:28-38`) | unchanged in behaviour (the optimistic claim is correct) — but the drain **MUST** guarantee that every claimed id is terminated (ST-5); the claimed id set is the audit trail for the invariant |
| `backend/scripts/kb-vector-store/lib/drain/drain-tasks.mjs` | **`processOne`** (`:54-101`) | **add the stale-text branch** — compute `currentText` (the canonical recipe A) → compare the two sha256 → **equal** ⇒ embed `payload.text`; **different** ⇒ embed **`currentText`** + increment `payloadStale` + append the `payloadStaleRows[]` detail (ST-3); **`entry_not_found`** / **`invalid_payload`** ⇒ the `decideDeadLetter` / `markDeadLettered` path of 468 (ST-4); **and add the no-orphan `PROCESSING` guarantee** — every exit path of the function ends the task in one of the four terminal states of ST-5 (the shipped function has **no** branch that leaves the row in `PROCESSING`, but the **new** branch must not introduce one) |
| `backend/scripts/kb-vector-store/drain-vectors.mjs` | the runner (`:80-134`) | read + validate `KB_VECTOR_DRAIN_SCOPE` and `KB_VECTOR_LIMIT` **before** the first write (HI-2, zero-write); publish `scope` / `limit` / `candidates{all,stale}` / `budgetExhausted` **and** the two new fields `payloadStale` / `payloadStaleRows[]` (§11.5, the report contract) |
| `backend/src/modules/memory/task-queue/dead-letter.ts` | — | **NOT MODIFIED** — the two terminal classes (`entry_not_found`, `invalid_payload`) already exist (ST-4) ⇒ **no amendment to the SA4E-468 TDD** |
| `backend/src/modules/memory/vector/provenance.ts` | `buildEmbeddingText` (`:58-63`) | **NOT MODIFIED** — it is the canonical recipe A that the drain **calls** (§4.6.1c RA-1) |

**The normative behaviour of `processOne` (the spec, not literal code).**

```
payload      = JSON.parse(task.payload)
payloadText  = String(payload.text ?? '')
currentText  = buildEmbeddingText(currentEntry.summary, currentEntry.content)   // canonical recipe A (§4.6.1c)

if the knowledge_entries row does not exist            -> dead-letter 'entry_not_found'      (ST-4a)
if currentText.trim() === ''                          -> dead-letter 'invalid_payload'      (ST-4b)

textToEmbed  = sha256(payloadText) == sha256(currentText) ? payloadText : currentText      // ST-2 / ST-3
if sha256(payloadText) != sha256(currentText)         -> report.payloadStale++ ; report.payloadStaleRows.push({...})   // ST-3e

vector       = await embedder(textToEmbed)
persistLiveEmbedding(... { text: textToEmbed, provenanceSource: 'live_onnx', provenanceConfidence: 'measured' })
UPDATE pending_tasks SET status = 'COMPLETED', completed_at = NOW() WHERE id = ?             // ST-2 / ST-3d
```

> **⛔ ST-5 is the safety net of the whole subsection.** Whatever the branch, **the function MUST NOT return with the task at `PROCESSING`**. A DEV implementation that adds the stale-text branch MUST also add the terminating write of that branch (a `COMPLETED`, a dead-letter, a `FAILED` + `retry_count + 1`, or the `PENDING` restoration) — the **shipped** code has no such branch today (`processOne` has no `skip` path at all), which is precisely why the v3.1 rule was undecidable.

---

## 12. Deployment

### 12.1 Environment configuration

| Variable | Purpose | Default | Where |
|----------|---------|---------|-------|
| `CODE_INTEL_PORT` | the backend HTTP port | 48721 | `backend/src/config/paths.ts:93-99` |
| `DATABASE_URL` / `DATABASE_URL_FILE` | the PostgreSQL connection | prod: Docker secret `/run/secrets/database_url` | `backend/docker-compose.yml:26,37-38` |
| `KB_VECTOR_MODE` | the **mode** — `plan` \| `apply` (K2; the alias of §4.8 is the canonical way to set it) | **`plan`** (read-only) | §4.8, §6.3 |
| `KB_VECTOR_TARGET_DB` | the **expected** target database — a guard, **not** a selector | `sa4e_db_uat` | §4.8.2.1 P-5 |
| `KB_VECTOR_ALLOW_WRITE` | the **write guard** (condition 2 of the 3) | unset (writes refused) | §4.8.2.1 P-6 |
| `KB_VECTOR_ALLOW_PROD` | permit the prod target `sa4e_db` (part of condition 1) | unset (prod refused) | §4.8.2.1 P-5 |
| `KB_VECTOR_BACKUP_VERIFIED` | the **backup-verified** signal (condition 3 of the 3) — **replaces** the old `--i-have-a-backup` flag | unset (writes refused) | §4.8.2.1 P-6 |
| `KB_VECTOR_LIMIT` / `KB_VECTOR_BATCH_SIZE` / `KB_VECTOR_CONCURRENCY` | the bounds of the migration / the drain | per the command table (§6.3). **⛔ D24 (v3.1): the drain's default budget is 244 — it fits the `scope=all` population (the 244) and is TOO SMALL for `scope=stale` (the 581) ⇒ a `scope=stale` run MUST declare `KB_VECTOR_LIMIT` explicitly (the declared value for T+3-3 is `1000`) ⇒ an undeclared value would spend the budget on the wrong scope (the v3.0 defect)** | §6.3, §11.5 |
| **`KB_VECTOR_DRAIN_SCOPE`** | **D24 (v3.1) — the drain's EXPLICIT scope**: `all` (the v3.0 behaviour — every `VECTOR_EMBEDDING` PENDING task) or `stale` (only the tasks the re-enqueue created — the discriminator is `content_hash <> ''`). **An unknown value ABORTS before the first write** (`KB_VECTOR_DRAIN_SCOPE_INVALID`, zero-write). **The scope is published in the report** (`scope`) | **`all`** (the v3.0 behaviour) | §11.5 (SC-1 … SC-5, HI-1 … HI-4) |
| **`KB_VECTOR_V7_ARTIFACT`** | **S-6 (v3.1) — the V-7 reader's artefact override** (an absolute path, or a path relative to `KB_VECTOR_EVIDENCE_DIR`). It is the **only** way to point the reader at a **run-labelled** artefact; without it the reader resolves the canonical name `kb-vector-benchmark-apply.report.json`; if neither exists ⇒ V-7 is **not measured** (never a default pass) | unset (⇒ the canonical name) | §4.8.3 V-7, §9.3.4 |
| `KB_VECTOR_SAMPLE` / `KB_VECTOR_REEMBED_SAMPLE` | the verification / re-embed probe sample sizes | per the command table (§6.3) | §6.3 |
| `KB_VECTOR_DRIFT_MEASURE` | run the V-10 whole-population drift measurement (`kb:vector:verify:drift`) | unset (off) | §4.6.1b, §6.1 |
| `KB_VECTOR_MARK_STALE` / `KB_VECTOR_REQUEUE_STALE` | the two write modes of the migration (`mark-stale` / `requeue-stale`) — **mutually exclusive**: both set ⇒ refused, exit 2, `KB_VECTOR_MODE_CONFLICT`, one reason line, zero writes | unset (off) | §4.6.4, §4.6.5, §4.8.2 |
| **`KB_VECTOR_BENCH_INTERIM`** | **N3 (v2.0)** — allows a **PROVISIONAL** benchmark measurement while `staleRows > 0`. **Without it the benchmark REFUSES** (exit ≠ 0, `KB_VECTOR_BENCH_STALE_CORPUS`, no measurement published). **With it**, the artefact is **mandatory** `provisional: true` + `provisionalReason` + `interim: true` + `gates.g1: false` + the raw `staleRows`, and the CLI prints the banner **`"KHÔNG PHẢI BẰNG CHỨNG AC-A.4/A.5"`**. **A provisional artefact may NEVER be used to sign AC-A.4 / AC-A.5**. **⛔ G-7 (v3.0): the OFFICIAL run (T+3, §12.5) MUST be executed with this variable UNSET** — there is **no** provisional escape in the official chain ⇒ the run either measures a clean corpus (`staleRows = 0`) or it **refuses** (`KB_VECTOR_BENCH_STALE_CORPUS`). **⛔ G-3 (v3.0): the machine rule that replaces the judgement is the evidence-acceptance rule of §9.3.4** — an artefact is admissible only when **`gates.passed === true` AND `provisional === false` AND `staleRows === 0`**; otherwise it is **engineering data only** | unset (⇒ **refuse**) | §9.3 (the gates G-1 … G-3), §9.3.4, §12.5 T+3 |
| **`KB_VECTOR_ROLLBACK_PRESERVE_LIVE`** | **N2/N3 (v2.0)** — permits the rollback to proceed **when out-of-ticket rows are still present** (e.g. `provenance_source='live_onnx'`): the ticket's rows are deleted, the out-of-ticket rows are **preserved**, and the DDL continues. **Without it the rollback REFUSES** (exit ≠ 0, `KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT`, **zero writes**) | unset (⇒ **refuse**) | §4.8.4.1 |
| **`KB_VECTOR_EVIDENCE_DIR`** | **N3 (v2.0)** — the directory where the scripts write their **artefacts** (the migration / verify / drain / rollback / benchmark / **drift** reports). The **default** is the repository path `documents/SA4E-467/evidence/`. **The variable is mandatory in production** because the **prod container image does not contain a `documents/` directory** ⇒ without an override the artefact write fails on the prod container. The 467 scripts **never** write into `documents/KB-RAG-PIPELINE/**` (SM-owned) | `documents/SA4E-467/evidence/` (the repo path) | §9.3.6, §12.5 |
| **`KB_VECTOR_DRIFT_LIMIT`** | **N3 (v2.0)** — the bound of the drift measurement (V-10). **`0` = the whole population** (the original behaviour). A value > 0 makes the drift number a **sample**, not a population ⇒ the report flags it (`wholePopulation: false`) and the number is **not** comparable with the population figure | `0` (the whole population) | §4.8.3 V-10 / V-11, §6.1 |
| **`KB_VECTOR_MIN_PG_MAJOR` / `KB_VECTOR_MIN_PGVECTOR`** | the pre-flight version floor | `12` / `0.5.0` — **overridable ONLY DOWNWARD by an explicit operator decision, NEVER upward** (SM decision 3, N3). **Raising the floor would loosen the version gate** ⇒ an env value **higher** than the built-in constant is **ignored** (with a warning line) and the built-in constant stays in force | `12` / `0.5.0` | §4.3, §4.8.2.1 |
| `PGHOST` / `PGUSER` / `PGPASSWORD` / `PGDATABASE` | the script-level connection | inherited from `DATABASE_URL` by the script | §4.8.2 |
| `PGPORT` | the **UAT** database port | **not fixed** — read from the environment / `backend/.code-intel/database.json` via the DevOps `db:uat:*` scripts; only the database **name** `sa4e_db_uat` is fixed | D-8, §9.3 T-4 |
| `DB_UAT_APPLY` / `DB_UAT_DOWN` | the **DevOps** apply signals — `DB_UAT_APPLY=1` for `db:uat:reset`, `DB_UAT_DOWN=1` for `db:uat:down`. **There is no `DB_UAT_MODE` and no `DB_UAT_ALLOW_DROP`** — those names never existed | unset (the DevOps scripts stay in PLAN / REFUSE) | `backend/scripts/db/uat-db-lib.mjs:132-159` |
| `DB_UAT_TARGET` / `DB_UAT_SOURCE` | the **DevOps** target database and the source dump — **there is no `DB_UAT_TARGET_DB`** | `sa4e_db_uat` / `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` | `backend/scripts/db/uat-db-lib.mjs:96-117` |

**No new configuration file is introduced.** The existing `.env.production.example` and the Docker secrets mechanism are reused.

### 12.2 Runtime Profile (for UG evidence)

| Aspect | Value | Evidence |
|--------|-------|----------|
| Deliverable type | **API / MCP backend** (no UI screen is added by 467) | §1.2 |
| Start command (dev) | `npm run dev` from `backend/` (tsx watch on `src/index.ts`) | `backend/package.json:11` |
| Start command (container) | `docker compose up -d` from `backend/` — service `sdlc-agent-4-enterprise` | `backend/docker-compose.yml:9-11` |
| Port | **48721** (host ↔ container); overridable with `CODE_INTEL_PORT` / `PUBLISH_HOST` | `backend/docker-compose.yml:20`, `paths.ts:93-99` |
| Health endpoint | `GET /health` → `{ status, version, uptime, tools_loaded, modules }` | `backend/src/server/routes/health.ts:15-30` |
| Feature health endpoint | `GET /api/v1/kb/vector/health` | §6.2 |
| Feature stats endpoint | `GET /api/v1/kb/vector/stats` | §6.1 |
| Config file | `backend/.env` (local) / `backend/.env.production.example` (template) / Docker secrets (prod) | `backend/docker-compose.yml:37-38` |
| UAT database (the test + benchmark target) | **`sa4e_db_uat`** inside the prod Postgres instance (`sa4e-postgres`, image `pgvector/pgvector:pg16`, **PostgreSQL 16.13**, `vector` **0.8.2**), seeded with a full `pg_restore` of the prod dump. The credentials are read from `backend/.code-intel/database.json` via the DevOps `db:uat:*` scripts — **no hardcoded host/port/password** | USER decision 2026-12-16 ~11:10; D-8; §9.3 T-1…T-5 |
| Prod database (the final target) | the database **`sa4e_db`** in the same container — reachable **only** with `KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_BACKUP_VERIFIED=1` + `KB_VECTOR_ALLOW_WRITE=1` (§4.8.2.1 P-5). The container was started manually (`docker run`, **no compose labels** — the repo compose declares `container_name: postgres-sa4e` + `postgres:15-alpine`) | `docker inspect sa4e-postgres`, `SELECT version()`, `SELECT extversion FROM pg_extension WHERE extname='vector'` (re-verified 2026-12-16) |
| **How to detect an already-running instance** | 1) `GET /health` on :48721 — a `200` means one is already up; 2) `docker ps` (the backend container `sdlc-agent-4-enterprise`); 3) `Get-NetTCPConnection -LocalPort 48721` | `backend/src/server/routes/health.ts:15` |
| **Freshness check** | call `GET /api/v1/kb/vector/stats` — the endpoint exists **only** after the 467 code is deployed; then `GET /api/v1/kb/vector/health` must report `annAvailable: true` once the migration has been applied | §6.1, §6.2 |
| **⛔ G-6 (v3.0) / S-3 (v3.1) — the startup-ensure behaviour** | the backend start runs the **startup-ensure** (`ensureKbVectorSchema()` → `migrations/008-kb-vector-ann.ts`): it **feature-detects** the `vector` extension and, if it is **absent**, it **logs `KB_VECTOR_EXTENSION_MISSING` (with a one-line reason) and DEGRADES** — the server **still boots** and the vector feature falls back to the **exact-scan** path (`kb-vector-schema-ensure.ts:28-30,41-44`). **⛔ S-3 (v3.1): the v3.0 wording (*"the start FAILS LOUDLY … a hard startup failure"*) did NOT match the code and is withdrawn** — the **whole server is not stopped** because of one feature; the degrade is **visible** through `GET /api/v1/kb/vector/health` (`annAvailable: false`, the fallback mode) and through the error log line. The ensure **does NOT attempt `CREATE EXTENSION`** (that is an **operator / DBA** action, out-of-band); it **adds** the **`embedding` column + the provenance columns + the UNIQUE index + the operational indexes**; and it **does NOT create the HNSW index** (the migrate / backfill script owns the build / REINDEX, §4.3, §12.5 steps 4b / 14b). ⇒ **a start that logs `KB_VECTOR_EXTENSION_MISSING` is a PRE-FLIGHT signal, not a 467 regression** — the operator creates the extension out-of-band and restarts | §4.3 (G-6), §4.8.2.1 P-3, §12.5 |
| Build / commit info | `GET /health` returns `version` (the backend version from `backend/package.json:3`) | `health.ts:23` |

**UG evidence capture for 467 (API deliverable).**

| # | Evidence | Command |
|---|----------|---------|
| E-1 | The health response of the running build | `curl -s http://127.0.0.1:48721/health` |
| E-2 | The feature endpoint exists and reports the corpus | `curl -s -H "Authorization: Bearer <jwt>" http://127.0.0.1:48721/api/v1/kb/vector/stats` |
| E-3 | The ANN path is live | `curl -s -H "Authorization: Bearer <jwt>" http://127.0.0.1:48721/api/v1/kb/vector/health` → `annAvailable: true` |
| E-4 | The migration report | the JSON report produced by `npm run kb:vector:migrate:plan` (the header line proves `mode: PLAN`) |
| E-5 | The ANN plan shape | the `EXPLAIN (ANALYZE, BUFFERS)` output stored in the benchmark artefact (§9.3) |

> **No screenshot is required for 467** — the deliverable is an API/CLI, not a UI. The UG agent must capture the **real request/response transcripts** above. If the endpoints are absent, the build is stale: restart the same instance and record the reason.

### 12.3 Screen Inventory

| Screen / surface | Route / command | Deliverable type | Present after 467? |
|------------------|-----------------|------------------|-------------------|
| Backend health | `GET /health` | API | unchanged |
| KB vector stats | `GET /api/v1/kb/vector/stats` | API | **new** |
| KB vector health | `GET /api/v1/kb/vector/health` | API | **new** |
| Vector migration (PLAN / APPLY) | `npm run kb:vector:migrate:plan` · `npm run kb:vector:migrate:apply` | CLI | **new** |
| Vector verification | `npm run kb:vector:verify` · `npm run kb:vector:verify:drift` | CLI | **new** |
| Vector drain | `npm run kb:vector:drain:plan` · `npm run kb:vector:drain:apply` | CLI | **new** |
| Vector rollback | `npm run kb:vector:rollback:plan` · `npm run kb:vector:rollback:apply` | CLI | **new** |
| ANN benchmark | `npm run kb:vector:benchmark:plan` · `npm run kb:vector:benchmark:apply` | CLI | **new** |
| Admin UI | n/a | UI | **unchanged — no screen is added by 467** |

### 12.4 Feature verification points

| # | Verification point | Expected observation |
|---|--------------------|----------------------|
| FV-1 | `SELECT extversion FROM pg_extension WHERE extname='vector'` | `0.8.2` (already true) |
| FV-2 | `SELECT indexname, indexdef FROM pg_indexes WHERE indexname='idx_kv_embedding_hnsw'` | one row; the index definition contains `USING hnsw (embedding vector_cosine_ops)`. **⛔ G-6 (v3.0): the index is created / rebuilt by the MIGRATE / BACKFILL script (steps 4b / 14b), NOT by the deploy ⇒ this check is performed AFTER the backfill + the REINDEX** |
| FV-3 | `SELECT indexname FROM pg_indexes WHERE indexname='idx_kv_entry_uidx'` | one row; the `ON CONFLICT(entry_id)` upsert now works on PG (D-2 fixed) |
| FV-4 | `SELECT count(*) FROM knowledge_vectors WHERE embedding IS NOT NULL` | **2,010** right after the migration (the ONNX group) → **2,591** after the re-embed pass of §4.6.5 → **2,835** after the drain of the 244 live tasks. **⛔ S-5 (v3.1) — THE EXPECTED VALUE IS PER PHASE, and the phase MUST be declared by the run.** The `expectedTotal` that V-1 asserts against is **not** a constant: it is **2,591** in the **official measurement window** (T+3 — the window contains **only** the 581 re-embed tasks, D25) and **2,835** **after** the drain of the 244 has run. ⇒ the verification MUST take the expected total **as a parameter** (`KB_VECTOR_EXPECTED_TOTAL`) and the run MUST publish **which phase** it measured ⇒ a default of 2,591 against a 2,835 corpus would **fail** at T+3-6 for a reason that has nothing to do with the migration. **The phase table (normative, D25):** |
**The phase table (normative, D25) is placed immediately after the FV table (below FV-13) — it governs the `expectedTotal` of FV-4 / V-1.**

| FV-4b | `SELECT count(*) FROM knowledge_vectors WHERE needs_reindex = true` | **581** right after the migration (the quarantined hash group) → **0** after the re-embed pass (467-R-1) |
| FV-4c | `SELECT count(DISTINCT model) FROM knowledge_vectors WHERE embedding IS NOT NULL` | **1** — the searchable corpus lives in exactly one vector space (V-9) |
| FV-4d | `SELECT count(*) FROM knowledge_vectors WHERE backend_kind = 'hash' AND embedding IS NOT NULL` | **0** — no hash vector ever reaches the ONNX column (§4.6.3) |
| FV-5 | `SELECT count(*) FROM knowledge_vectors WHERE vector_dims(embedding) <> 384` | 0 |
| FV-6 | `SELECT count(*) FROM knowledge_vectors WHERE needs_reindex` | 0 |
| FV-7 | `SELECT count(*) FROM pending_tasks WHERE task_type='VECTOR_EMBEDDING' AND status='PENDING'` | 0 (or all remaining rows dead-lettered). **⛔ D30 (v3.2): this criterion is satisfied UNCHANGED** — under the option (c) of §11.5.1a the 2 stale-text tasks end **`COMPLETED`** (they are embedded from the **current** text) ⇒ they are **neither** PENDING **nor** an un-dead-lettered leftover |
| **FV-14** | **⛔ D30 (v3.2) — the NO-ORPHAN `PROCESSING` check.** `SELECT count(*) FROM pending_tasks WHERE task_type='VECTOR_EMBEDDING' AND status='PROCESSING'` | **0** after every drain run (and after every failed run). A non-zero value ⇒ a claimed task was left in the middle of its lifecycle ⇒ the drain violated ST-5 (§11.5.1a). **This is the check that makes the v3.1 rule's failure mode observable** — it is the difference between a task that is *"still claimable later"* and a task that is *"stuck forever"* |
| **FV-15** | **⛔ D32 (v3.2) — the re-enqueue precondition.** `SELECT count(*) FROM pending_tasks WHERE task_type='VECTOR_EMBEDDING' AND content_hash <> ''` | **581** after `npm run kb:vector:migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1` (and **0** before it — the measured state on the current corpus). **This is a read-only `SELECT` ⇒ the precondition is verifiable BEFORE the drain runs** (§12.5.1). A `scope=stale` drain that reports **`candidates.stale = 0`** ⇒ the re-enqueue has **not** happened ⇒ the run is a **no-op** |
| FV-8 | `GET /api/v1/kb/vector/health` | `annAvailable: true`, `mode: "ann"` |
| FV-9 | The benchmark artefact | p95 ANN >= 5x better than the exact scan; recall@10 >= 0.95 |
| FV-10 | `npm run kb:vector:migrate:plan` twice | identical reports; the second run reports `migrated=0` |
| FV-11 | `SELECT version()` + `SELECT extversion FROM pg_extension WHERE extname='vector'` on the **target** of every script run | the report carries the measured `pgVersion` and `pgvectorVersion`; on prod: PG **16.13** / pgvector **0.8.2** |
| FV-12 | Run any script against a target **without** the `vector` extension (e.g. a plain `postgres:15-alpine` instance) | exit code ≠ 0, stderr contains `KB_VECTOR_NO_PGVECTOR`, and **zero** rows are written — the fail-safe contract (§4.8.2.1) |
| FV-13 | Run any script with `DATABASE_URL` pointing at **prod** (`sa4e_db`) but **without** `KB_VECTOR_ALLOW_PROD=1` | exit code ≠ 0, stderr contains `KB_VECTOR_PROD_NOT_ALLOWED`, and **zero** rows are written — the prod boundary (§4.8.2.1 P-5). **The same refusal happens when the mode signal is missing** (`KB_VECTOR_ALLOW_WRITE` / `KB_VECTOR_BACKUP_VERIFIED` unset) — the script then stays in **PLAN** and writes nothing |

**The phase table (normative, D25) — it governs the `expectedTotal` of FV-4 / V-1.**

| Phase | What has run | `expectedTotal` (V-1) | the searchable corpus of the official window | Notes |
|-------|--------------|-----------------------|-----------------------------------------|-------|
| **P-a — after the migration** | the backfill of the 2,591 legacy rows | **2,591** (rows with provenance) · **2,010** searchable | — | V-1b = 2,010 · V-1c = 581 |
| **P-b — the official window (T+3)** | the migration + the **581** re-embed tasks (the 244-drain is **NOT** part of this window) | **2,591** | **2,591 + 12,000 = 14,591** | the measured corpus is **published**, never assumed |
| **P-c — after the drain of the 244** | P-b **+** the 244 live tasks (AC-A.2) | **2,835** — **unconditional** (⛔ D30, v3.2: every one of the 244 tasks produces a vector, **including** the 2 stale-text ones ⇒ §11.5.1a ST-3). **⛔ D30 (v3.2) — SUPERSEDED (v3.1), the v3.1 text kept for the trace:** *"**2,835** (the **upper bound**) · **2,833** with the stale-text refusal (§11.5.1 — the 2 known rows 653486 / 653498)"* | **14,835** — **unconditional** (⛔ D30, v3.2). **⛔ D30 (v3.2) — SUPERSEDED (v3.1), the v3.1 text kept for the trace:** *"**14,835** (upper bound) · **14,833** with the refusal"* | the re-computation rule of D25 |
| **P-d — the UAT after the 244-drain but before the benchmark** | the 244 drain alone | **2,835** — **unconditional** (⛔ D30, v3.2). **⛔ D30 (v3.2) — SUPERSEDED (v3.1), the v3.1 text kept for the trace:** *"**2,835** / **2,833**"* | — | the drain report is the **AC-A.2** evidence — it is **separate** from the measurement window |

> **⛔ D25 (v3.1) — THE ONE RECOMPUTATION RULE.** If the drain of the 244 has **already** run when the official measurement is executed (e.g. the prod step 13 preceded the re-measurement) ⇒ **`expectedTotal = 2,835`** (or **2,833** with the stale-text refusal) and the measured corpus = **14,835** (or **14,833**) ⇒ and **V-6′ remains valid**, because its population is **pinned** to the `legacy_bytea_converted` rows (2,010) and therefore **does not change** with the number of live rows (§4.8.3.1, D26). **The corpus number is NEVER hardcoded outside the T+3 context** — every run publishes the **measured** `corpus.seededRows` + the **measured** searchable total (§9.3.4).
>
> **⛔ D30 (v3.2) — THE TWO ALTERNATIVE FIGURES ARE WITHDRAWN.** The parenthetical *"(or **2,833** with the stale-text refusal)"* and *"(or **14,833**)"* above are **SUPERSEDED (v3.1)** and **no longer apply**: under the option (c) of §11.5.1a **every** one of the 244 tasks produces a vector ⇒ the only correct figures are **`expectedTotal = 2,835`** and the corpus **14,835** ⇒ the recomputation rule reduces to a **single** value per phase (**2,591** in the T+3 window · **2,835** after the 244-drain). **The mechanism itself is UNCHANGED** (the phase table above, `KB_VECTOR_EXPECTED_TOTAL`, the published measured corpus).

### 12.5 Migration execution plan

| Step | Command | Environment | Gate |
|------|---------|-------------|------|
| 1 | `npm run db:uat:backup` | prod host | the UAT backup exists (DevOps script; it reads the credentials from `backend/.code-intel/database.json`) |
| 2 | `npm run db:uat:info` | prod host | the pre-flight reports **PG 16.13** and **pgvector 0.8.2** for `sa4e_db_uat` (§4.8.2.1) — the same engine as prod. **⛔ G-6 (v3.0): the pre-flight MUST also confirm that the `vector` extension is present on the target** — the **startup-ensure** no longer creates it (§4.3) ⇒ a target without it fails the backend start with `KB_VECTOR_EXTENSION_MISSING` **before** any of the steps below can run. **The extension is an operator / DBA action, executed out-of-band, before the first deploy** |
| 3 | `npm run kb:vector:migrate:plan` | **UAT** (`sa4e_db_uat`) | the report shows `scanned = migrated + skipped + mismatch` **and** carries the measured `pgVersion` / `pgvectorVersion` / `database`. **Expected on the current corpus: `migrated = 2,010`, `skipped = 581` (reason `hash_backend_signature_not_comparable`)** (§4.6.2). The header line proves `mode: PLAN` |
| 4 | `npm run kb:vector:migrate:apply` with `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1` | **UAT** | V-1 … V-6 pass (§4.8.3): **2,591** rows with full provenance, **2,010** searchable, **581** quarantined; the pre-flight confirms the target is `sa4e_db_uat`; the header line proves `mode: APPLY` |
| **4b** | **🆕 REBUILD the HNSW graph after the backfill** (N6/G-6, §4.3): `REINDEX INDEX idx_kv_embedding_hnsw;` then `ANALYZE knowledge_vectors;` | **UAT** | the ANN arm's `EXPLAIN` shows the index scan (P-7) and the recall measured on the **rebuilt** graph is the published one. **Skipping this step publishes a pessimistic recall** (a graph built row-by-row is weaker than a bulk-built one). **⛔ G-6 (v3.0): the startup-ensure does NOT create the HNSW index any more ⇒ this step (or the equivalent `CREATE INDEX` inside the migrate / backfill script) is the OWNER of the build — it is mandatory, not optional** |
| 5 | `npm run kb:vector:drain:plan` then `npm run kb:vector:drain:apply` with **`KB_VECTOR_DRAIN_SCOPE=all`** (with `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) | **UAT** | the 244 `VECTOR_EMBEDDING` tasks are drained; 467-D-1 … 467-D-4 pass (AC-A.2). **⛔ D24/D25 (v3.1): this step is the AC-A.2 evidence and it is OUTSIDE the official measurement window (T+3)** — its report is cited **on its own**, never as the measurement artefact. **⛔ D30 (v3.2) — SUPERSEDED (v3.1), the v3.1 text kept for the trace:** *"**⛔ D25 (v3.1): the stale-text refusal applies here too** — the 2 tasks whose payload text no longer matches the entry's current text (entries **653486** / **653498**) are **NOT embedded**; they are reported as `skipped.stale_text` ⇒ the corpus becomes **2,591 + 242 = 2,833**, not 2,835 ⇒ the phase table of FV-4 must be read with that correction (the **2,835** figure is the **upper bound**: 2,591 + 244 if every payload matched)"*. **⛔ D30 (v3.2) — THE CORRECTED RULE:** the 2 stale-text tasks **ARE embedded — from the entry's CURRENT text** (§11.5.1a ST-3) ⇒ the corpus becomes **2,591 + 244 = 2,835** — the figure is **unconditional**, not an upper bound ⇒ they are reported in **`payloadStale`** + **`payloadStaleRows[]`** (**NOT** in `skipped`) ⇒ the **2 known rows (`653486` / `653498`) are the EXPECTED proof that the guard works**, not a regression. The scope stays **explicit** (`all` — the default) and the report publishes `scope` / `limit` / `candidates` / `budgetExhausted` **+** `payloadStale` / `payloadStaleRows[]` (§11.5) |
| 6 | **🆕 the re-embed pass for the 581 hash rows** (§4.6.5): `npm run kb:vector:migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1` (+ `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`), then `npm run kb:vector:drain:apply` with **`KB_VECTOR_DRAIN_SCOPE=stale`** and **`KB_VECTOR_LIMIT=1000`** | **UAT** | 467-R-1 … 467-R-5 pass: **0** stale, **2,591** searchable, **1** distinct model, **0** hash vectors in `embedding`. The re-enqueue step is a **write** ⇒ it obeys the same target guard + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`; the drain inherits the target guard of the runner. If the ONNX backend is unavailable the pass **aborts** (F-1) and never writes a hash vector. **⛔ N6 (v2.0): this step REQUIRES the migration 009 of SA4E-468** (`pending_tasks.content_hash`) ⇒ it is scheduled **after** 468's slice C and it **aborts** with `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` (zero write) if the column is absent. **⛔ D24 (v3.1) — THE SCOPE AND THE BUDGET ARE MANDATORY HERE: without `KB_VECTOR_DRAIN_SCOPE=stale` + `KB_VECTOR_LIMIT=1000` the run spends its whole 244 budget on the 244 OLD tasks (ORDER BY `created_at ASC`) ⇒ the 581 re-embed rows are never processed ⇒ the gate fails and the benchmark refuses (`KB_VECTOR_BENCH_STALE_CORPUS`)** (§11.5). **⛔ D32 (v3.2) — THE ORDER IS A PRECONDITION, NOT A HINT: the `migrate:apply` + `KB_VECTOR_REQUEUE_STALE=1` leg MUST COMPLETE **before** the `drain:apply` + `KB_VECTOR_DRAIN_SCOPE=stale` leg STARTS.** The `scope=stale` discriminator is `content_hash <> ''` ⇒ the re-enqueued tasks **do not exist** until the re-enqueue has run ⇒ a `scope=stale` drain **before** it is a **no-op** (HI-4: `candidates.stale = 0`, `claimed = 0`) ⇒ the operator would read *"the scope was processed"* while **nothing** was processed. ⇒ **the operator MUST verify the precondition with the read-only `SELECT count(*) FROM pending_tasks WHERE task_type='VECTOR_EMBEDDING' AND content_hash <> ''` = 581** (§12.5.1, FV-15) **before** the drain leg. **⛔ D31 (v3.2): the re-enqueue MUST write the hash of the SAME text it puts in the payload** (§4.6.1c RA-3/RA-4) ⇒ the 581 rows are the ones the `scope=stale` selector claims |
| 7 | `npm run kb:vector:verify` + `npm run kb:vector:verify:drift` (`KB_VECTOR_DRIFT_MEASURE=1`) + the benchmark (§9.3): `npm run kb:vector:benchmark:plan` on the corpus that already exists, then `npm run kb:vector:benchmark:apply` to **seed the 12,000-row real-ONNX corpus** and measure — the apply form needs `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1` | **UAT** | AC-A.3 / AC-A.4 / AC-A.5 pass; the gates G-1 … G-3 (§9.3) are satisfied **before** the benchmark runs; the artefact records the engine it ran on, the synthetic-data limitations (S-3 … S-7) and the **exact** `legacy_text_drift_rate` over the whole 2,010 (V-10 — **reporting-only**, ≈ 41 % expected; the pass does **not** gate). **⛔ N4 (v2.0): a run made while `staleRows > 0` is REFUSED by default** (`KB_VECTOR_BENCH_STALE_CORPUS`); it is only possible with `KB_VECTOR_BENCH_INTERIM=1`, and then the artefact is **PROVISIONAL** (`provisional: true`, `gates.g1: false`, the banner) ⇒ **it is NOT the AC-A.4/A.5 evidence** — the official artefact is the run of **step 15** (after the re-embed) |
| 8 | the **rollback drill** | **UAT** | `npm run kb:vector:rollback:apply` (with `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) restores the pre-migration state, then the migration is re-applied successfully (§12.6) — **the drill happens before prod** |
| 9 | **QA sign-off** | — | QA reviews the UAT artefacts (the migration report, the re-embed report, the benchmark, the drain report, the rollback drill) and confirms the acceptance criteria. **Prod stays untouched until this gate passes** |
| 10 | `npm run db:backup` | prod host | the prod backup exists (`backend/package.json:30`; the SM already took `backend/backups/sa4e_db_2026-12-16-10-40-49.dump`, validated: `pg_restore --list` → 672 TOC entries) |
| 11 | deploy the backend (the DDL ensure runs on startup) | prod | `008-kb-vector-ann` applied — the **`embedding` column + the provenance columns + the UNIQUE index + the operational indexes** are present (FV-3 passes); the startup ensure logs the measured `pgVersion` / `pgvectorVersion` **and** confirms the `vector` extension (⇒ `KB_VECTOR_EXTENSION_MISSING` if it is absent — G-6). **⛔ G-6 (v3.0): FV-2 does NOT apply at this step** — the **HNSW index is NOT created by the deploy** ⇒ it is created by the **migrate / backfill script** in step 12 + the **REINDEX in step 14b** ⇒ **FV-2 is checked AFTER step 14b**, not after the deploy. **⛔ N7 (v2.0): this step is a SCHEMA WRITE on prod — see the notice below** |
| 12 | `npm run kb:vector:migrate:plan` then `npm run kb:vector:migrate:apply` with `KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1` | **prod** | the pre-flight passes on **PG 16.13 + pgvector 0.8.2** **and** the target is `sa4e_db` **and** `KB_VECTOR_ALLOW_PROD=1` was given; **2,010** rows migrated + **581** quarantined; V-1 … V-6 pass |
| 13 | `npm run kb:vector:drain:plan` then `npm run kb:vector:drain:apply` with **`KB_VECTOR_DRAIN_SCOPE=all`** + `KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1` | **prod** | 467-D-1 … 467-D-4 pass (AC-A.2). **⛔ D25 (v3.1): this step makes the prod corpus 2,835 (or 2,833 with the stale-text refusal) ⇒ IF the re-measurement happens AFTER this step, the expected total is 2,835 and the measured corpus is 14,835 — see the phase table of FV-4**. **⛔ D30 (v3.2) — SUPERSEDED (v3.1), the v3.1 text kept for the trace:** *"(or 2,833 with the stale-text refusal)"*. **⛔ D30 (v3.2) — THE CORRECTED RULE:** the prod corpus after this step is **2,835** — **unconditional** (the 2 stale-text tasks are embedded from the **current** text, §11.5.1a ST-3) ⇒ the expected total is **2,835** and the measured corpus is **14,835** |
| 14 | **🆕 the re-embed pass on prod** (§4.6.5): `npm run kb:vector:migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1` + `KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`, then `npm run kb:vector:drain:apply` with **`KB_VECTOR_DRAIN_SCOPE=stale`** and **`KB_VECTOR_LIMIT=1000`** | **prod** | 467-R-1 … 467-R-5 pass: **2,591** searchable in one space, **0** stale. The same abort rules apply (F-1 … F-4) **and the same scope/budget rules apply** (D24, §11.5) — the prod re-embed has the **identical** failure mode as the UAT one (the default 244 budget would spend itself on the old tasks). **⛔ D32 (v3.2) — THE ORDER IS A PRECONDITION HERE TOO: the `migrate:apply` + `KB_VECTOR_REQUEUE_STALE=1` leg MUST COMPLETE before the `drain:apply` + `KB_VECTOR_DRAIN_SCOPE=stale` leg STARTS** (§12.5.1); the read-only precondition check (`SELECT count(*) … WHERE content_hash <> ''` = 581) is performed on prod **before** the drain leg |
| **14b** | **🆕 REBUILD the HNSW graph on prod after the backfill + the re-embed** (N6/N7/G-6, §4.3): `REINDEX INDEX idx_kv_embedding_hnsw;` then `ANALYZE knowledge_vectors;` | **prod** | the ANN arm's `EXPLAIN` shows the index scan (P-7) and the recall measured on the **rebuilt** graph is the published one. **Mandatory**: the index is **not** created by the startup-ensure any more (G-6) ⇒ the graph is built by the migrate / backfill script ⇒ **without the `REINDEX` after the last batch the graph stays weak** ⇒ the published recall is pessimistic and not comparable with a bulk-built index. **⛔ G-6 (v3.0) — THE SM GATE ON THIS STEP (all three conditions must hold before it runs): (a) a VALIDATED prod backup** (`npm run db:backup` + `pg_restore --list` succeeds) · **(b) a maintenance window** · **(c) an operational notice** to the consumers of `knowledge_vectors`. **The step is executed by the operator (or by the migrate / backfill script), never implicitly by the deploy** |
| 15 | **🆕 re-measure after the re-embed** | **prod** | the stats endpoint reports `stale_vectors = 0`; the corpus composition is re-read: **2,591** ONNX rows + up to **244** live = up to **2,835**. **⛔ D25 (v3.1): the expected total is PER PHASE** — it is **2,591** when the 244-drain has **not** run inside the window (the T+3 case) and **2,835** when it has (the prod case, where step 13 precedes step 15) ⇒ the run publishes **which phase** it measured and the **measured** searchable total — never a hardcoded figure. The AC-A.4/A.5 numbers are **re-measured** on the normalised corpus — the pre-re-embed numbers are **not** reported. **This run (after the re-embed, on the rebuilt graph) is the OFFICIAL artefact of AC-A.4 / AC-A.5** (N4, P-9): it MUST follow P-1 … P-9 in full and MUST carry `provisional: false`. The `legacy_text_drift_rate` (V-10) is measured on the **whole 2,010** and **reported** (AC-A.1c) — it **never blocks** the rollout. **⛔ S-1 / D19 (v3.1): the verification artefact (T+3-6) MUST carry V-6′ (the criterion of §4.8.3.1) — an artefact produced under the withdrawn V-6 is NOT evidence** |
| 16 | `GET /api/v1/kb/vector/stats` + `/health` | prod | FV-8 passes |

**⛔ G-7 (v3.0) — THE OFFICIAL AC MEASUREMENT CHAIN (T+3). The EXACT command sequence of the official run.**

> **The role of T+3.** Steps 1 – 16 above are the **rollout** plan. **T+3** is the **single official measurement** that produces the artefact which signs **AC-A.4** (the latency ratio) and **AC-A.5** (the recall@10). It is run **on the UAT** (`sa4e_db_uat`), on the **normalised corpus** (after the re-embed), under the **binding protocol P-1 … P-9** (§9.3.1) **including the v3.0 additions P-4a / P-6a / P-8a**.
>
> **⛔ THE ORDERING CONSTRAINT (hard): T+3 runs AFTER slice C of SA4E-468.** The re-enqueue (R-2, §4.6.5) writes `pending_tasks.content_hash` and the drain relies on `next_attempt_at` — both are delivered by the **migration 009 of 468** ⇒ running T+3 before 468's slice C makes the re-enqueue **abort** with `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` (zero write, G-1) and the corpus stays **mixed** ⇒ the measurement would be meaningless (and the benchmark would refuse it with `KB_VECTOR_BENCH_STALE_CORPUS`). **⇒ T+3 is scheduled after 468's slice C** (SM decision 7; §5.6.5, §12.5 step 6).
>
> **The CLI contract (K1 / K2 / K3) applies to every command below:** the commands are the **`npm run <alias>`** forms — **never** `npm run <script> -- --flag` (the npm ≥ 11.12.0 bug, §4.8.1) and **never** an ad-hoc flag: the mode is carried by the **alias** (PLAN vs APPLY) and the guards by the **environment variables**.
>
> | # | Step | The command (verbatim) | The environment / the mode | The gate |
> |---|------|------------------------|---------------------------|---------|
> | **T+3-1** | the **pre-flight** on the UAT | `npm run db:uat:info` | the DevOps script (it reads the credentials from `backend/.code-intel/database.json`) | **PG 16.13** · **pgvector 0.8.2** · the `vector` extension **present** (G-6: the startup-ensure no longer creates it ⇒ a missing extension is an **operator / DBA** action, out-of-band) · the target is `sa4e_db_uat` |
> | **T+3-2** | **normalise the corpus** — the migration | `npm run kb:vector:migrate:plan` then `npm run kb:vector:migrate:apply` | `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1` (the apply form) | `scanned = migrated + skipped + mismatch`; **2,010** migrated · **581** quarantined (`needs_reindex = true`) |
> | **T+3-3** | **re-embed the 581** (the canonical drain path) | `npm run kb:vector:migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1`, then `npm run kb:vector:drain:apply` with **`KB_VECTOR_DRAIN_SCOPE=stale`** and **`KB_VECTOR_LIMIT=1000`** | `KB_VECTOR_REQUEUE_STALE=1` · `KB_VECTOR_DRAIN_SCOPE=stale` · **`KB_VECTOR_LIMIT=1000`** · `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1` | the re-enqueue **aborts** (`KB_VECTOR_CONTENT_HASH_COLUMN_MISSING`, zero write) if 468's slice C has not landed (G-1) — ⇒ **T+3 must be after 468's slice C**. After the drain: **0** stale · **2,591** searchable · **1** distinct model · **0** hash vectors in `embedding` (467-R-1 … R-5). **⛔ D24 (v3.1): the scope and the budget are PART OF THE COMMAND** — without `KB_VECTOR_DRAIN_SCOPE=stale` the drain claims the 244 OLD tasks first (`ORDER BY created_at ASC`) and spends the whole budget on them ⇒ the 581 re-embed rows are never processed ⇒ the gate fails and the benchmark refuses. **⛔ D25 (v3.1): the drain report MUST show `scope: "stale"`, `candidates.stale: 581`, `candidates.all: 825`, `budgetExhausted: false`** — a `budgetExhausted: true` ⇒ the gate is **NOT** satisfied. **⛔ D32 (v3.2) — THE ORDER IS A PRECONDITION OF THIS STEP: the `migrate:apply` + `KB_VECTOR_REQUEUE_STALE=1` leg MUST COMPLETE before the `drain:apply` + `KB_VECTOR_DRAIN_SCOPE=stale` leg STARTS** (§12.5.1). The **read-only** precondition check — `SELECT count(*) FROM pending_tasks WHERE task_type='VECTOR_EMBEDDING' AND content_hash <> ''` = **581** — is executed **between** the two legs (it is **0** on the current corpus ⇒ the 581 re-enqueued tasks **do not exist yet** ⇒ they are the **expected result** of the re-enqueue). **A `scope=stale` report with `candidates.stale: 0` ⇒ the re-enqueue did NOT run ⇒ the leg is a NO-OP and MUST NOT be cited as evidence** |
> | **T+3-4** | **rebuild the HNSW graph AFTER the backfill** + refresh the statistics | `REINDEX INDEX idx_kv_embedding_hnsw;` then `ANALYZE knowledge_vectors;` | executed by the operator on the UAT through the standard connection (`DATABASE_URL` / the `db:uat:*` credential resolution — **no hardcoded host / port / password**) | the ANN arm's `EXPLAIN` shows the index scan (P-6a / P-7). **Skipping this step publishes a pessimistic recall** (a graph filled row-by-row is weaker than a bulk-built one) — §4.3's DDL order (G-6: the **migrate / backfill script** owns the build, the startup-ensure does **not**) |
> | **T+3-5** | **the official measurement** — seed **12,000** synthetic chunks with the **REAL ONNX backend** + measure | `npm run kb:vector:benchmark:apply` | `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1` · **⛔ `KB_VECTOR_BENCH_INTERIM` MUST **NOT** BE SET** | **⛔ D25 (v3.1) — THE MEASUREMENT WINDOW IS DEFINED: it contains ONLY the 581 re-embed tasks (the 244-drain is a SEPARATE step, outside the window).** ⇒ the corpus of the official window = **2,591** (real, after the re-embed) + **12,000** (synthetic, recipe A, **PRNG seed `20261216`** fixed) = **14,591** searchable rows, and **`KB_VECTOR_EXPECTED_TOTAL = 2,591`** for the verification of T+3-6. **If the drain of the 244 has ALREADY run before this step ⇒ `KB_VECTOR_EXPECTED_TOTAL = 2,835` and the corpus = 14,835** (the recomputation rule of FV-4). **In every case the artefact publishes the MEASURED values** — `corpus.seededRows` + the measured searchable total — **never a hardcoded "14,591"**. The artefact publishes **`corpus.seededRows = 12000`** and **`corpus.cleanedUp`** (G-3). **The benchmark REFUSES** (`KB_VECTOR_BENCH_STALE_CORPUS`, exit ≠ 0, no measurement published) unless **G-1** passes (`staleRows = 0`) — with `KB_VECTOR_BENCH_INTERIM` **unset** there is **no** provisional escape ⇒ the official run either measures a clean corpus or it does not run at all |
> | **T+3-6** | the **verification** + the **EXPLAIN of the REAL query shape** | `npm run kb:vector:verify` (and the EXPLAIN capture of T+3-7) with **`KB_VECTOR_EXPECTED_TOTAL`** set to the phase value (**2,591** in the T+3 window) | read-only | V-1 … V-11 pass; **V-7** reads the **M4** `explain` schema (`explain.ann.usesIndex` + `explain.exact.usesSeqScan`) and **rejects** a legacy artefact with `KB_VECTOR_V7_PROOF_INVALID` (G-3). **⛔ S-1 / D19 (v3.1): the verification MUST carry **V-6′** (§4.8.3.1) — `r_s`, `r_pop`, `toleranceBand{lower,upper}`, `p05`, `p50`, `scores[]`, `criterion`, `driftInvariant: true` and **`population{filter,count}` for BOTH V-6′ and V-10** (D26).** The **same run** must measure the V-10 `driftedRate` over the **same pinned population** (2,010) ⇒ part (b) of V-6′ is computable in one run. **⛔ S-6 (v3.1): the V-7 reader resolves its artefact through `KB_VECTOR_V7_ARTIFACT` (or the canonical name) and publishes `v7.artifactPath`.** **⛔ S-1 (v3.1): this step MUST be re-run** — an artefact produced under the withdrawn V-6 is **not evidence** ⇒ **T+3-5 → T+3-6 → T+3-7 are a CHAIN** and **AC-A.4/A.5 may not be signed with an artefact produced before the re-issue**. **⛔ D33 (v3.3) — the V-6′ contract of this step is EXTENDED (the field list is now the v3.3 one):** the artefact MUST ALSO publish **`p05_pop`**, **`p50_pop`**, **`populationPercentiles {p05,p50,min,max,mean,method,count}`**, **`absoluteFloor`**, **`floorMargin`**, **`relativeFloor`**, **`partA.absolutePassed`**, **`partA.relativePassed`**, **`partB.antiCollapseMedian`**, **`partB.antiCollapsePassed`** — and the **criterion string** MUST name `0,30`, `0,10`, `0,90`, `0,95`, `0,20`, `1,96` and **MUST NOT** contain `0,60` (§4.8.3.1, §4.8.3.2 D33-3 / D33-8). **⛔ D33 (v3.3) — THIS STEP MUST BE RE-RUN AGAIN (the second re-issue):** the artefact of **2026-12-17** (`failed: ["V-6-prime"]`, produced under the **withdrawn** v3.1 criterion) is **engineering data only** ⇒ after the DEV batch of §4.8.3.2 lands, T+3-6 MUST be re-run ⇒ the **new** artefact MUST carry **`failed: []`** **and** **`notMeasured: []`** ⇒ **only then** may AC-A.1 / AC-A.4 / AC-A.5 be signed |
> | **T+3-7** | **capture the EXPLAIN of the REAL query shape — with the `JOIN knowledge_entries`** | the `EXPLAIN (ANALYZE, BUFFERS)` of the **`KbVectorStore.annSearch`** shape (`JOIN knowledge_entries … WHERE v.embedding IS NOT NULL AND v.needs_reindex = false AND v.dimensions = $n AND v.model = $m ORDER BY v.embedding <=> $q LIMIT 10` — `backend/src/modules/memory/vector/vector-store.ts:108-132`), executed **in the SAME run** on the **≥ 10,000-row** corpus | the same connection / the same session as the measurement | **⛔ C-A.3-2 (§15.1a)**: the plan MUST contain **`Index Scan using idx_kv_embedding_hnsw`** and MUST NOT contain **`Seq Scan on knowledge_vectors`**. **A single-table EXPLAIN is NOT sufficient** — the currently stored EXPLAIN is a single-table plan (no JOIN) ⇒ it does **not** satisfy C-A.3-2 ⇒ it MUST be **re-captured in the T+3 run** |
> | **T+3-8** | **the query sets** | the same `npm run kb:vector:benchmark:apply` run | — | **QS-A** (200 **synthetic held-out** texts → the **latency verdict**) **and** **QS-B** (200 **real** queries, stratified by `type` → the **ranking agreement only**, `notMeaningful: true` for the latency figures) — §9.3.3 |
> | **T+3-9** | **the cleanup (or the explicit keep-seed)** | the cleanup performed by the same apply run (or the operator keeps the seed) | — | the artefact states **which** of the two happened: **`corpus.cleanedUp = true`** (the seeded rows were removed) **or `corpus.cleanedUp = false`** (the seed was **kept**) — the value is **mandatory** (G-3) |
> | **T+3-10** | the **verdict** | read from the artefact of T+3-5 | — | see the thresholds table below |
>
> **The thresholds of the official run (T+3-10) — ALL of them must hold.**
>
> | # | Threshold | Value |
> |---|-----------|-------|
> | 1 | **`ratio_net`** at the **selected** `ef_search` | **≥ 5×** — the `ef_search` is the **smallest** swept value that satisfies **both** recall conditions (below) |
> | 2 | **`recall@10`** (mean, QS-A) | **≥ 0,95** |
> | 3 | the **per-query minimum** recall | **≥ 0,80** (no single query below 0,80) |
> | 4 | the **bootstrap 95 % CI** of `ratio_net` | the **lower bound ≥ 4,0×** |
> | 5 | the **co-primary** server-side ratio (P-8a, G-4) | published; it is **read** by the reviewer — a verdict resting on the client-side ratio alone is a **weak verdict** and MUST be reported as such |
> | 6 | the **plan shape** | `explain.ann.usesIndex === true` **and** `explain.exact.usesSeqScan === true`, published **per swept `ef`** (P-6a) |
> | 7 | the **admissibility** of the artefact | `gates.passed === true` **and** `provisional === false` **and** `staleRows === 0` (the evidence-acceptance rule of §9.3.4, G-3) **and** — **⛔ D33 (v3.3)** — the verification artefact's **`failed[]` does NOT contain `"V-6-prime"`** and its **`notMeasured[]` does NOT contain `"V-6-prime"`** (a `failed: ["V-6-prime"]` artefact ⇒ **not admissible** ⇒ AC-A.1 / AC-A.4 / AC-A.5 stay **unsigned**) |
>
> **⛔ THE ESCAPE CLAUSE (only when the official run is still < 5×).** The escape clause of §9.3.5 applies **only** to a run that followed **P-1 … P-9 in full** (including P-4a / P-6a / P-8a) on the **≥ 10,000-row** corpus. The report **MUST** then contain **all three**:
>
> | # | Mandatory content | Detail |
> |---|-------------------|--------|
> | **(i)** | **a QUANTIFIED reason** | the **measured** numbers that show it: the **corpus size** (**the MEASURED searchable total + `corpus.seededRows`** — in the T+3 window that is 14,591; **if the 244-drain has already run it is 14,835** — the figure quoted MUST be the **measured** one, never a hardcoded constant) · the **vector width** (384 × float32) · the **`ef_search`** · the **`p95_raw`** and **`p95_net`** of **both** arms · the **server-side `Execution Time`** of **both** arms · the **bootstrap CI** · the **plan shape** (per `ef`). The reason is **quantified, not asserted** — *"the exact arm's `Seq Scan` over 14,591 × 384 float32 rows is served from the shared buffer cache (0,3 ms) while the ANN arm pays the `SET LOCAL` + the plan-cache lookup (1,2 ms) ⇒ the ratio is capped at ≈ 4,8×"*. **"The index is slow" is NOT an acceptable quantified reason** |
> | **(ii)** | **the CONCRETE alternative** | **seed 100,000 chunks with the REAL ONNX backend** (the same recipe A, the same seeded PRNG) **on the UAT**, with the **same protocol P-1 … P-9**, and the **same thresholds**: **`ratio_net` ≥ 5×** · **`recall@10` ≥ 0,95** · the **per-query minimum ≥ 0,80** · the **bootstrap 95 % CI lower bound ≥ 4,0×**. **The cost** (measured basis, §9.3.5): **≈ 67 minutes** of CPU inference (100,000 × ≈ 40 ms) + **≈ 154 MB** of vectors + **≈ 55 MB** of HNSW ⇒ an **offline, UAT-only, one-off** exercise — it is **not** part of the ticket's default path |
> | **(iii)** | **the EXPLICIT limits** | what the measurement does **not** prove: the corpus is **synthetic** (the real part is 2,591 rows) · the corpus size vs the **production corpus of 34k+** entries · **single-machine / single-tenant** conditions · a **warm** cache · the **held-out** query set · the QS-B latency figures are **`notMeaningful`** (ranking only) |
>
> **⇒ the SM's recommendation (from the TA review round 2), binding on the operator: measure ONCE on the 12,000-row corpus. If `ratio_net < 5×`, go STRAIGHT to the 100,000-row alternative — do NOT re-measure at the same scale.** A second measurement at 12k would only re-sample the same protocol floor; the escape clause's alternative is the **only** next step that can change the verdict.
>
> **The artefact of T+3 is the OFFICIAL artefact of AC-A.4 / AC-A.5** (P-9). Any other artefact — including the interim ones of §9.3.4 and the legacy `kb-vector-benchmark-apply.report.json` — is **engineering data only** (the evidence-acceptance rule, G-3).

**Stop conditions.** The operator aborts (and does not continue to the next step) if: the pre-flight fails (§4.8.2.1 — in particular a missing `vector` extension, an old `extversion`, or a target database that is neither `sa4e_db_uat` nor an explicitly allowed prod); the dry-run report shows `mismatch > 0` **or** a `skipped` count that is not explainable by the known 581 hash rows; **⛔ S-1 / D19 (v3.1): V-2, V-5 or V-6′ fails** (the withdrawn **V-6** is no longer a stop condition — it is superseded by **V-6′**, §4.8.3.1); the migration exceeds 10 minutes; `pg_try_advisory_lock` returns false; the **re-embed pass aborts** (§4.6.5 — the `backendKind !== 'onnx'` guard, F-2 … F-4) or leaves `needs_reindex > 0`; the benchmark's gates G-1 … G-3 fail (§9.3); or **QA has not signed off** (step 9) before any prod step. **⛔ G-7 (v3.0) — two more stop conditions for T+3:** the benchmark **refuses** with `KB_VECTOR_BENCH_STALE_CORPUS` (⇒ `staleRows > 0` — the re-embed has not completed) and the re-enqueue **aborts** with `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` (⇒ 468's slice C has not landed) ⇒ in both cases the operator **does not** set `KB_VECTOR_BENCH_INTERIM` to work around it: a provisional artefact **never** signs an AC (G-3). **⛔ D24 (v3.1) — three more stop conditions for T+3:** (a) the drain report shows **`scope ≠ "stale"`** in T+3-3 ⇒ the run did not do what the step says ⇒ **abort**; (b) the drain report shows **`budgetExhausted: true`** ⇒ the scope was not exhausted ⇒ the 581 re-embed rows are **not** all processed ⇒ **abort**; (c) the drain **aborts** with `KB_VECTOR_DRAIN_SCOPE_INVALID` / `KB_VECTOR_DRAIN_BUDGET_INVALID` ⇒ **zero-write abort** ⇒ fix the command and re-run. **⛔ D26 (v3.1) — one more:** the V-6′ and V-10 populations **must** report the **same** `count` (2,010) ⇒ if they differ ⇒ V-6′ is **not measured** ⇒ **abort** (do not sign AC-A.4/A.5 with it). **⛔ D33 (v3.3) — two more for T+3:** (a) the verification artefact carries **`failed: ["V-6-prime"]`** ⇒ the artefact is **NOT ADMISSIBLE** (the evidence-acceptance rule of §9.3.4, G-3) ⇒ **AC-A.1 / AC-A.4 / AC-A.5 MUST stay UNSIGNED** ⇒ the operator **does not** sign it and **does not** work around it (no `KB_VECTOR_BENCH_INTERIM` escape, no re-run with a narrowed or widened population, no manual override) — the **only** remedy is the DEV batch of §4.8.3.2 followed by a **re-run** of the T+3-5 → T+3-6 → T+3-7 chain; (b) the V-6′ block is **missing** the **population percentiles** (`p05_pop` / `p50_pop`) **or** the two `population.count` values **differ** ⇒ V-6′ is **`passed: null` / "not measured"** ⇒ **abort** (the D26 rule, **extended** to the v3.3 fields) ⇒ the artefact **never** enters `failed[]` for a *not-measured* case (F-9/F-10 untouched).

> **⛔ N7 (v2.0) — THE PROD DEPLOY IS **NOT** A ZERO-WRITE DEPLOYMENT.** The startup hook `ensureKbVectorSchema()` (`backend/src/database/migration/kb-vector-schema-ensure.ts:19`, which invokes `migrate008KbVectorAnn`) runs the DDL of §4.3 **automatically on every backend start** ⇒ **deploying the backend image on prod applies a schema change to `sa4e_db`**: the `embedding` column (and the other provenance columns) are added to `knowledge_vectors`, the **UNIQUE index** and the **operational indexes** are created — i.e. the deploy itself performs a **DDL write** on the prod database, **before** any operator-run script and **without** the `KB_VECTOR_ALLOW_WRITE` / `KB_VECTOR_BACKUP_VERIFIED` guards of the scripts (those guards protect the **scripts**, not the startup ensure). **⛔ G-6 (v3.0) — the deploy still adds the columns / the provenance columns to prod; what it no longer does is (a) create the `vector` extension (⇒ `KB_VECTOR_EXTENSION_MISSING` if it is absent) and (b) create the HNSW index (⇒ the index is built / rebuilt by the migrate / backfill script, in the DDL order of §4.3).** ⇒ **the deploy is NOT zero-write, and it never was** — the v3.0 change moves two statements out of it, it does not turn the deploy into a read-only operation.
>
> | # | Consequence | Required handling |
> |---|-------------|-------------------|
> | 1 | the prod deploy is **not** rollback-safe by "just redeploy the previous image" — the new columns / the index **stay** in the schema (the previous image ignores them, so the application keeps working, but the schema has changed) | the **rollback** of the schema is the explicit `npm run kb:vector:rollback:apply` of §4.8.4 / §12.6 — **not** the redeploy |
> | 2 | the DDL takes a short **`ACCESS EXCLUSIVE`** lock on `knowledge_vectors` (the table has 0 rows today ⇒ the lock is instantaneous; but the `CREATE INDEX` on a populated table would not be) | the deploy must be scheduled so that the lock window does not collide with a traffic peak |
> | 3 | a failed / half-applied startup ensure leaves the schema partially migrated | the DDL of §4.3 is **idempotent** (`IF NOT EXISTS` / `IF EXISTS` everywhere) ⇒ a restart re-applies it safely; the **pre-flight of the scripts** re-verifies the engine before any data write |
> | 4 | the deploy **precedes** the prod backfill ⇒ (G-6, v3.0) the startup-ensure **does not create the HNSW index** ⇒ the index is created / rebuilt **by the migrate / backfill script**, in the DDL order of §4.3 (*columns → backfill → build / REINDEX the HNSW index → `ANALYZE`*) ⇒ the graph is **bulk-built**, never filled row-by-row | the **build / REINDEX after the backfill** is therefore **mandatory** in prod as well — §4.3's order and the steps **4b / 14b** of §12.5 (N6 / G-6), **gated by the SM** (a validated backup + a maintenance window + an operational notice) |
> | 5 | the deploy is **outside** the script-level write guards | ⇒ a **validated prod backup** (step 10) is a **pre-condition of the deploy**, not only of the scripts; the backup must be **validated** (`pg_restore --list`) before the image is rolled out |
>
> ⇒ **The prod rollout therefore requires (a) a validated prod backup, (b) a maintenance window / an operational notice for the schema change, (c) the REINDEX step after the backfill, and (d) an explicit SM gate.** These requirements are **carried into the DPG** (DevOps) and into the risk register (§14.1, R-17). **The ticket does NOT change the startup-ensure behaviour** (making the ensure opt-in would be a repo-wide behavioural change owned by another ticket) ⇒ the risk is **managed**, not removed.

> **The text-drift rate is NOT a stop condition.** V-10 (`legacy_text_drift_rate`) is **reporting-only** — a high drift rate does **not** stop the rollout and does **not** block AC-A.1 / AC-A.4 / AC-A.5 (SM decision 2026-12-16 ~15:40; §9.3 S-7, AC-A.1c).

> **Why this order is safe.** The UAT is a **separate database on the same server** ⇒ the migration, the drain, the **re-embed**, the benchmark **and the rollback drill** can all be executed at full fidelity (real engine, real corpus size, real plan shapes) with **zero** risk to prod's data. Only the final steps touch prod, and they are gated on QA's sign-off.

#### 12.5.1 The ORDER of the re-enqueue and the stale drain — a PRECONDITION (v3.2 — D32)

> **⛔ D32 (v3.2) — WHY THIS SUBSECTION EXISTS.** The v3.1 §12.5 step 6 wrote the re-enqueue and the stale drain as **one step** (`migrate:apply` … **then** `drain:apply`), and the T+3-3 row repeated the same shape. The **order was implied but never stated as a requirement** ⇒ a reader (or an operator) could satisfy the *text* of the step while running the legs in the **wrong order** ⇒ and the failure is **silent**, because the wrong order produces a **legitimate-looking** report.

**The measured evidence (read-only, UAT `sa4e_db_uat`, 2026-12-17).**

| Measurement | Value | Meaning |
|-------------|-------|---------|
| `SELECT count(*) FROM pending_tasks WHERE task_type='VECTOR_EMBEDDING' AND content_hash <> ''` | **0** | the **581** re-enqueued tasks **DO NOT EXIST YET** — they are the **expected result** of `requeueStale`, which runs when `migrate:apply` carries `KB_VECTOR_REQUEUE_STALE=1` |
| the 244 old tasks | `content_hash = ''` (**244/244**) | the `scope=stale` discriminator (`content_hash <> ''`, §11.5 SC-3) selects **none** of them |
| ⇒ a `scope=stale` drain **before** the re-enqueue | **`candidates.stale = 0`**, `claimed = 0`, `budgetExhausted = false` | a **no-op** (HI-4) ⇒ the report **looks** like a successful run of the stale scope while **nothing** was processed |

**The normative rules (v3.2).**

| # | Rule | Detail |
|---|------|--------|
| **OR-1** | **the order is a HARD PRECONDITION** | `npm run kb:vector:migrate:apply` with **`KB_VECTOR_REQUEUE_STALE=1`** **MUST COMPLETE** before `npm run kb:vector:drain:apply` with **`KB_VECTOR_DRAIN_SCOPE=stale`** **+ `KB_VECTOR_LIMIT=1000`** **STARTS**. This applies to the **UAT step 6**, the **prod step 14** and the **T+3-3** leg of the official chain. It is a **precondition**, **not** a recommendation and **not** a "best practice" |
| **OR-2** | **the precondition is VERIFIABLE with ONE read-only SELECT** | between the two legs the operator runs: `SELECT count(*) FROM pending_tasks WHERE task_type='VECTOR_EMBEDDING' AND content_hash <> ''` ⇒ the expected value is **581**. The check is **read-only** ⇒ it can be run **before** the drain leg without any write ⇒ **the precondition never costs a write** |
| **OR-3** | **the no-op signature** | a `scope=stale` run that reports **`candidates.stale = 0`** ⇒ the re-enqueue has **not** happened ⇒ the run is a **no-op** ⇒ it **MUST NOT** be cited as evidence for anything (AC-A.1b, 467-R-1 … R-5, the T+3-3 gate) ⇒ the operator re-runs the re-enqueue leg and repeats the precondition check. **The drain itself does NOT fail** — HI-4 (v3.1) stays as it is: a `scope=stale` run on an empty scope is a **no-op, not a failure** |
| **OR-4** | **the T+3-3 stop condition** | the T+3-3 leg is **NOT** satisfied unless the drain report shows **`scope: "stale"`** AND **`candidates.stale: 581`** AND **`budgetExhausted: false`** (§12.5) ⇒ **`candidates.stale: 0` is a new stop condition** for T+3: the operator **stops**, re-runs the re-enqueue, and re-checks OR-2. **A provisional / interim artefact is never produced for this** |
| **OR-5** | **the report carries the evidence** | the stale drain's report publishes **`scope`** and **`candidates{all, stale}`** (§11.5) ⇒ the two numbers are **the proof** that the scope was really selected — the reader does not have to infer it from the row counts |

> **Why this is a LOW finding, not a MAJOR one.** The order was already the *de facto* sequence (the v3.1 step 6 and the T+3-3 row both list the re-enqueue first) ⇒ the **documented** behaviour was already correct ⇒ the defect is one of **explicitness** (a reader could run the legs in the wrong order) and of **observability** (the wrong order produces a report that looks fine). ⇒ **D32 adds the precondition, the verifiable check and the stop condition** — it changes **no** command, **no** threshold and **no** acceptance criterion.

### 12.6 Rollback strategy

| Layer | Rollback | Data impact |
|-------|----------|-------------|
| Application code | redeploy the previous backend image | none |
| **The scoped row cleanup** (N2, §4.8.4.1) | it is **part of** `npm run kb:vector:rollback:apply` — it is **not** a separate command and it is **not** reversible by the DDL alone | deletes **only** the rows whose `provenance_source ∈ {legacy_bytea_converted, legacy_bytea_hash_space, onnx_reembed, benchmark_seed}`; the `live_onnx` / `live_hash` rows are **preserved**; when an out-of-ticket row is present the rollback **refuses** (exit ≠ 0, `KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT`, **zero writes**) unless `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1` is set. The report carries `preservedLiveRows` + `deletedBySource` |
| DDL | `npm run kb:vector:rollback:apply` (with `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) (§4.8.4) | drops the ANN column + the provenance columns + the HNSW index. The pre-existing bytea columns are untouched, so the pre-migration state is restorable by re-running the migration |
| The UNIQUE index | **not rolled back** | it fixes a latent PG bug (D-2) and is required by the existing upsert |
| The drain | the drain only **writes** vectors and **completes/ dead-letters** tasks | the 244 tasks cannot be "un-completed"; re-running `processVectorEmbeddingTask` is idempotent (UPSERT) |

### 12.7 Feature flags

| Flag | Default | Effect |
|------|---------|--------|
| `KB_VECTOR_ANN_ENABLED` | **true** | when false, the read path uses the exact-scan strategy exclusively (an emergency escape hatch if the ANN path misbehaves in production). The flag is read at call time; it does not require a redeploy |
| `KB_VECTOR_ALLOW_WRITE` | unset | guards every **APPLY** mode (§4.8.2) |

No other flag is introduced, and no flag changes the default behaviour of an existing feature.

---

## 13. E2E Test Architecture

### 13.1 Framework & language

| Aspect | Choice | Evidence |
|--------|--------|----------|
| Language | **TypeScript** (strict ESM) — all test code MUST be TypeScript so it shares the source types and utilities | `backend/package.json:9` |
| E2E-API runner | **vitest** (`vitest run --config vitest.e2e.config.ts`) | `backend/package.json:24` |
| E2E-UI runner | **Playwright** (`npx playwright test`) | `backend/package.json:25` |
| Integration runner | vitest (`vitest run tests/integration/`) | `backend/package.json:22` |
| Unit runner | vitest (`vitest run src/`) | `backend/package.json:18` |
| API client | `fetch` against the running server (the E2E server is a real process, not an in-process app) | `backend/tests/e2e/setup/global-setup.ts:47-62` |

> **No UI is added by 467** (§12.3). The E2E-UI layer is therefore **not applicable** to this ticket; the equivalent evidence is the API transcript (§12.2 E-1 … E-5).

### 13.2 Test structure (existing layout, unchanged by 467)

| Layer | Location | Runner |
|-------|----------|--------|
| Unit | `backend/src/**/*.test.ts` (colocated) and `backend/src/**/__tests__/*.test.ts` | vitest |
| Integration | `backend/tests/integration/*.it.test.ts` | vitest |
| Contract | `backend/tests/contract/` | vitest |
| E2E-API | `backend/tests/e2e/*.e2e.test.ts` | vitest (`vitest.e2e.config.ts`) |
| E2E-UI | `backend/tests/e2e/*.ui.test.ts` | Playwright |
| Test data | `backend/tests/testdata/` | — |

**New files for 467 (all inside the 467-owned paths, §5.6.1):**

| File | Layer |
|------|-------|
| `backend/src/modules/memory/vector/__tests__/bytea-to-vector.test.ts` | unit |
| `backend/src/modules/memory/vector/__tests__/provenance.test.ts` | unit |
| `backend/src/modules/memory/vector/__tests__/vector-store.test.ts` | unit (with a fake adapter) |
| `backend/src/modules/memory/vector/__tests__/vector-search.test.ts` | unit (ANN vs fallback, degradation flag) |
| `backend/src/modules/memory/vector/__tests__/vector-drain.test.ts` | unit (drain report, dead-letter delegation) |
| `backend/src/modules/memory/vector/__tests__/vector-migrate.it.test.ts` | integration |
| `backend/src/modules/memory/vector/__tests__/kb-ann-search.it.test.ts` | integration (real PG + pgvector) |
| `backend/tests/e2e/kb-vector-store.e2e.test.ts` | E2E-API |

### 13.3 Reusable components

| Component | Location | What it gives 467 |
|-----------|----------|------------------|
| E2E global setup | `backend/tests/e2e/setup/global-setup.ts:35-78` | creates an isolated temp data dir, picks a free port, spawns `npx tsx src/index.ts` with `CODE_INTEL_DATA_DIR` / `CODE_INTEL_WORKSPACE` / `CODE_INTEL_PORT` / `ADMIN_INITIAL_PASSWORD`, and waits for `/health` |
| E2E config / env | `backend/tests/e2e/setup/e2e-config.ts`, `env-setup.ts` | the base URL, the port file and the admin credentials |
| Admin API fixtures | `backend/tests/e2e/admin-api/fixtures.ts` | the login / JWT helpers used by the admin E2E suites |
| MCP API helpers | `backend/tests/e2e/mcp-api.helpers.ts` | the JSON-RPC request helpers |
| Integration helpers | `backend/tests/integration/helpers.ts` | the shared integration bootstrap |
| PG integration pattern | `backend/tests/integration/pg-memory.test.ts` | **Testcontainers PostgreSQL + an inline schema DDL** — the pattern 467 uses to prove the migration and the ANN query against a real PG with pgvector. **The Testcontainers image MUST be a pgvector image** (`pgvector/pgvector:pg16`) — the plain `postgres:15-alpine` used by the repo compose has **no** `vector` extension, so the DDL would abort at `CREATE EXTENSION`. The container is the **hermetic/CI fallback**; the **primary** PG target for the integration evidence is the UAT database `sa4e_db_uat` (§9.3 T-1…T-5), selected through `TEST_PG_URL` / `DATABASE_URL` |
| Multi-tenant fixtures | `backend/tests/e2e/multi-tenant.fixtures.ts` | not used by 467 (no tenant isolation change) |

> **Important constraint for 467.** The E2E global setup boots the backend with an **isolated temp dir** and no `DATABASE_URL`, so the E2E suite runs on **SQLite**. Therefore:
> - the **ANN** behaviour can only be proven in the **integration** layer against a real PostgreSQL with pgvector — the **UAT database `sa4e_db_uat`** (the same server as prod ⇒ true parity) or, when the UAT is not reachable (CI without access to the prod host), a **Testcontainers pgvector image** — that is where AC-A.3 / AC-A.5 / AC-A.7 belong;
> - the **E2E-API** layer proves the endpoints exist, are authenticated, and degrade correctly (AC-A.6) — and it must assert `mode: "exact_scan_fallback"` on SQLite, which is the *correct* behaviour for that engine.

### 13.4 E2E-API test design for the vector store

**File:** `backend/tests/e2e/kb-vector-store.e2e.test.ts`

| # | Test case | Assertion | AC |
|---|-----------|-----------|-----|
| E-1 | `GET /api/v1/kb/vector/stats` without a JWT | `401` | §6.1 |
| E-2 | `GET /api/v1/kb/vector/stats` with an admin JWT | `200`; the body matches the `{ data, error }` envelope; `data.engine` is present; `data.vectors.totalRows` is a number | AC-A.1, AC-A.3 |
| E-3 | `GET /api/v1/kb/vector/health` with an admin JWT | `200`; `data.mode` is `"exact_scan_fallback"` on SQLite; `data.annAvailable` is a boolean | AC-A.6 |
| E-4 | `GET /api/v1/kb/vector/health` on a store whose HNSW index is missing | `200`; `annAvailable: false`; `notes[]` is non-empty — **the degradation is reported, never silent** | AC-A.6 |
| E-5 | The migration CLI in dry-run | exit code 0; the JSON report has `scanned = migrated + skipped + mismatch`; every skipped row carries a concrete `reason` | AC-A.1, AC-A.8 |
| E-6 | The migration CLI run twice | the second report shows `migrated: 0` and an unchanged checksum | AC-A.8 |
| E-7 | The drain CLI in dry-run | exit code 0; `claimed: 0` (dry-run never claims) | AC-A.2 |
| **E-8** | **The `requeue-stale` CLI in PLAN mode** (`npm run kb:vector:migrate:plan` with `KB_VECTOR_REQUEUE_STALE=1`) | exit code 0; the report states the number of stale rows it would enqueue (the **581** on the current corpus) and **`claimed: 0`** — the PLAN mode never writes. The header line proves `mode: PLAN` | **AC-A.1b**, §4.6.5 |
| **E-9** | **`GET /api/v1/kb/vector/stats` after the migration, before the re-embed** | the body exposes `staleVectors` (the 581), `legacyMigrated` (the 2,010), `legacySkipped` with the reason breakdown, `distinctModels`, `hashRowsInOnnxColumn` and the `legacyTextDrift` block (`measured`, `population`, `recipe`, `threshold`, `drifted`, `driftedRate`) — **the 581 and the drift can never be silently forgotten** | **AC-A.1**, **AC-A.1b**, **AC-A.1c** |
| **E-10** | **The mode header of every CLI run** (the CLI contract of §4.8) | the **first** stdout line matches `argv: [...] · env: KB_VECTOR_MODE=… KB_VECTOR_TARGET_DB=… KB_VECTOR_ALLOW_WRITE=… KB_VECTOR_ALLOW_PROD=… KB_VECTOR_BACKUP_VERIFIED=… · mode: PLAN\|APPLY` — the transcript proves which mode really ran (SM §2.6) | §4.8 |
| **E-11** | **`npm run kb:vector:migrate:apply` without `KB_VECTOR_ALLOW_WRITE=1`** | exit code **2**, **one** reason line on stderr, **zero** writes — the three-conditions contract of §4.8.2.1 | §4.8.2.1 P-6 |
| **E-12** | **`npm run kb:vector:migrate:apply` without `KB_VECTOR_BACKUP_VERIFIED=1`** | exit code **2**, **one** reason line, **zero** writes | §4.8.2.1 P-6 |
| **E-13** | **The mode resolution**: no flag + no `KB_VECTOR_MODE` ⇒ **PLAN**; the `:apply` alias ⇒ **APPLY**; `KB_VECTOR_MODE=apply` ⇒ **APPLY**; an explicit signal **conflicting** with `KB_VECTOR_MODE` ⇒ exit **2** (`KB_VECTOR_MODE_CONFLICT`), zero writes | the mode is **never** inferred from a swallowed flag — the npm bug can not silently downgrade an apply, and a conflict is refused instead of silently resolved | §4.8 (CLI contract) |
| **E-14** | **The mutual exclusion of the two migration sub-modes**: `npm run kb:vector:migrate:apply` with **both** `KB_VECTOR_MARK_STALE=1` and `KB_VECTOR_REQUEUE_STALE=1` | exit code **2**, the error code **`KB_VECTOR_MODE_CONFLICT`**, **one** reason line naming both variables, **zero writes** — neither `needs_reindex` nor the task queue is touched | §4.8.2 (C-1) |
| **E-15** | **The read-only commands have no apply branch**: `npm run kb:vector:verify` (and `kb:vector:verify:drift`, and `kb:vector:benchmark:plan`) with `KB_VECTOR_MODE=apply` | exit code **2**, `KB_VECTOR_MODE_CONFLICT`, **one** reason line, **zero writes** — the mode is **fixed to PLAN** and can not be overridden | §4.8.2, §6.3 (C-3) |
| **E-16** | **`npm run kb:vector:benchmark:apply` without `KB_VECTOR_ALLOW_WRITE=1`** | exit code **2**, **one** reason line, **zero rows seeded** — the benchmark's apply form obeys the same three conditions as the other write commands | §4.8.2, §9.3 (C-4) |
| **E-17** | **The G-1 predicate itself** — the benchmark's gate computation | the published `gates.g1` is **derived from `staleRows === 0`** and **never** from a second, different count (`stale_in_onnx === 0`): a corpus with **581** stale rows that carry **no** `embedding` MUST publish **`gates.g1: false`** + `gates.stale: 581` + `gates.passed: false` — the **false gate pass** is closed | §9.3 (G-1), N4 |
| **E-18** | **The artefact shape** — the benchmark artefact | the artefact carries **`corpus.seededRows`** **and** **`corpus.cleanedUp`** (G-3, both **mandatory** — a missing value ⇒ the artefact is invalid) + `provisional` + `staleRows` + `gates.*` + `explain.ann.usesIndex` + `explain.exact.usesSeqScan` + `ratio_raw` / `ratio_net` / `ratio_server` + `bootstrap95CI` + `querySets[]` + `limits[]` (§9.3.4) | §9.3.4, G-3, G-4 |
| **E-19** | **The V-7 reader against a LEGACY artefact** (the pre-M4 `explain` shape, e.g. the shipped `kb-vector-benchmark-apply.report.json`) | the reader **REJECTS** it with its **own** error code **`KB_VECTOR_V7_PROOF_INVALID`** and names the missing field — it must **not** treat a missing `explain.ann.usesIndex` as `false`, and must **not** accept a flat legacy `explain` as if it were the M4 proof | §4.8.3 V-7, G-3 |
| **E-20** | **The re-enqueue against a target WITHOUT `pending_tasks.content_hash`** (the migration 009 of 468 has not been applied) | exit code **≠ 0**, the error code **`KB_VECTOR_CONTENT_HASH_COLUMN_MISSING`**, **one** reason line, **zero writes** — the column is **feature-detected** and the abort happens **before** the first INSERT | §4.6.5 R-2, §7.2a RE-A-6, **G-1** |
| **E-21** | **⛔ D30 (v3.2) — the drain report publishes the stale-text evidence.** A drain run over a corpus that contains **one** task whose `payload.text` differs from the entry's current text | the report carries **`payloadStale`** (= the count) **and** **`payloadStaleRows[]`** with one object per row: **`{ taskId, entry_id, payloadLen, currentLen, payloadHashPrefix, currentHashPrefix }`** ⇒ the **`skipped`** counter is **NOT** incremented for that task (it is **COMPLETED**) ⇒ the reader can tell "embedded from the current text" from "refused" **without** reading the code | §11.5 (the report contract), §11.5.1a ST-3 |
| **E-22** | **⛔ D32 (v3.2) — the ordering precondition is observable.** A `scope=stale` drain on a corpus where the re-enqueue has **not** run (0 rows with `content_hash <> ''`) | the report shows **`scope: "stale"`**, **`candidates.stale: 0`**, **`claimed: 0`**, **`budgetExhausted: false`** ⇒ the run is a **no-op** (HI-4) ⇒ the operator reads "the scope was empty", **not** "the scope was processed" ⇒ and the run **must not** be cited as evidence (OR-3) | §11.5 HI-4, §12.5.1 OR-3 |
| **E-23** | **⛔ D30 (v3.2) — no orphan `PROCESSING`.** After every drain run (success **and** failure) | `SELECT count(*) FROM pending_tasks WHERE task_type='VECTOR_EMBEDDING' AND status='PROCESSING'` = **0** ⇒ every claimed task reached a terminal state (COMPLETED / FAILED+`dead_lettered_at` / FAILED+`retry_count+1` / restored to PENDING) | §11.5.1a ST-5, §12.4 FV-14 |

**Auth setup.** Use the existing admin fixture from `backend/tests/e2e/admin-api/fixtures.ts` (login with `ADMIN_INITIAL_PASSWORD` from `global-setup.ts:56`, then reuse the returned JWT). No new auth helper is needed.

**Data cleanup.** The E2E suite runs against an isolated temp data dir that is deleted in `teardown` (`global-setup.ts:80-99`), so no explicit cleanup is required for the E2E layer. The **integration** layer cleans up after itself: a Testcontainers container is disposed per suite; when it runs against the **UAT database `sa4e_db_uat`**, the fixtures are created inside a **transaction that is rolled back**, or inside a per-test namespace that the teardown deletes — the UAT is a dedicated database, but it is **not** a scratch pad (§9.3 T-5).

### 13.5 Integration test design (where the ANN behaviour is proven)

**File:** `backend/src/modules/memory/vector/__tests__/kb-ann-search.it.test.ts` — pattern from `backend/tests/integration/pg-memory.test.ts` (Testcontainers PG + an inline schema DDL including the pgvector extension and the `008-kb-vector-ann` migration).

> **Which PostgreSQL the suite runs against.** The suite resolves its target from the **environment** (`TEST_PG_URL` → `DATABASE_URL` → `PGHOST` + `PGPORT` + `PGUSER` + `PGPASSWORD` + `PGDATABASE`) and **never** hardcodes a host/port:
> - **primary** — the **UAT database `sa4e_db_uat`** (the same server as prod ⇒ PG 16.13 + pgvector 0.8.2 ⇒ true parity with prod);
> - **fallback** — a **Testcontainers pgvector image** (`pgvector/pgvector:pg16`) when the UAT is not reachable (e.g. a CI runner without access to the prod host).
>
> The suite asserts `current_database()` and records the measured `version()` + `extversion` in its output, so an artefact produced on the wrong engine is visible (§4.8.2.1 P-1…P-5).

| # | Test case | Assertion | AC |
|---|-----------|-----------|-----|
| I-1 | Apply `008-kb-vector-ann` twice | no error; the second run is a no-op | AC-A.8 |
| I-2 | The UPSERT `ON CONFLICT (entry_id)` | succeeds — this is the D-2 regression test (it fails on PG without `idx_kv_entry_uidx`) | AC-A.1, AC-A.8 |
| I-3 | Insert 12,000 vectors, build the HNSW index, run the ANN query | `EXPLAIN (ANALYZE, BUFFERS)` shows an index scan on `idx_kv_embedding_hnsw`, **not** a `Seq Scan` | AC-A.3 |
| I-4 | recall@10 over 200 queries at `ef_search = 100` | >= 0.95 vs the exact scan. **The fixture corpus and the query vectors are ONNX-only** (the test asserts `COUNT(DISTINCT model) = 1` and `COUNT(*) WHERE backend_kind='hash' AND embedding IS NOT NULL = 0` before it measures) — a mixed corpus makes the metric meaningless (§9.3 G-1 … G-3) | AC-A.5 |
| I-5 | A row with `dimensions = 768` | it is **skipped**, not scored; `result.skipped.dimension === 1` | AC-A.7 |
| I-6 | A row with a different `model` | it is skipped; `result.skipped.model === 1` | AC-A.7 |
| I-7 | Drop the HNSW index, then search | the search still succeeds with `mode: "exact_scan_fallback"`, `degraded: true`, and a warn log is emitted | AC-A.6 |
| I-8 | `SET LOCAL hnsw.ef_search` and the SELECT on **different** pooled connections | the implementation must use one client for both (the test asserts the knob is actually applied — e.g. by asserting the effective `ef_search` inside the transaction) | §9.6 |
| **I-9** | **A quarantined hash row (`backend_kind='hash'`, `needs_reindex=true`, `embedding IS NULL`) is in the table** | it is **never returned** by the ANN query **nor** by the exact-scan fallback — the read filter is `model = <active> AND dimensions = 384 AND needs_reindex = false` (§4.7 Q-1 / Q-2). **⛔ S-4 (v3.1): this test is the ACCEPTANCE of the hard invariant** — the exact fallback reads the **bytea** column (which still holds the 581 hash-space rows) ⇒ the `needs_reindex = false` **AND** `model = activeModel` predicates are **mandatory on BOTH** paths ⇒ a planted hash row must not appear in the fallback's result set | **AC-A.7**, §4.6.3, **S-4** |
| **I-10** | **⛔ D24 (v3.1) — the drain scope.** The corpus holds **244 old** tasks (`content_hash = ''`) + **581 re-enqueued** tasks (`content_hash` = sha256 of the current text) | `KB_VECTOR_DRAIN_SCOPE=all` ⇒ the drain may claim **both** populations; `KB_VECTOR_DRAIN_SCOPE=stale` ⇒ it claims **only** the 581 (the `content_hash <> ''` discriminator); the report publishes `scope`, `candidates.all`, `candidates.stale`, `limit`, `budgetExhausted`; an **unknown** scope ⇒ **zero-write abort** (`KB_VECTOR_DRAIN_SCOPE_INVALID`); a `scope=stale` run with `KB_VECTOR_LIMIT=244` ⇒ `budgetExhausted: true` and **the 581 are not fully processed** (the D24 regression test) | **AC-A.1b**, **D24** |
| **I-11** | **⛔ S-4 / HI-1 (v3.1) — the backoff predicate.** A candidate task with `next_attempt_at > now()` | it is **not claimed** by the drain (the 468 backoff is respected) — the predicate is in the **same** `SELECT` as the scope filter | §11.5 HI-1 |
| **I-12** | **⛔ D30 (v3.2) — the stale-text branch, end-to-end.** A `VECTOR_EMBEDDING` task whose `payload.text` is the **OLD** text of an entry, with **no** `knowledge_vectors` row for that entry | the drain **embeds the entry's CURRENT text** (not the payload) ⇒ a `knowledge_vectors` row **exists** with `provenance_source='live_onnx'`, `provenance_confidence='measured'`, `embedding IS NOT NULL`, `dimensions = 384` and **`content_hash = sha256(currentText)`** ⇒ the task is **`COMPLETED`** (not PENDING, not dead-lettered) ⇒ the report publishes `payloadStale: 1` + `payloadStaleRows[0]` ⇒ **467-D-2 holds** for that entry | §11.5.1a ST-2/ST-3, §11.4 467-D-2 |
| **I-13** | **⛔ D30 (v3.2) — the fallbacks use the 468 taxonomy.** (a) a task whose `knowledge_entries` row has been deleted · (b) a task whose entry has an **empty** summary **and** an empty content | (a) ⇒ the task is dead-lettered with **`error_class = 'entry_not_found'`** and `dead_lettered_at IS NOT NULL`; (b) ⇒ **`error_class = 'invalid_payload'`** ⇒ in both cases the classification comes from **`decideDeadLetter`** (the drain never classifies by itself) and the write from **`markDeadLettered(db, taskId, errorClass, rawError)`** — **the 468 module is NOT modified** | §11.5.1a ST-4, §11.3.1, §11.3.2 |
| **I-14** | **⛔ D30 (v3.2) — no orphan `PROCESSING`, under the failure paths.** A drain run where the embedder throws (a) a **terminal** error (`entry_not_found`) · (b) a **transient** error (`network`) · (c) an **overflow** (`context_overflow`) | (a) ⇒ `FAILED` + `dead_lettered_at`; (b) ⇒ `FAILED` + `retry_count + 1` (**no** `completed_at`); (c) ⇒ `FAILED` + `retry_count + 1`, **not** dead-lettered (`requeue_after_fix`) ⇒ in **every** case `status <> 'PROCESSING'` ⇒ **no** task is left in the middle of its lifecycle | §11.5.1a ST-5, §11.2 D-5/D-6, §11.3.2 |

**File:** `backend/src/modules/memory/vector/__tests__/vector-migrate.it.test.ts`

| # | Test case | Assertion | AC |
|---|-----------|-----------|-----|
| M-1 | A legacy row whose bytea is 1,536 B of mixed-sign, L2-normalised float32 | it is migrated with `backend_kind='onnx'`, `needs_reindex=false`, `provenance_source='legacy_bytea_converted'` | AC-A.1, AC-A.7 |
| M-2 | A legacy row whose bytea is **not** 1,536 B | it is skipped with the reason `byte_length_or_not_finite`; the report counts it under `skippedByReason` | AC-A.1, AC-A.7 |
| M-3 | A legacy row with all-non-negative components (the hash signature) | it is skipped with `hash_backend_signature_not_comparable` and `needs_reindex=true`; its `embedding` is **NULL** and its original bytes are preserved in the bytea column | AC-A.7 |
| M-4 | The migration on an empty corpus | 0 rows, exit code 0, no error | AC-A.8 |
| M-5 | The bytea round-trip | the bytea written and the bytea decoded back from the `embedding` column are byte-identical | AC-A.1 |
| M-6 | The report shape | `scanned = migrated + skipped + mismatch`; every skipped row has a concrete `reason` | AC-A.1 |
| **M-7** | **The migration on a corpus that mixes the two measured profiles** (2,010 ONNX-shaped + 581 hash-shaped fixtures, §4.6.1) | the report shows `migrated = 2,010`, `skipped = 581` (reason `hash_backend_signature_not_comparable`), `mismatch = 0`; `COUNT(*) WHERE needs_reindex = true` = 581 and `COUNT(*) WHERE backend_kind='hash' AND embedding IS NOT NULL` = 0 | **AC-A.1**, **AC-A.7** |
| **M-8** | **The re-embed UPSERT on a stale row** | after the re-embed the row carries `backend_kind='onnx'`, `model=<active>`, `needs_reindex=false`, `provenance_source='onnx_reembed'`, `provenance_confidence='verified_recompute'`, a non-null `embedding`, and the original bytea is **still preserved** | **AC-A.1b**, §4.6.5 |
| **M-9** | **⛔ D33 (v3.3) — the V-6′ criterion, end-to-end, against the MEASURED distribution.** A fixture population of **2,010** rows whose cosine distribution **mirrors the measured one** (the v3.1 fixture asserted an **unachievable** expectation — `p05 ≥ 0,60` — which is what produced BLOCKER #2) + a **wrong-space** variant | **⛔ SUPERSEDED (v3.2) — the v3.1 expectation (kept for the trace):** *"the **drift** fixture ⇒ V-6′ **PASSES** (part (a): `p05 ≥ 0,60` and `median ≥ 0,90`; part (b): `\|r_s − r_pop\|` inside the band) … the **wrong-space** fixture ⇒ V-6′ **FAILS** (part (a) collapses)"* ⇒ **the drift fixture could NOT pass** (the measured `p05 = 0,543728 < 0,60`) and the wrong-space fixture failed on **part (a) only** ⇒ the charter's *double detection* was **not** exercised. **⛔ v3.3 (normative) — the fixture MUST mirror the measured distribution:** the **drift** fixture ⇒ `p05_sample = 0,543728` · `p50_sample = 0,994488` · `p05_population = 0,362802` · `p50_population = 0,994678` · `r_s = 0,34` · `r_pop = 0,4174` ⇒ the applied floor = `max(0,30 ; 0,362802 − 0,10) = 0,30` ⇒ **part (a) PASSES** (`0,543728 ≥ 0,30` **and** `0,994488 ≥ 0,90`) **and** **part (b) PASSES** (`0,0774 ≤ 0,336689` **and** `0,994678 ≥ 0,90`) ⇒ V-6′ **PASSES** ⇒ **the drift does NOT block**; the **wrong-space** fixture (every cosine ≈ **0,20** ⇒ `p05_s = p05_pop = 0,20`, `p50_s = p50_pop = 0,20`, `r_s = r_pop = 1,0`) ⇒ **part (a) FAILS** (`0,20 < 0,30` **and** `0,20 < 0,90`) **AND part (b) FAILS** (the band passes but the anti-collapse guard `0,20 < 0,90` fails) ⇒ **the DOUBLE DETECTION is exercised** (both parts fail) ⇒ V-6′ **FAILS** ⇒ `failed: ["V-6-prime"]`. **⛔ the prohibition:** the fixture MUST NOT assert `p05 ≥ 0,60` (or any floor above the measured `p05_pop = 0,362802`) — a fixture that encodes an **unmeasured assumption** is what made the criterion unachievable on its own corpus (§14.1 R-20). The artefact publishes `r_s`, `r_pop`, `toleranceBand{lower,upper}`, `p05`, `p50`, **`p05_pop`**, **`p50_pop`**, **`populationPercentiles`**, **`absoluteFloor`**, **`floorMargin`**, **`relativeFloor`**, **`partA.absolutePassed`**, **`partA.relativePassed`**, **`partB.antiCollapseMedian`**, **`partB.antiCollapsePassed`**, `scores[]`, `criterion`, `driftInvariant: true` and **`population{filter,count}` for BOTH V-6′ and V-10**; an **empty** sample ⇒ `passed: null` + `"not measured"` (**not** a failure — M8); the **population percentiles missing** or the **two populations differing** (D26) ⇒ `passed: null` + `"not measured"` (never a failure); a NaN cosine ⇒ counted in `nonComparable` and **fail-closed** (**not** "not drifted" — M9) | **AC-A.1c**, §4.8.3.1, §4.8.3.2 |
| **M-10** | **⛔ S-2 / D21 (v3.1) — the V-5 byte-identity, end-to-end.** A corpus where the bytea and the pgvector column differ by **one ULP** in one row | the V-5 gate **FAILS** with `divergent = 1`, `compared = N`, `maxDiff > 0` — the check is **exact float32**, never a tolerance; the **SQL form** `embedding::bytea <> vector` is **not used** (it does not exist on pgvector 0.8.2) | **AC-A.1**, §4.8.3 V-5 |
| **M-11** | **⛔ D31 (v3.2) — the re-enqueue hash is the hash of the payload text.** A stale row whose entry has a **NULL** `summary` (and one with a NULL `content`) | the re-enqueued task's **`payload.text`** and its **`content_hash`** are derived from **ONE** expression ⇒ `sha256(payload.text) == content_hash` **byte-for-byte** ⇒ and the text equals **`buildEmbeddingText(summary, content)`** of the canonical recipe A (§4.6.1c RA-1) — i.e. the NULL summary yields `" content"` (the separator space is **kept**), **not** `"content"` ⇒ the test **fails** against the shipped `concat_ws` form ⇒ the divergence is closed | §4.6.1c RA-1…RA-4 |
| **M-12** | **⛔ D31 (v3.2) — the end-to-end hash invariant.** A re-enqueued task that is then drained | **`pending_tasks.content_hash` = `sha256(payload.text)`** = **`knowledge_vectors.content_hash`** (the hash of the text that was actually embedded) ⇒ the hash is simultaneously the **dedupe key** and the **traceability proof** ⇒ **no second hash** exists in the chain | §4.6.1c RA-4 |

**File:** `backend/src/modules/memory/vector/__tests__/kb-vector-write-guards.it.test.ts` (the file already exists — the **G-2** cases are added to it)

> **⛔ G-2 (v3.0) — THE THREE-PATH ZERO-Write MATRIX. This is the acceptance of RE-A-2.** The **same** scenario is replayed on **each** of the three write paths of §4.6.5: a corpus whose **distinct `model`** ≠ the **active model id** ⇒ the write is **refused** ⇒ **ZERO rows written**. The unit test alone is **not** sufficient (N6's defect: `checkReembedPreconditions()` was called **only** from the test file).
>
> | # | Test case | The write path | The assertion |
> |---|-----------|----------------|--------------|
> | **W-1** | the **migration backfill** on a corpus whose distinct `model` ≠ the active model | (a) `applyRows` (`backend/scripts/kb-vector-store/lib/migrate/migrate-apply.mjs`) | the run **aborts** **before the first write** ⇒ `COUNT(*) FROM knowledge_vectors` is **unchanged** (zero rows written) + the code `KB_VECTOR_MODEL_MISMATCH`. **The guard MUST NOT be evaluated lazily per row** — a partial write is a failure |
> | **W-2** | the **drain** on a task whose embedding's model ≠ the corpus model | (b) the `VECTOR_EMBEDDING` drain (`vector-drain.ts`) | the task is **not** written ⇒ zero rows written + the code `KB_VECTOR_MODEL_MISMATCH`; the guard is re-evaluated **at each write** (RE-A-7) |
> | **W-3** | the **live writer** `persistLiveEmbedding` with a `modelId` ≠ the corpus model | (c) `backend/src/modules/memory/vector/vector-writer.ts:106-148` | **no vector is written** into `embedding` (the row is quarantined: `embedding IS NULL` + `needs_reindex = true`) + a **`warn`** log + the counter **`skipped.model_mismatch`** incremented + the code `KB_VECTOR_MODEL_MISMATCH`. **This is the R-14 (Critical) case**: a **second ONNX model id** with the **same 384 dimensions** must **never** enter the `embedding` column |
> | **W-4** | `deriveLiveProvenance` with a model id other than the `ACTIVE_MODEL` | (c) `vector-writer.ts:84-97` | the returned provenance carries `needsReindex = true` ⇒ the write stores **no** pgvector value — the quarantine is derived from **every** model other than the active one, **not only** from the hash backend |
> | **W-5** | the **same** three paths with the **matching** model | (a) + (b) + (c) | the writes **succeed** ⇒ the guard does not produce false positives (a regression guard for the guard itself) |

### 13.6 Unit test design

| File | Key cases |
|------|-----------|
| `bytea-to-vector.test.ts` | a 1,536-B buffer decodes to 384 float32 values; a **misaligned** `byteOffset` does not throw (the `Buffer.from` copy); a non-1,536-B buffer returns null; a NaN/Infinity buffer returns null; the pgvector literal round-trips through the `vector` input function with a max absolute error <= 1e-6 |
| `provenance.test.ts` | the ONNX signature (a negative component present) ⇒ `migratable`; the hash signature (**no** negative component) ⇒ `skip` with the reason `hash_backend_signature_not_comparable`; an out-of-range L2 norm ⇒ `skip`; the content hash is stable and matches the `summary + ' ' + content` recipe sliced to 4,000 chars. **The fixture uses the two measured population profiles** — 2,010 ONNX-shaped and 581 hash-shaped vectors (§4.6.1) — so the classifier is tested against the real distribution, not a synthetic one |
| `re-embed.test.ts` (new, §4.6.5) | the re-embed pass aborts when the active backend is **not** `onnx` (no hash vector is ever written); it aborts on a model mismatch; it refuses a target other than the UAT; it is re-runnable (`requeued = 0` on the second run); a failing entry is dead-lettered and the pass continues |
| `vector-search.test.ts` | the ANN strategy is used when the index is present; the exact-scan strategy is used on SQLite; any ANN error ⇒ the fallback + `degraded: true`; the circuit breaker opens after 5 failures and closes after a success in `half_open`; a dimension/model mismatch is skipped and counted |
| `vector-drain.test.ts` | the drain claims only `VECTOR_EMBEDDING` rows; a terminal failure calls `markDeadLettered` **exactly once** — with the **4-parameter** signature `markDeadLettered(db, taskId, decision.errorClass, rawError)`; the classification comes from `decideDeadLetter(rawError)` (the drain never classifies by itself); a transient failure does **not** dead-letter; a **`context_overflow`** failure is **NOT** dead-lettered (`requeue_after_fix`); the report counters add up |
| **`drain-stale-text.test.ts`** (new, **⛔ D30 (v3.2)**, §11.5.1a) | the guard is **pure**: `sha256(payload.text) == sha256(currentText)` ⇒ the embedded text is `payload.text`; `!=` ⇒ the embedded text is **`currentText`** (**not** the payload) ⇒ the report increments **`payloadStale`** and appends **`payloadStaleRows[]`** (`{taskId, entry_id, payloadLen, currentLen, payloadHashPrefix, currentHashPrefix}`) ⇒ the `skipped` counter is **not** incremented; a **missing** `knowledge_entries` row ⇒ the error text starts with **`entry_not_found`** ⇒ `decideDeadLetter` returns a **terminal** verdict ⇒ `markDeadLettered` is called **once** with that class; an **empty** current text ⇒ **`invalid_payload`** ⇒ same path; ⇒ **every** branch ends the task in a **terminal state** and **never** at `PROCESSING` (ST-5) — the test asserts the final status for **each** branch |
| **`provenance-recipe-a.test.ts`** (new, **⛔ D31 (v3.2)**, §4.6.1c) | `buildEmbeddingText(summary, content)` is the **canonical** recipe: `('a','b')` ⇒ `"a b"` · `(null,'b')` ⇒ `" b"` (**the separator space is kept**) · `('a',null)` ⇒ `"a "` · `(null,null)` ⇒ `" "` ⇒ the result is sliced to **4,000** chars ⇒ the sha256 of that text is the `content_hash` ⇒ the **SQL equivalent** `left(coalesce(summary,'') \|\| ' ' \|\| coalesce(content,''), 4000)` produces the **same bytes** for all four NULL combinations ⇒ the **parity test** compares the JS and the SQL forms **row by row** (the parity is what the `concat_ws` form breaks) |
| `cli-mode.test.ts` (new, §4.8) | the **mode resolution** is a pure function: no flag + no `KB_VECTOR_MODE` ⇒ **PLAN**; `--apply` ⇒ **APPLY**; `KB_VECTOR_MODE=apply` ⇒ **APPLY**; an explicit signal **conflicting** with `KB_VECTOR_MODE` ⇒ **refused** (`KB_VECTOR_MODE_CONFLICT`). The header builder is tested as a pure function too: it renders `argv: [...] · env: … · mode: PLAN\|APPLY`. The three APPLY conditions are tested as a pure predicate: each missing condition ⇒ **refused** with its own error code. Two more pure predicates: (a) the **mutual exclusion** — `MARK_STALE=1` **and** `REQUEUE_STALE=1` ⇒ **refused** (`KB_VECTOR_MODE_CONFLICT`); (b) the **fixed read-only mode** — a read-only command (verify / verify:drift / benchmark:plan) with an apply signal ⇒ **refused** (`KB_VECTOR_MODE_CONFLICT`) |

### 13.7 What is NOT tested here and why

| Item | Reason |
|------|--------|
| The p95 target on prod | prod has 2,591 vectors (2,010 ONNX + 581 hash, the latter searchable only after the re-embed) — the benchmark runs on the generated 12,000-row corpus on the **UAT database `sa4e_db_uat`** (the same server as prod) (§9.3) |
| The ANN query inside `mem_search` | that wiring is **SA4E-461**; 467 delivers the substrate and the service |
| The UI | 467 adds no screen (§12.3) |

---

## 14. Risks, Constraints and Open Questions

### 14.1 Risk register

| # | Risk | Severity | Likelihood | Mitigation | Owner |
|---|------|----------|------------|------------|-------|
| R-1 | The migration runs against the wrong database | **Critical** | Low | the allow-list + `KB_VECTOR_BACKUP_VERIFIED=1` + `KB_VECTOR_ALLOW_WRITE=1` + the advisory lock (§4.8.2, §7.2) | 467 |
| R-2 | The `ON CONFLICT(entry_id)` upsert keeps failing on PG because the UNIQUE index is missing | **Critical** | **Observed** | `008-kb-vector-ann` creates `idx_kv_entry_uidx` **before** any drain (§4.3) | 467 |
| R-3 | The provenance verdict is wrong and vectors land in the wrong vector space | **Critical** | Low | the **full-population** audit already validated the discriminator (2,010 ONNX / 581 hash, zero overlap) (§4.6.1); the runtime verdict re-validates each row; the 581 hash rows are quarantined (`embedding = NULL`, `needs_reindex = true`) and **never** enter the ANN index (V-1d); a 50-row re-embed verification at `cosine >= 0.95` runs on the ONNX group only (§4.8.3 V-6) | 467 |
| R-14 | **The re-embed pass silently falls back to the hash backend** (the model cache is empty / the model fails to load) ⇒ 581 hash vectors are written into the ONNX column and **poison the ANN index** | **Critical** | Low | the drain **asserts `backendKind === 'onnx'`** before it writes and **aborts** the whole pass otherwise (§4.6.5 F-1, §7.2a RE-A-1); `V-1d` (`backend_kind='hash' AND embedding IS NOT NULL` = 0) and `V-9` (`COUNT(DISTINCT model)` = 1) are **hard gates** before the benchmark and before prod | 467 |
| R-15 | The re-embed pass fails on a subset of the 581 (an empty body / an encoding error) ⇒ the corpus stays **partially** normalised | Medium | Medium | the pass is **resumable**; a failed task goes through the standard backoff / dead-letter path (§4.6.5 F-2); the residual count is reported in `stale_vectors` and **blocks** the benchmark gates G-1 … G-3 (§9.3) — the ticket is not closed with a mixed corpus | 467 |
| R-4 | The ANN path silently degrades and nobody notices | High | Medium | the fallback always logs a warn and sets `degraded: true`; the `health` endpoint reports `annAvailable`; the `exact_scan_fallback` mode is visible in every result | 467 |
| R-5 | The legacy `knowledge_entries.vector` column is duplicated with `knowledge_vectors.vector` (storage + a future divergence risk) | Medium | High | accepted for this ticket; the removal is deferred to a follow-up because `pg-schema-ensure.ts:104` recreates the legacy column on every startup | future ticket |
| R-6 | PG has **no FK** from `knowledge_vectors.entry_id` to `knowledge_entries.id` (SQLite does) | Medium | Medium | the deletion is handled in application code (`crud.ts:135-153`); the FK is **not** added here because it would introduce a new failure mode on delete without a validation pass — documented, not hidden | future ticket |
| R-7 | The pre-existing non-unique `idx_kv_entry` becomes redundant after `idx_kv_entry_uidx` | Low | High | not dropped in this ticket (dropping an index on a prod table takes a lock); the duplication is documented | future ticket |
| R-8 | The exact-scan fallback becomes O(N)-expensive when the KB grows past ~100 k vectors | Medium | Low | the corpus is 2,835 after the drain; a threshold alert fires when the fallback rate is high (§10.4); a future ticket can add a size guard | future ticket |
| R-9 | The drain and 468's drain run concurrently and double-claim tasks | High | Medium | the claim is atomic (`claimBatch`) and the two runners filter by disjoint `task_type` sets (§5.6.5, §11) | 467 + 468 |
| R-10 | The HNSW index build locks the table on prod | Medium | Medium | the table has 0 rows today, so the build is instantaneous; on a large table, `CREATE INDEX CONCURRENTLY` is the fallback (documented in the runbook) | 467 |
| R-11 | **Infrastructure drift**: the repo compose describes a `postgres:15-alpine` instance without pgvector, while prod is `pgvector/pgvector:pg16` / PG 16.13 — a DEV following the compose would benchmark the **wrong engine** and call it a parity failure (or a false pass) | **Critical** | **Observed** | **mitigated by the UAT decision (D-8)**: the benchmark target is the UAT database `sa4e_db_uat`, i.e. **the prod server itself** ⇒ the parity premise holds by construction; on top of that the scripts **verify the engine at runtime and fail safe** (§4.8.2.1) and the artefact records the measured `pgVersion` / `pgvectorVersion`; the compose alignment with prod awaits the SM/user's approval and is **out of 467's scope** | SM + DevOps |
| R-12 | The UAT and prod **share the same Postgres instance** ⇒ a mis-pointed `DATABASE_URL` could write to prod data | **Critical** | Low | the target guard P-5: the default target is `sa4e_db_uat`; prod requires `KB_VECTOR_ALLOW_PROD=1` **and** a verified backup (`KB_VECTOR_BACKUP_VERIFIED=1`) **and** `KB_VECTOR_ALLOW_WRITE=1`; the script re-reads `current_database()` after connecting and never trusts the connection string (§4.8.2.1); FV-13 asserts the refusal | 467 |
| R-13 | The UAT corpus is a **snapshot** of prod: it drifts from the live prod data, so a prod-only regression could be missed | Medium | Medium | the migration is **additive** and the drain is bounded; the prod run repeats the dry-run + the verification (§12.5 steps 9-13); the UAT is refreshed with `npm run db:uat:reset:apply` when the corpus changes materially | 467 + DevOps |
| **R-16** | **N7 (v2.0) — `backend/src/admin/db/kb-embeddings.ts` is statically UNANALYSED**: ESLint ignores `src/admin/` (`backend/eslint.config.js:29`) and `tsc` excludes `src/admin/**` (`backend/tsconfig.json:20`) ⇒ a defect in the admin surface (a wrong SQL, an implicit `any`, an unguarded cast) is **not** caught by the usual CI gates and surfaces **only at runtime** | High | Medium | **no shared-config change** is proposed (removing the exclusion would change the analysis of every admin module — a repo-wide effect owned by another ticket). Instead: (a) a **dedicated file-scoped type-check** of `backend/src/admin/db/kb-embeddings.ts` (a separate command, the shared config is untouched); (b) a **manual review of that file's diff** by a second pair of eyes, recorded **by name** in the QA sign-off checklist (§12.5 step 9); (c) the gap is **documented** here and in §4.5 / §5.1 so it is never invisible | 467 + QA |
| **R-17** | **N7 (v2.0) — the prod deploy is NOT a zero-write deployment**: the startup hook `ensureKbVectorSchema()` (`backend/src/database/migration/kb-vector-schema-ensure.ts:19` → `migrate008KbVectorAnn`) applies the DDL of §4.3 to `sa4e_db` **on every backend start** ⇒ the deploy adds the `embedding` + provenance columns (and the UNIQUE + operational indexes) to prod **outside** the script-level write guards (`KB_VECTOR_ALLOW_WRITE` / `KB_VECTOR_BACKUP_VERIFIED` protect the scripts, not the startup ensure). **⛔ G-6 (v3.0): the deploy no longer creates the `vector` extension (⇒ `KB_VECTOR_EXTENSION_MISSING` if it is absent) and no longer creates the HNSW index (⇒ the index is built / rebuilt by the migrate / backfill script) — but it is STILL NOT a zero-write deploy** | **High** | **Certain** (it happens on every deploy) | (a) a **validated** prod backup is a **pre-condition of the deploy**, not only of the scripts (step 10: `pg_restore --list` must succeed); (b) the DDL is **idempotent** ⇒ a half-applied startup ensure is repaired by a restart; (c) the table has **0 rows** today ⇒ the `ACCESS EXCLUSIVE` lock window is instantaneous; (d) the **build / REINDEX after the backfill** is mandatory (steps 4b / 14b) because the index is **not** created by the deploy (G-6) ⇒ the graph is bulk-built by the migrate / backfill script, in the DDL order of §4.3; (e) the deploy is carried into the **DPG** with a **maintenance window / operational notice** and an **explicit SM gate**; (f) the ticket does **not** change the startup-ensure behaviour (making it opt-in is a repo-wide change owned by another ticket) ⇒ the risk is **managed**, not removed | 467 + DevOps + SM |
| **R-18** | **⛔ D26 (v3.1) — THE V-6′ POPULATION IS PINNED to the V-10 population (`provenance_source='legacy_bytea_converted'` ∧ `embedding IS NOT NULL` ∧ `needs_reindex=false` = 2,010) and MUST NOT BE "WIDENED".** A later reader could "improve" V-6′ by sampling the whole searchable set (2,591 after the re-embed) ⇒ the 581 freshly re-embedded rows have `cosine ≈ 1` **by construction** ⇒ they would **dilute** `r_s` ⇒ the self-consistency test would compare **two different denominators** (`r_s` over 2,591 vs `r_pop` over 2,010) ⇒ the formula becomes **meaningless** and the gate becomes **easy to loosen** ⇒ a false green. **THE REJECTED ALTERNATIVE (recorded so it is not re-proposed):** redefining **V-10** over the 2,591 rows ⇒ the reported drift rate becomes **839 / 2,591 = 32,38 %** ⇒ it **breaks the chartered AC-A.1c number (41,74 %)** and changes an already-published metric ⇒ **REJECTED — the charter wins**. ⇒ **the pin is normative** (§4.8.3.1): the artefact MUST publish `population {filter, count}` for **both sides**, and the T+3 stop-conditions **abort** when the two counts differ (§12.5) | **High** (it silently invalidates the gate) | Medium | (a) the population filter is a **literal** in the artefact (a reviewer can read it); (b) both sides publish their `count` ⇒ a mismatch is **visible**, not silent; (c) the stop condition of §12.5 turns the mismatch into an **abort**; (d) the rejected alternative is documented above ⇒ a future reader knows it was considered and why it lost | 467 + QA |
| **R-19** | **⛔ S-1 / D19 (v3.1) — the V-6′ band is WIDE at n = 50: `0,20 ± 0,136` ⇒ a 10 % shift of the drift rate is invisible.** Part (b) of V-6′ compares a 50-row sample rate with a population rate ⇒ the binomial term is `1,96·√(0,4174·0,5826/50) ≈ 0,136` ⇒ a drift rate that moves from 41,74 % to 31,74 % (or to 51,74 %) **still passes**. ⇒ the test detects a **wrong space** (part (a) + the `r_s → ≈1` blow-up) but it does **not** detect a **moderate** drift shift. **This is an accepted, stated limitation** — not a defect — because the drift is **chartered as never blocking** (§9.3 S-7, AC-A.1c, U-18) and a tighter gate would re-create the contradiction D19 removed | Medium | Medium | (a) the **band is published** (`toleranceBand {lower, upper}`) ⇒ the reader always sees the resolution of the test; (b) `KB_VECTOR_REEMBED_SAMPLE` may be **raised** (e.g. 200 ⇒ the half-width becomes `0,20 ± 0,068`) to tighten it — the default stays 50 for cost (≈2 s); (c) the **measured `n`** is always published ⇒ the band is never implicit; (d) the false-negative risk is **stated here** rather than hidden | 467 + QA |
| **R-20** | **⛔ D33 (v3.3) — THE MISMATCH FLOOR WAS AN UNMEASURED ASSUMPTION ⇒ A CRITERION CAN BE UNACHIEVABLE ON ITS OWN CORPUS ⇒ EVERY FLOOR IN THE GATE MUST BE BACKED BY A MEASUREMENT ON THE PINNED POPULATION.** The v3.1 criterion asserted `p05 ≥ 0,60` — a number **nobody had measured**; it was inferred from the v3.0 expectation (`min/p50` ≥ 0,95) and from the *sample*'s `p50 = 0,995016`. ⇒ the **real** corpus says `p05_pop = 0,362802` (the whole 2.010) and `p05_sample = 0,543728` ⇒ the floor sat **above** the population's own tail ⇒ the gate could **never** PASS ⇒ the drift **blocked** (the T+3-6 run of 2026-12-17: `failed: ["V-6-prime"]`) ⇒ a **charter violation** that was only visible **after** the run. **⇒ THE RULE (normative, for every floor of every gate in this ticket and of every future one):** *a numeric threshold that gates a corpus MUST be justified by a **measurement on the pinned population of that corpus**, published in the artefact, with the **margin** stated; an **unmeasured** threshold is a **defect**, not a default.* | **High** (it silently invalidates a hard gate and blocks the charter) | **Certain** (it happened) | (a) **the measurement is published**: `p05_pop`, `p50_pop`, `populationPercentiles` + `absoluteFloor` + `floorMargin` + `relativeFloor` + the per-conjunct booleans (`partA.absolutePassed` / `partA.relativePassed` / `partB.antiCollapsePassed`) ⇒ a reviewer sees the floor **and** the margin, never a formula to re-derive; (b) **the calibration basis is written in the criterion string itself** (the floor names the measured `p05_population = 0,362802` it was calibrated on); (c) **the fixture mirrors the measurement** (M-9) ⇒ a fixture that encodes an unachievable expectation is impossible to merge unnoticed; (d) the **rejected** floors are documented (0,35 → margin only 0,0128; ≥ 0,40 → the population fails its own gate; the population's `p05` as a floor → breaks at a ≈ +2 % relative drift increase ⇒ violates *"the drift never blocks"*) ⇒ a future reader knows what was considered and why it lost; (e) the **replacement** is verified on the real corpus **before** it is signed (the T+3-6 re-run) | 467 + QA |
| **R-21** | **⛔ D33 (v3.3) — A PURELY RELATIVE FLOOR IS VACUOUS AGAINST A WRONG MODEL / A WRONG SPACE (both sides collapse together) ⇒ ANY RELATIVE FLOOR MUST BE PAIRED WITH AN ABSOLUTE SANITY FLOOR.** The relative term (`p05_sample ≥ p05_population − 0,10`) compares the sample's tail with the **population's** own tail ⇒ under a corpus-wide collapse **both sides move to ≈0,20 together** ⇒ the relative term evaluates `0,20 ≥ 0,10` ⇒ **PASSES** ⇒ a relative-only gate would be **satisfied by the very failure it must detect** ⇒ a **false green** on the one threat this gate exists for (a wrong model / a wrong space). The same structural argument defeats the v3.1 detection claim for part (b): `r_s` and `r_pop` are computed from the **same** stored vectors and the **same** fresh embeddings ⇒ they collapse **together** ⇒ `\|r_s − r_pop\| ≈ 0` ⇒ the band **passes** ⇒ part (b) did **not** fail ⇒ the charter's *double detection* was **not** real. **⇒ THE RULE (normative):** *a relative comparison MUST always be paired with an **absolute sanity floor** measured on the pinned population, and the **detector** of a corpus-wide collapse MUST be an **absolute** statistic of the **population** (here `p50_pop ≥ 0,90`), never a **difference of two quantities that share the same failure mode*; a `min` of an absolute and a relative floor is **forbidden** (it lets the population's level *relax* the floor ⇒ vacuous) — the composition is a **`max`** | **High** (a false green on the wrong-space threat) | **Certain** (the v3.1 argument was structurally false) | (a) the **absolute** anchor `0,30` (calibrated on the measured `p05_pop = 0,362802`, **0,062802** below it, and **0,10 above** the wrong-space level 0,20 ⇒ ≈ 5,9σ above the theoretical σ = 0,0511); (b) the **`max`** composition (a `min` is explicitly forbidden — the v3.1 relative floor was `p05_pop − 0,10`, and the `max` is what makes it non-vacuous); (c) the **anti-collapse guard** `p50_pop ≥ 0,90` in part (b) ⇒ the **double detection** is now **real** (the wrong-space scenario fails **both** parts ⇒ `failed: ["V-6-prime"]` ⇒ the artefact is **not admissible** ⇒ AC-A.1 / AC-A.4 / AC-A.5 stay unsigned); (d) the **double-detection arithmetic is published** in §4.8.3.1 (both the real-corpus verdict and the wrong-space verdict, with the numbers); (e) the **residual** limit is stated: the hash-space / wrong-model variants remain **primarily** detected by **V-1d** (`backend_kind='hash' AND embedding IS NOT NULL` = 0) and **V-9** (`COUNT(DISTINCT model)` = 1) | 467 + QA |

### 14.2 Constraints carried from the ticket / the plan

| # | Constraint | Where it is honoured |
|---|-----------|----------------------|
| C-1 | no writes to prod `sa4e_db` by the SA agent | §1.5 (C-1) — the SA only ran SELECTs |
| C-2 | git / worktree / docker guardrails | respected — no stash, no reset, no destructive docker command |
| C-3 | the migration is proven on the **UAT database `sa4e_db_uat`** first, and prod only after QA signs off | §12.5 steps 3-9 (UAT: migrate → drain → **re-embed** → benchmark → rollback drill → QA), steps 12-16 (prod) |
| C-4 | no version bump, no push/tag/merge/publish | respected |
| C-5 | files <= 200 lines, functions <= 20 lines | every new module in §5.1 is split accordingly. **⛔ G-7/"Ngoài ra" (v3.0) — the size gate MUST also cover the `.mjs` scripts of this ticket:** `backend/scripts/kb-vector-store/**/*.mjs` **and** `backend/scripts/**/*.mjs` (e.g. `bench-*.mjs`, `migrate-*.mjs`, `drain-*.mjs`, `verify-*.mjs`) are **currently NOT covered** by the line-count gate ⇒ DEV batch 3 **extends `scripts/check-line-count.sh`** so that the gate covers **`backend/scripts/**/*.mjs` with the same <= 200-line limit**. The gate's coverage is therefore **explicit** (not "the TS files only") ⇒ a reader can verify it from the script itself |
| C-6 | do not touch `extension/src/pi-workflow/**` or the McpClientManager test | respected |
| C-7 | 467 owns the 244 `VECTOR_EMBEDDING` tasks | §11 |

### 14.3 Open questions for the SM / the BA

> **Status note (SM, 2026-12-16 ~15:40).** The SM has **chartered** the open points of this ticket — **no new question is raised by audit #2** (text drift + the `content_hash` semantics). The chartered decisions are: **(1)** the 2,010 / 581 split stands (confirmed by two independent methods, §4.6.1a); **(2)** the verdict function of §4.6.2 stands (the text-independent test is a **verification**, not a runtime criterion); **(3)** `content_hash` = the **re-index / dedupe key of the current text** (§4.6.3) — **no new column**; **(4)** the drift is a **reported metric**, never a blocking gate; **(5)** the 2,010 are **not** re-embedded in this ticket (a separate re-index ticket is proposed — it is a change of the corpus's semantics, not a migration); **(6)** the re-embed pass of the 581 uses **recipe A** (§4.6.5); **(7)** **F-1 is removed as a live risk** — the ONNX backend loads from the local cache with no network (the measured latency replaces the SA's estimate, §16 U-15). Q-1 … Q-5 remain open for the BA / the SM; **Q-6 is answered** (SM: AC-A.1 = "2,591 rows with full provenance", plus the sub-criteria **AC-A.1b** — 2,591 searchable after the re-embed — and **AC-A.1c** — the drift rate is measured and reported).

| # | Question | Why it matters | Proposed default |
|---|----------|----------------|------------------|
| Q-1 | Is the storage duplication (bytea + pgvector, 1,536 B extra/row) acceptable until a follow-up removes the legacy columns? | at 1 M rows it is ~1.5 GB + the HNSW index | **accept** for this ticket; schedule the removal ticket after the migration is proven |
| Q-2 | Should the `embedding` column also be added to the SQLite schema as a BLOB (a second copy) for perfect parity? | AC-A.9 asks for parity, but SQLite has no vector type | **no** — SQLite keeps the single `vector` BLOB as the ANN source; the parity requirement is satisfied at the logical level (§4.2) |
| Q-3 | Who removes the 2 duplicate `TAG_ENRICHMENT` PENDING rows (measured: 5,222 rows / 5,220 distinct `entry_id`)? | they are 468's scope | **468** |
| Q-4 | Should the HNSW index be created `CONCURRENTLY` on prod? | the table has 0 rows today, so it is unnecessary | **no** — plain `CREATE INDEX`; `CONCURRENTLY` is documented in the runbook for a future large table |
| Q-5 | Is `hnsw.ef_search = 100` the right production default? | it is a recall/latency trade-off | **100**, then tune with the benchmark artefact (§9.3) |
| **Q-6** | **Is AC-A.1 read as *"2,591 rows carry a full provenance"* or as *"2,591 rows are searchable after the migration"*?** | The corpus is **two spaces**: 2,010 ONNX + 581 `sin-hash-fallback` (§4.6.1). The wording decides whether the **re-embed pass** (§4.6.5, 581 ONNX inferences) is **inside** AC-A.1 or a **separate acceptance item** — and therefore whether the ticket is closeable at step 5 or only after step 7 of §12.5 | **SA's proposal: accept the reading as "2,591 rows carry a full, measured provenance" for AC-A.1 (the migration's own contract), and track the 581 → 2,591 searchable normalisation as an explicit, separately-verifiable sub-criterion of AC-A.1** (`AC-A.1b`: `needs_reindex = 0` ∧ `COUNT(DISTINCT model) = 1` ∧ `2,591` searchable). Rationale: (a) the migration's job is to make the provenance **true and visible**, and it does that for **all** 2,591 rows; (b) writing a hash vector into the ONNX column to satisfy a literal reading would **violate** AC-A.7 and poison the ANN index — the two readings are **mutually exclusive**, so the SM must pick the one that keeps AC-A.7; (c) the re-embed is still **inside** the ticket's scope and **inside** the AC-A.1 evidence (the two criteria are reported together), so nothing is deferred to another ticket | **✅ ANSWERED by the SM, 2026-12-16 ~15:40: AC-A.1 = "2,591 rows with full provenance"; the normalisation is the sub-criterion AC-A.1b; the text drift is the reporting-only sub-criterion AC-A.1c.** See §14.3's status note |

### 14.4 The DEV **batch 4** backlog — the 10 code MINOR findings (v3.1)

> **⛔ THE SCOPE OF THIS SUBSECTION.** The TA review of **batch 3** concluded: **F1…F10 = 10/10 PASS · R1…R7 = 7/7 PASS · 0 code BLOCKER / MAJOR** ⇒ the **code** of batch 3 is **approved on conformance**. The 10 findings below are **code MINOR** (no correctness defect that can change an AC verdict) ⇒ they are recorded here as a **normative backlog for DEV batch 4**. **They do NOT extend the TA loop** — the 467 charter allows exactly **ONE** TA round for batch 3 ⇒ they are **not** re-reviewed as part of this amendment. **This TDD does NOT change any code** — the table is the **handover contract** for the next DEV batch.

| ID | Finding | `file:line` | Acceptance criterion (normative) | Severity |
|----|---------|------------|----------------------------------|----------|
| **M1** | **`isAnnIndexName` is a SUBSTRING match** (`includes('hnsw')`) ⇒ a **false positive** with a btree index whose name contains "hnsw", and a **false negative** with the **ivfflat** fallback (which the TDD §4.3 `:444-453` already documents as the fallback). The constant `ANN_INDEX_NAME` is **exported but never used** | `backend/src/modules/memory/vector/ann-plan-evidence.ts:36-41` | the ANN index is matched by **exact name against a whitelist** (the whitelisted ANN names: `idx_kv_embedding_hnsw` **and** `idx_kv_embedding_ivfflat`); the `includes('hnsw')` test **survives only as a clearly-labelled heuristic** (the report names it as such, it never decides a verdict); **unit tests** cover (a) a btree index named e.g. `idx_kv_hnsw_backup` ⇒ **NOT** an ANN index, (b) `idx_kv_embedding_ivfflat` ⇒ **IS** an ANN index, (c) `idx_kv_embedding_hnsw` ⇒ IS | **Minor** |
| **M2** | the **V-7 reader** accepts `provisional === true` only when the value is **truthy** (a different truthy value slips through) and treats an **absent** `staleRows` as **0** | `backend/scripts/kb-vector-store/lib/verify/verify-explain.mjs:70-75` | the reader **rejects** any artefact with `provisional !== false` (i.e. `true`, `undefined` **and** any other truthy value are all refused); `staleRows` **MUST be present** and **`=== 0`** — an absent `staleRows` is a **rejection**, not a pass; (optionally) `corpus.seededRows` **MUST be a number** | **Minor** |
| **M3** | the README / the UG claim *"the plan really flips"* is **not reproducible** from the committed artefact, and the stated reason (*"the 1 ms quantum of `Date.now()`"*) is **obsolete** — the harness now uses **`performance.now()`** (P-4a) | `backend/scripts/kb-vector-store/README.md:281-286`; `documents/SA4E-467/UG.md` (the G-5 block) | the README / the UG cite an **observable** run or log for the flip, **or** the claim is softened to *"the plan **may** flip"*; the sentence about `Date.now()` is **corrected** to *"the harness now uses `performance.now()` (P-4a)"* ⇒ the obsolete justification is removed | **Minor** |
| **M4** | the drain does **NOT** `REINDEX` / `ANALYZE` after the re-embed ⇒ the *"build AFTER the re-embed"* leg of §4.3 depends on the manual **T+3-4** | `backend/scripts/kb-vector-store/drain-vectors.mjs:120-130`; `backend/scripts/kb-vector-store/lib/drain/drain-tasks.mjs` | **either** the drain performs the index build / `REINDEX` + `ANALYZE` itself after a re-embed batch, **or** it **prints a mandatory warning** naming the exact command that must be run (T+3-4) — the warning is visible in the drain report (`indexRebuildRequired: true`) | **Minor** |
| **M5** | **two write paths into `knowledge_vectors` bypass the model-space guard**: `KbVectorStore.upsert()` and `applyMigrationPlan()` (both **public**; today only the tests call them) | `backend/src/modules/memory/vector/vector-store.ts:56-60` (+ `vector-store-sql.ts:12-35`); `backend/src/modules/memory/vector/vector-migration.ts:155-174` | both are made **internal** (not exported) **or** marked **`@deprecated`** with a pointer to the canonical writer, **or** they are routed **through** the guard (RE-A-2). **If a public path is kept, §5.6.1 MUST list it as a FORBIDDEN write path** — the G-2 enumeration ("exactly three write paths") would otherwise be false | **Minor** |
| **M6** | the **prod read-only** artefact does **not prove** the read-only mode (it is only inferred from the statement) | `documents/SA4E-467/evidence/kb-vector-prod-readonly.log:1-21` | the transcript contains **`BEGIN READ ONLY`** (or a `SET default_transaction_read_only = on`) — or the artefact carries **`session_read_only: true`** ⇒ the read-only claim is **machine-checkable** | **Minor** |
| **M7** | **no unit test** for `compareRepresentations` (the pure V-5 float32 math) and for `measureByteIdentity` (the batching) | `backend/scripts/kb-vector-store/lib/verify/verify-checks.mjs:61-80`; `backend/scripts/kb-vector-store/lib/verify/verify-population.mjs:46-84` | the unit tests cover: **identical** representations · a **1-ULP** difference · a **different length** · a **bytea that cannot be decoded** ⇒ the V-5 gate is provably exact (S-2 / D21 made this the **normative** form) | **Minor** |
| **M8** | **V-6′ with an EMPTY sample** (`KB_VECTOR_REEMBED_SAMPLE=0`, or no ONNX row available) ⇒ `min = null` ⇒ `null >= 0.95` is **false** ⇒ the check reports **FAIL** instead of *"not measured"* | `backend/scripts/kb-vector-store/lib/verify/verify-embedding.mjs:47,53,63`; `backend/scripts/kb-vector-store/lib/verify/verify-vectors.mjs:125-127` | an empty sample is reported as **`passed: null`** + the label **`"not measured"`** — it is **distinguishable from a failure**. **This rule is part of the V-6′ specification itself** (§4.8.3.1, the `measured` / `passed` row) ⇒ the implementation MUST follow the §4.8.3.1 contract, not only this backlog item | **Minor** |
| **M9** | a **NaN** component ⇒ `cosine = NaN` ⇒ the row is **not counted as drifted** and `min = NaN` ⇒ the V-6′ / V-10 distribution is **corrupted** | `backend/scripts/kb-vector-store/lib/verify/verify-checks.mjs:35-49` | a **`Number.isFinite` guard** in `parsePgVector` / `cosine`; a NaN is **NOT COMPARABLE** ⇒ it is **fail-closed** (it is counted as a failure of the comparison, **not** as "not drifted") and it is published in `nonComparable`. **This rule is part of the V-6′ specification itself** (§4.8.3.1, the `nonComparable` row) | **Minor** |
| **M10** | the **benchmark seed path** writes the `embedding` column **without the model-space guard** — it was caught **after** the fact by G-2, so it is **not** a zero-write path | `backend/scripts/kb-vector-store/lib/benchmark/benchmark-corpus.mjs:57-90` | **either** the seed calls the guard **before** writing, **or** §9.3 **B-3** states explicitly that the seed is the **4th write path**, **outside the scope of G-2**, and that it is compensated by G-2 / G-3 ⇒ the G-2 enumeration ("exactly three write paths") becomes **true** | **Minor** |

> **⇒ the handoff to DEV batch 4.** The 10 items above are **independent** of the 5 spec findings closed in this amendment ⇒ they can be implemented **in parallel** with the T+3 chain. **None of them changes an AC verdict** (they are code MINOR by the TA's classification) ⇒ the T+3 chain may proceed **without** waiting for batch 4, provided the two items that the V-6′ specification itself makes normative (**M8** and **M9**) are implemented **before** the T+3-6 run — they are part of the **V-6′ contract**, not optional hardening.

#### 14.4.1 The v3.2 code deltas — the **3 SM findings** as an implementation checklist (D30 · D31 · D32)

> **These are NOT part of the M1…M10 backlog above** (that table is **unchanged** by v3.2). They are the **code consequences** of the 3 spec findings the SM raised after reading the shipped code ⇒ they are **normative** (a DEV implementation that ignores them does **not** conform to the TDD v3.2) and they **block** the T+3 chain in a different way from the M1…M10 items: **D30 and D31 block the drain of the 244 (AC-A.2) and the re-embed (AC-A.1b); D32 blocks the ORDER of the two legs, not the code itself.**

| # | Finding | The file → the function → the lines | The change | Blocks | Severity |
|---|---------|--------------------------------------------|------------|--------|----------|
| **V2-1** | **D30 (a)** — the drain must **load the current text** of the entry | `backend/scripts/kb-vector-store/lib/drain/drain-tasks.mjs` → **`selectCandidates`** (`:16-25`) | the candidate query carries the **scope** predicate (`KB_VECTOR_DRAIN_SCOPE` = `all` \| `stale`; the discriminator `content_hash <> ''` — §11.5 SC-1…SC-3) **and** the **backoff** predicate (`next_attempt_at IS NULL OR next_attempt_at <= now()` — HI-1) **in the SAME statement** (HI-3), and it **joins / loads** `knowledge_entries.summary` + `.content` so that the guard has the **current text** (ST-1) | the drain of the 244 (AC-A.2) | **MAJOR** |
| **V2-2** | **D30 (b)** — the **stale-text branch** + the **no-orphan `PROCESSING`** guarantee | `backend/scripts/kb-vector-store/lib/drain/drain-tasks.mjs` → **`processOne`** (`:54-101`) | add the branch: `sha256(payload.text) == sha256(currentText)` ⇒ embed `payload.text`; `!=` ⇒ embed **`currentText`** + `payloadStale++` + `payloadStaleRows.push({taskId, entry_id, payloadLen, currentLen, payloadHashPrefix, currentHashPrefix})`; a **missing** `knowledge_entries` row ⇒ **dead-letter `entry_not_found`**; an **empty** current text ⇒ **dead-letter `invalid_payload`** (both via the **468** helpers, `decideDeadLetter` / `markDeadLettered`); **every** exit path ends the task in a **terminal state** — **never** `PROCESSING` (ST-5) | the drain of the 244 (AC-A.2) | **MAJOR** |
| **V2-3** | **D30 (c)** — the report must publish the new fields | `backend/scripts/kb-vector-store/drain-vectors.mjs` → the runner (`:80-134`) | publish **`payloadStale`** + **`payloadStaleRows[]`** in **every** mode; validate `KB_VECTOR_DRAIN_SCOPE` / `KB_VECTOR_LIMIT` **before** the first write (HI-2, zero-write); publish `scope` / `limit` / `candidates{all,stale}` / `budgetExhausted` (D24, unchanged) | the drain evidence (AC-A.2) | **MAJOR** |
| **V2-4** | **D31** — one canonical recipe A + one source of truth for the re-enqueue hash | `backend/scripts/kb-vector-store/lib/migrate/migrate-apply.mjs` → **`requeueStale`** (`:148-168`) | the payload text (`:153`) and the hash source (`:155`) MUST be **one expression** built on the **canonical recipe** (`buildEmbeddingText` — §4.6.1c RA-1); the SQL form becomes `left(coalesce(e.summary,'') \|\| ' ' \|\| coalesce(e.content,''), 4000)` (RA-2) ⇒ `pending_tasks.content_hash = sha256(payload.text)` (RA-3/RA-4) | the re-embed (AC-A.1b) | **LOW** |
| **V2-5** | **D32** — the **order** is a precondition | **no code change** — the **runbook** (§12.5 steps 6 / 14, §12.5.1, T+3-3) + the **verifiable** read-only check (`SELECT count(*) … WHERE content_hash <> ''` = 581, FV-15) + the **stop condition** (`candidates.stale: 0` ⇒ not evidence, OR-3/OR-4) | the operator / QA procedure ⇒ **the SM must add it to the DPG runbook** | the re-embed (AC-A.1b) | **LOW** |

> **⇒ the handoff to DEV batch 4 (v3.2).** **V2-1 / V2-2 / V2-3** (D30) are the **only** items that change the **runtime behaviour** of the drain ⇒ they are **prerequisites** of the 244-drain (AC-A.2) and therefore of the **whole** T+3 chain. **V2-4** (D31) is a **prerequisite** of the re-embed (AC-A.1b) — the re-enqueued hash is the `scope=stale` discriminator, so a wrong hash is a wrong scope. **V2-5** (D32) is a **runbook** item ⇒ it is carried into the DPG by DevOps; it needs **no** code. ⇒ **the cross-ticket dependency list is EMPTY** — in particular, **the SA4E-468 TDD does NOT need an amendment**: the two dead-letter classes (`entry_not_found`, `invalid_payload`) already exist in its taxonomy (`dead-letter.ts:44,46,65,66`) and its module (H-3) is **not** edited.

---

## 15. AC Traceability (SA4E-467)

> The authoritative AC wording is the Jira issue SA4E-467 (fetched 2026-12-16). The table below maps each acceptance criterion to the section of this TDD that satisfies it and to the evidence that proves it. Where the AC wording could not be re-verified during this session, the row is marked **"chưa xác minh"** and listed again in §16.

| AC | Requirement (paraphrase) | Design section | Evidence / verification | Status |
|----|--------------------------|----------------|--------------------------|--------|
| AC-A.1 | Migrate the 2,591 legacy vectors into the vector store, carrying the model, the dimensions and a content hash; report the migrated / skipped / mismatched counts with a concrete reason | §4.2, §4.5, §4.6, §4.8.2, §4.8.3, §6.3 | the migration report (JSON + Markdown) with `scanned = migrated + skipped + mismatch` and a `reason` per skipped row; `npm run kb:vector:migrate:plan`. **Expected on the current corpus: `migrated = 2,010`, `skipped = 581` (reason `hash_backend_signature_not_comparable`), `mismatch = 0`** (§4.6.2). **All 2,591 rows carry a full, measured provenance** (`model`, `dimensions`, `content_hash`, `backend_kind`, `needs_reindex`, `source`, `provenance_source`) — V-1. **2,010 are searchable immediately** (the ONNX space); the **581 hash rows are `needs_reindex = true`** and are excluded from the searchable set until the **re-embed pass** of §4.6.5 turns them into ONNX vectors. **The final target of the ticket is 2,591 searchable rows in one vector space** (467-R-1 … 467-R-5). *The two readings of this AC are recorded in Q-6 — the SA's proposal: AC-A.1 = "2,591 rows with full provenance", plus the explicit sub-criterion AC-A.1b = "2,591 searchable after the re-embed"*. **Clarification on `content_hash` (SM decision 2026-12-16 ~15:40, audit #2):** `content_hash` = sha256 of the entry's **current** text (recipe A) — it is the **re-index / dedupe key of the current text**, **NOT** evidence that the vector was produced from exactly that text (the ingest history used **≥ 2 recipes** — recipe A 58,7 %, recipe B `content` only 14,0 %, neither 23,3 % — and **41,3 %** of the rows have drifted from their current text; §4.6.1b). The **runtime** verdict is the **space** verdict (§4.6.2) alone | **Designed** |
| **AC-A.1b** | *(the SA's proposed sub-criterion of AC-A.1 — pending the SM's decision, Q-6)* The corpus ends in **one vector space**: 0 stale, 2,591 searchable, 1 distinct model, 0 hash vectors in `embedding` | §4.6.5, §7.2a, §12.5 steps 6 / 14 | 467-R-1 … 467-R-5 + V-1b / V-1c / V-1d / V-9; the re-embed report (581 inferences, the duration recorded) | **Designed** |
| **AC-A.1c** | *(the SA's proposed sub-criterion of AC-A.1 — SM-chartered 2026-12-16 ~15:40, audit #2)* The **text-drift rate of the migrated rows is measured and reported**: `legacy_text_drift_rate` = the share of the migrated rows with `cosine(stored_vector, fresh_recipe_A_embedding) < 0.95`, measured over the **whole 2,010** population (not a sample) and exposed in `GET /api/v1/kb/vector/stats`. **Proposed threshold: ≤ 50 %** (the currently measured value ≈ **41 %** — the 150-row id-stratified sample measured **41,3 %**; §4.6.1b). **REPORTING-ONLY — this criterion NEVER blocks** AC-A.1 / AC-A.4 / AC-A.5: the drift is a consequence of a 4-month ingest history, **not** a migration defect, and the ANN needs a homogeneous **space**, not a homogeneous **text** (§9.3 S-7). **⛔ S-1 / D19 / D26 (v3.1): the criterion change did NOT touch the charter.** The exact number stays **839 / 2,010 = 41,74 %** over the **pinned** population (§4.8.3.1); the withdrawn V-6 (a hard `≥ 0,95` gate on the same quantity) is replaced by **V-6′**, which is **drift-invariant** ⇒ the drift is still **measured and reported** and still **never blocks**. The alternative of redefining V-10 over the 2,591 rows (⇒ 32,38 %) was **rejected** because it would change this chartered number (§14.1 R-18). **⛔ D33 (v3.3) — THE NUMBER IS UNCHANGED AND IS NOW MEASURED ON THE WHOLE POPULATION:** the **exact** whole-population value stays **839 / 2.010 = 41,74 %** (the `r_pop` of V-6′, measured **in the same run** over the **same pinned population** — the charter's *"the same run"* requirement, §4.8.3.1, R-18) ⇒ the v3.3 criterion change did **not** touch AC-A.1c, the drift rate, or its reporting-only character | §4.6.1b, §4.6.3, §4.6.4, **§4.8.3.1**, **§4.8.3.2**, §6.1, §10.2, §9.3 S-7 | the verification report's `legacyTextDrift` block (`population = 2,010`, `recipe = summary_content_4000`, `threshold = 0.95`, `drifted`, `driftedRate`) + the `stats` payload §6.1 + the **V-6′** block (`r_s`, `r_pop`, `toleranceBand`, `p05`, `p50`, `scores[]`, `population{filter,count}` for both sides **+ — v3.3 — `p05_pop`, `p50_pop`, `populationPercentiles`, `absoluteFloor`, `floorMargin`, `relativeFloor`, `partA.absolutePassed`, `partA.relativePassed`, `partB.antiCollapseMedian`, `partB.antiCollapsePassed`**) | **Designed** |
| AC-A.2 | Drain the 244 `VECTOR_EMBEDDING` backlog tasks | §11 | `VECTOR_EMBEDDING` PENDING = 0, or every remaining row dead-lettered with a reason (§11.4). **Scope note (important):** the 244 PENDING tasks are **not** the same as the 581 stale rows — the 581 entries already have a **COMPLETED** `VECTOR_EMBEDDING` task (2,591 completed = the number of legacy vectors), so **the drain of the 244 does NOT cover the 581**. The 581 are brought back by the **separate re-embed pass** of §4.6.5 (`npm run kb:vector:migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1` + a second `npm run kb:vector:drain:apply`), which is a **distinct acceptance item** (AC-A.1b) and must not be reported as covered by AC-A.2 | **Designed** |
| AC-A.3 | Use pgvector with an HNSW ANN index and actually read through it | §4.1, §4.3, §4.7, §4.9 Q-1, §7.3, §9.3, **§15.1a** | **the QA sign-off criteria of §15.1a** (4 criteria, C-A.3-1 … C-A.3-4): the index exists with the right opclass / parameters (`pg_indexes`), the `EXPLAIN` of the **real** query shape **with the `JOIN knowledge_entries`** on a corpus **≥ 10,000** rows shows `Index Scan using idx_kv_embedding_hnsw` (and **no** `Seq Scan on knowledge_vectors`), `GET /api/v1/kb/vector/health` returns `annAvailable: true` + `mode: "ann"`, and — **on the real 2,591-row corpus only the planner cost is observed, which is NOT a defect** | **Designed** |
| AC-A.4 | Measure p95 on a corpus of >= 10,000 chunks | §9.3, §12.5 | the benchmark artefact on the **UAT database `sa4e_db_uat`** (the same server as prod) (§9.3 B-0 … B-5). **Precondition:** the corpus must be **homogeneous in one vector space** — the gates G-1 … G-3 (§9.3) must pass first, and the synthetic seed uses the **real ONNX backend** (never random noise, never the hash backend) | **Designed** |
| AC-A.5 | Keep the quality of the ANN results close to the exact scan (recall) | §9.3 | recall@10 >= 0.95 over 200 held-out queries against the exact-scan ground truth, measured on the **UAT database `sa4e_db_uat`** (§9.3). **The measured corpus must contain only ONNX vectors**: 2,010 migrated + 581 re-embedded (or the 12,000 synthetic ONNX rows) — **a hash-space vector must never enter the corpus or the query set**, otherwise the distance is meaningless and the metric is a coin toss (§9.3 S-6, G-1 … G-3) | **Designed** |
| AC-A.6 | If the ANN path is unavailable, degrade gracefully **and warn** — never fail silently | §5.5, §7.3 R-6, §7.5, §9.2 | the fallback sets `degraded: true`, logs a warn with `fallback: 'exact_scan'` and is reported by `/health` | **Designed** |
| AC-A.7 | A dimension or model mismatch must be skipped and logged, not break the query | §4.6.2, §4.6.3, §4.6.4, §4.6.5, §4.9 Q-1, §5.5, §13.5 I-5 / I-6 | the ANN query filters on `model = ? AND dimensions = 384 AND needs_reindex = false`; the application re-validates each row and counts the skips. **The 581 hash rows are exactly this case — a deliberate, measured skip**: they are logged with the reason `hash_backend_signature_not_comparable`, they carry `needs_reindex = true`, they are **never** written into the ONNX column (V-1d = 0), and they are brought back by the **re-embed mechanism** of §4.6.5 (not by ignoring them) | **Designed** |
| AC-A.8 | The migration must be idempotent — running it twice changes nothing | §4.8.2, §4.3, §13.5 I-1, §13.4 E-6 | the UPSERT targets a unique index; the second run reports `migrated: 0` and an unchanged checksum | **Designed** |
| AC-A.9 | SQLite keeps the same logical behaviour (no pgvector dependency) | §4.2, §4.4, §9.2, §13.4 E-3 | the same columns and the same semantics; the SQLite read path is a brute-force cosine; the E2E suite runs on SQLite and asserts `mode: 'exact_scan_fallback'`. **A valid parity requires the same PG version + the same extension version** — the PG branch runs on the UAT database `sa4e_db_uat` ⇒ PG 16.13 + pgvector 0.8.2, i.e. **identical to prod**; the SQLite branch must return the **same top-k** for the same query vector, which the integration suite asserts by computing both rankings from the same fixtures (§13.5). **⛔ N7 (v2.0) — the same-top-k cross-engine assertion is KEPT** (SM decision): it is amended **only** if it is **technically impossible**, and then **only** with an explicit written reason in §16. **The technical note (for the implementation, not a relaxation):** the PG branch ranks by the pgvector cosine distance (`<=>` = `1 − cosine`) while the SQLite branch computes the cosine in JS (`1 − dot/(‖a‖·‖b‖)`) ⇒ the two orderings can differ on **ties / near-ties** ⇒ the assertion compares the **top-k sets** with a **deterministic tie-break** (`entry_id ASC`) and a **documented tie tolerance** (a cosine delta ≤ `1e-6` ⇒ the two rows are interchangeable), **not** a bit-identical row order. The **engine must be identical** (PG 16.13 + pgvector 0.8.2) — a different pgvector version changes the distance arithmetic and is **not** a parity failure | **Designed** |
| AC-A.10 | Unit + integration tests executed against a real engine (no mocked DB) | §13.2, §13.5, §13.6 | the integration suite runs against the **UAT database `sa4e_db_uat`** (primary) or a Testcontainers PostgreSQL with pgvector (`backend/tests/integration/pg-memory.test.ts` pattern, **pgvector image**) | **Designed** |

> **Evidence status for AC-A.1 / AC-A.1b / AC-A.1c / AC-A.2 / AC-A.3 / AC-A.4 / AC-A.5 / AC-A.9 / AC-A.10.** The design is complete, and the **infrastructure premise is now satisfied** (D-8): the UAT database `sa4e_db_uat` lives **inside the prod Postgres instance** ⇒ PG 16.13 + pgvector 0.8.2 ⇒ the measurement runs on the **exact** engine prod uses.
> - **AC-A.1** is proven by the migration report + V-1 (**2,591** rows with full provenance, **2,010** migrated, **581** skipped with a concrete reason). **AC-A.1b** (the proposal of Q-6, **chartered by the SM on 2026-12-16 ~15:40**) additionally requires the **re-embed pass** of §4.6.5 ⇒ **2,591** searchable in one space (467-R-1 … 467-R-5).
> - **AC-A.1c** (the text-drift criterion, **chartered by the SM on 2026-12-16 ~15:40**) is proven by **V-10** (the exact `legacy_text_drift_rate` over the whole **2,010**) + its exposure in `stats` (§6.1). It is **reporting-only** — it never blocks AC-A.1 / AC-A.4 / AC-A.5. **⛔ D33 (v3.3) — the measured value on the pinned population is 839 / 2.010 = 41,74 %** (the `r_pop` of V-6′, same run, same population) — **the chartered number is unchanged**.
> - **⛔ D33 (v3.3) — THE CURRENT VERIFICATION ARTEFACT IS **ENGINEERING DATA ONLY** — AC-A.4 / AC-A.5 (and AC-A.1) are **NOT** signed by it.** The T+3-6 run of **2026-12-17** on the UAT `sa4e_db_uat` produced **`failed: ["V-6-prime"]`** (12/13 checks PASS) ⇒ under the evidence-acceptance rule of §9.3.4 (G-3) and the admissibility condition #7 of §12.5 (T+3-10), an artefact whose `failed[]` contains `"V-6-prime"` is **NOT admissible** ⇒ **AC-A.4 / AC-A.5 stay UNSIGNED** ⇒ the chain **T+3-5 → T+3-6 → T+3-7** **MUST be re-run** after the DEV batch of §4.8.3.2 lands ⇒ only the **new** artefact (`failed: []`, `notMeasured: []`, `v6prime.passed: true`) may sign them. **⛔ the cause is a SPEC defect, not a code defect:** the v3.1 floor `p05 ≥ 0,60` was an **unmeasured assumption** (§14.1 R-20) ⇒ it was **above** the measured `p05_pop = 0,362802` ⇒ it blocked the **chartered** drift ⇒ it is **withdrawn** and replaced by the drift-invariant criterion of §4.8.3.1 (v3.3), which **PASSES on the real corpus** (`p05_sample = 0,543728 ≥ max(0,30 ; 0,262802) = 0,30`; `p50_sample = 0,994488 ≥ 0,90`; `\|0,34 − 0,4174\| = 0,0774 ≤ 0,336689`; `p50_pop = 0,994678 ≥ 0,90`) **and** keeps the **wrong-space double detection** (`p50_pop ≥ 0,90` — the anti-collapse guard, R-21).
> - **AC-A.2** covers the **244 PENDING** tasks **only**; the **581** stale rows are a **separate** scope (AC-A.1b) because their `VECTOR_EMBEDDING` tasks are already **COMPLETED** (§4.6.5, §15 AC-A.2).
> - **AC-A.3 / AC-A.5** are proven in the **integration** layer against the UAT database (a Testcontainers pgvector image is the hermetic fallback) (§13.5).
> - **AC-A.4** (the 12,000-row benchmark) runs on the UAT database; the corpus is **seeded synthetically there** (never on prod), it uses the **real ONNX backend**, and the artefact records the **limitations** of a synthetic corpus (S-3 … S-7) (§9.3).
> - **AC-A.9** (the SQLite parity) is provable **today** — the E2E suite runs on SQLite and asserts `mode: 'exact_scan_fallback'`; the parity is **logical** (the same columns and semantics), because SQLite has no vector type (§4.2, §4.4), plus the **same top-k** assertion against the PG branch (§13.5).
> - **AC-A.10** is satisfiable today for the unit/E2E layers; the PG integration layer runs against the UAT database or a Testcontainers pgvector image.
>
> The **remaining** gate is the **ordering**: the UAT steps (§12.5 steps 3-9) and the **QA sign-off** (step 9) must complete **before** any prod step (steps 12-16). No criterion may be reported as evidenced on an engine that does not match prod (**pgvector 0.8.x / PG 16.x**), and **no criterion may be reported from a corpus that mixes the ONNX and the hash space** (§9.3 G-1 … G-3). The **text drift** of the migrated rows is **not** such a blocker (AC-A.1c, §9.3 S-7).

### 15.1a AC-A.3 — the QA sign-off criteria (N7, v2.0 — the SM-chartered D6 criteria)

> **SM decision (D6), 2026-12-16.** AC-A.3 is signed **only** against the four criteria below. They are **observable, machine-checkable** and they are evaluated on the **UAT database `sa4e_db_uat`** (the prod engine, §3.2). **A criterion that cannot be evaluated at the 2,591-row scale is NOT converted into a defect** — the corpus is simply too small for the planner to prefer an index scan, and that is a **planner cost fact**, not a defect of the ticket.

| # | Criterion | How it is checked | Pass condition |
|---|-----------|-------------------|----------------|
| **C-A.3-1** | **the HNSW index exists with the right opclass and build parameters** | `SELECT indexname, indexdef FROM pg_indexes WHERE indexname = 'idx_kv_embedding_hnsw';` on `sa4e_db_uat` | the definition shows **`USING hnsw (embedding vector_cosine_ops)`** **and** **`WITH (m=16, ef_construction=64)`** |
| **C-A.3-2** | **the planner really uses the index — on a corpus of ≥ 10,000 rows, with the REAL query shape** | `EXPLAIN (ANALYZE, BUFFERS)` of the **real** `KbVectorStore.annSearch` shape — i.e. the query **with the `JOIN knowledge_entries`** (the shape of `backend/src/modules/memory/vector/vector-store.ts:108-132`: `JOIN knowledge_entries … WHERE v.embedding IS NOT NULL AND v.needs_reindex = false AND v.dimensions = $n AND v.model = $m ORDER BY v.embedding <=> $q LIMIT 10`) — executed on the **12,000-row real-ONNX corpus** of §9.3 (B-0 … B-6), in the **same run** as the official measurement (§12.5 T+3-7) | the plan contains **`Index Scan using idx_kv_embedding_hnsw`** and **does NOT** contain **`Seq Scan on knowledge_vectors`**. The **JOIN to `knowledge_entries` MUST be present in the tested shape** — a plan over `knowledge_vectors` alone would not prove that the **production** query (which joins) can use the index. **⛔ G-7 (v3.0) — the EXPLAIN currently stored in the evidence is a SINGLE-TABLE plan (no `JOIN knowledge_entries`) ⇒ it does NOT satisfy C-A.3-2 ⇒ it MUST be re-captured in the T+3 run** (§12.5 T+3-7, on the **≥ 10,000-row** corpus, in the same run). **⛔ G-4 (v3.0): the ANN arm's plan is PINNED** with `SET LOCAL enable_seqscan = off` and **published per swept `ef_search`** (P-6a) ⇒ the plan of the measurement does not depend on the planner's whim (which is exactly what happened at ~2,010 rows — §9.3.1, G-5) |
| **C-A.3-3** | **the runtime reports the ANN mode** | `GET /api/v1/kb/vector/health` (the endpoint of §6.2) | the payload contains **`annAvailable: true`** **and** **`mode: "ann"`** (not `exact_scan_fallback`, not `degraded: true`) |
| **C-A.3-4** | **the planner cost on the real 2,591-row corpus is OBSERVED, not judged** | the same `EXPLAIN` executed on the real corpus (2,591 rows) | at this scale the planner legitimately picks a `Seq Scan` — the criterion is **only** that the plan was **captured and recorded** in the evidence artefact. **There is NO index-scan requirement at 2,591 rows** and **NO defect is raised** if the planner chooses the sequential scan. The row count is below the planner's cost threshold for an HNSW index scan; raising it would be a false finding. **⛔ G-5 (v3.0) — the reason is refined (not changed): the plan choice at that scale is NOT deterministic — it depends on the **shape** of the query (the benchmark's ANN arm chose the **index** at ~2,010 rows, the `verify-vectors` EXPLAIN of the same shape chose a `Seq Scan`) ⇒ the criterion remains "**observe and record, do not judge**", and the observation MUST record the **plan shape** it actually got** |

**What AC-A.3 does — and does not — cover (N7, the anti-over-interpretation clause).**

| Aspect | Statement |
|--------|-----------|
| The **ANN read path** | the **only** ANN read path in this ticket is **`KbVectorSearchService`** (`backend/src/modules/memory/vector/vector-search.ts`) over `KbVectorStore.annSearch` (`backend/src/modules/memory/vector/vector-store.ts:108-132`) |
| `snapshot-retrieval.ts` | **OUT OF SCOPE.** The code-retrieval path (`backend/src/engine/retrieval/snapshot-retrieval.ts:104`) scans the **separate** `code_embedding` table (1,462,086 rows) — it does **not** read `knowledge_vectors` and it is **not** modified by this ticket (§5.6.3 + the Jira scope) ⇒ **no ANN index is expected there** and its absence is **not** a finding for 467 |
| `mem_search` | **NOT yet wired.** No **operational** path reads through the HNSW index yet: the ANN service exists and is exercised by the tests / the health probe, but the **RRF wiring of the vector path into `mem_search`** is the scope of **SA4E-461** (§1.2, §15.1) ⇒ AC-A.3 must **not** be over-interpreted as *"production traffic already flows through the HNSW index"* |
| The **sign-off** | AC-A.3 is signed when **C-A.3-1 … C-A.3-4** are recorded in the evidence artefact of §9.3.6 — **not** when a production query is observed to use the index (that is SA4E-461's acceptance) |

> **The consequence for the review.** A reviewer who finds "no operational path reads through the HNSW index" is reading the ticket **as chartered**: AC-A.3 = *"the index exists, the planner uses it at the measured scale, and the runtime reports the ANN mode"* — the **wiring** is explicitly SA4E-461. The TDD states this so that the sign-off is not blocked by an expectation the ticket never carried.

### 15.1 Requirement → design mapping (for the SM's traceability check)

| # | Requirement | Where |
|---|-------------|-------|
| R-8 (Jira decision 2026-12-16): pgvector is available; HNSW preferred, ivfflat as the fallback | §4.3 (HNSW DDL + the ivfflat fallback), §4.7 | 
| Scope: the vector row carries the model, the dimensions, a content hash, the backend kind, `needs_reindex`, the source and the provenance | §4.2, §4.3, §4.4 | 
| Scope: the `content_hash` is the **re-index / dedupe key of the current text** (recipe A) — **not** proof that the vector was produced from that text (audit #2: ≥ 2 historical recipes, 41,3 % drift) | §4.6.1b, §4.6.3, §15 AC-A.1 | 
| Scope: the 2,591 legacy vectors are migrated **with a measured provenance verdict** — the 2,010 ONNX rows are migrated as they are; the **581 hash rows are skipped, quarantined and re-embedded with the real ONNX backend** so the corpus ends with 2,591 rows in one space | §4.6 (the measured split), §4.6.1a (the text-independent confirmation), §4.6.4, §4.6.5 (the re-embed pass), §7.2a | 
| Scope: the **text drift** of the migrated rows is **measured and reported** (`legacy_text_drift_rate`, AC-A.1c) — it is **not** a gate and the 2,010 are **not** re-embedded in this ticket | §4.6.1b, §4.6.4, §6.1, §10.2, §9.3 S-7, §16 U-17 / U-18 |
| Scope: the drain of the 244 `VECTOR_EMBEDDING` tasks | §11 | 
| Scope: the **separate** re-embed of the 581 stale rows (their tasks are already COMPLETED ⇒ outside the 244) | §4.6.5, §12.5 steps 6 / 14, §15 AC-A.1b |
| Out of scope: ANN for the `code_embedding` code path (1,462,086 rows) | §1.2, §5.6.3 (`snapshot-retrieval.ts` is **not** modified) | 
| Out of scope: the RRF wiring of the vector path into `mem_search` | §1.2 — that is **SA4E-461** | 

---

## 16. Items That Could Not Be Verified

The following are **chưa xác minh** (not verified) as of 2026-12-16. They must be confirmed by DEV/QA during implementation; none of them is a fabricated assumption.

| # | Item | Why it could not be verified | How to close it |
|---|------|-------------------------------|-----------------|
| U-1 | The exact wording of AC-A.1 … AC-A.10 | the Jira AC list was retrieved earlier in the session but the verbatim text is not retained in this document; the mappings in §15 use paraphrases | the DEV/QA agent re-reads the Jira issue and checks the §15 mapping cell by cell |
| U-2 | The p95 numbers and the recall@10 on a >= 10,000-chunk corpus | the benchmark corpus does not exist yet and must not be created on prod | run §9.3 on the **UAT database `sa4e_db_uat`** (seeded synthetically there) and store the artefact |
| U-3 | Whether the HNSW index is actually chosen by the planner at 10 k rows | prod holds 2,591 vectors and 0 rows in `knowledge_vectors`, so no ANN plan can be observed there | §9.3 B-5 + I-3 |
| U-4 | The exact re-embed cosine for the **whole** ONNX group (2,010 rows) — **partially closed by audit #2** | the 12-row probe has been superseded by the **150-row id-stratified** measurement of audit #2 (recipe A: mean 0,8561, p50 0,9912, **58,7 % ≥ 0,95**, **41,3 % drifted** — §4.6.1b); the **exact** whole-population number is still open (U-17) | the `--reembed-sample` pass (N=50 stratified, ONNX group only) + the report, and the exact `legacy_text_drift_rate` over the whole 2,010 (V-10, ≈ 80 s) |
| U-5 | Whether the production `DATABASE_URL` uses TLS | the connection string is a Docker secret and was not inspected (SA has no write/read mandate on secrets) | the DevOps agent confirms it before the prod migration (§12.2) |
| U-6 | Whether the ONNX model can be loaded **in the prod container** (the cache path, the memory limit 1 GB) | the SA did not start the prod container. **Mitigated by audit #2**: the ONNX backend **loads successfully from the local cache with no network** (cold load **1,569 ms / 1,824 ms**) ⇒ **F-1 is removed as a live risk** (§4.6.5); what remains unverified is only the **prod container's** cache path / memory headroom | the deploy smoke test (§12.5 step 11) + the re-embed pass (§12.5 step 14); the cache is warmed **before** the re-embed (a cold cache ⇒ a one-off ~90 MB download, not a blocker) |
| U-7 | The exact wall-clock duration of the migration and the HNSW build on prod | not executed (no writes allowed) | the dry-run report (§12.5 step 3) gives the read-side estimate |
| U-8 | Whether `kb:embeddings` (101 rows with a bytea `vector`) or `embeddings` (0 rows) need the same treatment | they are **not** KB vectors and were excluded from scope | explicitly out of scope; a future ticket if the MCP tool embeddings become searchable |
| U-9 | The number of `knowledge_entries` rows that have a vector but **no** corresponding task | the drain covers only the 244 tasks; the migration covers the 2,591 legacy rows independently | §4.9 Q-3 (`provenance/staleness sweep`) after the migration |
| U-10 | Whether another agent is concurrently editing `backend/package.json` | the working tree contains unrelated modifications (§5.6.4 H-1) | the SM resolves the `package.json` hotspot before the merge |
| U-11 | The **final UAT endpoint** (host/port/credentials) and the exact `db:uat:*` script names | the DevOps `db:uat:*` scripts are being finalised; the SA must not hardcode the connection | the scripts read the endpoint from `backend/.code-intel/database.json` via `DATABASE_URL` / `PGHOST` + `PGPORT` (never hardcoded); the pre-flight records the measured engine in the artefact (§4.8.2.1) |
| U-12 | Whether the repo compose will be aligned with the real prod topology (`pgvector/pgvector:pg16`, manually started, no compose labels) | that alignment awaits the SM/user's approval and is **outside** 467's scope | the SM decides; 467's design is immune to the outcome because the version gate is runtime-verified and the UAT already runs on the prod server |
| U-13 | The exact wording of the DevOps `db:uat:*` CLI contract (the aliases, the env names, the exit codes) | **CLOSED — MEASURED from the shipped code + the 8/8-PASS safety audit (SM charter C-5, 2026-12-16 ~17:00).** The real contract: aliases `db:uat:info` · `db:uat:backup` · `db:uat:reset` (**PLAN**) · `db:uat:reset:plan` · `db:uat:reset:apply` · `db:uat:down` (**REFUSE**) · **`db:uat:down:apply`** (there is **no** `db:uat:down:yes`) · `db:uat:env`; env `DB_UAT_APPLY=1` · `DB_UAT_DOWN=1` · `DB_UAT_TARGET=<db>` · `DB_UAT_SOURCE=<path>` (**no** `DB_UAT_MODE`, **no** `DB_UAT_ALLOW_DROP`, **no** `DB_UAT_TARGET_DB`); the target allow-list is `sa4e_db_uat` + `sa4e_db_uat_scratch` + their staging / retired names ⇒ **prod `sa4e_db` is refused** by `assertManagedName`, and `assertNotLiveDatabase` refuses the live database of `database.json`; `npm_config_apply` / `npm_config_dry_run` / `npm_config_yes` **never** grant authorisation. Evidence: `backend/package.json:32-39`, `backend/scripts/db/uat-db-lib.mjs:62-67, 78-89, 96-117, 132-159`, `documents/KB-RAG-PIPELINE/evidence/uat-db/db-uat-safety-audit-2026-12-16-16-45.log` (**8/8 PASS**). 467 only **references** these scripts (§4.8.3) and implements its own against the fail-safe contract of §4.8.2.1 — it never depends on a flag being passed through `npm run` |
| U-14 | The **synthetic corpus fidelity** on the UAT: the ANN/exact comparison is valid on any corpus, but a production-quality ranking claim is not (§9.3 S-3) | a synthetic corpus cannot reproduce the real semantic distribution | the benchmark artefact states the limitation explicitly; the **real** corpus (2,591 ONNX rows after the re-embed) is measured separately as a secondary evidence (S-4) |
| **U-15** | ~~**The real cost of the re-embed pass**~~ — **RESOLVED: MEASURED (SM, 2026-12-16 ~15:40, audit #2 §6)** | the SA's "30 – 90 s" was an **order-of-magnitude estimate**; it is now a **measurement**: warm **35,6 ms / embed** (sample 150) · **42,2 ms** (sample 26) · **57,9 ms** (sample 30, longer texts) · cold load **1,569 ms / 1,824 ms** · **581 rows ≈ 21 – 34 s** (sequential, CPU). The ONNX backend **loads from the local cache with no network** ⇒ **F-1 is removed as a live risk** (§4.6.5). The measured values are now in the cost table of §4.6.5 | **CLOSED — measured.** The DEV still records the real `durationMs` / task count in the re-embed drain report (the same field 468 uses) so the artefact matches the run, and records the model-cache state in the runbook |
| **U-16** | Whether the **text** behind the 581 hash rows is still present and complete enough to re-embed | the audit proved the *space*, not the *text quality*; a row whose content is empty would fail to re-embed | the re-embed pass itself: every failure is logged per `entry_id` with the reason, dead-lettered if terminal (§4.6.5 F-2), and the residual count is reported in `stale_vectors` |
| **U-17** | ~~**The exact value of `legacy_text_drift_rate` over the WHOLE 2,010 migrated rows**~~ — **CLOSED (v3.1): MEASURED = 839 / 2,010 = 41,74 %** (the `legacy_bytea_converted` population, the V-10 measurement on UAT `sa4e_db_uat`, 2026-12-17 — §4.6.1b, Appendix A "fifth measurement") | the exact whole-population number was **not** known in v3.0 (the 41,3 % of the 150-row stratified sample was an extrapolation) | **CLOSED — the exact rate is published by V-10 over the pinned population (2,010)** and it is the `r_pop` of the V-6′ self-consistency test (§4.8.3.1). It remains **REPORTING-ONLY** (AC-A.1c, §9.3 S-7, U-18) |
| **U-18** | **Whether the 2,010 drifted rows should be re-embedded** (a corpus-wide re-index) | **OUT OF SCOPE for 467 by SM decision (2026-12-16 ~15:40)**: re-embedding them is a **change of the corpus's semantics**, not a migration — the vectors are in the **correct space**, therefore they are **safe for the ANN**; only their **per-row semantic freshness** is affected | **a separate re-index ticket is proposed** (the cost is trivial — 2,010 × 40 ms ≈ **80 s** — but the decision belongs to the SM/BA, not to this ticket). 467 only **measures and reports** the drift (AC-A.1c) |
| **U-19** | **N7 (v2.0) — the `content_hash` recipe is NOT uniform across the ingest paths** (a **known limitation**, recorded here as an observation; **no code change** in this ticket) | the `content_hash` of the normal ingest path is **recipe A** = sha256 of **`${summary} ${content}`** truncated to 4,000 chars (`backend/src/modules/memory/dispatchers/crud-ingest.ts:87`), but the **file-ingest** path hashes **`${summary} ${cleanText}`** (`backend/src/modules/memory/dispatchers/crud-ingest-file.ts:75-93`, where `cleanText` is the **NUL-stripped** text). ⇒ for the entries ingested **from a file**, the stored `content_hash` is **not comparable** with the hash the 467 re-enqueue would compute over recipe A ⇒ the dedupe key `(entry_id, task_type, content_hash)` of 468 (§4.6.5 R-2) does **not** match the file-ingested rows ⇒ a re-enqueue of such a row can create a **duplicate** `VECTOR_EMBEDDING` task | **OUT OF SCOPE for 467** (the ingest recipes belong to the memory module, not to the vector store) — recorded so the behaviour is **not** a surprise in the drain report. A follow-up ticket should **unify the hash recipe** (one canonical `computeContentHash`) across `crud-ingest.ts` and `crud-ingest-file.ts`; until then the drain must treat the re-enqueued row as a **new** task (which is what the UPSERT + the drain's idempotency provide) |
| **U-20** | **The silent-PASS pattern in the shipped 467 test suite** — the TA review counted **21** occurrences of `if (!fixture) return;` / `if (!client) return;` in the test files: when the fixture / the DB client is missing, the test **returns without asserting anything** ⇒ the suite reports **PASS** on a **skipped** assertion | the pattern is a **test-harness** defect, not a design defect; it is **not** one of the 7 repair groups chartered by the SM for this amendment ⇒ it is recorded here as a **remaining amendment request** (§16) instead of being silently expanded into the scope | **DEV replaces the early `return` with an explicit assertion** (`expect(fixture).toBeDefined()` / `expect(client).toBeDefined()`) **or** a `test.skip()` with a reason ⇒ a missing fixture then **fails loudly** instead of passing silently. The QA sign-off must check that no `return` precedes the first `expect` in the 467 test files |
| **U-21** | **"Ngoài ra" (v3.0) — the ANN timeout REJECTS but does NOT CANCEL the server-side query** | `withTimeout()` (`backend/src/modules/memory/vector/vector-timeout.ts:9-20`) is a `Promise.race` ⇒ on a timeout the **caller** stops waiting and degrades (§9.2), but the **query keeps running on the server** (the connection is not interrupted, no `pg_cancel_backend`, no server-side `statement_timeout`) ⇒ the residual server-side work of an abandoned query is **not bounded by the client budget** | **ACCEPTED at this step** (§7.4) — `pg_cancel_backend` is **not required** for 467; it is a **candidate follow-up** to be evaluated with the DBA / DevOps (a per-session `statement_timeout` is the lighter alternative). The behaviour is **recorded** so that a timeout in the logs is not read as "the query stopped" |

---

## Appendix A — Measured Baseline Snapshot (read-only, 2026-12-16)

The canonical query used for every number in §3:

```sql
docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -t -A -F "|" -c "<SELECT>"
```

No DML, no DDL and no `ANALYZE` was issued against prod during this session. The backup taken by the SM is `backend/backups/sa4e_db_2026-12-16-10-40-49.dump`.

**Second snapshot (the SM's later re-measure, 2026-12-16).** `knowledge_entries` = **34,631**, `WORKER_FINDING` = **28,590** (snapshot A was 34,628 / 28,589). `knowledge_entries.vector` = **2,591** (unchanged). `code_embedding` = **1,462,086** rows, bytea (out of scope).

**Third measurement — the full-population vector-provenance audit (2026-12-16 ~13:40).** The SM measured **all 2,591** legacy vectors on the **UAT database `sa4e_db_uat`** (read-only). The audit is reproduced in `documents/KB-RAG-PIPELINE/evidence/legacy-vector-provenance-audit.md`; §4.6.1 carries the full table. Headline facts:

| Fact | Value | How it was obtained |
|------|-------|---------------------|
| The population | **2,591 / 2,591** rows decoded (384 float32 each, 1,536 B) | a full scan of the bytea column, no sampling |
| The split | **2,010 ONNX (77.6 %) + 581 `sin-hash-fallback` (22.4 %)** | the sign test (a negative component present ⇒ ONNX) + the L2 norm + the mean component + the within-group pairwise cosine |
| The hash group's signature | **0 / 581** rows with a negative component; L2 **exactly 1.0000000**; mean component **0.04412** (theory **0.0442**); max component **0.09586** | the same full scan |
| The hash group's semantics | mean pairwise cosine **0.7498 ≈ E[cos]=0.75** (the ONNX group's is **0.5129**) ⇒ a pseudo space with no shared semantics | the within-group pairwise cosine over the group |
| The corpus-mean norm | **0.5566** (the random-vector threshold is 1/√N = 0.0196) ⇒ the corpus has a shared semantic direction | the corpus-mean vector |
| The reproducibility probe | the recomputed hash vectors are **not** bit-identical (max abs diff ≈ 0.08) but their cosine vs the stored ones is **0.72 – 0.77** ⇒ same *kind* of object, different bytes | 5 rows, three recipes |

> **Correction of the earlier conclusion.** The first version of this TDD extrapolated a **400-row sample** (which fell entirely inside the ONNX group) and claimed *"2.591 / 2.591 migratable, 0 skipped"*. **That claim is withdrawn** — the full-population measurement supersedes it (§4.6.1, D-1).

**Fourth measurement — audit #2: the space separation re-confirmed **without text** + the text drift (2026-12-16 ~15:40).** The SM's second audit is reproduced in `documents/KB-RAG-PIPELINE/evidence/legacy-vector-text-drift-audit.md`; §4.6.1a and §4.6.1b carry the full tables. Headline facts:

| Fact | Value | How it was obtained |
|------|-------|---------------------|
| The split, re-confirmed | **2,010 / 581** — unchanged | the **text-independent** test: `cosine(row, mean_onnx)` over all 2,591 rows ⇒ `min(ONNX) = 0,1395 > max(hash) = 0,0918` ⇒ **gap 0,0477**, no overlap |
| The 5 borderline ONNX rows | `601109` · `102366` (`"test"`/`"test"`, 8 chars) · `588564` · `588565` · `594816` — genuine ONNX vectors with very short / atypical text ⇒ **must NOT be skipped** | `cosine < 0.20` to the ONNX mean direction; all mixed-sign, L2 = 1 |
| The text drift | **41,3 %** of the ONNX rows no longer describe their current text (recipe A cosine < 0,95); **58,7 %** still match | a **150-row id-stratified** sample (deterministic `floor(i × 2010 / 150)`) — the 400-row sample bias is gone |
| The historical recipes | recipe A **58,7 %** · recipe B (`content` only) **14,0 %** · tie **4,0 %** · neither **23,3 %** | the same 150-row sample, with a per-row recipe arbitration |
| Recipe D = recipe B | truncating at **4,000 chars has no effect** (the tokenizer truncates at 512 tokens) | the same 150-row sample |
| The ONNX backend | **loads from the local cache, no network needed**; cold load **1,569 ms / 1,824 ms**; warm **35,6 / 42,2 / 57,9 ms** per embed; `model_quantized.onnx` = 118.308.126 B, `tokenizer.json` = 17.082.913 B | the **compiled production** backend `backend/dist/engine/parsers/embedding/OnnxEmbeddingBackend.js`, `dtype=q8`, `device=cpu` |
| The 581-row re-embed | **≈ 21 – 34 s** (sequential, CPU) | 581 × (35,6 – 57,9 ms) |

> **What audit #2 changes and what it does not.** It **does not** change the 2,010 / 581 split and **does not** change the verdict function (§4.6.2). It **does** change the **meaning of `content_hash`** (§4.6.3 — the re-index / dedupe key of the **current** text, not a provenance proof) and it **adds** the reported metric `legacy_text_drift_rate` (§6.1 / §10.2 / AC-A.1c, **reporting-only**).

**Fifth measurement — the UAT corpus + the pgvector cast audit (2026-12-17, read-only, `sa4e_db_uat`).** The measurements that ground the v3.1 amendment (D19 / D21 / D24 / D25 / D26). **No DML, no DDL was issued; the SA ran SELECTs only.**

| Fact | Value | How it was obtained |
|------|-------|---------------------|
| `knowledge_vectors` | **2,591** rows / **14** columns / **6** indexes (`idx_kv_embedding_hnsw` — `vector_cosine_ops`, `m=16`, `ef_construction=64`) | `SELECT COUNT(*) …` + `pg_indexes` |
| the **searchable** set | **2,010** rows — `embedding IS NOT NULL AND needs_reindex = false`, `provenance_source='legacy_bytea_converted'`, model `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, dims **384** | `SELECT COUNT(*) …` |
| the **stale** set | **581** rows — `provenance_source='legacy_bytea_hash_space'`, model `sin-hash-fallback`, `embedding IS NULL` | `SELECT COUNT(*) …` |
| `COUNT(DISTINCT model)` over the searchable set | **1** | V-9 |
| the `VECTOR_EMBEDDING` tasks | **COMPLETED 2,591** · **PENDING 244** (all 244: `priority=0`, `created_at` 2026-12-04…12-05, **`content_hash=''`**, `next_attempt_at` NULL, `retry_count=0`, `max_retries=3`) | `SELECT task_type, status, COUNT(*) …` |
| the 244 PENDING tasks vs `knowledge_vectors` | **244 / 244** have **no** `knowledge_vectors` row ⇒ the drain will **create** the row | a LEFT JOIN |
| the 244 payloads vs the entries' current text | **242 match** · **2 differ** — entry **`653486`** (payload 1,829 vs current 1,446) and entry **`653498`** (payload 4,000 vs current 1,183) | sha256(recipe A) comparison |
| the stale rows vs the task queue | **0 / 581** stale rows have a **live** `VECTOR_EMBEDDING` task ⇒ `requeueStale` (the `NOT EXISTS` insert) creates **581 new** tasks (`priority=0`, `created_at=NOW()`, `content_hash` = sha256 of the current text, recipe A) | `migrate-apply.mjs:148-168` + a NOT EXISTS query |
| the **whole-population drift** | **839 / 2,010 = 41,74 %** (the `legacy_bytea_converted` population) | the V-10 measurement (the drift artefact) — it **closes U-17** |
| the **V-6 sample** (50, id-stratified) | **17 / 50** below 0,95 · `p50 = 0,995016` · `min = 0,231309` | the V-6 artefact ⇒ V-6 could **never** pass (D19) |
| the **pgvector casts** | `pg_cast` with `castsource='vector'` = **{`vector`, `real[]`, `halfvec`, `sparsevec`}** — **no `vector → bytea`** ⇒ `SELECT '[1,2]'::vector::bytea` ⇒ **ERROR `cannot cast type vector to bytea`** | `pg_cast` + the failing SELECT (D21) |
| the pgvector version on the target | **0.8.2** | `pg_extension` |

> **What this measurement changed.** It produced the **evidence** for the three MAJOR findings: the drift rate (41,74 %) makes the v3.0 V-6 **unachievable** (D19); the missing `vector::bytea` cast makes the v3.0 V-5 **unexecutable** (D21); the `created_at`-ordered candidate selection + the 244 default budget makes the v3.0 T+3-3 **impossible** (D24); the 2,591-vs-2,010 population split makes the V-6′ self-consistency formula **meaningless** unless the population is pinned (D26); and the 242/2 payload mismatch makes the `live_onnx` label a **false green** for 2 rows (D25).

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
| The seed | a full `pg_restore` of the prod dump (`backend/backups/sa4e_db_2026-12-16-10-40-49.dump`, 3.08 GB) | the UAT holds the **real** corpus (34.6k entries · 2,591 legacy vectors · 15,372 FAILED + 9,378 PENDING · 1.46M `code_embedding`); the dump is validated (`pg_restore --list` → 672 TOC entries) |
| The scripts | `npm run db:uat:info` (PG + vector version, fail-safe) · `db:uat:backup` · `db:uat:reset` (**PLAN** by default) · `db:uat:reset:plan` · `db:uat:reset:apply` (**APPLY**) · `db:uat:down` (**REFUSE**) · **`db:uat:down:apply`** (**the teardown — there is no `db:uat:down:yes`**) · `db:uat:env` — **DevOps owns them**; they read the credentials from `backend/.code-intel/database.json` (`engines[activeEngine]` → `username` / `password` / `database` / `host` / `port`) and **hardcode nothing** but the database **name**. The DevOps env prefix is **`DB_UAT_*`** — `DB_UAT_APPLY` · `DB_UAT_DOWN` · `DB_UAT_TARGET` · `DB_UAT_SOURCE` — separate from the `KB_*` namespace of §4.8 | 467 references them; it does not modify them (`backend/package.json:32-39`) |
| Pointing the backend at the UAT | through the **environment** (`DATABASE_URL` / `DATABASE_ADAPTER`) | `backend/.code-intel/database.json` is **not** modified (it is live for the extension) |
| The safety boundary | every command targets `sa4e_db_uat`; **no** script may `DROP DATABASE sa4e_db` — and the DevOps layer **enforces** it: `db:uat:*` refuses every target outside `sa4e_db_uat` / `sa4e_db_uat_scratch` / `*_restore` / `*_old` (`assertManagedName`) and the live database of `database.json` (`assertNotLiveDatabase`), audited **8/8 PASS** in `documents/KB-RAG-PIPELINE/evidence/uat-db/db-uat-safety-audit-2026-12-16-16-45.log` | the prod dump exists and is validated; **and** the `kb:vector:*` layer keeps its **own** prod guard (`KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) — **two independent layers** |

## Appendix B — Glossary

| Term | Meaning in this document |
|------|--------------------------|
| `bytea` | the PostgreSQL binary string type; the legacy storage of a float32 vector |
| `pgvector` | the PostgreSQL extension that adds the `vector` type and the ANN index operators (`0.8.2` measured) |
| `HNSW` | Hierarchical Navigable Small World — a graph index for approximate nearest-neighbour search |
| `ivfflat` | the inverted-file ANN index; the fallback when HNSW is unavailable |
| `ONNX` | the inference format used by the local embedding backend (`@huggingface/transformers`) |
| `sin-hash-fallback` | the **pseudo** embedding space produced by the hash backend (`HashEmbeddingBackend.ts:15-34`) — the components are `x - Math.floor(x)` ∈ [0,1), L2-normalised. Its vectors are **not comparable** with the ONNX space (the signature: **no negative component**, L2 exactly 1, mean component ≈ 0.0442) |
| **hash space** | the vector space of `sin-hash-fallback`; a vector from it is a *foreign object* for an ONNX query — it must never enter the `embedding` column nor the ANN index (§4.6.3) |
| **re-embed** | the pass that re-runs the **real ONNX backend** over a stale/quarantined entry and rewrites its `embedding` + provenance so the corpus ends in one space (§4.6.5) |
| **text drift** | the situation where a stored vector no longer describes its entry's **current** text (the source was edited after the ingest). Measured by `cosine(stored, fresh_recipe_A) < 0.95` — **≈ 41 %** of the migrated rows (§4.6.1b). It affects the **per-row semantic freshness**, **not** the correctness of the ANN (§9.3 S-7) |
| **`legacy_text_drift_rate`** | the share of the migrated rows with a text drift — a **reported** metric, **never a gate** (§6.1, §10.2, AC-A.1c) |
| **recipe A** | the current production embedding recipe — `` `${summary} ${content}`.slice(0, 4000) `` (`crud-ingest.ts:87`); the tokenizer then truncates at 512 tokens, so the 4,000-char cut has no observable effect |
| `needs_reindex` | the flag that marks a row as **not comparable** with the active backend — such rows are excluded from every query until they are re-embedded |
| `provenance` | the recorded origin of a vector: model, backend kind, source text hash and how it was obtained |
| `dead-letter` | a terminal task failure that is retained for inspection but is excluded from the retry path |
| `recall@10` | the fraction of the exact-scan top-10 that is present in the ANN top-10 |
| `ef_search` | the pgvector HNSW search breadth parameter (a per-transaction `SET LOCAL`) |

---

**End of SA4E-467 TDD (v1.0, delta).**


## Addendum 2026-12-24 — thiết kế as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Module: `scripts/kb-vector-store/*, M/vector/* (vector-search.ts, ann-circuit-breaker.ts, entry-vector-search)` (`M/` = `backend/src/modules/memory/`).
- Wave C: một đường drain; parity PG thật. Wave D: không đổi code.
- Mọi tính năng kbRag đọc cấu hình qua `getKbRag()` (không đọc `process.env` trực tiếp); thứ tự ưu tiên env > admin > default.

