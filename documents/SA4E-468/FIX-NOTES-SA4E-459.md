# SA4E-468 — Fix notes (epic SA4E-459 review, item 9)

| Gap | Fix | Test |
|---|---|---|
| G1 corpus visibility missing | `task-queue/corpus-metrics.ts` (entries by type, searchable ratio, vector count + coverage); wired into the `kb:backlog:metrics` CLI as `corpus` | `corpus-metrics.test.ts` (4) + UAT read-only run (evidence) |
| G4 no dedupe test for `create()` | same key returns the same id; different payload creates a row; a FAILED row does not block; a unique-violation race resolves to the winner | `PendingTaskRepository.dedupe.test.ts` (4) |
| G6 swallowed errors | `isMissingColumnError` (`missing-column.ts`, PG 42703 / SQLite messages / the typed `DeadLetterMarkerMissingError`); `task-lifecycle.deadLetter` and `deadLetterRow` swallow ONLY that and log + rethrow everything else; the three column probes (`PendingTaskRepositoryBase`, `backlog-metrics-scope`, `backlog-measure`) no longer turn a DB failure into "no column exists" | `missing-column.test.ts` (4) |
| G6 migration 009 | the dedupe index failure now FAILS the migration (and a missing index after the run throws); the two read-only indexes stay non-fatal but are logged; `console.warn` replaced by pino | `009-pending-task-backlog.dedupe-fail.test.ts` (2), D34 PG test updated |
| B.9 evidence folder | `evidence/phase-0-backlog/` created from UAT/test runs | README there |

The migration is controlled-only (never run at boot), so the stricter behaviour only affects an operator running it. UAT shows 1 live duplicate row and 468 live rows without a hash: the operator must resolve them (R7) before running 009 on that data, otherwise it now stops instead of reporting "ready: false".

Out of scope here (user/SM): the production drain and requeue, the SM approval of the thresholds (Q-1), the flag impact measurement (B.12).
