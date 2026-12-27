/**
 * Entry-level vector search seam of the hybrid VectorLeg — SA4E-467 (G4, B-20).
 *
 * The legacy corpus (one vector per entry, `knowledge_vectors`, migrated by
 * SA4E-467) has NO chunk rows, so the chunk scan of the VectorLeg never sees it.
 * This seam reaches it through `VectorSearchService` (pgvector HNSW when the
 * index exists, otherwise the typed exact-scan strategy) WITH the project
 * predicate (B-20): the leg always passes the authenticated project.
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { VectorSearchService } from '../../vector/vector-search.js';
import { KbVectorStore } from '../../vector/vector-store.js';
import type { VectorSearchResult } from '../../vector/models.js';

/** The search seam the VectorLeg consumes (a stub in unit tests). */
export interface EntryVectorSeam {
  search(
    queryVector: Float32Array,
    options: { limit: number; projectId: string },
  ): Promise<VectorSearchResult>;
}

/** The production seam over the canonical store (ANN with exact-scan fallback). */
export function createEntryVectorSearch(db: DatabaseAdapter): EntryVectorSeam {
  const logger = pino({ name: 'hybrid-entry-vector' });
  return new VectorSearchService(new KbVectorStore(db, logger), logger);
}
