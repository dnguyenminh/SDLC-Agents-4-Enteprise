# SA4E-461 — Default of the hybrid search setting (`kbRag.hybridSearchEnabled`)

**Status (SA4E-459 Wave A, 2026-12-24): the setting is now configurable in the backend admin config screen. Shipped default = OFF, because the default-on gate is not fully green.**

| Item | Value |
|---|---|
| Setting | `kbRag.hybridSearchEnabled` — backend admin screen, Configuration → `kbRag` (toggle) |
| API | `PATCH /api/admin/config/kbRag/hybridSearchEnabled` `{ "value": true|false }`, history in `GET /api/admin/config/history`, reset `POST /api/admin/config/kbRag/reset` |
| Env override | `KB_HYBRID_SEARCH_ENABLED` = `1/true/0/false`. When set it wins and the key is locked in the screen (PATCH ⇒ 409 `LOCKED_BY_ENV`). Invalid env values are ignored with a warning |
| Precedence | env > admin screen value > default |
| Restart | not required (hot reload through `Events.KB_RAG_CONFIG_CHANGED`) |
| Code | `backend/src/config/kb-rag/` (schema, resolver, store); `hybrid-config.ts` reads `getKbRag()` only |
| Effect of off | `mem_search` = lexical FTS (BM25) + composite with the Pega graph fallback (text output) |
| Effect of on | `mem_search` = 3-leg RRF (BM25 + vector + graph), scope + held filters at fusion, packaged context, `degraded` flag (JSON envelope) |

## Why the default is not on

The default-on gate items (two users same project, held-entry exclusion on every leg, PG on a UAT isolated schema, embedding failure ⇒ lexical-only + warning) all pass — evidence: `evidence/hybrid-default-gate.md`. The default stays off for these exact reasons:

1. `SA4E-461-TwoProjectIsolation.test.ts` TC-02a and TC-02b (the existing two-project isolation suite, real ONNX embedder) time out at 60 s on this machine, with the flag on or off. The plan requires this suite green before flipping.
2. With the default on, existing `mem_search` contracts break:
   - `ExplicitZeroResult.test.ts` UT-EZR-03 — the hybrid path answers a JSON envelope instead of `No knowledge found "…"`.
   - `MemSearchScopeAndPending.it.test.ts` — the hybrid path ignores `include_pending` (no pending block).
   - `SA4E-331-CrossProjectIsolation.test.ts` — the vector leg fails with `no such table: knowledge_chunk` on databases without migration 010, and the 4 mem_search tests fail.
   - `IncludeWorkerFindings.it.test.ts` E-6 / E-9 — time out (real embedder per call).

## To flip the default to on

Fix 1 (make TC-02a/b deterministic or within budget), and make the hybrid path keep the legacy contracts of 2 (zero-result text, pending block, graceful vector leg when the chunk tables are absent), then change `HYBRID_SEARCH_DEFAULT` to `true` and rerun the gate. Until then admins can turn it on per environment from the screen or with `KB_HYBRID_SEARCH_ENABLED=1`.
