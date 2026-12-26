/**
 * SA4E-479 — the executor entry point (TDD 3.1): re-exports the contract and maps each registry
 * descriptor to its executor (Factory; a new family = a new entry, no switch to edit).
 */
import { ConsoleError } from '../models/ConsoleError.js';
import type { MigrationExecutor } from '../models/ExecutorContract.js';
import type { ExecutorKind, MigrationDescriptor } from '../models/MigrationDescriptor.js';
import { BacklogExecutor } from './backlog/BacklogExecutor.js';
import { ChunkExecutor } from './chunk/ChunkExecutor.js';
import { ControlledVersionExecutor } from './controlled/ControlledVersionExecutor.js';
import { DocGraphExecutor } from './docgraph/DocGraphExecutor.js';
import { VectorDrainExecutor } from './vector/VectorDrainExecutor.js';
import { VectorExecutor } from './vector/VectorExecutor.js';

export type {
  ApplyResult, ExecContext, ExecEnv, JobSink, MigrationExecutor, PgQueryClient, PlanEffects, VerifyResult,
} from '../models/ExecutorContract.js';

/** One factory per executor kind. */
const FACTORIES: Readonly<Record<ExecutorKind, (d: MigrationDescriptor) => MigrationExecutor>> = {
  controlled: (d) => {
    if (d.controlledVersion === undefined) throw new ConsoleError('UNKNOWN_MIGRATION', `${d.id} has no controlled version`);
    return new ControlledVersionExecutor(d.controlledVersion);
  },
  chunk: () => new ChunkExecutor(),
  vector: (d) => (d.id === 'v467-vector-drain' ? new VectorDrainExecutor() : new VectorExecutor()),
  backlog: () => new BacklogExecutor(),
  docgraph: () => new DocGraphExecutor(),
};

/** The executor of a registry descriptor. @throws ConsoleError UNKNOWN_MIGRATION */
export function createExecutor(descriptor: MigrationDescriptor): MigrationExecutor {
  return FACTORIES[descriptor.executor](descriptor);
}
