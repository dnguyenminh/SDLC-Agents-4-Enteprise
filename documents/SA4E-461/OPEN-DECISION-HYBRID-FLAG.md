# SA4E-461 — Default of the hybrid search setting (`kbRag.hybridSearchEnabled`)

**Status (SA4E-461, 2026-12-25): RESOLVED. Shipped default = ON (commit `dab57327`).** The setting is configurable in the backend admin config screen; env KB_HYBRID_SEARCH_ENABLED and the admin override still work and the env lock (409 LOCKED_BY_ENV) is unchanged.

| Item | Value |
|---|---|
| Setting | `kbRag.hybridSearchEnabled` — backend admin screen, Configuration → `kbRag` (toggle) |
| API | `PATCH /api/admin/config/kbRag/hybridSearchEnabled` `{ "value": true|false }`, history in `GET /api/admin/config/history`, reset `POST /api/admin/config/kbRag/reset` |
| Env override | `KB_HYBRID_SEARCH_ENABLED` = `1/true/0/false`. When set it wins and the key is locked in the screen (PATCH ⇒ 409 `LOCKED_BY_ENV`). Invalid env values are ignored with a warning |
| Precedence | env > admin screen value > default |
| Restart | not required (hot reload through `Events.KB_RAG_CONFIG_CHANGED`) |
| Code | `backend/src/config/kb-rag/` (schema, resolver, store); `hybrid-config.ts` reads `getKbRag()` only |
| Shipped default | **ON** (HYBRID_SEARCH_DEFAULT = true) |
| Effect of off | `mem_search` = lexical FTS (BM25) + composite with the Pega graph fallback (text output) |
| Effect of on | `mem_search` = 3-leg RRF (BM25 + vector + graph), scope + held filters at fusion, packaged context, `degraded` flag (JSON envelope) |

## Decision and test changes (SA4E-461)
Gates (`.agents/tasks/sa4e-461/gates.json`): isolation SQLite+PG, TwoProjectIsolation TC-01..06, held-entry exclusion, PG on UAT isolated schema, embedding-failure degrade, wrong-model skip: PASS. Legacy/fresh DB without chunk store: was FAIL (refusal envelope), fixed.
**Legacy DB behaviour with default ON.** `mem_search` on a DB without `knowledge_chunk` (migrations 010/020 missing) no longer returns the `HYBRID_CHUNK_SCHEMA_MISSING` envelope. `handleSearch` catches it, logs `HYBRID_SEARCH_CHUNK_SCHEMA_DEGRADE` (warn) and answers with the lexical-only legacy path, prefixed by `WARNING [HYBRID_CHUNK_SCHEMA_MISSING] ... npm run kb:chunk:migrate:apply`. Also applies when `cragEnabled` is on (CRAG is skipped in the degraded call).
| Suite | Change | Justification |
|---|---|---|
| ExplicitZeroResult | UT-EZR-01..04 pinned flag OFF; new UT-EZR-03d (default, legacy DB: zero-result text + warning) and UT-EZR-03e (default, hybrid DB: envelope, `results=[]`, `error=null`) | zero-result shape differs by path; both are now asserted, nothing weakened |
| MemSearchScopeAndPending | pending-block tests pinned OFF; new default-ON case: degrade keeps `include_pending` opt-in and warns | hybrid-ready DBs ignore `include_pending` by design (envelope); legacy DBs keep the block through the degrade |
| SA4E-331-CrossProjectIsolation | mem_search tests pinned OFF; new default-ON case: degrade is project-isolated both ways with warning | isolation must hold on the degraded path |
| IncludeWorkerFindings | E-6..E-9/IM-3 pinned OFF (avoid real embedder per call); new default-ON case: exclusion + session scoping hold on the degraded path | same assertions, plus explicit default case |
| HybridSearchService.chunk-schema | "returns refusal envelope" replaced: runHybridSearch rethrows; default-ON mem_search degrades with warning; flag OFF has no warning | the contract changed from refusal to degrade |
| kb-rag-resolver | literal assertion default = true | guards the flip |

## Resolution record
RESOLVED 2026-12-25. Verification: backend `tsc --noEmit` exit 0; vitest config/kb-rag, modules/memory, modules/admin, ToolDescriptionSync = 228 files, 1671 passed, 2 skipped, 0 failed. Updated expectations and reasons are in the table above. No test was skipped or weakened; flag-OFF cases remain explicit. UG: documents/SA4E-461/UG.md v3.0. AC report: documents/SA4E-459/AC-VERIFICATION-REPORT.md section 7.6.

