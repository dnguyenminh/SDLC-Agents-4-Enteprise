/**
 * SA4E-479 — PlanStore: in-memory plans with a 15 minute TTL, cap 50 (BR-06, TDD D4, section 13).
 * A new plan for the same user, migration and kind replaces the previous one.
 */
import type { PlanRecord } from '../models/PlanRecord.js';

/** Plan time-to-live: 15 minutes. */
export const PLAN_TTL_MS = 15 * 60 * 1000;
/** Maximum plans kept; the oldest is evicted first. */
export const PLAN_CAP = 50;

/** Time source (injectable for tests). */
export type Clock = () => number;

/** Bounded in-memory plan store. */
export class PlanStore {
  private readonly plans = new Map<string, PlanRecord>();

  constructor(private readonly now: Clock = Date.now) {}

  /** Store a plan, replacing a same-key plan and evicting the oldest beyond the cap. */
  put(plan: PlanRecord): void {
    for (const [id, p] of this.plans) {
      if (p.userId === plan.userId && p.migrationId === plan.migrationId && p.kind === plan.kind) {
        this.plans.delete(id);
      }
    }
    this.plans.set(plan.planId, plan);
    while (this.plans.size > PLAN_CAP) this.plans.delete(this.plans.keys().next().value as string);
  }

  /** The stored plan, even when expired (the caller distinguishes expiry from absence). */
  get(planId: string): PlanRecord | undefined {
    return this.plans.get(planId);
  }

  /** Has the plan passed its expiry? */
  isExpired(plan: PlanRecord): boolean {
    return this.now() >= plan.expiresAt;
  }

  /** Remove a plan (one-time use after a successful guard pass). */
  remove(planId: string): void {
    this.plans.delete(planId);
  }

  /** Number of stored plans. */
  size(): number {
    return this.plans.size;
  }
}
