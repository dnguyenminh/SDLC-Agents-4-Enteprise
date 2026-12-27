# Review B2 (SA4E-472, SA4E-474) - commit 684355d4

Evidence: coder's commit message records tsc 0 errors, targeted vitest 141 + 49 passed, PG parity on isolated UAT schema 2 passed, lint:lines passed. Suites not re-run.

## Blocker 1 - Self-RAG gate is never constructed in production (SA4E-472)
- `rg "RetrievalGraderNode\(|AdminConfigGateSettingsSource\(|new PiSessionFactory"` over `extension/src` and `backend/src`, excluding tests, returns no instantiation. `PiSessionFactory` is never constructed outside tests, and the new `retrievalGate` constructor parameter (extension/src/pi-agent/session-factory.ts:32-33, used at :57) is never supplied. `RetrievalGraderNode` and `AdminConfigGateSettingsSource` are only built in tests.
- Consequence: turning `kbRag.selfRagEnabled` on in the admin config screen changes nothing at runtime. No question is graded, skipped or retried before the tool loop. The task requires "retrieval grader needs-retrieval before tool loop", so the feature is delivered only as a library plus tests. The passing integration and E2E tests build the gate by hand, so they do not detect this.
- Correction: construct `AdminConfigGateSettingsSource` (engine client config), `RetrievalGraderNode` (with the real `ContextRetriever`) and pass it to the production code path that does retrieval before the tool loop. If `PiSessionFactory` is not that path, wire the gate into the factory or call site that is. Add a test that goes through the production composition root and shows a SKIP decision when the flag is on.

## Checked, no blocker
- 474 wiring is reachable: `GenerationService` builds `SelfLearningService` into `GenerationAnswerStage` (GenerationService.ts:75), and `handleOutcome` calls `learnFromOutcome` (evolution.ts:56). Failures are logged and surfaced as warnings, not swallowed.
- New kbRag keys are in the backend admin config schema, default OFF.

## Pass 2 - commit 7ab9bf29 (fix for B2-1)
Evidence: commit message records tsc 0 errors, vitest 971 passed (139 files) incl. new composition test 5 passed. Not re-run.
- B2-1 resolved: create-host-surface.ts:77-79 calls createPreTurnRetrievalGate (production factory, real ContextRetriever + AdminConfigGateSettingsSource) and passes it through createSessionPromptTurn -> TurnState.retrievalGate -> withRetrievedContext in executeTurn before prepareTurnPrompt/session.prompt. Only USER-origin turns run it; flag OFF returns undefined (unchanged behavior); errors fail open and are logged. mcpBridge/engineSessionConfig are existing SessionHostOptions fields.
- Composition test drives the production factory and real turn executor for SKIP, RETRIEVE, flag-off and peer cases.
- No new blockers.
Verdict: APPROVED.
