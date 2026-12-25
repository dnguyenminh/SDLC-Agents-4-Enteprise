/** SA4E-479 — registry entries of the vector family (migrate with rollback, drain). */
import type { MigrationDescriptor } from '../../models/MigrationDescriptor.js';

/** Vector entries: PostgreSQL + pgvector only. Only `migrate` has a tested rollback (D7). */
export const VECTOR_ENTRIES: readonly MigrationDescriptor[] = [
  {
    id: 'v467-vector-migrate', story: 'SA4E-467', executor: 'vector', gateFamily: 'vector',
    description: 'Migrate stored embeddings to the vector store.',
    engines: ['postgresql'], prerequisites: ['m010-chunk-schema'], rollback: 'rollback-vectors',
    risk: 'Rewrites vector rows; rollback available.', longRunning: true, cancellable: false,
  },
  {
    id: 'v467-vector-drain', story: 'SA4E-467', executor: 'vector', gateFamily: 'vector',
    description: 'Drain pending vectors and build the HNSW index.',
    engines: ['postgresql'], prerequisites: ['v467-vector-migrate'], rollback: null,
    risk: 'HNSW build or REINDEX can hold an exclusive lock; cancel is not offered for REINDEX.',
    longRunning: true, cancellable: true,
  },
];
