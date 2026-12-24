# TEST-REPORT — SA4E-463 Anti-Hack Hardening (verified 2026-12-24)

> Evidence of the tests that were actually run for AC4.1, AC4.2, AC4.3, AC4.4, AC4.8 and AC4.9. The shared Wave 1 report (`documents/SA4E-460/TEST-REPORT.md`) is unchanged. Where this report and the shared RTM disagree, this report states what has a real, executing test today.

## Run

| Command (from `backend/`) | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx vitest run src/modules/memory src/server tests/generation` | 283 files passed, 7 failed; 2144 tests passed, 8 failed, 5 skipped |

The 8 failures are not in SA4E-463 code. Six are timeouts or load flakes in `src/server/routes` engine/snapshot tests and `SA4E-461-TwoProjectIsolation` TC-02a: they pass when run alone (`engine-routes.it.test.ts` 7/7; `SA4E-461-TwoProjectIsolation.test.ts` passed in the targeted run). Two are `tests/generation/generation.unit.test.ts` CitationExtractor cases that expect the `[id]` marker inside the quote; commit 3ed77afa (SA4E-462) removed the marker from the quote. They are open and belong to SA4E-462.

## Per-AC status (real tests only)

| AC | Status | Code | Test that asserts it |
|---|---|---|---|
| AC4.1 injection not obeyed | PASS (automated) | `security/IngressScanner.ts`; `dispatchers/ingest-protect.ts`; `generation/ContextHardening.ts`; `GenerationService.generate` | `security/__tests__/AntiHack.test.ts` (IngressScanner); `generation/__tests__/GenerationService.antihack.it.test.ts` (document and question marked untrusted, prompt keeps the data delimiter, CONTEXT_BUILD records the count); `dispatchers/__tests__/anti-hack.it.test.ts` (ingested document kept, tagged `injection-flagged`, marked) |
| AC4.2 unsafe output blocked + logged | PASS (automated) | `security/OutputGuard.ts`; `generation/GenerationAnswerStage.ts` | `AntiHack.test.ts` (OutputGuard); `GenerationService.antihack.it.test.ts` (system-prompt leak and raw credential give `OUTPUT_BLOCKED` and a BLOCK audit row with codes only) |
| AC4.3 secret/PII masked | PASS for entries, FTS, search output and answers | `ingest-protect.ts`; `dispatchers/search-guard.ts`; `GovernedMasker` | `anti-hack.it.test.ts`: raw secret absent from `knowledge_entries`, `knowledge_fts` MATCH and `mem_search` output; a legacy raw row is masked on read. NOT covered: scan of `search_log` (no writer exists) and of a semantic cache (the cache stores answers that are already masked; no scan test) |
| AC4.4 held entry not searchable | PASS for BM25 and hybrid fusion (vector and graph candidates pass through fusion) | `engine/quarantine-hold-sql.ts`; `RrfFusionStage` | `dispatchers/__tests__/search.quarantine.test.ts`; `engine/hybrid/__tests__/RrfFusionStage.scope.test.ts`. No content detector produces `signals` yet |
| AC4.6 tenant isolation | PASS on SQLite incl. WORKSPACE/SHARED in fusion | `RrfFusionStage.resolveEntries` | `RrfFusionStage.scope.test.ts` (two users, one project). PostgreSQL variants not run: no UAT PostgreSQL was used |
| AC4.8 audit | PASS for INGEST, SEARCH, ANSWER, CITATION, CONTEXT_BUILD, BLOCK | `GenerationAnswerStage` | `GenerationService.antihack.it.test.ts` (CITATION row has entry id, project, actor). SEARCH rows still carry no `entry_id` |
| AC4.9 resource controls | PASS | `security/RateLimiter.ts`; `search-guard.ts`; `GenerationService.admit`; `generate-route-helpers.ts` | `AntiHack.test.ts` (token bucket); `anti-hack.it.test.ts` (`mem_search` QUERY_TOO_LONG, RATE_LIMITED); `GenerationService.antihack.it.test.ts` (413/429 errors); `server/routes/__tests__/generate-routes.antihack.it.test.ts` (HTTP 413 and 429). Rate limit is in-memory per process |
| AC4.5, AC4.7 | unchanged by this work | | see `documents/SA4E-459/AC-VERIFICATION-REPORT.md` |
| AC4.10, AC4.11 | NOT closed | | No exploit-evidence files exist under `documents/SA4E-460/evidence/`; path traversal, base64 and redirect cases have no test |

## Corrections to the shared RTM

The RTM marks AC4.1, AC4.2 and AC4.9 as covered by TC-011/012/308/604/709, TC-012/TC-E2E-API-02 and TC-108/109/110/605 respectively. Before this change no test executed those controls. The automated tests listed above are the real coverage; the TC ids stay as planned cases.

## Known gaps

- `OutputGuard` blocks credentials and system-prompt echo. A citation marker that is not in the retrieved context is stripped with a warning (existing TC-209 behaviour), not blocked.
- Injection patterns are a fixed English/Vietnamese list; novel phrasings are not detected.
- The ingest masker also masks PII (emails, phone numbers) in stored content. This changes what `mem_ingest` stores for such text.


## Addendum 2026-12-24 — kết quả chạy thật (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Hạng mục | Kết quả |
|---|---|
| Lệnh | `cd backend; npx vitest run src/modules/memory src/server/routes src/admin src/modules/orchestration src/config src/engine/db src/database src/engine/retrieval src/engine/context tests/generation` với `TEST_PG_URL` = UAT (schema tách biệt) |
| Toàn bộ | 1.100 file, 2.941 test: 2.940 đạt, 0 lỗi, 1 skip (SA4E-413, ngoài phạm vi, cần DATABASE_URL) |
| Riêng SA4E-463 | 14 file, 89 test đạt, 0 lỗi, 0 skip |
| `npx tsc --noEmit` | 0 lỗi |
| Verdict AC | 11/11 PASS |

