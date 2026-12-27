# Implementation divergences vs Jira / TDD — SA4E-471 (DEV, SA4E-459 Wave B1)

Jira re-fetched 2026-12-24 through the code-intelligence MCP (`jira_get_issue`).

| # | Jira / TDD says | Implementation | Reason |
|---|---|---|---|
| 1 | "unique constraint already in the batch insert" (AC-E.2) | There was none: the PG `ON CONFLICT` had no matching constraint (root cause of 0 edges). Writer uses `INSERT ... WHERE NOT EXISTS`; migration 011 adds `uq_kge_source_target_relation` | Root-cause fix |
| 2 | TDD §3.4.1 reuse `bfsGraph` | New `doc-graph/MultiHopExpander.ts` | `bfsGraph` walks `symbol_relationship`/`code_symbol` of a code snapshot, not `knowledge_graph_edges` |
| 3 | TDD §3.2.2 refresh deletes edges where source OR target = entry | Refresh deletes only the entry's own EXTRACTED outgoing edges (DISCUSSES/REFERENCES/BELONGS_TO/legacy `reference`); delete removes both directions | Edges extracted by other entries belong to them; SUPERSEDES must survive an update |
| 4 | TDD §3.5.2 canonical relations | New edges use DISCUSSES / REFERENCES / BELONGS_TO; existing `reference` rows stay | As TDD |
| 5 | Chunk columns `source_chunk_id`/`target_chunk_id` (TDD v11) | Same; filled from SA4E-460 chunks whose body contains the matched reference, NULL otherwise | AC-E.6 |
| 6 | Evidence in `documents/KB-RAG-PIPELINE/evidence/phase-1-doc-graph/` | `documents/SA4E-471/evidence/` + pointer | One evidence folder per story |
| 7 | Production backfill | Run on UAT isolated schema only; prod apply is a user action | Never touch prod in this wave |