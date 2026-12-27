# SA4E-461 — AC2.11 Official Recall Gate Verdict (UAT, 2026-12-20)

> Round A (execution + evidence). The PASS/FAIL verdict below belongs to QA (TC-705 / TC-709 step 4); the runner only measured.
> Round B (TEST-REPORT + STC/STP/RTM updates) will consume this file. **Corpus is KEPT** (no cleanup) per instruction — recall corpus stays on UAT for QA re-runs.

## 1. Run identity

| Item | Value |
|------|-------|
| Run date | 2026-12-20 14:21–14:24 +07:00 |
| Git HEAD at run | `adde964ab85b1fe06f15c5af15e436aa76c49553` (branch `SA4E-445`) |
| Target DB | `sa4e_db_uat` (PostgreSQL/pgvector, docker `sa4e-postgres`) — **prod `sa4e_db` ZERO-WRITE** |
| Backup before mutation | `backend/backups/sa4e_db_uat_2026-12-20-12-31-43.dump` — 3,366,977,774 bytes / 896 toc entries (verified 12:40, `evidence/uat-backup-2026-12-20.txt`) |
| Env guards | `KB_CHUNK_ALLOW_WRITE=1` + `KB_CHUNK_BACKUP_VERIFIED=1` (guard chain also refuses prod HARD) |
| Seed command | `npm run kb:chunk:seed:uat -- --corpus recall` (workdir `backend/`) — exit **0** |
| Recall command | `npm run kb:recall:uat` (workdir `backend/`) — exit **0** |
| Evidence logs | `evidence/uat-seed-recall-2026-12-20.log` · `evidence/uat-recall-gate-2026-12-20.log` · `evidence/ac2.11-recall-paraphrase-vi.metrics.txt` · `evidence/seed-manifest-uat.json` |

## 2. Seed result (TC-709 steps 1–3) — PASS

Baseline before seed (read-only): `knowledge_entries(proj-sa4e461-a)=0`, `knowledge_chunk=0`, `knowledge_chunk_vector=0`.

| Metric | Expected | Actual | Verdict |
|--------|----------|--------|---------|
| `knowledge_entries` (project `proj-sa4e461-a`) | +8 | 8 | PASS |
| `knowledge_chunk` | +16 | 16 (all project A) | PASS |
| `knowledge_chunk_vector` | +16 | 16 (all project A) | PASS |
| Vector rows missing/empty `project_id` | 0 | 0 | PASS |
| `entries_with_chunks` | 8 | 8 | PASS |
| Distinct models | 1 | 1 — `Xenova/paraphrase-multilingual-MiniLM-L12-v2` | PASS |
| Dimensions / backend_kind | 384 / `onnx` | 384 / `onnx` | PASS |
| `needs_reindex=true` / orphan vectors / chunks without vector | 0 / 0 / 0 | 0 / 0 / 0 | PASS |
| Manifest labels | 16/16 unique, 8 entryIds | 16 rows, 16 unique labels, 8 unique entryIds, 16 unique chunkIds | PASS |
| Health counters (before == after) | no drift | `chunks_without_vector=0`, `vectors_without_chunk=0`, `vector_rows_missing_project=0` | PASS |

Seed contract per doc (`held=false ∧ chunksCreated=2 ∧ vectorsWritten=2`) enforced by the script; run exited 0 with no abort.
**BR16-IT-3 regression proof:** VectorLeg-visible vector rows for the project were 0 pre-seed (predicate found no stamped rows) and are 16 post-seed — the hybrid path is non-empty only because the write-path stamp landed.

## 3. Official recall metrics vs STP §10.3 thresholds (TC-705 / TC-709 step 4)

| # | Metric | Approved threshold | Actual | Verdict |
|---|--------|--------------------|--------|---------|
| 1 | hybrid recall@10 (primary) | ≥ 0.80 (≥ 18/22) | **1.000 (22/22)** | PASS |
| 2 | hybrid recall@5 (secondary) | ≥ 0.60 (≥ 14/22) | **0.864 (19/22)** | PASS |
| 3 | baseline FTS-only recall@10 | record only (no threshold) | 0.000 (0/22) | recorded |
| 4 | delta hybrid − baseline @10 | ≥ +0.40 | **+1.000** | PASS |
| 5 | misses@10 | ≤ 4 | **0** | PASS |

**QA verdict: PASS (4/4 thresholds met, 0 misses — no miss analysis required).**
Source of numbers: `evidence/ac2.11-recall-paraphrase-vi.metrics.txt` (runner-generated, unmodified). Official question set = `documents/SA4E-461/test-data/paraphrase-questions.csv` (22 questions).

## 4. Honest notes (read before consuming the PASS)

