/**
 * SA4E-454 dot 8.7.1 Muc 2 — the COMPACT-coordinator policy (the 16,384 cliff
 * is GONE). Shared by the prompt resolver (`create-host-context.ts`) and the
 * preamble selector (`host-resources.ts`) so they can never disagree. The
 * frozen `small-tier-coordinator-prompt.ts` is only CALLED, never edited.
 *
 * LIVE EVIDENCE (`6d14a4b6`, LMStudio `n_ctx = 17,664`): `tierSmall = false`
 * (17,664 > 16,384) so the coordinator got the FULL SM persona + SDK default +
 * 30 tool schemas (~16,300 static tokens = 92% of the window) and died 3/3
 * turns with `400 exceed_context_size_error`. The compact prompt now applies
 * CONTINUOUSLY up to `usable <= 28_500` (16K / 17,664 / 24K / 32K).
 */
import { shouldUseCompactCoordinatorPrompt, usableFromNCtx } from '../../pi-agent/proportional-budget.js';
import { isCoordinatorRole } from '../peer/small-tier-coordinator-prompt.js';

/** The host facts the compact-coordinator decision needs. */
export interface CompactCoordinatorFacts {
  isPeerWorker?: boolean;
  phaseScoped?: boolean;
  role?: string;
  /** The effective context window (provider-detected `meta.n_ctx` when known). */
  nCtxDetected?: number;
}

/**
 * TRUE when this host is a compact-prompt COORDINATOR: not a peer worker, not
 * phase-scoped, a coordinator role, and the window is small enough that the
 * full prompt would eat >40% of usable. 64K / 128K+ keep the full prompt.
 */
export function isCompactCoordinatorHost(facts: CompactCoordinatorFacts): boolean {
  if (facts.isPeerWorker === true || facts.phaseScoped === true) return false;
  if (!isCoordinatorRole(facts.role)) return false;
  return shouldUseCompactCoordinatorPrompt(usableFromNCtx(facts.nCtxDetected ?? 0));
}
