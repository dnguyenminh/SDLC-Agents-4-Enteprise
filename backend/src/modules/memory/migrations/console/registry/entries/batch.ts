/** SA4E-479 — registry entries of the backlog drain and the doc-graph backfill. */
import type { MigrationDescriptor } from '../../models/MigrationDescriptor.js';

/** Long-running, cancellable batch jobs (idempotent, resumable). */
export const BATCH_ENTRIES: readonly MigrationDescriptor[] = [
  {
    id: 'b468-backlog-drain', story: 'SA4E-468', executor: 'backlog', gateFamily: 'backlog',
    description: 'Drain, requeue and hash the pending-task backlog.',
    engines: ['postgresql'], prerequisites: ['m009-backlog-schema'], rollback: null,
    risk: 'Re-queues tasks; run when the worker is idle.', longRunning: true, cancellable: true,
  },
  {
    id: 'g471-docgraph-backfill', story: 'SA4E-471', executor: 'docgraph', gateFamily: 'chunk',
    description: 'Backfill document-graph edges.',
    engines: ['postgresql'], prerequisites: ['m011-graph-unique-index'], rollback: null,
    risk: 'Writes edges in batches; idempotent.', longRunning: true, cancellable: true,
  },
];
