/**
 * SA4E-445 fix #9 (c) — hard cap on `worker_findings_recall` calls per session.
 *
 * UAT 2026-11-27: the coordinator issued 20 recalls in ONE session; the last
 * ones added no value (the same findings were re-read) and every call costs a
 * KB round trip plus an LLM selection. The cap is enforced on the HOST side
 * (this file), so no model can talk its way past it.
 *
 * The counter is per SESSION (the calling tab id) — one noisy coordinator
 * never eats another session's budget.
 */
import { WORKER_MAX_RECALL_CALLS } from './worker-budget.js';

/** Env override of the per-session cap (0 = unlimited). */
const ENV_KEY = 'SDLC_RECALL_MAX_CALLS';

/** Recall calls already consumed, per session (calling tab id). */
const usedBySession = new Map<string, number>();

/** Accounting result of one recall call. */
export interface RecallBudgetState {
  /** False when the session already spent its whole budget. */
  allowed: boolean;
  /** Recall calls already consumed by the session. */
  used: number;
  /** Effective cap (0 = unlimited). */
  limit: number;
}

/**
 * Effective per-session recall cap (env override; 0 = unlimited).
 * @returns The number of recall calls one session may issue
 */
export function recallCallLimit(): number {
  const raw = Number(process.env[ENV_KEY] ?? WORKER_MAX_RECALL_CALLS);
  if (!Number.isFinite(raw) || raw < 0) return WORKER_MAX_RECALL_CALLS;
  return Math.floor(raw);
}

/**
 * Account one recall call of a session.
 * @param sessionId - Calling tab id (one budget per session)
 * @returns Whether the call may proceed, plus the counters for the report
 */
export function consumeRecallCall(sessionId: string): RecallBudgetState {
  const limit = recallCallLimit();
  const used = usedBySession.get(sessionId) ?? 0;
  if (limit > 0 && used >= limit) return { allowed: false, used, limit };
  usedBySession.set(sessionId, used + 1);
  return { allowed: true, used: used + 1, limit };
}

/**
 * Recall calls already consumed by a session.
 * @param sessionId - Calling tab id
 */
export function recallCallCount(sessionId: string): number {
  return usedBySession.get(sessionId) ?? 0;
}

/** Test hook — drop every session counter. */
export function resetRecallBudget(): void {
  usedBySession.clear();
}
