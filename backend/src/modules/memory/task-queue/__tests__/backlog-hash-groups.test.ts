/**
 * SA4E-468 R7 — the CANONICAL grouping + the self-resolving pairs.
 *
 * Traces (TDD §7.4.1 / §7.4.2):
 *   - the grouping key is `(entry_id, task_type, canonical hash)` — the hash is
 *     computed IN NODE with the SHIPPED recipe A, NEVER with the `content_hash`
 *     column (which is empty on 100 % of the live rows — F‑m2);
 *   - a group of exactly 2 rows is resolved — the survivor is the row with the
 *     SMALLER id (R7‑1);
 *   - a group with MORE than 2 rows is a HARD STOP (F‑m13);
 *   - the same `(entry_id, task_type)` with a DIFFERENT payload is NOT a
 *     collision — it is self-resolving and must NOT be touched (R7‑6).
 *
 * PURE logic — no DB.
 */
import { describe, it, expect } from 'vitest';
import {
  canonicalGroupKey, canonicalHashOf, collidableGroups, findDuplicateGroups,
  findHardStopGroups, groupByCanonicalHash, pickMovedRows, pickSurvivor, toResolvedGroup,
} from '../backlog-hash-groups.js';
import {
  countDuplicateEntryGroups, countMultiRowEntryGroups, findSelfResolvingPairs,
} from '../backlog-hash-entry-groups.js';
import { computeContentHash } from '../content-hash.js';
import type { LiveHashRow } from '../backlog-hash-types.js';

const PAYLOAD_A = JSON.stringify({ symbolId: 7, symbolName: 'SomeFlow' });
const PAYLOAD_B = JSON.stringify({ symbolId: 9, symbolName: 'OtherFlow' });

let seq = 0;

/** A live row of the test scope. */
function live(
  id: number, entryId: number, payload: string, taskType = 'CODE_ENRICHMENT',
): LiveHashRow {
  seq += 1;
  return {
    id,
    entry_id: entryId,
    task_type: taskType,
    payload,
    content_hash: '',
    project_id: 'proj-A',
    created_at: `2026-12-17T00:00:${String(seq).padStart(2, '0')}Z`,
  };
}

describe('the canonical hash — recipe A (TDD §7.4.1)', () => {
  it('is the sha256 of the CANONICAL payload — the key order does not matter', () => {
    const a = live(1, 100, JSON.stringify({ a: 1, b: 2 }));
    const b = live(2, 100, JSON.stringify({ b: 2, a: 1 }));
    expect(canonicalHashOf(a)).toBe(canonicalHashOf(b));
    expect(canonicalHashOf(a)).toBe(computeContentHash({ a: 1, b: 2 }));
  });

  it('is EMPTY when the stored payload does not parse', () => {
    expect(canonicalHashOf(live(1, 100, '{not json'))).toBe('');
  });
});

describe('the grouping — the canonical key (TDD §7.4.1)', () => {
  it('groups the rows that share (entry_id, task_type, canonical hash)', () => {
    const rows = [live(10, 100, PAYLOAD_A), live(11, 100, PAYLOAD_A), live(12, 200, PAYLOAD_A)];
    const groups = groupByCanonicalHash(rows);
    expect(groups).toHaveLength(2);
    expect(groups[0].rows.map((row) => row.id)).toEqual([10, 11]);
    expect(groups[0].key).toBe(canonicalGroupKey(100, 'CODE_ENRICHMENT', canonicalHashOf(rows[0])));
  });

  it('does NOT group the rows of a different task type', () => {
    const rows = [live(10, 100, PAYLOAD_A), live(11, 100, PAYLOAD_A, 'TAG_ENRICHMENT')];
    expect(groupByCanonicalHash(rows)).toHaveLength(2);
  });

  it('never groups the rows of a different entry', () => {
    const rows = [live(10, 100, PAYLOAD_A), live(11, 200, PAYLOAD_A)];
    expect(groupByCanonicalHash(rows)).toHaveLength(2);
  });

  it('excludes the groups with an EMPTY hash — the index ignores them', () => {
    const rows = [live(10, 100, '{not json'), live(11, 100, '{not json')];
    const groups = groupByCanonicalHash(rows);
    expect(groups).toHaveLength(1);
    expect(collidableGroups(groups)).toHaveLength(0);
    expect(findDuplicateGroups(groups)).toHaveLength(0);
  });
});

