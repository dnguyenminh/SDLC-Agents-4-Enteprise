# SA4E-467 — Fix notes (epic SA4E-459 review, item 8)

| Gap | Fix | Evidence |
|---|---|---|
| G4 / B-20: no production caller of `VectorSearchService` | `HybridSearchService` now receives an entry-level seam (`engine/hybrid/entry-vector-search.ts`); `VectorLeg` merges the entry-level hits (legacy corpus without chunks) with the chunk hits. The store carries the `project_id` predicate in SQL for both strategies (`vector-store-ann.ts`, `exactCandidates(projectId)`). ANN, then the typed exact-scan fallback. The whole hybrid path stays behind `KB_HYBRID_SEARCH_ENABLED` (open decision, see SA4E-461) | `kb-vector-b20-parity.it.test.ts` B20-01..04 |
| G3: two drain implementations | One implementation: the `.mjs` drain (`scripts/kb-vector-store/lib/drain/*`), the one that ran on UAT. The unused TS `vector/vector-drain.ts`, its mock test and the dead `VectorDrain*` types were removed. The defect of the TS copy (`completed_at` on a FAILED task) disappears with it; M10 covers the `.mjs` path | `vector-migrate`/drain suites green |
| G2: no apply artefact for A.2 | `kb-vector-drain-apply.it.test.ts` runs the real drain path on a throw-away schema of the UAT server and writes `evidence/kb-vector-drain-apply-test-run.report.json` (kind `TEST_RUN_NOT_PRODUCTION`): PENDING 7 -> 0, 2 dead-letters with class + reason, 1 transient FAILED with retry_count 1 | the JSON artefact |
| G7: no real-engine SQLite/PG parity | New test on the same vectors: top-k order equal, score diff < 1e-4. **It exposed a real bug**: the SQLite exact scan never decoded a row (the driver returns a BLOB as `Uint8Array`, the decoder required `Buffer`). Fixed in `bytea-to-vector.ts` / `vector-store-mapper.ts` | B20-03 |
| G6: no "migrate twice" test | M-9 in `vector-migrate.it.test.ts`: same row count and checksum after the second apply | M-9 |

## Production actions (NOT executed by the agent)

See `c:/projects/kiro/SDLC-Agents-4-Enterprise/.agents/tasks/sa4e-459-fixes/user-actions.md` (items P-1..P-4):
back up `sa4e_db`, run `kb:vector:migrate:plan` then `:apply`, build the HNSW index, run `kb:vector:drain:plan` then `:apply` inside a maintenance window, then `kb:vector:verify`.
