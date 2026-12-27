/**
 * The R7 entry-group analysis — the SELF-RESOLVING pairs — SA4E-468.
 *
 * TDD §7.4.2 R7‑6. A group of live rows that share `(entry_id, task_type)`
 * but carry DIFFERENT payloads is NOT a collision: the canonical hashes differ
 * ⇒ the partial unique index accepts every one of them ⇒ resolving them would
 * DESTROY legitimate work. They are reported, never touched.
 *
 * PURE logic — no I/O, no DB.
 */
import { canonicalHashOf } from './backlog-hash-groups.js';
import type { LiveHashRow, SelfResolvingPair } from './backlog-hash-types.js';

/** The entry-group key — `<entry_id>|<task_type>`. */
export function entryGroupKey(entryId: number, taskType: string): string {
  return `${entryId}|${taskType}`;
}

/** The live rows of one `(entry_id, task_type)` group. */
export function groupByEntry(rows: LiveHashRow[]): Map<string, LiveHashRow[]> {
  const byKey = new Map<string, LiveHashRow[]>();
  for (const row of rows) {
    const key = entryGroupKey(row.entry_id, row.task_type);
    const group = byKey.get(key);
    if (group) group.push(row);
    else byKey.set(key, [row]);
  }
  return byKey;
}

/** The number of `(entry_id, task_type)` groups that carry more than one live row. */
export function countMultiRowEntryGroups(rows: LiveHashRow[]): number {
  let count = 0;
  for (const group of groupByEntry(rows).values()) {
    if (group.length > 1) count += 1;
  }
  return count;
}

/**
 * The self-resolving pairs — the multi-row entry groups whose canonical hashes
 * are ALL DISTINCT (⇒ no collision ⇒ the index accepts every row).
 */
export function findSelfResolvingPairs(rows: LiveHashRow[]): SelfResolvingPair[] {
  const pairs: SelfResolvingPair[] = [];
  for (const group of groupByEntry(rows).values()) {
    if (group.length <= 1) continue;
    const hashes = group.map((row) => canonicalHashOf(row));
    if (new Set(hashes).size !== hashes.length) continue;
    pairs.push({
      entry_id: group[0].entry_id,
      task_type: group[0].task_type,
      rowIds: group.map((row) => row.id),
    });
  }
  return pairs;
}

/** The number of DISTINCT `(entry_id, task_type)` groups covered by the duplicates. */
export function countDuplicateEntryGroups(
  duplicates: { entryId: number; taskType: string }[],
): number {
  return new Set(duplicates.map((g) => entryGroupKey(g.entryId, g.taskType))).size;
}
