# SA4E-460 — Fix notes (epic SA4E-459 review, item 6)

Code changes (all verified by `backend/src/modules/memory/chunking/__tests__/GovernedChunkIngest.idempotent*.test.ts`):

| Gap | Fix | Test |
|---|---|---|
| Re-ingest duplicated chunks | `deleteChunksForEntry` runs in the publish transaction (vectors, holds, rows) before the insert | UT-IDEMP-01/02 (SQLite), IT-460-PG-01 (PG test stack, skipped when unreachable) |
| `heading_path` always empty | Derived from the real markdown headings (`chunking/heading-path.ts`); caller-supplied path wins | UT-HEAD-01/02 |
| `page` always null | **Not derivable from plain text.** `page` stays `null` unless an extractor (PDF/DOCX) passes it. AC text about `page` is downgraded to "supported when the source provides it"; no extractor does yet. | UT-HEAD-01 asserts `null` |
| Chunk-ingest failure reported as success | `ingestChunksIfAvailable` returns a typed `failed` result; `mem_ingest` appends `chunks not indexed (degraded)`, `mem_ingest_file` returns `chunk_status: "degraded"` | UT-DEGRADED-01 |
| `ChunkModelSpaceGuard` swallowed corpus-read errors | The read error propagates (fail closed, the write is refused and reported degraded) | UT-GUARD-01 |
| Legacy `slice(0, 4000)` vector | Kept on purpose: it is the entry-level vector read by the entry-level ANN path (SA4E-467); the chunk vectors (hybrid VectorLeg) cover the whole text. The magic number is now `LEGACY_VECTOR_MAX_CHARS = KB_CHUNK_MAX_CHARS` | n/a |

Open: AC1.8 target Story key is not given by the BRD; left open.
