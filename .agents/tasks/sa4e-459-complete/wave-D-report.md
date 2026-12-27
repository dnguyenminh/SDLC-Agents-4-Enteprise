# Wave D report — SA4E-459 documents, Jira, final verification

Branch `SA4E-445`, local commits only. Production `sa4e_db` never touched; no Jira transition performed.

## Commits

| Commit | What |
|---|---|
| 17d28922 | SA4E-463 masking leak on overlapping detections (repro test); SA4E-473/478 PG parity leg runs (search_path `<schema>,public`, 005 index in isolated schema) |
| 2af48357 | SA4E-461 `HYBRID_CHUNK_SCHEMA_MISSING` instead of a raw SQLite error when the chunk store is absent (repro test) |
| d4ea1cef | 461 TC-04..06, 460 IT-460-PG-01, BR16-IT-1b/2b run on an isolated UAT schema (no more `sa4e_db_test@5433`); `engine-runtime-pg.it` moved to the serial heavy-integration project |
| 544393fd | Documents: AC report §7, UGs, addenda, diagram, DOCX/XLSX, STATUS/RUN-LOG |

## Six confirmations

| # | Check | Result |
|---|---|---|
| 1 | `cd backend; npx tsc --noEmit` | 0 errors (also extension `npx tsc --noEmit -p .` 0 errors) |
| 2 | Full vitest for touched modules, PG-parity on UAT | `TEST_PG_URL=sa4e_db_uat` (isolated schemas), `src/modules/memory src/server/routes src/admin src/modules/orchestration src/config src/engine/db src/database src/engine/retrieval src/engine/context tests/generation`, HEAD d4ea1cef: **1,100 files, 2,941 tests, 2,940 passed, 0 failed, 1 skipped** (`migration-v6-v8-pg.it`, SA4E-413, runs only with `DATABASE_URL`, deliberately unset so nothing points at production). PG-parity suites executed: HybridDefaultGate.pg, TwoProjectIsolation TC-04..06, idempotent-pg, BR16-pg, crag-pg, doc-graph-pg, rerank-pg, self-learning parity, multimodal-web parity, engine-runtime-pg, 40 `memory/vector` PG files. Extension 103 files / 764 passed (SA4E-472 gate 4 files / 30). `npm run lint:lines` PASSED |
| 3 | Every AC of 460-463, 467-474, 478 mapped to evidence | `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4/7.5: 0 FAIL. PARTIAL with named blocker: 462 AC3.9 and 472 F.8 (no non-production LLM), 467 A.2 (production apply), 468 B.2/B.3/B.9/B.13 (UAT/production writes, migration 009) and B.12 (labelled query set) |
| 4 | `KB_HYBRID_SEARCH_ENABLED` visible and editable in the backend config screen, with tests | `kbRag.hybridSearchEnabled` in Configuration → kbRag (toggle, source badge, env lock, history). Tests: `admin.config-kbrag.test.ts`, `admin.config-kbrag-search.test.ts`, `kb-rag-resolver.test.ts`, `kb-rag-store.test.ts`. Real screenshots: `documents/SA4E-461/diagrams/screenshot-config-kbrag-hybrid*.png` (toggle → "applied, no restart"), `screenshot-config-kbrag-status.png` (history rows) |
| 5 | Docs attached to Jira | 514 pipeline steps + 6 retries, 0 remaining failures. Per ticket (docx/xlsx attached · new .drawio attached · KB ingest): 459 2·4·2, 460 9·0·9, 461 9·7·9, 462 10·9·10, 463 10·0·10, 467 8·0·8, 468 8·0·8, 469 10·1·10, 470 9·2·9, 471 9·1·9, 472 9·1·9, 473 10·1·10, 474 9·5·9, 478 10·1·10. Log: `export-attach.log.json`, `export-retry.log.json` |
| 6 | git status = only baseline entries | After 544393fd: only entries from `baseline-status.txt` remain (the baseline's extension peer files are no longer dirty, committed earlier by the SA4E-445 work, not by this wave). SA4E-460/461 RUN-LOG and 461 STATUS.json were left untouched (foreign edits); their Wave D record is in `documents/SA4E-459/STATUS.json` |

## Evidence capture

- Running instances found: dev server 48721 (credentials unknown) and 51981 (forces a first-login password change; not changed, it is not ours). An isolated instance was started from HEAD (temp data dir, port 48799, same env as `tests/e2e/setup/global-setup.ts`), used for screenshots and transcripts, then stopped.
- Scripts (local, git-ignored): `capture-screens.mjs`, `ug-transcripts.ps1`, `ug-instance.ps1`, `write-addenda.ps1`, `write-status.ps1`, `export-attach.ps1`, `export-retry.ps1`, `ticket-facts.psd1`.

User actions: `user-actions.md`.
