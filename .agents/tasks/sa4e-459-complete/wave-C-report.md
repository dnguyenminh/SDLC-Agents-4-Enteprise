# Wave C report — test debt + remaining PARTIAL/FAIL (SA4E-459)

Branch `SA4E-445`, local commits only (no push). Production DB `sa4e_db` was never touched:
PG suites ran on the local docker `sa4e_db_uat` inside per-suite `sa4e_467_it_*` schemas,
the backlog drain ran in PLAN mode on `sa4e_db_uat` (measured `current_database()`).

## Commits

| Commit | Item | What |
|---|---|---|
| 2eea9c4a | C1 | D34 asserts `DeadLetterMarkerMissingError` + `code = DEAD_LETTER_MARKER_MISSING` (was `code` undefined). Executed on real PG: 4/4 |
| d5cd5f9c | C2 | Root cause of the route/ONNX hook timeouts: every test file had an empty temp model cache and re-downloaded the 129 MB ONNX model (1,344 copies / 85 GB found in %TEMP%). `test.env.TRANSFORMERS_CACHE` = workspace `.code-intel/models-cache` + `globalSetup` warm-up once. Generation test mocks completed (`getEngine`, `logger.child`) |
| 72b75e0b | C3 (463/462) | `SuspiciousContentDetector` (credentials / scripts / tracking redirects ⇒ block + audit, untrusted sources only); `IngressScanner` base64 injection; `estimateTokens` delegates to `TokenBudgetManager` (AC3.8) |
| 49655ecd | C3 (460 AC1.1) | `knowledge_chunk.page` from converter page markers (form feed, page-break placeholder, `<!-- page: N -->`); NULL when the text has none |
| 9ee0d1f5 | C4 | Runtime boot-path scan exempts `__tests__/` like the deploy gate (was: any server run from source answered 503 on `/kb/chunk/health`); E2E harnesses aligned with the shipped schema contract (010+020 via the real controlled migrations, project_id stamp, H6 allows only the B-20 seam, generation health per TDD §8.2); UAT drain PLAN evidence |
| 30ae7476 | C2 | A git TIMEOUT was read as "not a git repository" ⇒ snapshot minted on a synthetic `workspace:` commit (incremental-snapshot flake; same risk in production). `snapshot-git-runner.ts`: retry once, then `GitUnavailableError`. Two wall-clock-budget files moved to the serial `heavy-integration` project (measured) |

## Verification (final HEAD 30ae7476 unless noted)

| Check | Result |
|---|---|
| `npx vitest run` (full backend) | run 4 (before 30ae7476): 782 files, 6,018 passed, 29 skipped, 0 failed · run 6 and run 7, consecutive on 30ae7476: 783 files, 6,023 passed, 29 skipped, 0 failed (both) |
| run 5 (between) | 3 failed: incremental-snapshot commit_id (root-caused + fixed in 30ae7476), snapshot-index-bridge hook 10 s and PBT-04 60 s (alone: 6.0 s / 4.9 s; that run had 1.7x the import time of run 4 = external machine load) |
| `vitest src/server/routes src/modules/memory/__tests__` | twice in a row: 118 files, 849 passed, 3 skipped, 0 failed |
| `vitest --config vitest.e2e.config.ts` (isolated server + temp SQLite, `DATABASE_URL` unset) | 22 files, 211 passed, 0 failed (was 5 failed) |
| `DialectHelper.pg.it` on PG | 4/4 executed |
| `npx tsc --noEmit` | clean |
| `npm run lint:lines` | PASSED |
| `fnlen.cjs` on new/changed source files | clean |

## AC status changes (code-side)

| AC | Before | Now | Evidence |
|---|---|---|---|
| 463 AC4.2 (suspicious content blocked + audited) | not implemented | implemented | `security/SuspiciousContentDetector.ts`, `chunking/__tests__/GovernedChunkIngest.suspicious.test.ts` (4) |
| 463 AC4.10 / AC4.11 (exploit tests on base64 / redirect / traversal + secret scan) | PARTIAL | code-complete | `security/__tests__/exploit-evidence.test.ts` (14): base64, detector table, secret absent from EVERY sqlite table + FTS + output. Traversal: `shared/__tests__/per-tool-base-dir.mem-ingest.test.ts` S4-S7; redirect hops: `ingest/web/__tests__/WebFetcher.it.test.ts` |
| 463 AC4.7 | PARTIAL | already fixed earlier (`VectorLeg.countForeignSpaceVectors` warns + `skippedVectors`), test `HybridSearch.fixes461.test.ts` | — |
| 462 AC3.5 | PARTIAL | already covered: `generation/__tests__/GenerationService.citations.it.test.ts` writes/reads `citations` + `generation_citations` (fake LLM) | — |
| 462 AC3.7 | FAIL | no leftover (`/api/rag`, `createRagRoutes`, `AsyncQueueMock`, `SummaryTreeBuilder`: 0 hits in backend/src, extension/src, viewer; `src/routes` gone) | grep |
| 462 AC3.8 | PARTIAL | duplicate char/4 estimator removed (delegates to TokenBudgetManager) | `generation/types.ts` |
| 460 AC1.1 (page) | PARTIAL | page populated when the converter emits markers, NULL otherwise (documented) | `chunking/page-markers.ts`, `__tests__/page-markers.test.ts` (6) |
| 467 A.2 | PARTIAL | code: one drain path (the TS duplicate is gone); APPLY = production action | — |
| 467 A.9 | PARTIAL | `kb-vector-b20-parity.it` executes on real PG (40 PG files green) | vitest |
| 468 B.1 / B.3 / B.9 | PARTIAL / FAIL | "before" evidence on UAT: `documents/SA4E-468/evidence/phase-0-backlog/drain-plan-uat-read-only.log` (+ earlier `metrics-uat-read-only.json`); the "after" needs an APPLY | — |

## Gaps that stay (honest, not faked)

| Gap | Why | Action |
|---|---|---|
| Real-LLM evidence for 462 / B2 (UG `[EVIDENCE REQUIRED]`) | No non-production LLM is configured: no `LLM_*` in any `backend/.env*`, no `LLM_*` in the shell, Ollama not running on 127.0.0.1:11434; only a stopped third-party proxy container (`freellmapi`) exists, which is not a configured provider of this project | user-actions.md U-C1 |
| PG two-project isolation (461 TC-04..06), PG chunk tests (460 P-7) | Test stack `sa4e_db_test` @ localhost:5433 is not running; `docker-compose.test.yml` needs the base compose, which requires production secret files (`DATABASE_URL_SECRET_FILE`, `POSTGRES_PASSWORD_SECRET_FILE`) — not started | user-actions.md U-C2 |
| 468 B.12 (flag impact: recall / noise / p95) | needs a judged query set; not a code fix | user-actions.md (P-11, carried) |
| 467 A.2 apply, 468 drain/requeue apply, migrations 009/022 on UAT/prod | data-mutating, gated by the CLIs' write conditions | user-actions.md (P-1..P-10, carried) |
