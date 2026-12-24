# SA4E-461 — OPEN DECISION for the user: default of `KB_HYBRID_SEARCH_ENABLED`

**Status: UNCHANGED (default = dark / lexical-only). No agent decided this.**

| Item | Value |
|---|---|
| Flag | `KB_HYBRID_SEARCH_ENABLED` (`backend/src/modules/memory/engine/hybrid/hybrid-config.ts`) |
| Current default | off. Only the exact value `1` enables the hybrid RRF path (BM25 + vector + graph) |
| Effect of off | `mem_search` keeps the legacy FTS (BM25) + composite path; the vector leg and the packaged context are NOT reachable by real callers |
| Effect of on | `mem_search` runs the 3-leg RRF fusion with project/scope filters, source-labelled packaged context and a `degraded` flag |
| Why it is open | The epic AC2.x describe hybrid retrieval as the shipped `mem_search` behaviour; the DPG §5.3 keeps it dark until the C7/C8 gate evidence. Flipping the default is a product/rollout decision |

Options for the user: (A) keep dark until the C7/C8 gate evidence is accepted (today); (B) default on after the gate; (C) default on in UAT only, via the environment.

What was fixed independently of this decision (all behind the flag): the `mem_search` description is now truthful in BOTH definitions (`definitions/mem-search-description.ts`), a failing query embedder degrades to lexical-only with `degraded: true` + reason, foreign model/dimension vectors are skipped with a counted warning, one entry is ranked once with its best chunk, and the source label uses the matching chunk.
