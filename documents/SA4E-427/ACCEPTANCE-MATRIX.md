# SA4E-427 — Acceptance Criteria Matrix

**Epic:** SA4E-411 (Code Agent 16K) | **Story:** SA4E-427 | **Date:** 2026-11-09
**Reference:** 16K Code Agent Architecture §19 (17 mandatory acceptance criteria)

## 1. Summary

| Metric | Value |
|---|---|
| Acceptance criteria covered | **17 / 17** |
| Backend AC tests | 17 / 17 passing (16 criteria + 1 multi-run AC-16 case) |
| Extension AC tests | 2 / 2 passing (AC-17 + over-budget escalation case) |
| Backend AC suite runtime | 1.6–1.7 s |
| AC gate command | `npm run test:ac` in `backend` (3 files, 17 tests) and in `extension` (AC-17 file, 2 tests); root `npm run test:ac` delegates to both (re-verified 2026-11-17: exit 0, backend 17 pass, extension 2 pass; the root script change is uncommitted) |

Every AC runs against a real migrated database (migrations V6 + V8, in-memory SQLite) or the
real extension budget-gate modules. What is faked, per AC (DEV-FIX-2 correction of the earlier
"no mocks" claim):

| AC | Faked / stubbed part | Real part |
|---|---|---|
| 01 | pipeline stage handler D inserts the S6 rows (stub adapter) | pipeline orchestration, snapshot publish, `CoreAgentTools.getFileSkeleton` isolation check |
| 10, 11 | stage handlers E/F are stubs recording calls (no toolchain run) | pipeline orchestration, coverage/failure cascade |
| 15 | policy layer only (no container/network runtime) | sandbox/arg/path/limits functions |
| 17 | HTTP boundary `fetch` is a deterministic tokenizer stand-in (count derived from the text); with `SA4E_LLAMA_BASE_URL` set it uses a real llama-server | tokenize URL derivation, budget gate arithmetic |
| 04, 06 | index-time rename detection (FR-SNAP-06) and merge-commit indexing are NOT exercised: no indexer for them exists in this epic | read-side behaviour: path-at-commit resolution and merge snapshot pinning through real tools/guards |
The shared fixture `backend/src/engine/acceptance/__tests__/ac-fixtures.ts` provides
two repositories, five commits (including a merge commit and a delete commit),
eight snapshots (six READY, two PENDING) and two embedding models on one snapshot.

## 2. Criterion → Test → Evidence

