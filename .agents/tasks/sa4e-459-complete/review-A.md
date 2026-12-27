# Review A - hybrid flag via backend config (commit e0508ce6)

Verdict: APPROVED (no blockers).

Evidence (commit message results read, suites not re-run; `npx tsc --noEmit` re-checked clean):
- Real setting: `config/kb-rag/kb-rag-schema.ts` (zod `KbBooleanSchema`, `KB_RAG_KEYS`), resolver env > admin > default, invalid env warned and ignored. Store loaded at startup (`index.ts` -> `initKbRagConfig`) and hot-updated on `KB_RAG_CONFIG_CHANGED`.
- Admin API: `config-patch.ts` validates kbRag through zod (400) and rejects env-locked keys (409 LOCKED_BY_ENV). Changes go through `recordConfigChange` + audit, so history is kept. Reset route writes an auditable '' row. `config_changes` prune now keeps the latest row per key, so the persisted value survives pruning.
- Restart marker: `requiresRestart` is carried in `kbRagMeta` and shown by the SPA; the flag is hot-reloaded so it is false. This is the accepted design.
- SPA: toggle with source / env-lock badge.
- `hybrid-config.ts` calls `getKbRag()`. `definitions/search.ts` only has a comment change. No raw `process.env` read remains outside the resolver (only tests).
- Tests: resolver, admin.config-kbrag (+search, PATCH flips hybrid vs legacy without restart), ToolDescriptionSync, HybridDefaultGate (SQLite) and HybridDefaultGate.pg (UAT isolated schema, 4/4 executed, schema dropped).
- Default OFF. The four gate items (two users in the same project, held exclusion on vector and graph, PG, embedding failure -> lexical-only with warn) pass. The exact reasons for OFF are recorded in OPEN-DECISION-HYBRID-FLAG.md and evidence/hybrid-default-gate.md: the TwoProjectIsolation TC-02a/b ONNX timeouts, and default-on breaking ExplicitZeroResult, MemSearchScopeAndPending, SA4E-331 and IncludeWorkerFindings contracts. Turning it on would regress shipped mem_search behaviour, so keeping it off is justified and reported.
- mem_search description updated. BRD/FSD/TDD/STP/STC/RTM/TEST-REPORT/DPG/UG addenda are present.
- Code standards: new files are small, with headers and TSDoc; zod is used. Commit touches no unrelated files; the baseline dirty files are not in it.

Non-blocking notes:
- The UG addendum (line 328) has a `[SCREENSHOT REQUIRED]` marker, reported to SM and deferred to Wave D. It must be replaced with a real screenshot before final sign-off.
- The Wave A files are named `config/kb-rag/*` and `config-kbrag.ts` rather than config.router/config.service/schema.ts. This follows the plan and the existing admin route layout.
- 2 failing + 9 timeout suites are real-ONNX and unrelated to the flag, per the coder's evidence.
