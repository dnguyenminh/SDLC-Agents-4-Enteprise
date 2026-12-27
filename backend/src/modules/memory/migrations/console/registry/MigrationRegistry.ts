/**
 * SA4E-479 — MigrationRegistry: the only source of migration ids (BR-04).
 * Descriptors are code-owned data; lookups fail closed on unknown ids.
 */
import { ConsoleError } from '../models/ConsoleError.js';
import { MIGRATION_IDS } from '../models/MigrationDescriptor.js';
import type { ConsoleEngine, MigrationDescriptor, MigrationId } from '../models/MigrationDescriptor.js';
import { BATCH_ENTRIES } from './entries/batch.js';
import { CHUNK_ENTRIES } from './entries/chunk.js';
import { CONTROLLED_ENTRIES } from './entries/controlled.js';
import { VECTOR_ENTRIES } from './entries/vector.js';

export { MIGRATION_IDS };

const ALL: readonly MigrationDescriptor[] = [
  ...CONTROLLED_ENTRIES, ...CHUNK_ENTRIES, ...VECTOR_ENTRIES, ...BATCH_ENTRIES,
];

/** Registry in display order (matches MIGRATION_IDS). */
export const MIGRATION_REGISTRY: readonly MigrationDescriptor[] =
  MIGRATION_IDS.map((id) => ALL.find((d) => d.id === id) as MigrationDescriptor);

/** Descriptor of an id. @throws ConsoleError UNKNOWN_MIGRATION */
export function getDescriptor(id: string): MigrationDescriptor {
  const found = MIGRATION_REGISTRY.find((d) => d.id === id);
  if (!found) throw new ConsoleError('UNKNOWN_MIGRATION', `unknown migration id '${id}'`);
  return found;
}

/** Does the descriptor run on the engine? */
export function supportsEngine(d: MigrationDescriptor, engine: ConsoleEngine): boolean {
  return d.engines.includes(engine);
}

/** Does the migration offer a rollback? */
export function hasRollback(id: MigrationId): boolean {
  return getDescriptor(id).rollback !== null;
}