1. **`--corpus` flag is stripped by npm (invocation observation, not a guard bypass).** The seed log shows npm warnings: `"recall" is being parsed as a normal command line argument` / `Unknown cli config "--corpus"`. The executed command was `tsx scripts/kb-chunk-store/chunk-seed-uat.mjs recall`; the script fell back to its default profile `recall`, so this run is correct. Consequence for round B / STP §5.1: the documented `... -- --corpus isolation` invocation would NOT reach the script and would default to `recall` (fail-closed on `KB_CHUNK_SEED_CONFLICT`, no corruption). The isolation profile must be invoked directly: `npx tsx scripts/kb-chunk-store/chunk-seed-uat.mjs --corpus isolation` (same guard chain). Flagged for SM; no code changed by QA.
2. **recall@10 = 1.000 with FTS baseline 0.000 is expected, not generalizable proof.** SEED-A is a purpose-built corpus whose content spec is the approved question set (A16 closed decision, STP §5.1 / TDD §5.8.3). The metric proves the vector leg works end-to-end on real UAT data and dominates lexical-only search for Vietnamese paraphrase; it does not prove recall on arbitrary corpora.
3. **Pre-existing UAT rows without `project_id` = 579** (`knowledge_entries` total 34,638) — untouched by the seed; the seed only added 8 stamped entries. Recorded so nobody misreads the health numbers.
4. **Corpus kept** (16 chunks / 8 entries under `proj-sa4e461-a`, vectors stamped). Cleanup would be `npm run kb:chunk:seed:uat -- --cleanup` (same guards) — deliberately NOT run.

## 5. Two-project UAT leg (TC-709 step 5) — PARTIAL / residual gap **R16**

| Leg | Status | Evidence |
|-----|--------|----------|
| K10 test-stack suite — 3 legs × 2 engines (SQLite in-memory + PostgreSQL `sa4e_db_test` @5433, migration 020 applied) | **PASS** — 8/8 tests, exit 0 (QA oracle re-run 14:23) | `evidence/qa-oracle-k10-two-project-2026-12-20.log` |
| UAT-level `mem_search` leg (context A → only A, context B → disjoint) | **NOT RUN — residual gap R16** | see reasons below |

Reasons (verified, not assumed):
- No UAT-backed server instance is running: no listener on port 3000; only the UAT PostgreSQL port 48721 is open. All running `backend/src/index.ts` processes date from 2026-12-16/19 (stale, not UAT-provisioned).
- `backend/.env.uat` exposes only `DATABASE_URL`, `DATABASE_ADAPTER`, `NODE_ENV`, `CODE_INTEL_PORT`, `CODE_INTEL_DATA_DIR` — **no JWT secret**, and no token-mint script exists under `backend/scripts` → Project-B (and Project-A) API credentials cannot be provisioned in this environment.
- Project B corpus on UAT is empty: `knowledge_entries` / `knowledge_chunk` / `knowledge_chunk_vector` for `proj-sa4e461-b` = 0 / 0 / 0 (isolation profile never seeded — optional per STP §5.1).

No simulation was attempted. Round B/SM decides whether to provision a UAT-backed server + JWT posture or accept R16 as a documented residual for AC2.6 overall.

## 6. TS-12 / TS-13 runtime legs (E2E-API-18 / E2E-API-19) — PASS (QA oracle re-run)

| Vector | Test file | Result |
|--------|-----------|--------|
| TS-12 (E2E-API-18) — admin family removed, 3 call paths + facade methods kept + 0 CROSS_TENANT | `backend/src/modules/kb-graph/__tests__/kb-graph-lot15-surface.test.ts` | 7/7 tests PASS, exit 0 (14:22) |
| TS-13 (E2E-API-19) — `/api/tools/execute` nested deep-strip, `PROJECT_CONTEXT_REQUIRED`, 0 cross-tenant hits | same file | included in 7/7 |

Evidence: `evidence/qa-oracle-ts12-ts13-2026-12-20.log`. These are in-process runtime legs (real Hono routes + real `jwtAuth` anonymous + real `OrchestrationModule` dispatch, in-memory SQLite fixture). A deployed-server transcript (reverse proxy / UAT build) is still a TEST-REPORT/UG-phase item — not produced here, not simulated.

## 7. Bottom line

- **AC2.11 official recall gate on UAT: PASS** (recall@10 1.000 ≥ 0.80 · recall@5 0.864 ≥ 0.60 · delta +1.000 ≥ +0.40 · 0 misses ≤ 4), measured on real seeded UAT data at `adde964a`, corpus retained.
- Seed counts exactly on contract (+8 / +16 / +16, all stamped, ONNX 384-dim, no drift).
- Two-project **UAT** leg remains open (R16) for infrastructure reasons; its **test-stack** half (K10, 2 engines) passes. TS-12/TS-13 in-process runtime vectors pass.
- Prod `sa4e_db` untouched (zero-write); all writes went through the guarded seed script against `sa4e_db_uat` only.
