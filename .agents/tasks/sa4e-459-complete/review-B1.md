# Review B1 (SA4E-469 / 470 / 471)

Scope note: the B1 code is in commit 7596a5e2 (titled for SA4E-445); 3a666c5e only splits edge-on-ingest tests. The 445 extension files in that commit are the commit's own subject, not B1 scope creep. I read the diff and the recorded results in the 3a666c5e message (tsc 0 errors, 1683 passed / 0 failed, PG parity suites ran on UAT isolated schemas, line-count gate passed). I did not re-run suites.

## Checked and OK
- 469: the rerank stage is wired into the production hybrid pipeline (HybridPostStages, flag-gated). It degrades to plain RRF with a warning. Eval numbers and the AC map are in the docs.
- 470: CRAG is routed from `handleSearch` behind `kbRag.cragEnabled`. The fallback chain is scoped to the project. Narrowed searches skip the fallbacks.
- 471: edge lifecycle is wired in production.
  - Ingest, file ingest and upsert-update all go through `extractIngestEdges`/`refreshEntry`.
  - Delete removes edges in both directions in the same transaction as the entry delete.
  - Chunk ids are attached.
  - Multi-hop depth defaults to 2.
- Admin config screen: new kbRag keys are editable (zod bounds, env lock, restart badge) and a read-only kbRagStatus is shown.
- AC to test map: `documents/SA4E-459/B1-AC-TEST-MAP.md`.

## Blocker 1: CRAG hides hybrid failures as "không đủ dữ liệu"
`backend/src/modules/memory/crag/crag-search.ts:43`:
`if (err instanceof HybridSearchError) return [];`

With `cragEnabled` and hybrid on, `hybridRetrieve` turns every HybridSearchError into an empty result. The error is not logged and not surfaced. The non-CRAG path (`runHybridSearch`) returns `{error:{code,message}}` and audits the refusal. The thrown codes include:
- `HYBRID_ALL_LEGS_FAILED` (DegradeHandler.ts:54): a total retrieval outage.
- `INVALID_FILTER` (HybridFilterPipeline.ts:106): a bad user filter.
- Guard refusals (HybridSearchService.ts:120).

Consequence:
- The user sees "không đủ dữ liệu" with a reason built from 0 hits, instead of the real error code. An outage looks like a knowledge gap.
- The rewrite rounds and the fallback chain then run on a broken primary.
- This contradicts the task's "0 silent empty" and the swallowed-catch standard (log + rethrow or surface).
- No test in `crag/__tests__` or the eval covers a HybridSearchError (grep for HybridSearchError / ALL_LEGS / INVALID_FILTER returned nothing).

Correction:
- Do not catch HybridSearchError in `hybridRetrieve`. Let it propagate to `runCorrectiveSearch`.
- There, catch it and return the same `{data:null,error:{code,message}}` envelope as `runHybridSearch`, after `auditSearch`.
- Add a unit test and an integration test (all legs failed, and an invalid filter) that assert the error envelope and no "không đủ dữ liệu" label.
- Add a case to the AC map (D.6 / error path).

## Verdict
CHANGES_REQUESTED.

---
# Pass 2 (commit c45834f4)
Recorded evidence: vitest src/modules/memory/crag 24 passed, tsc 0 errors, lint:lines passed. I did not re-run suites.
## B1-1 verified fixed
- `crag-search.ts`: `hybridRetrieve` no longer catches `HybridSearchError`. `runCorrectiveSearch` catches it around `service.run`, calls `auditSearch`, and returns `{data:null,error:{code,message}}`, the same envelope as `runHybridSearch`. Other errors are rethrown.
- Unit test (`crag-branches.test.ts`): the error propagates, and neither the rewrite nor the fallback runs.
- Integration test (`crag-search.it.test.ts`): HYBRID_ALL_LEGS_FAILED and INVALID_FILTER (real service) both return the envelope and never "không đủ dữ liệu".
- Re-checked the new path: the legacy (hybrid-off) retrieval is unchanged. Non-hybrid errors still propagate.
## Note, not a blocker
The new D.6 row in `B1-AC-TEST-MAP.md` was appended on the same line as the E.9 row (the file had no trailing newline), so that table row renders merged. The mapping text is present. Fix it when the file is next touched.
## Verdict
APPROVED. No blockers remain.
