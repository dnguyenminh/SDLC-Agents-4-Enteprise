/**
 * SA4E-479 — PlanService: create a plan and validate it again at apply time (check 9).
 * Bound to user, migration id, database and kind; hash compared in constant time;
 * the live state fingerprint is recomputed so a changed database is refused.
 */
import { randomUUID } from 'node:crypto';
import { ConsoleError } from '../models/ConsoleError.js';
import type { PlanHashInput, PlanRecord } from '../models/PlanRecord.js';
import { computePlanHash, hashesEqual } from './PlanHasher.js';
import { PLAN_TTL_MS, PlanStore } from './PlanStore.js';

/** What a caller must present to validate a plan. */
export interface PlanClaim {
  readonly planId: string;
  readonly planHash: string;
  readonly migrationId: string;
  readonly kind: string;
  readonly database: string;
  readonly userId: string;
  readonly liveFingerprint: () => Promise<string>;
}

/** Plan creation and validation. */
export class PlanService {
  constructor(private readonly store: PlanStore, private readonly now: () => number = Date.now) {}

  /** Create and store a plan for the hash input. */
  create(userId: string, hashInput: PlanHashInput): PlanRecord {
    const createdAt = this.now();
    const plan: PlanRecord = {
      planId: randomUUID(), planHash: computePlanHash(hashInput),
      migrationId: hashInput.migrationId, kind: hashInput.kind, database: hashInput.database,
      userId, createdAt, expiresAt: createdAt + PLAN_TTL_MS, hashInput,
    };
    this.store.put(plan);
    return plan;
  }

  /**
   * Validate a claim against the stored plan.
   * @throws ConsoleError PLAN_EXPIRED or PLAN_MISMATCH
   */
  async validate(claim: PlanClaim): Promise<PlanRecord> {
    const plan = this.store.get(claim.planId);
    if (!plan || !this.bound(plan, claim)) throw new ConsoleError('PLAN_MISMATCH', 'plan not found for this user, migration and database');
    if (this.store.isExpired(plan)) throw new ConsoleError('PLAN_EXPIRED', 'plan expired; plan again');
    if (!hashesEqual(plan.planHash, claim.planHash)) throw new ConsoleError('PLAN_MISMATCH', 'plan hash does not match');
    const live = computePlanHash({ ...plan.hashInput, stateFingerprint: await claim.liveFingerprint() });
    if (!hashesEqual(plan.planHash, live)) throw new ConsoleError('PLAN_MISMATCH', 'database changed since the plan');
    return plan;
  }

  /** Consume a plan so it cannot be replayed. */
  consume(planId: string): void {
    this.store.remove(planId);
  }

  /** Is the plan bound to the claimant, migration, database and kind? */
  private bound(plan: PlanRecord, c: PlanClaim): boolean {
    return plan.userId === c.userId && plan.migrationId === c.migrationId
      && plan.database === c.database && plan.kind === c.kind;
  }
}
