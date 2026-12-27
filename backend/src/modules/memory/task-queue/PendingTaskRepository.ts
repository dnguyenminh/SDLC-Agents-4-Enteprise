/**
 * PendingTaskRepository — SA4E-44 (facade)
 * CRUD operations for the pending_tasks table via DatabaseAdapter.
 * SA4E-53: converted to async API for PostgreSQL compatibility.
 *
 * Implementation submodules (same directory):
 * - PendingTaskRepositoryBase.ts         — shared adapter + dialect access
 * - PendingTaskRepositoryClaims.ts       — create/claim (SA4E-468)
 * - PendingTaskRepositoryWrites.ts       — lifecycle transitions/recovery
 * - PendingTaskRepositoryRequeue.ts      — the class-aware re-queue (SA4E-468)
 * - PendingTaskRepositoryHousekeeping.ts — reconcile/purge (SA4E-468)
 * - PendingTaskRepositoryReads.ts        — stats, listings, lookups
 */

import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { PendingTaskRepositoryReads } from './PendingTaskRepositoryReads.js';

/**
 * Facade preserving the original single-class public API.
 * Inherits all write (create/claim/retry/purge) and read (stats/list) methods.
 */
export class PendingTaskRepository extends PendingTaskRepositoryReads {
  constructor(db: DatabaseAdapter) { super(db); }
}
