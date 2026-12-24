# SA4E-471 — doc-graph evidence (Wave B1)

Root cause of `knowledge_graph_edges` = 0 in production: the PostgreSQL insert used `ON CONFLICT (source_id, target_id, relation) DO NOTHING`, but the shipped schema has no unique constraint on those columns, so every insert failed and the non-blocking caller only logged a warning. Fix: portable idempotent writer `doc-graph/EdgeWriter.ts` (`INSERT ... SELECT ... WHERE NOT EXISTS`), used by ingest, update, backfill and the admin populate-edges route; failures are now logged at error level. Migration 011 (controlled) adds the unique index + chunk columns.

Backfill run on the UAT database in an isolated schema (`sa4e_db_uat`, schema `sa4e_459_gate_a7571759...`, never `public`, never `sa4e_db`):
- `backfill-plan.report.json`: 11 edges found, 0 written.
- `backfill-apply-1.report.json`: migration 011 added `source_chunk_id`, `target_chunk_id`, unique index ready; 11 edges inserted (ticket-ref 5, belongs-to 2, class-name-ref 2, file-path-ref 2).
- `backfill-apply-2.report.json`: 0 inserted, 0 new, table still 11 (idempotent, AC-E.2).
- Guards: missing schema -> `KB_DOCGRAPH_SCHEMA_MISSING`; apply without `KB_CHUNK_ALLOW_WRITE`/`KB_CHUNK_BACKUP_VERIFIED` -> refused; prod needs `KB_CHUNK_ALLOW_PROD=1`.
Production apply is a user action (`npm run kb:docgraph:backfill:apply` against prod after a verified backup).

Tests: `doc-graph-lifecycle.test.ts` (E.3, E.6), `doc-graph-backfill.test.ts` (E.1, E.2), `doc-graph-multi-hop.test.ts` (E.4, E.5, E.7, hybrid integration), `doc-graph-pg.test.ts` (E.8 parity on the UAT isolated schema), `migrations/__tests__/011-kb-graph-unique-index.test.ts`.