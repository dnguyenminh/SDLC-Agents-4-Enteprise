# SA4E-468 evidence — phase-0-backlog

Every artefact here comes from a UAT or test run. **Nothing was run against the production database `sa4e_db`.**

| File | Source | What it shows |
|---|---|---|
| `metrics-uat-read-only.json` | `npm run kb:backlog:metrics` against `sa4e_db_uat` (PG 16, target `uat`, mode PLAN, read-only, zero writes), 2026-12-24 | queue metrics by status/type/error class + the new `corpus` block: 34,638 live entries, entries by type, searchable ratio 0.1577 (28,590 WORKER_FINDING + 586 WORKER_TASK are hidden from a default search), 2,835 searchable vectors |
| `test-run-task-queue-migrations.log` | `vitest run src/modules/memory/task-queue src/modules/memory/migrations` (verbose), SQLite in memory + the UAT PG test schemas | 45 files / 299 tests passed: corpus metrics, `create()` dedupe, missing-column handling, migration 009 failing on an unbuildable dedupe index |

Not produced (user actions, see `.agents/tasks/sa4e-459-fixes/user-actions.md`): the production drain/requeue log, the before/after metric snapshot on production, the SM approval of the thresholds (Q-1), the flag impact measurement (AC-B.12).
