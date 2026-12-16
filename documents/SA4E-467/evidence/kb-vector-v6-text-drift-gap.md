# V-6 vs. the text drift — a DESIGN GAP found by the regenerated evidence (SA4E-467, batch 3)

> **Status:** OPEN — it blocks the T+3 chain (T+3-6) until the SA / TA resolves it.
> **Raised by:** dev-agent (batch 3 — the regenerated verify artefact).
> **Owner:** SA (TDD semantics) + SM (the acceptance decision). The DEV keeps the
> TDD's criterion **literally** — no silent weakening, no workaround.
> **Date:** 2026-12-17 · **Database:** `sa4e_db_uat` (read-only verification, PLAN mode).

---

## 1. The symptom

The regenerated artefact `kb-vector-verify.report.json` (the committed code, the UAT
database, `KB_VECTOR_EXPECTED_TOTAL=2591`, `KB_VECTOR_REEMBED_SAMPLE=50`) ends with:

```
"failed": [ "V-6" ]
V-6  re-embed check over 50 ONNX rows (cosine >= 0.95 for every row; 17 below the threshold)
     expected: min >= 0.95      actual: 0.231309      passed: false
```

⇒ `npm run kb:vector:verify` exits **1** on the UAT corpus.

## 2. The root cause — it is a **corpus** condition, NOT a code defect

| Evidence | Value | What it proves |
|---|---|---|
| V-6 over the N=50 id-stratified sample | `min 0.231309` · `p50 0.995016` · **17 / 50 below 0.95** | the **majority** of the sampled rows match their current text at `cosine ≥ 0.99` ⇒ the model, the tokenizer and the recipe are consistent |
| V-10 over the **whole** 2,010 migrated rows (recipe A, `provenance_source = 'legacy_bytea_converted'`) | `drifted 839 / 2,010` = **`driftedRate 0.4174`** | the **exact** whole-population drift rate — **the TDD's own expectation** (≈ 41 %, §4.6.1b: 41,3 % on the 150-row stratified sample) |
| The drifted rows' history | `entryCreatedAt` 2026-08-17 → `entryUpdatedAt` 2026-12-15, the vector converted 2026-12-16 | the stored vector describes an **older version** of the text — the 4-month ingest history, **chartered by the SM** as a *reported* metric, never a migration defect (§4.6.1b, §9.3 S-7, AC-A.1c, U-18) |

