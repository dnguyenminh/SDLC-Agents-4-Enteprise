/**
 * SA4E-445 JJ2/M2/R5 — the LIVE-CONTEXT gauge of the repetitive tool-call guard.
 *
 * `usedTokens` carries TWO roles that must never be mixed (M2): the GAUGE
 * (what the context REALLY holds — calibrated from `message_end` usage, fed
 * to the UI gauge and the 70% headroom brake) and the TURN COUNTER (the pure
 * per-turn delta, `usedTokens - initialTokens`, carried across worker-loop
 * turns). This module owns the gauge members of the guard API.
 */
import { checkTokenHeadroom } from './repetitive-guard-events.js';
import { liveContextTokensOf, type GuardState } from './repetitive-guard-state.js';
import type { GuardContext } from './repetitive-guard-context.js';

/** The gauge members of `RepetitiveToolCallGuard` (structural — no import cycle). */
export interface LiveContextGauge {
  /** SA4E-445 M2 "Gauge context": the CALIBRATED live context (fail-open). */
  getUsedTokens(): number;
  /** The pure per-turn delta — NEVER the gauge (M2). */
  getTurnUsedTokens(): number;
  /** live / usableBudget — the ratio the 70% headroom checkpoint reports. */
  getContextUsageRatio(): number;
  /** Manual accumulation hook (still brakes on the live context). */
  recordTokens(tokens: number): void;
}

/** The gauge + the manual token recording of one guard (SA4E-445 JJ2/R5). */
export function createLiveContextGauge(ctx: GuardContext, state: GuardState): LiveContextGauge {
  return {
    // The gauge reads the calibrated live context when a message_end reported
    // real usage; otherwise the cumulative counter (fail-open, JJ2 AC3).
    getUsedTokens: () => liveContextTokensOf(state),
    // M2: the turn counter keeps `initialTokens + turnDelta` semantics.
    getTurnUsedTokens: () => Math.max(0, state.usedTokens - state.initialTokens),
    getContextUsageRatio: () => (ctx.usableBudget > 0 ? liveContextTokensOf(state) / ctx.usableBudget : 0),
    recordTokens: (tokens: number) => {
      state.usedTokens += Math.max(0, tokens);
      checkTokenHeadroom(ctx, 'manual');
    },
  };
}
