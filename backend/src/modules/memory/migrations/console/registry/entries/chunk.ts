/** SA4E-479 — registry entry of the chunk store schema (010 + 020, via ChunkSchemaReconciler). */
import type { MigrationDescriptor } from '../../models/MigrationDescriptor.js';

/** Chunk schema family: needs PostgreSQL and pgvector for the vector steps. */
export const CHUNK_ENTRIES: readonly MigrationDescriptor[] = [
  {
    id: 'm010-chunk-schema', story: 'SA4E-460', executor: 'chunk', gateFamily: 'chunk',
    description: 'Knowledge chunk store and project id column (migrations 010 and 020).',
    engines: ['postgresql'], prerequisites: [], rollback: null,
    risk: 'Adds tables and columns; vector steps need the pgvector extension; forward-only.',
    longRunning: false, cancellable: false,
  },
];