| AC | Criterion (§19) | Test file | Test name | Evidence produced |
|---|---|---|---|---|
| 01 | Re-index same commit with new adapter keeps old snapshot intact | `acceptance-ac01-08.test.ts` | `AC-01 re-index same commit with a new adapter → old snapshot intact` | Pipeline builds S6 to READY; S1 remains READY with unchanged symbol/chunk counts; S6 contains only the new adapter output; `get_file_skeleton` on S1 vs S6 (same commit + file) returns each snapshot's own symbols only |
| 02 | 2 embedding models on the same snapshot, no vector mixing | `acceptance-ac01-08.test.ts` | `AC-02 two embedding models on the same snapshot → no vector mixing` | `local-minilm` returns only `es1` chunks; `other-model` returns only `es1b` chunk |
| 03 | Chat pinned to old commit queries after branch moves | `acceptance-ac01-08.test.ts` | `AC-03 chat pinned to old commit keeps querying it after branch head moves` | Branch head resolves S2; session pin resolves S1/c1; symbol lookup returns `s-auth1` |
| 04 | Rename: old & new paths correct at respective commits | `acceptance-ac01-08.test.ts` | `AC-04 rename: the product resolves the OLD path at the old commit and the NEW path at the new commit` | `get_file_skeleton`: the old path returns symbols only at S1, the new path only at S2 and S3; the other path returns nothing (read-side; rename detection at index time is not in this epic) |
| 05 | Delete: queryable at old commit, not at new commit | `acceptance-ac01-08.test.ts` | `AC-05 delete: queryable at the old commit, absent at the delete commit` | `AuthService` found in S1, absent in S4; deleted path missing from delete-commit revisions |
| 06 | Merge commit with multiple parents indexed correctly | `acceptance-ac01-08.test.ts` | `AC-06 merge commit with two parents: its snapshot can be pinned and queried like any other` | parents `[c1, c2]` recorded; a session can be pinned to S3/c3 and `resolvePinnedContext`, `symbolByName`, `lexicalSearch`, `search_symbols` serve S3; a mismatching commit pin is refused (indexing of merge commits is not in this epic) |
| 07 | Every artifact belongs to its required snapshot | `acceptance-ac01-08.test.ts` | `AC-07 every artifact belongs to its required snapshot (DB-enforced)` | All symbol/chunk/embedding snapshot ids exist; cross-snapshot parent insert and cross-repo chat pin are rejected by DB triggers |
| 08 | Vector query never leaks across repo/snapshot | `acceptance-ac01-08.test.ts` | `AC-08 vector/lexical queries never leak across snapshot or repository` | S1 returns only its own chunks (no ch2/ch3/ch5); S5 (repo-2) returns only `ch5`; lexical search scoped per snapshot |
| 09 | Filtered ANN recall + result-count on multi-snapshot data | `acceptance-ac09-12.test.ts` | `AC-09 recall@10 against an independent exact brute-force oracle, snapshot filter applied first` | 300 seeded random 16-d vectors in S7, 20 queries; ground truth = exact cosine computed in the test from the generated vectors (not from `vectorSearch`); recall@10 >= 0.99 (exact scan, ADR-001: checks the scan is correct, not ANN quality); a distractor snapshot holding the exact query vectors never leaks; exact per-snapshot counts `{S1:2, S2:1, S3:1, S5:1}` |
| 10 | Semantic re-run after dependency/classpath change | `acceptance-ac09-12.test.ts` | `AC-10 semantic re-run after dependency/classpath change (source unchanged)` | E→F re-ran; S7 READY with new `config_fingerprint` on the same commit; source hashes unchanged; S1 untouched |
| 11 | Dependency failure does not cascade fake semantic coverage | `acceptance-ac09-12.test.ts` | `AC-11 dependency failure → no fake semantic coverage cascade` | Java coverage = `failed` (never `supported`); F never ran for java; snapshot still publishes READY (soft language failure) |
| 12 | Agent restart resumes from persisted plan/step | `acceptance-ac09-12.test.ts` | `AC-12 agent restart → resume from persisted plan/step/approval` | `summarizeRunState` returns objective, the APPROVED plan, next step index 1, pending approval (TDD §4.7 async form: `summarizeForResume(db, runId)` -> `{ objective, approvedPlan, nextStepIndex, pendingApproval }`); a fresh service instance resumes with zero in-memory state |
| 13 | Patch rejects stale base hash or path traversal | `acceptance-ac13-16.test.ts` | `AC-13 patch rejects stale base hash and path traversal` | `STALE_BASE` and `PATH_INVALID` rejections; original file bytes untouched |
| 14 | Original working tree unchanged before approval | `acceptance-ac13-16.test.ts` | `AC-14 original working tree unchanged before approval (AC #14)` | Fingerprint identical after staging and after blocked apply (`NOT_APPROVED`); changes only after APPROVED decision |
| 15 | Sandbox: no workspace escape, no unrestricted network | `acceptance-ac13-16.test.ts` | `AC-15 sandbox: no workspace escape, no unrestricted network` | Absolute path, `..`, NUL byte rejected; shell metachars rejected; `--` separator inserted; network denied by default; registry allowlist matches exact host only; container limits validated |
| 16 | SSE reconnect + replay → no duplicate / missing events | `acceptance-ac13-16.test.ts` | `AC-16 SSE reconnect + replay → no duplicate, no missing` | Per-run `run_seq` (migration V8) `[1..7]`; disconnect after id 3 then replay via Last-Event-ID yields combined sequence with 0 duplicates and 0 gaps. Second test: two runs appending interleaved each replay `[1..6]`; after retention a pruned cursor is refused with `SseGapError(CURSOR_PRUNED)` |
| 17 | Tokenizer prompt/tool counting under runtime budget | `extension/src/pi-agent/__tests__/acceptance-ac17.test.ts` | `AC-17: prompt and tool schemas are counted through the tokenize endpoint and drive the budget decision` | prompt text and serialized tool schemas both go through `tryRuntimeTokenCount` to the llama.cpp root `/tokenize` (not `/v1/tokenize`); counts are derived from the text (no constants); the gate static total = counted prompt + base prompt + counted schema. Also run against a real llama-server (build 10448, 127.0.0.1:49978) via `SA4E_LLAMA_BASE_URL`: 2/2 pass. Limit: the production gate (create-host) still receives an ESTIMATED tool-schema count; only context files + workspace prompt use the real tokenizer |

## 3. SA4E Integration Checks

| Check (§19 tail) | Result |
|---|---|
| No SM full-pipeline regression | `npm run test:unit` (backend) and full extension suite green — see `PERF-BASELINES.md` |
| `tsc` / vitest green | `tsc --noEmit` clean (backend, extension); all suites green |
| No unauthorized production config changes | Only test-scoped additions (`test:ac` / `test:token` / `test:regression` scripts in root `package.json`, `backend/package.json` and `extension/package.json`) + `documents/SA4E-427/`; no runtime/config files modified |

## 4. Regression & Gates

```
# Backend AC gate
cd backend && npm run test:ac        # 3 files, 17 tests

# Extension AC gate (acceptance-ac17 only)
cd extension && npm run test:ac      # 1 file, 2 tests

# Run both gates (there is no root package.json script)
cd backend; npm run test:ac; cd ../extension; npm run test:ac
```

## 5. Notes and Known Deviations

- **AC-09 (ANN recall):** SQLite MVP executes an exact cosine scan (ADR-001); the test now
  measures recall against an independent brute-force oracle, so it fails when the scan is wrong. The HNSW/pgvector upgrade path keeps the same
  filter-first contract, so this test remains the recall oracle when ANN lands.
- **AC-07** exercises the DB-level ownership triggers (same-snapshot parent, chat pin)
  in addition to application-level filtering — defense in depth.
- **AC-15** validates the policy layer (path/arg/network/limits). Container-runtime
  enforcement itself is deployment configuration, out of scope for this suite.
- **AC-17** lives in the extension workspace because the budget gate is an extension
  concern; the backend suite is not aware of the tokenizer endpoint.