⇒ **V-6 and V-10 are the SAME measurement** (the cosine between the stored vector and
a fresh recipe-A embedding of the entry's **current** text). V-10 measures it over the
whole population and is **REPORTING-ONLY**; V-6 measures it over a 50-row stratified
sample and is a **HARD GATE** (`≥ 0.95` for **every** row, TDD §4.8.3).

With a drift rate of **41,74 %**, a 50-row stratified sample contains **≈ 17 drifted
rows** ⇒ **V-6 can never pass on this corpus** — the measured `17 / 50` is exactly the
expected value, not an anomaly.

## 3. Why the committed artefact (T+1) showed a PASS — the bias N5 removed

The T+1 artefact (commit `553c7076`) carried `V-6 … actual 0.995521, sampled 20`. Its
implementation was a **first-N** sample:

```sql
… ORDER BY v.entry_id LIMIT $1     -- 553c7076 (the first 20 ids only)
```

The lowest ids of the ONNX group are the oldest entries of the corpus — the slice that
still matches its text (measured: the first 9 rows of the ladder score `0.9954 … 0.9992`).
The **N5** amendment (batch 2, `55e55bca`) replaced it with the **id-stratified**
ladder (`floor(i × N / 50)`), precisely because *"a `first-N` sample takes the lowest ids
only ⇒ a biased slice of a corpus whose id order correlates with the ingest history"*
(TDD §4.8.3 V-6). The artefact was **not regenerated** after that change ⇒ the committed
PASS was an artefact of the bias, not a property of the corpus.

**Proof that the same ladder exposes it even at N=20:** the ladder(20) of the current
corpus contains **8 / 20** rows below `0.95` (measured) — the N=20 run of the old code
never used that ladder.

## 4. The contradiction (a TDD-level decision, not a code decision)

| TDD clause | What it says |
|---|---|
| §4.8.3 **V-6** | the re-embed check over 50 id-stratified ONNX rows, **`≥ 0.95` for every row** — a gate |
| §4.8.3 **V-10** | the **same** cosine over the **whole** 2,010 population, **REPORTING-ONLY — it NEVER fails the verification and NEVER gates AC-A.1 / A.4 / A.5**; the expected value is **≈ 41 % drifted** |
| §12.5 (stop conditions) | *"the operator aborts … if V-2, V-5 or V-6 fails"* |
| §14.3 / §4.6.5 / **U-18** | the 2,010 drifted rows are **NOT re-embedded in this ticket** (SM decision 2026-12-16 ~15:40) — *"re-embedding them is a change of the corpus's semantics, not a migration"* |
| §9.3 **S-7** / AC-A.1c | the drift *"does **not** affect the correctness of the ANN"* — it is reported, never gated |

⇒ With the drift chartered as **never a blocking gate** and the drifted rows chartered as
**out of scope for 467**, a V-6 that gates on the *text freshness* of those same rows
**cannot pass**. The two charter decisions and the V-6 criterion are mutually exclusive.

## 5. What the DEV did (and did NOT do)

- **DID** keep the TDD's criterion literally (`min ≥ 0.95` ⇒ V-6 fails) — the gate is
  **not** weakened, the artefact is **not** doctored, the run exits `1` (the honest code).
- **DID** publish the whole distribution in the artefact (`reembed.scores[]`,
  `reembed.belowThreshold`, `reembed.threshold`, `reembed.criterion`) so that a reader
  can tell a **text drift** (a minority of the rows below the threshold) from a **model
  mismatch** (all of them) — the two have the same `min` but a completely different
  meaning.
- **DID** regenerate the artefact on the UAT (read-only, PLAN mode) with the **M4**
  `explain` schema + `explain.realShape` (the JOIN) + the explicit rejection of the
  legacy benchmark artefact (`KB_VECTOR_V7_PROOF_INVALID`).
- **DID NOT** change the threshold, skip the failing check, or re-embed the drifted rows
  (the last one is explicitly out of scope — U-18).

## 6. A second bug found and fixed by this run (root cause, not a workaround)

`measureDrift` bound its parameters as `LIMIT $1` + `provenance_source = $2` but passed
**one** parameter when `KB_VECTOR_DRIFT_LIMIT = 0` (the default = the whole population)
⇒ `42P18: could not determine data type of parameter $1` ⇒ **the V-10 measurement was
broken in the committed code** (`55e55bca`) for its default mode. The parameter numbering
is now fixed (`$1` = the provenance filter, `$2` = the optional LIMIT) and the exact
whole-population rate is published: **839 / 2,010 = 0.4174** (this closes **U-17**).

## 7. The options for the SA / SM (the DEV does NOT choose)

| # | Option | Effect |
|---|---|---|
| **O-1** | Re-scope V-6 to the rows **the re-embed pass wrote** (the 581 → recipe A ⇒ cosine ≈ 1.0) and keep V-10 as the reporting-only drift metric over the 2,010 | V-6 proves *"the vectors this ticket wrote are in the right space"*; the text freshness stays reported (§4.6.1b) |
| **O-2** | Make V-6 a **text-independent model/space** check (the §4.6.2 verdict: the mean-vector discriminator) and leave the text freshness to V-10 | V-6 becomes a stable gate; the 41 % drift never blocks the rollout (the charter) |
| **O-3** | Schedule the corpus re-index (**U-18**, ≈ 2,010 × 40 ms ≈ 80 s) **before** T+3 | V-6 passes as written; the cost is trivial, but the decision belongs to the SM/BA (it changes the corpus's semantics) |
| **O-4** | Declare V-6 **reporting-only** (like V-10) | the simplest change, but it weakens a gate the TDD states explicitly |

⇒ Whatever the decision, **T+3-6 (`npm run kb:vector:verify`) cannot be signed with the
current corpus and the current V-6 wording** — the official AC-A.4/A.5 measurement chain
(T+3-5 → T+3-6 → T+3-7) inherits this blocker.

## 8. The artefacts of this run

| File | Content |
|---|---|
| `kb-vector-verify.report.json` | the regenerated verification (M4 `explain` + `explain.realShape` + `byteIdentity` over the whole population + the V-6 distribution + the exact V-10 rate) |
| `kb-vector-verify.log` | the console transcript (the self-proving header + the JSON) |
| `kb-vector-real-shape-explain.report.json` | the EXPLAIN of the **real** production shape (the `JOIN knowledge_entries` included) — the T+3-7 artefact, read-only |
| `kb-vector-real-shape-explain.log` | its transcript (mode `PLAN`, exit `0`) |

> The **legacy** `kb-vector-benchmark-apply.report.json` stays **orienting only** — the V-7
> reader **rejects** it (`KB_VECTOR_V7_PROOF_INVALID`, flat `explain`) and publishes the
> rejection. It is **not** the evidence of AC-A.4/A.5.
