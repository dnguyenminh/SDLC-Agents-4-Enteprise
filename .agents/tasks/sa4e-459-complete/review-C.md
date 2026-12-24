# Review C — SA4E-459 wave C (branch SA4E-445, 2eea9c4a..30ae7476)
Verdict: APPROVED. Recorded results were read from commit messages and wave-C-report.md. No suite was re-run.

## Evidence checked
- C1 (DialectHelper.pg D34): the cause is item-9 `dead-letter.ts`. It now throws the typed `DeadLetterMarkerMissingError` with code `DEAD_LETTER_MARKER_MISSING`. The old assertion `code === undefined` was stale. The new assertion checks the typed code. The message checks that the raw driver error is not surfaced are kept. Recorded result: 4/4 executed on real PG, not skipped.
- C2 (7 route/ONNX timeouts): two root causes are recorded, and neither is a skip.
  - Every test file re-downloaded the 129 MB ONNX model into an empty temp cache. The fix is a shared `TRANSFORMERS_CACHE` plus a one-time `globalSetup` warm-up.
  - `snapshot-git-revision` read a git timeout as "not a git repository". The fix (`snapshot-git-runner.ts`) retries once, then throws `GitUnavailableError`. A regression test is added.
  - Two wall-clock-budget tests moved to the serial heavy-integration project. Their budgets and assertions are unchanged.
  - Recorded results: routes + memory tests ran twice with 0 failed. The full backend suite ran twice in a row on the final HEAD with 6,023 passed and 0 failed. The one flaky run (run 5) is explained and was re-run.
- C3 (463/462/460 PARTIAL/FAIL items): `SuspiciousContentDetector` covers credentials, scripts and tracking redirects. It is wired into `GovernedChunkIngest` as ingress signals, so the existing trust classifier and `QuarantineService.hold` block and audit. Project files are exempt on purpose, and weak `password=` matches are excluded. `IngressScanner` now decodes base64 runs and rescans them. The secret scan covers every sqlite table plus FTS. `page` is populated from page markers and stays NULL otherwise. The duplicate token estimator was removed.
- C4: the boot-path scan now exempts `__tests__` like the deploy gate. The stale E2E harnesses were aligned with the shipped schema without removing assertions. Recorded result: e2e 22 files, 211 passed, 0 failed, on an isolated server with temp SQLite, not production.
- Real-LLM evidence and the PG test stack: no non-production LLM is configured, and the PG test stack is down. Both gaps are recorded honestly with steps in `user-actions.md` (U-C1..U-C3). Nothing was faked. This matches the task text, which says to record the gap if no real LLM is available.

## Blockers
None.
