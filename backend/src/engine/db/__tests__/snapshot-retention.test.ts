import { describe, expect, it } from 'vitest';
import { selectPrunableSnapshotIds, type SnapshotRow } from '../snapshot-retention.js';

describe('snapshot-retention (SA4E-459)', () => {
  const nowMs = Date.parse('2026-12-26T12:00:00Z');
  const rows: SnapshotRow[] = [
    { id: 'r1', project_id: 'p1', status: 'READY', created_at: '2026-12-26T10:00:00Z' },
    { id: 'r2', project_id: 'p1', status: 'READY', created_at: '2026-12-25T10:00:00Z' },
    { id: 'r3', project_id: 'p1', status: 'READY', created_at: '2026-12-24T10:00:00Z' },
    { id: 'r-active-old', project_id: 'p1', status: 'READY', created_at: '2026-12-01T10:00:00Z' },
    { id: 'b-fresh', project_id: 'p1', status: 'BUILDING', created_at: '2026-12-26T08:00:00Z' },
    { id: 'b-stale', project_id: 'p1', status: 'BUILDING', created_at: '2026-12-20T08:00:00Z' },
  ];

  it('keeps newest keepReady READY snapshots, protects active pointers, and prunes stale BUILDING', () => {
    const active = new Set(['r-active-old']);
    const pruned = selectPrunableSnapshotIds(rows, active, { keepReady: 2, staleBuildingHours: 24, nowMs });
    expect(pruned.sort()).toEqual(['b-stale', 'r3']);
  });
});
