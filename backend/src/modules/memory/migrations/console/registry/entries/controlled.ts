/** SA4E-479 — registry entries of the controlled schema migrations (009, 011, 022). */
import type { MigrationDescriptor } from '../../models/MigrationDescriptor.js';

/** Controlled versions applied through `runControlledMigration`. */
export const CONTROLLED_ENTRIES: readonly MigrationDescriptor[] = [
  {
    id: 'm009-backlog-schema', story: 'SA4E-468', executor: 'controlled', gateFamily: 'chunk',
    controlledVersion: 9, description: 'Pending-task backlog table and indexes (migration 009).',
    engines: ['sqlite', 'postgresql'], prerequisites: [], rollback: null,
    risk: 'Creates tables and indexes; forward-only.', longRunning: false, cancellable: false,
  },
  {
    id: 'm011-graph-unique-index', story: 'SA4E-471', executor: 'controlled', gateFamily: 'chunk',
    controlledVersion: 11, description: 'Unique index on knowledge-graph edges (migration 011).',
    engines: ['sqlite', 'postgresql'], prerequisites: [], rollback: null,
    risk: 'Index build can lock writes on a large edge table; forward-only.',
    longRunning: false, cancellable: false,
  },
  {
    id: 'm022-generation-tables', story: 'SA4E-462', executor: 'controlled', gateFamily: 'chunk',
    controlledVersion: 22, description: 'Generation tables (migration 022).',
    engines: ['sqlite', 'postgresql'], prerequisites: [], rollback: null,
    risk: 'Creates tables; forward-only.', longRunning: false, cancellable: false,
  },
];
