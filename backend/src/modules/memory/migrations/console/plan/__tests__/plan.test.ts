/** SA4E-479 — plan hash, store and service. */
import { describe, expect, it } from 'vitest';
import type { PlanHashInput } from '../../models/PlanRecord.js';
import { checksumStatements, computePlanHash, hashesEqual } from '../PlanHasher.js';
import { PLAN_CAP, PLAN_TTL_MS, PlanStore } from '../PlanStore.js';
import { PlanService } from '../PlanService.js';

const INPUT: PlanHashInput = {
  migrationId: 'm022-generation-tables', kind: 'apply', database: 'sa4e_db_uat', engine: 'postgresql',
  effectsChecksum: checksumStatements(['CREATE TABLE a']), ledgerSnapshot: [], stateFingerprint: 'fp1',
};

function setup(start = 1_000_000) {
  let t = start;
  const store = new PlanStore(() => t);
  const svc = new PlanService(store, () => t);
  return { store, svc, advance: (ms: number) => { t += ms; } };
}
const claim = (plan: { planId: string; planHash: string }, over: Record<string, unknown> = {}) => ({
  planId: plan.planId, planHash: plan.planHash, migrationId: INPUT.migrationId, kind: 'apply',
  database: 'sa4e_db_uat', userId: 'u1', liveFingerprint: async () => 'fp1', ...over,
});

describe('PlanHasher', () => {
  it('is deterministic and key-order independent', () => {
    const reordered = JSON.parse(JSON.stringify({ stateFingerprint: 'fp1', ...INPUT })) as PlanHashInput;
    expect(computePlanHash(INPUT)).toBe(computePlanHash(reordered));
    expect(computePlanHash(INPUT)).toMatch(/^[a-f0-9]{64}$/);
  });

  it('changes when any input changes (tamper)', () => {
    expect(computePlanHash({ ...INPUT, database: 'sa4e_db' })).not.toBe(computePlanHash(INPUT));
    expect(computePlanHash({ ...INPUT, stateFingerprint: 'fp2' })).not.toBe(computePlanHash(INPUT));
  });

  it('compares in constant time and handles length mismatch', () => {
    expect(hashesEqual('ab', 'ab')).toBe(true);
    expect(hashesEqual('ab', 'abc')).toBe(false);
  });
});

describe('PlanStore', () => {
  it('replaces a same-key plan and caps at 50', () => {
    const { svc, store } = setup();
    const a = svc.create('u1', INPUT);
    const b = svc.create('u1', INPUT);
    expect(store.get(a.planId)).toBeUndefined();
    expect(store.get(b.planId)).toBeDefined();
    for (let i = 0; i < PLAN_CAP + 5; i++) svc.create(`user-${i}`, INPUT);
    expect(store.size()).toBe(PLAN_CAP);
  });
});

describe('PlanService.validate', () => {
  it('accepts a fresh matching claim', async () => {
    const { svc } = setup();
    const plan = svc.create('u1', INPUT);
    await expect(svc.validate(claim(plan))).resolves.toMatchObject({ planId: plan.planId });
  });

  it('refuses an expired plan with PLAN_EXPIRED', async () => {
    const { svc, advance } = setup();
    const plan = svc.create('u1', INPUT);
    advance(PLAN_TTL_MS + 1);
    await expect(svc.validate(claim(plan))).rejects.toMatchObject({ code: 'PLAN_EXPIRED' });
  });

  it('refuses replay by another user, other database, other migration', async () => {
    const { svc } = setup();
    const plan = svc.create('u1', INPUT);
    for (const over of [{ userId: 'u2' }, { database: 'sa4e_db' }, { migrationId: 'm009-backlog-schema' }, { kind: 'rollback' }]) {
      await expect(svc.validate(claim(plan, over))).rejects.toMatchObject({ code: 'PLAN_MISMATCH' });
    }
  });

  it('refuses a tampered hash and a changed live state', async () => {
    const { svc } = setup();
    const plan = svc.create('u1', INPUT);
    await expect(svc.validate(claim(plan, { planHash: 'f'.repeat(64) }))).rejects.toMatchObject({ code: 'PLAN_MISMATCH' });
    await expect(svc.validate(claim(plan, { liveFingerprint: async () => 'changed' }))).rejects.toMatchObject({ code: 'PLAN_MISMATCH' });
  });

  it('cannot be replayed after consume', async () => {
    const { svc } = setup();
    const plan = svc.create('u1', INPUT);
    svc.consume(plan.planId);
    await expect(svc.validate(claim(plan))).rejects.toMatchObject({ code: 'PLAN_MISMATCH' });
  });
});
