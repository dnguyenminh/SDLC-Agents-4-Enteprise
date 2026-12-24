# SA4E-459 Wave A (A5) — default-on gate of `kbRag.hybridSearchEnabled`

Run date: 2026-12-24, branch SA4E-445. Decision: **default stays OFF** (see the last section).

## Gate suites (flag ON through the kbRag store, no `process.env`)

| # | Gate item | Suite / test | Engine | Result |
|---|-----------|--------------|--------|--------|
| a | Two users, same project: neither sees the other's personal (WORKSPACE) entry | `HybridDefaultGate.test.ts` GATE-A1 | SQLite | PASS |
| b | Held (open quarantine) entry reaches the vector + graph legs and is dropped by fusion for both users; a resolved hold is searchable again | GATE-B1, GATE-B2 | SQLite | PASS |
| d | Query embedding failure ⇒ lexical-only result, `degraded: true`, reason, `HYBRID_SEARCH_VECTOR_DEGRADE` warn log | GATE-D1 | SQLite | PASS |
| c | (a) + (b) + (d) on PostgreSQL, UAT database `sa4e_db_uat`, isolated schema `sa4e_459_gate_<uuid>` (dropped CASCADE after the run; `public` and prod `sa4e_db` untouched); BM25 via tsvector without leg errors | `HybridDefaultGate.pg.test.ts` PG-00, PG-A1, PG-B1, PG-D1 | PostgreSQL + pgvector | PASS (4/4, executed, not skipped) |

Harness: `backend/src/modules/memory/engine/hybrid/__tests__/hybrid-pg-isolated-schema.ts`; shared scenarios: `hybrid-gate-scenarios.ts`.

## Wider regression with the flag ON (same branch)

| Suite | Result with flag ON | Result with flag OFF |
|-------|--------------------|---------------------|
| `SA4E-461-TwoProjectIsolation.test.ts` TC-02a / TC-02b (real ONNX embedder) | timeout 60 s | timeout 60 s (independent of the flag) |
| `ExplicitZeroResult.test.ts` UT-EZR-03 | FAIL: hybrid returns a JSON envelope, not "No knowledge found" | PASS |
| `MemSearchScopeAndPending.it.test.ts` (4 pending-block tests) | FAIL: the hybrid path has no `include_pending` block | PASS |
| `SA4E-331-CrossProjectIsolation.test.ts` (4 mem_search tests) | FAIL: `no such table: knowledge_chunk` on a DB without migration 010 | PASS |
| `IncludeWorkerFindings.it.test.ts` E-6 / E-9 | timeout 60 s | PASS |

## Decision

The four gate items are green, but the plan's decision rule also requires the existing two-project isolation suite to be green, and turning the default on breaks shipped `mem_search` contracts. Default kept **false** (`HYBRID_SEARCH_DEFAULT` in `backend/src/config/kb-rag/kb-rag-schema.ts`). Exact reasons and the work needed to flip it: `documents/SA4E-461/OPEN-DECISION-HYBRID-FLAG.md`.
