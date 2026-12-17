/**
 * The R7 grouping — the CANONICAL collision analysis — SA4E-468.
 *
 * TDD §7.4.1 / §7.4.2. PURE logic — no I/O, no DB, no clock.
 *
 * The grouping key is `(entry_id, task_type, canonical_hash)` where the hash
 * comes from the SHIPPED recipe A (`computeContentHashFromStored`). The
 * canonical hash is NOT the `content_hash` column: the column is empty on
 * 100 % of the live rows until the backfill runs (F‑m2).
 *
 * Two measurements, two purposes — they are NOT contradictory:
 *   - the CANONICAL groups (this module) ⇒ "which live rows are really the
 *     same work?" ⇒ the groups the R7 batch resolves;
 *   - the DB-COLUMN groups (`measureBacklog`) ⇒ "what would the still-inert
 *     index see as a duplicate?" ⇒ the raw shape BEFORE the backfill.
 *
 * The difference is exactly the SELF-RESOLVING groups: the same
 * `(entry_id, task_type)` with a DIFFERENT payload ⇒ a different hash ⇒ the
 * index accepts both ⇒ they must NOT be resolved (R7‑6).
 */
import { computeContentHashFromStored } from './content-hash.js';
import type {
  CanonicalGroup, HardStopGroup, LiveHashRow, ResolvedDuplicateGroup, SelfResolvingPair,
} from './backlog-hash-types.js';

/** The number of hash chars the report exposes (the full hash is never printed). */
export const HASH_PREFIX_LENGTH = 12;

/** The canonical hash of a stored row — `''` when the payload does not parse. */
export function canonicalHashOf(row: LiveHashRow): string {
  return computeContentHashFromStored(row.payload);
}

/** The group key — `<entry_id>|<task_type>|<canonical hash>`. */
export function canonicalGroupKey(entryId: number, taskType: string, hash: string): string {
  return `${entryId}|${taskType}|${hash}`;
}

/** The smallest id of a group — the survivor of the resolution (R7‑1). */
export function minId(group: CanonicalGroup): number {
  return group.rows.reduce((min, row) => (row.id < min ? row.id : min), Number.MAX_SAFE_INTEGER);
}

/** Group the live rows by the canonical key — the groups are ordered by their smallest id. */
export function groupByCanonicalHash(rows: LiveHashRow[]): CanonicalGroup[] {
  const byKey = new Map<string, CanonicalGroup>();
  for (const row of rows) {
    const hash = canonicalHashOf(row);
    const key = canonicalGroupKey(row.entry_id, row.task_type, hash);
    const group = byKey.get(key);
    if (group) group.rows.push(row);
    else byKey.set(key, { key, entryId: row.entry_id, taskType: row.task_type, hash, rows: [row] });
  }
  return [...byKey.values()]
    .map((group) => ({ ...group, rows: [...group.rows].sort((a, b) => a.id - b.id) }))
    .sort((a, b) => minId(a) - minId(b));
}

/**
 * The COLLIDABLE groups — a group whose canonical hash is NOT empty.
 *
 * An empty hash is EXCLUDED from the partial unique index ⇒ two rows with an
 * unparsable payload can never violate it ⇒ they are never a collision.
 */
export function collidableGroups(groups: CanonicalGroup[]): CanonicalGroup[] {
  return groups.filter((group) => group.hash !== '');
}

/** The duplicate groups — the collidable groups with more than one live row. */
export function findDuplicateGroups(groups: CanonicalGroup[]): CanonicalGroup[] {
  return collidableGroups(groups).filter((group) => group.rows.length > 1);
}

/** The HARD-STOP groups — more than 2 live rows share the canonical key (F‑m13). */
export function findHardStopGroups(groups: CanonicalGroup[]): HardStopGroup[] {
  return findDuplicateGroups(groups)
    .filter((group) => group.rows.length > 2)
    .map((group) => ({
      id: group.key,
      entry_id: group.entryId,
      task_type: group.taskType,
      hashPrefix: group.hash.slice(0, HASH_PREFIX_LENGTH),
      size: group.rows.length,
      rowIds: group.rows.map((row) => row.id),
    }));
}

/** The survivor of a duplicate group — the row with the SMALLEST id (R7‑1). */
export function pickSurvivor(group: CanonicalGroup): LiveHashRow {
  return group.rows.reduce((best, row) => (row.id < best.id ? row : best));
}

/** The rows to move — every row of the group except the survivor. */
export function pickMovedRows(group: CanonicalGroup): LiveHashRow[] {
  const survivor = pickSurvivor(group);
  return group.rows.filter((row) => row.id !== survivor.id);
}

/** The report projection of a resolved group. */
export function toResolvedGroup(group: CanonicalGroup): ResolvedDuplicateGroup {
  const survivor = pickSurvivor(group);
  const moved = pickMovedRows(group);
  return {
    id: group.key,
    entry_id: group.entryId,
    task_type: group.taskType,
    hashPrefix: group.hash.slice(0, HASH_PREFIX_LENGTH),
    survivorId: survivor.id,
    movedId: moved[0]?.id ?? survivor.id,
  };
}
