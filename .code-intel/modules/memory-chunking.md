# Module: memory-chunking (SA4E-460 / Wave 1)

> **Fallback index** — written by the DEV agent because the code-intel MCP
> instance reachable in this session (`http://127.0.0.1:9183/mcp`, started
> 2026-12-18 with an OLD build) serves a stale symbol index: the new files of
> this wave are not in `code_symbols` / `code_search`. A `code_index_status
> {reindex:true}` was issued; the instance stays in the `Indexing...` state.
> Restarting the extension-hosted instance is out of the DEV scope (it belongs
> to another session's process tree) ⇒ the SM/TA must refresh the index when
> the instance is restarted.
>
> The cross-agent knowledge IS current: the implementation summary is ingested
> in the KB (entry **659809**).

## Package layout

| File | Responsibility |
|------|----------------|
| `backend/src/modules/memory/chunking/GovernedChunkIngest.ts` | The orchestrator: trust classify → mask → split → embed → guard → persist (one transaction). |
| `backend/src/modules/memory/chunking/KbChunkingService.ts` | The split-only chunker (≤ 4.000 chars / ≤ 512 tokens PER chunk, overlap 0, no truncation). |
| `backend/src/modules/memory/chunking/AstBodyChunkSource.ts` | The production caller of the shipped `BodyExtractor` (the AST bodies of a code file, the whole text otherwise). |
| `backend/src/modules/memory/chunking/ChunkMetadata.ts` | The metadata contract of one chunk (attribution, trust tier, hash, token count). |
| `backend/src/modules/memory/chunking/chunk-types.ts` | The input/result contracts + the injectable dependencies. |
| `backend/src/modules/memory/chunking/chunk-publisher.ts` | The persistence (chunk rows + vectors, or chunk rows + holds) — ONE transaction. |
| `backend/src/modules/memory/chunking/chunk-persistence.ts` | The row writes of `knowledge_chunk`. |
| `backend/src/modules/memory/vector/chunk/ChunkModelSpaceGuard.ts` | The model/dimension/backend guard (BEFORE any vector write). |
| `backend/src/modules/memory/vector/chunk/ChunkVectorWriter.ts` | The batch writer of `knowledge_chunk_vector` (validated BEFORE the first INSERT). |
| `backend/src/modules/memory/dispatchers/chunk-ingest-wiring.ts` | The production wiring of the dispatchers (inline ⇒ hold, project file ⇒ trusted). |

## Key invariants

1. `detect → mask → embed → persist` — a raw secret never reaches a vector, a
   chunk, a search log, the semantic cache or the audit log (B-19).
2. The chunk rows + the vectors + the audit rows are ONE transaction.
3. A model/dimension/backend mismatch ⇒ the chunk row EXISTS
   (`quarantine_state = 'quarantined'`, masked body), ZERO
   `knowledge_chunk_vector` rows, ONE `knowledge_quarantine` row (chunk_id)
   and the audit — the chunk row is NEVER deleted.
4. An untrusted source ⇒ the ENTRY hold: ZERO chunk rows, ONE
   `knowledge_quarantine` row (entry_id) and the audit.
5. The split NEVER truncates: the chunks cover the whole source text (only the
   whitespace is normalised).

## Sibling modules (same wave)

- `backend/src/modules/memory/security/` — `GovernedMasker`,
  `TrustTierClassifier`, `QuarantineService`, `ActorResolver`,
  `GovernedAuditWriter`, `governed-audit.ts`.
- `backend/src/modules/memory/migrations/chunk/` — the controlled CLI contract
  (`cli-contract.ts`, `cli-prerequisites.ts`, `cli-error-codes.ts`), the
  reconciler and the ledger.
- `backend/scripts/kb-chunk-store/` — the guarded PLAN/APPLY/VERIFY CLI.
