# SA4E-468 evidence — phase-0-backlog

Every artefact here comes from a UAT or test run. **Nothing was run against the production database `sa4e_db`.**

| File | Source | What it shows |
|---|---|---|
| `metrics-uat-read-only.json` | `npm run kb:backlog:metrics` against `sa4e_db_uat` (PG 16, target `uat`, mode PLAN, read-only, zero writes), 2026-12-24 | queue metrics by status/type/error class + the new `corpus` block: 34,638 live entries, entries by type, searchable ratio 0.1577 (28,590 WORKER_FINDING + 586 WORKER_TASK are hidden from a default search), 2,835 searchable vectors |
| `test-run-task-queue-migrations.log` | `vitest run src/modules/memory/task-queue src/modules/memory/migrations` (verbose), SQLite in memory + the UAT PG test schemas | 45 files / 299 tests passed: corpus metrics, `create()` dedupe, missing-column handling, migration 009 failing on an unbuildable dedupe index |

| `drain-plan-uat-read-only.log` | `npx tsx scripts/kb-backlog/drain-backlog.mjs --dry-run` with `KB_BACKLOG_TARGET_DB=sa4e_db_uat`, `DATABASE_URL` unset (measured `current_database() = sa4e_db_uat`, PG 16.13), mode PLAN, 0 writes | the drain plan before any processing (AC-B.1 / AC-B.3 / AC-B.9 "before"): failed by class (context_overflow 14,886 · symbol_not_found 292 · network 91 · provider_5xx 53 · duplicate_live 49 · invalid_utf8 1), 0 requeued / 0 dead-lettered, context_overflow rows not re-queued until the 3.0 chars/token estimator runs in the deployed backend |

Not produced (user actions, see `.agents/tasks/sa4e-459-fixes/user-actions.md`): the production drain/requeue log, the before/after metric snapshot on production, the SM approval of the thresholds (Q-1), the flag impact measurement (AC-B.12).
