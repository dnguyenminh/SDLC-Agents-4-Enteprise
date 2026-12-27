/**
 * B1 Phase 2 IT — verified findings stored in the real SQLite KB with
 * session isolation: list-by-session narrows by the `verified-findings/<id>/`
 * source prefix (sibling sessions never bleed), and cleanup deletes exactly
 * that session's findings.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { makeTempDb, type TempDb } from '../../../__tests__/sa4e-testkit.js';
import { MemoryEngine } from '../engine/index.js';
import {
  VERIFIED_FINDING_TYPE,
  storeVerifiedFindings,
  listVerifiedFindingsForSession,
  deleteVerifiedFindingsForSession,
} from '../verified-findings-store.js';

const CTX = { userId: 'user-1', projectId: 'app-A' };

const finding = (id: string) => ({
  finding_id: id,
  claim: 'Adapter race on concurrent writes',
  verdict: 'VERIFIED',
  evidence: ['test-1 passed', 'test-2 passed'],
});

describe('B1 Phase 2 IT — verified findings store (session isolation)', () => {
  let ctx: TempDb;
  let engine: MemoryEngine;

  beforeEach(async () => {
    ctx = await makeTempDb();
    engine = ctx.engine;
  });
  afterEach(async () => { await ctx.close(); });

  it('stores a finding with VERIFIED_FINDING type under the session source prefix', async () => {
    const id = await storeVerifiedFindings(engine, CTX, 'ses-1', finding('f1'));
    expect(id).toBeGreaterThan(0);

    const entry = await engine.findById(id);
    expect(entry).not.toBeNull();
    expect(entry!.type).toBe(VERIFIED_FINDING_TYPE);
    expect(entry!.source).toBe('verified-findings/ses-1/f1');
    expect(entry!.tags).toContain('verified-findings');
  });

  it('re-storing the same finding id updates in place (unique source upsert)', async () => {
    const id1 = await storeVerifiedFindings(engine, CTX, 'ses-1', finding('f1'));
    const id2 = await storeVerifiedFindings(engine, CTX, 'ses-1', { ...finding('f1'), verdict: 'SUPERSEDED' });

    expect(id2).toBe(id1);
    const listed = await listVerifiedFindingsForSession(engine, CTX, 'ses-1');
    expect(listed).toHaveLength(1);
    expect(JSON.parse(listed[0].content).verdict).toBe('SUPERSEDED');
  });

  it('lists by session only and round-trips the JSON payload', async () => {
    await storeVerifiedFindings(engine, CTX, 'ses-1', finding('f1'));
    await storeVerifiedFindings(engine, CTX, 'ses-1', finding('f2'));
    await storeVerifiedFindings(engine, CTX, 'ses-2', finding('f3'));

    const ses1 = await listVerifiedFindingsForSession(engine, CTX, 'ses-1');
    expect(ses1).toHaveLength(2);
    expect(ses1.map((e) => JSON.parse(e.content).finding_id).sort()).toEqual(['f1', 'f2']);

    const ses2 = await listVerifiedFindingsForSession(engine, CTX, 'ses-2');
    expect(ses2.map((e) => JSON.parse(e.content).finding_id)).toEqual(['f3']);
  });

  it('sibling isolation: prefix "verified-findings/ses-1/" never matches "ses-10"', async () => {
    await storeVerifiedFindings(engine, CTX, 'ses-1', finding('f1'));
    await storeVerifiedFindings(engine, CTX, 'ses-10', finding('f10'));

    const ses1 = await listVerifiedFindingsForSession(engine, CTX, 'ses-1');
    expect(ses1.map((e) => JSON.parse(e.content).finding_id)).toEqual(['f1']);
  });

  it('cleanup deletes only that session and leaves other sessions intact', async () => {
    const id1 = await storeVerifiedFindings(engine, CTX, 'ses-1', finding('f1'));
    await storeVerifiedFindings(engine, CTX, 'ses-1', finding('f2'));
    const id3 = await storeVerifiedFindings(engine, CTX, 'ses-2', finding('f3'));

    const deleted = await deleteVerifiedFindingsForSession(engine, CTX, 'ses-1');
    expect(deleted).toBe(2);

    expect(await listVerifiedFindingsForSession(engine, CTX, 'ses-1')).toHaveLength(0);
    expect(await engine.findById(id1)).toBeUndefined();

    // Other session untouched.
    const ses2 = await listVerifiedFindingsForSession(engine, CTX, 'ses-2');
    expect(ses2).toHaveLength(1);
    expect(await engine.findById(id3)).not.toBeNull();
  });

  it('cleanup of a session with no findings returns 0 without throwing', async () => {
    await expect(deleteVerifiedFindingsForSession(engine, CTX, 'no-such-session')).resolves.toBe(0);
  });
});
