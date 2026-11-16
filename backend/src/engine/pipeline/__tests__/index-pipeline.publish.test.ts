/**
 * SA4E-411 DEV-FIX-1 / SA4E-414 — publication ownership + snapshot immutability.
 *  B1: a custom stage-J handler must not leave the snapshot stuck in BUILDING
 *      (FAILED outcome => DB FAILED + result FAILED; OK => orchestrator flips READY).
 *  B2: re-running the pipeline on a READY snapshot must NOT demote it to BUILDING.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { SnapshotIndexPipeline } from '../index-pipeline.js';
import { makeSnapshotDb, makeTarget, snapshotStatus } from './pipeline-fixtures.js';

const jHandler = (fn: () => Promise<any>): any => ({ J_ATOMIC_PUBLISH: { kind: 'single', handler: fn } });

describe('SA4E-414 fix — stage J ownership and snapshot immutability', () => {
  let adapter: SqliteAdapter;
  beforeEach(async () => { adapter = await makeSnapshotDb(); });
  afterEach(async () => { if (adapter.isConnected()) await adapter.disconnect(); });

  it('B1: custom J returning FAILED => snapshot FAILED in DB and in result (not stuck BUILDING)', async () => {
    const result = await new SnapshotIndexPipeline(adapter as any, jHandler(async () => ({ status: 'FAILED', detail: 'boom' })), makeTarget()).run();
    expect(result.snapshotStatus).toBe('FAILED');
    expect(snapshotStatus(adapter)).toBe('FAILED');
  });

  it('B1: custom J throwing => snapshot FAILED', async () => {
    const result = await new SnapshotIndexPipeline(adapter as any, jHandler(async () => { throw new Error('x'); }), makeTarget()).run();
    expect(result.snapshotStatus).toBe('FAILED');
    expect(snapshotStatus(adapter)).toBe('FAILED');
  });

  it('B1: custom J returning OK => the orchestrator (sole owner) flips READY', async () => {
    const result = await new SnapshotIndexPipeline(adapter as any, jHandler(async () => ({ status: 'OK' })), makeTarget()).run();
    expect(result.snapshotStatus).toBe('READY');
    expect(snapshotStatus(adapter)).toBe('READY');
  });

  it('B2: re-run on a READY snapshot throws and leaves it READY', async () => {
    await new SnapshotIndexPipeline(adapter as any, {}, makeTarget()).run();
    expect(snapshotStatus(adapter)).toBe('READY');
    await expect(new SnapshotIndexPipeline(adapter as any, {}, makeTarget()).run()).rejects.toThrow(/SNAPSHOT_NOT_RUNNABLE/);
    expect(snapshotStatus(adapter)).toBe('READY');
  });

  it('B2: a FAILED snapshot can be re-run and then publishes READY', async () => {
    await new SnapshotIndexPipeline(adapter as any, jHandler(async () => ({ status: 'FAILED' })), makeTarget()).run();
    const retry = await new SnapshotIndexPipeline(adapter as any, {}, makeTarget()).run();
    expect(retry.snapshotStatus).toBe('READY');
  });

  it('B2: unknown snapshot id is rejected', async () => {
    const target = { ...makeTarget(), snapshotId: 'nope' };
    await expect(new SnapshotIndexPipeline(adapter as any, {}, target).run()).rejects.toThrow(/SNAPSHOT_NOT_RUNNABLE/);
  });
});