describe('the resolution — the survivor is the SMALLER id (R7-1)', () => {
  it('keeps the row with the smaller id', () => {
    const rows = [live(21, 100, PAYLOAD_A), live(20, 100, PAYLOAD_A)];
    const group = groupByCanonicalHash(rows)[0];
    expect(pickSurvivor(group).id).toBe(20);
    expect(pickMovedRows(group).map((row) => row.id)).toEqual([21]);
  });

  it('projects the resolved group — the survivor + the moved row', () => {
    const rows = [live(21, 100, PAYLOAD_A), live(20, 100, PAYLOAD_A)];
    const resolved = toResolvedGroup(groupByCanonicalHash(rows)[0]);
    expect(resolved).toMatchObject({ entry_id: 100, task_type: 'CODE_ENRICHMENT', survivorId: 20, movedId: 21 });
    expect(resolved.hashPrefix).toHaveLength(12);
    expect(resolved.hashPrefix).toBe(canonicalHashOf(rows[0]).slice(0, 12));
  });
});

describe('the HARD STOP — a group with more than 2 live rows (F-m13)', () => {
  it('detects the group and reports its row ids', () => {
    const rows = [live(30, 100, PAYLOAD_A), live(31, 100, PAYLOAD_A), live(32, 100, PAYLOAD_A)];
    const hardStops = findHardStopGroups(groupByCanonicalHash(rows));
    expect(hardStops).toHaveLength(1);
    expect(hardStops[0]).toMatchObject({ size: 3, entry_id: 100 });
    expect(hardStops[0].rowIds).toEqual([30, 31, 32]);
  });

  it('does NOT flag a group of exactly 2 rows', () => {
    const rows = [live(30, 100, PAYLOAD_A), live(31, 100, PAYLOAD_A)];
    expect(findHardStopGroups(groupByCanonicalHash(rows))).toHaveLength(0);
  });
});

describe('the self-resolving pairs — same (entry_id, task_type), DIFFERENT hash (R7-6)', () => {
  it('detects the pair and leaves it untouched', () => {
    const rows = [live(40, 658491, PAYLOAD_A, 'TAG_ENRICHMENT'), live(41, 658491, PAYLOAD_B, 'TAG_ENRICHMENT')];
    expect(findDuplicateGroups(groupByCanonicalHash(rows))).toHaveLength(0);
    const pairs = findSelfResolvingPairs(rows);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ entry_id: 658491, task_type: 'TAG_ENRICHMENT' });
    expect(pairs[0].rowIds).toEqual([40, 41]);
  });

  it('does NOT report a true collision as self-resolving', () => {
    const rows = [live(40, 100, PAYLOAD_A), live(41, 100, PAYLOAD_A)];
    expect(findSelfResolvingPairs(rows)).toHaveLength(0);
    expect(findDuplicateGroups(groupByCanonicalHash(rows))).toHaveLength(1);
  });

  it('counts the multi-row entry groups and the covered ones', () => {
    const rows = [
      live(40, 100, PAYLOAD_A), live(41, 100, PAYLOAD_A),
      live(42, 200, PAYLOAD_A, 'TAG_ENRICHMENT'), live(43, 200, PAYLOAD_B, 'TAG_ENRICHMENT'),
    ];
    expect(countMultiRowEntryGroups(rows)).toBe(2);
    expect(countDuplicateEntryGroups(findDuplicateGroups(groupByCanonicalHash(rows)))).toBe(1);
  });
});
