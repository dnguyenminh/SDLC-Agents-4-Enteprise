# TEST-REPORT — SA4E-462 Generation Service (verified 2026-12-24)
> Evidence of tests that were actually run. All generation tests use a scripted fake LLM. No real-LLM run, no PostgreSQL run and no production run exist. Status of the story: implementation done, real-LLM evidence open.

## Run
| Command (from `backend/`) | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx vitest run src/modules/memory/generation src/modules/memory/chunking src/modules/memory/security src/modules/memory/vector src/server/routes` (single run, 2026-12-24) | 113 files: 108 passed, 5 failed. 787 tests passed, 7 failed, 3 skipped |
| `npx vitest run src/engine/retrieval src/modules/memory/migrations src/modules/memory/engine src/modules/memory/dispatchers src/modules/memory/task-queue src/database/migration` | 72 files passed, 447 tests passed, 0 failed |

The 7 failures are timeouts (60 s) in `src/server/routes/__tests__/engine-routes`, `engine-agent-routes`, `engine-sse-live`, `incremental-snapshot` and `legacy-pin-guard`. They test the `/api/engine` indexer (the test database lacks `project_registry` / `graph_nodes`), not SA4E-462 code. The same timeouts reproduce on the baseline commit `b45ed150` (taken before the SA4E-459 fixes). No generation test failed.

## Per-AC status (real tests only)
| AC | Status | Test that asserts it |
|---|---|---|
| AC3.1 prompt + context assembly | PASS (fake LLM) | `generation/__tests__/GenerationService.citations.it.test.ts`; `GenerationSeams.test.ts` (memoryFn / rerankFn / filterFn wired, retrieval through `HybridSearchService` -> `ContextPackager`, which uses `BudgetAllocator` and `TokenBudgetManager`) |
| AC3.2 enough-context loop | PASS (fake LLM) | `tests/generation/*` (EnoughContextLoop, max rounds, token budget 2000 per loop) |
| AC3.3 citations | PASS | `GenerationService.citations.it.test.ts`: rows in `citations` and `generation_citations`; a fabricated `[id]` marker is stripped; `tests/generation` CitationExtractor cases (66 passed) |
| AC3.4 refusal when context is missing | PASS | `GenerationService.citations.it.test.ts` (refusal, fail-closed project) |
| AC3.5, AC3.8, AC3.9 | PARTIAL | Behaviour covered with the fake LLM only; no real-LLM transcript under `evidence/` |
| AC3.6 HTTP and MCP surface | PASS | `server/routes/__tests__/generate-routes.it.test.ts`: `/generate/health`, `/generate/metrics` (RBAC), sync answer, SSE, async job and `GET /generate/:id`, `mem_generate`. Route order is fixed: `/health` and `/metrics` are registered before `/:id` |
| AC3.7 async / summary tree | RESOLVED by removal | The unmounted stub `routes/rag.ts`, `rag/summary-tree.ts`, `rag/async-queue.ts` and their tests were removed (commit c8a64403). The async job path is `generation/GenerationJobs`, covered by `generate-routes.it.test.ts` |
| Anti-hack on the generation path | PASS | See `documents/SA4E-463/TEST-REPORT.md` (`GenerationService.antihack.it.test.ts`, `generate-routes.antihack.it.test.ts`) |

## Open items
- No real-LLM run: `UG.md` keeps its `[EVIDENCE REQUIRED]` markers. They are not filled with invented output.
- Migration 022 was not applied to PostgreSQL or production (user action).
- The report of `documents/SA4E-459/AC-VERIFICATION-REPORT.md` section "Sau khi sửa" lists the verdict changes.




## Addendum 2026-12-24 — kết quả chạy thật (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Hạng mục | Kết quả |
|---|---|
| Lệnh | `cd backend; npx vitest run src/modules/memory src/server/routes src/admin src/modules/orchestration src/config src/engine/db src/database src/engine/retrieval src/engine/context tests/generation` với `TEST_PG_URL` = UAT (schema tách biệt) |
| Toàn bộ | 1.100 file, 2.941 test: 2.940 đạt, 0 lỗi, 1 skip (SA4E-413, ngoài phạm vi, cần DATABASE_URL) |
| Riêng SA4E-462 | 9 file, 89 test đạt, 0 lỗi, 0 skip |
| `npx tsc --noEmit` | 0 lỗi |
| Verdict AC | 8 PASS, 1 PARTIAL (AC3.9 cần LLM thật) |

