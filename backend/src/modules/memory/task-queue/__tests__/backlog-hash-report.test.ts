/**
 * SA4E-468 R7 — the report: the shipped shape + the R7 counters.
 *
 * Traces (TDD §7.4.4 + §10.2):
 *   - the report carries EVERY field of the shipped `BacklogDrainReport` — the
 *     two payloads can be compared field by field;
 *   - the R7 counters are present: `resolvedDuplicates`,
 *     `remainingDuplicateGroups`, `hashedRows`, `skippedUnhashable`,
 *     `selfResolvingPairs`, `budgetExhausted`;
 *   - the resolved groups are projected: the id, the entry, the task type,
 *     the hash prefix, the survivor and the moved row;
 *   - `allowContextOverflow` is always false and the reason is published;
 *   - the GLOBAL residual is broken down by project and by task type (D28).
 *
 * REAL SQL against an in-memory SQLite.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { planBacklogHash } from '../backlog-hash-runner.js';
import {
  PAYLOAD_A, PAYLOAD_B, createHashFixture, insertLive,
} from './backlog-hash-fixture.js';

/** The fields of the shipped `BacklogDrainReport` — the base of the R7 report. */
const SHIPPED_REPORT_FIELDS = [
  'mode', 'projectScope', 'taskTypes', 'passes', 'requeued', 'deadLettered',
  'skippedTerminal', 'skippedContextOverflow', 'skippedDuplicateLive',
  'skippedUnhashable', 'failedByClass', 'failedDeadLettered', 'failedNonTerminal',
  'pendingByType', 'backlogDeferred', 'duplicateLiveTasks', 'liveRowsWithoutHash',
  'candidates', 'allowContextOverflow', 'measuredAt',
];

/** The fields of the shipped `BacklogDrainPass` — the base of the R7 pass. */
const SHIPPED_PASS_FIELDS = [
  'pass', 'requeued', 'deadLettered', 'skippedTerminal', 'skippedContextOverflow',
  'skippedDuplicateLive', 'skippedUnhashable', 'scanned', 'byClass',
];

let db: SqliteAdapter;
let adapter: DatabaseAdapter;

beforeEach(async () => {
  const fixture = await createHashFixture();
  db = fixture.db;
  adapter = fixture.adapter;
});

describe('the report — the shipped shape + the R7 fields (TDD §7.4.4)', () => {
  it('carries EVERY field of the shipped BacklogDrainReport', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);

    const report = await planBacklogHash(adapter, { projectScope: 'proj-A' });

    for (const field of SHIPPED_REPORT_FIELDS) expect(report).toHaveProperty(field);
    for (const field of SHIPPED_PASS_FIELDS) expect(report.passes[0]).toHaveProperty(field);
  });

  it('carries the R7 fields — the counters, the groups and the breakdowns', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    await insertLive(db, 3, 200, PAYLOAD_B, 'CODE_ENRICHMENT', 'proj-B');

    const report = await planBacklogHash(adapter, { projectScope: 'proj-A' });

    expect(report.resolvedDuplicates).toBe(1);
    expect(report.remainingDuplicateGroups).toBe(0);
    expect(report.hashedRows).toBe(1);
    expect(report.skippedUnhashable).toBe(0);
    expect(report.selfResolvingPairs).toBe(0);
    expect(report.budgetExhausted).toBe(false);
    expect(report.groupsResolved[0]).toMatchObject({ survivorId: 1, movedId: 2 });
    expect(report.groupsResolved[0].id).toContain('|CODE_ENRICHMENT|');
    expect(report.groupsResolved[0].hashPrefix).toHaveLength(12);
    expect(report.hardStopGroups).toEqual([]);
    expect(report.allowContextOverflow).toBe(false);
    expect(report.contextOverflowPolicy).toContain('NOT touched by R7');
    expect(report.hashPolicy).toContain('computeContentHashFromStored');
  });

  it('publishes the GLOBAL residual broken down by project and by task type', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A, 'CODE_ENRICHMENT', 'proj-A');
    await insertLive(db, 2, 100, PAYLOAD_A, 'CODE_ENRICHMENT', 'proj-B');
    await insertLive(db, 3, 100, PAYLOAD_A, 'VECTOR_EMBEDDING', 'proj-A');
    await insertLive(db, 4, 100, PAYLOAD_A, 'TAG_ENRICHMENT', 'proj-A');

    const report = await planBacklogHash(adapter, { projectScope: 'proj-A' });

    expect(report.globalLiveRowsWithoutHash).toBe(4);
    expect(report.globalLiveRowsWithoutHashByProject['proj-A']).toBe(3);
    expect(report.globalLiveRowsWithoutHashByProject['proj-B']).toBe(1);
    expect(report.globalLiveRowsWithoutHashByTaskType.VECTOR_EMBEDDING).toBe(1);
    expect(report.globalLiveRowsWithoutHashByTaskType.CODE_ENRICHMENT).toBe(2);
  });

  it('publishes the GLOBAL view of the collision structure (D28 — the context)', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A, 'CODE_ENRICHMENT', 'proj-A');
    await insertLive(db, 2, 100, PAYLOAD_A, 'CODE_ENRICHMENT', 'proj-B');
    await insertLive(db, 3, 658491, PAYLOAD_A, 'TAG_ENRICHMENT', 'proj-B');
    await insertLive(db, 4, 658491, PAYLOAD_B, 'TAG_ENRICHMENT', 'proj-B');

    const report = await planBacklogHash(adapter, { projectScope: 'proj-A' });

    expect(report.globalScope.duplicateGroups).toBe(1);
    expect(report.globalScope.multiRowEntryGroups).toBe(2);
    expect(report.globalScope.selfResolvingPairs).toBe(1);
    expect(report.globalScope.hardStopGroupCount).toBe(0);
  });
});
