/**
 * SA4E-454 M2 (bit H2) — the RUNTIME of the Direct-Mode Checker.
 *
 * Two tiny singletons the turn pipeline needs at the visible-text layer:
 *
 * 1. THE CHECKER RUNNER — spawns ONE headless fresh-context helper with
 *    read-only tools through the PROVEN peer mechanism (`spawnHelper` →
 *    `executeSpawnParallel`, the same path as the negotiation helpers).
 *    The production resolver builds it lazily from the peer runtime; tests
 *    inject a fake with `registerDirectCheckerRunner`. Absent ⇒ fail-open
 *    (the caller marks the claims "checker unavailable").
 *
 * 2. THE PER-TURN AUTO-DELEGATION FLAG — `adapter-auto-delegate` marks the
 *    tab when the turn delegated; `adapter-turn-runner` clears it at the next
 *    turn start. The Direct checker skips a delegated turn (its answer
 *    synthesizes VERIFIED worker findings — re-checking them is double work).
 */
import { logger } from '../../logger.js';
import { peekPeerRuntime, getPeerTabManager } from './runtime.js';
import { executeSpawnParallel } from './tab-tools.js';
import { spawnHelper, type HelperOutcome } from './helper-spawner.js';

/** Runs ONE checker task; resolves the checker's reply text (undefined = unavailable). */
export type DirectCheckerRunner = (task: string, callerTabId: string) => Promise<string | undefined>;

/** The peer role of the checker (the QA lens is review-oriented, read-only). */
export const CHECKER_ROLE = 'qa';

let explicitRunner: DirectCheckerRunner | undefined;
let explicitSet = false;

/** Inject a checker runner (tests / manual wiring). `undefined` clears it. */
export function registerDirectCheckerRunner(runner: DirectCheckerRunner | undefined): void {
  explicitRunner = runner;
  explicitSet = runner !== undefined;
}

/** Build the runner from the LIVE peer runtime (undefined outside the host). */
function runnerFromPeerRuntime(): DirectCheckerRunner | undefined {
  try {
    const rt = peekPeerRuntime();
    if (!rt) return undefined;
    const deps = { bus: rt.bus, tabManager: getPeerTabManager(), spawnParallel: executeSpawnParallel };
    return async (task: string, callerTabId: string) => {
      const outcome: HelperOutcome = await spawnHelper(deps, callerTabId, CHECKER_ROLE, task, true);
      return outcome.ok ? outcome.output : undefined;
    };
  } catch (err) {
    logger.debug('direct checker runtime unavailable', { err: String(err) });
    return undefined;
  }
}

/** The effective checker runner (the explicit registration wins; the lazy
 * peer-runtime runner is MEMOIZED through the same registration — one build). */
export function resolveDirectCheckerRunner(): DirectCheckerRunner | undefined {
  if (explicitSet) return explicitRunner;
  const built = runnerFromPeerRuntime();
  if (built) registerDirectCheckerRunner(built);
  return built;
}

/** The tabs that auto-delegated during the CURRENT turn (cleared per turn). */
const autoDelegatedTurns = new Set<string>();

/** Mark the tab as auto-delegated for the CURRENT turn (adapter calls once). */
export function markTurnAutoDelegated(tabId: string): void {
  if (tabId) autoDelegatedTurns.add(tabId);
}

/** Clear the flag at turn start (adapter-turn-runner calls once per turn). */
export function clearTurnAutoDelegated(tabId: string): void {
  if (tabId) autoDelegatedTurns.delete(tabId);
}

/** True when THIS turn was auto-delegated (the checker skips it). */
export function isTurnAutoDelegated(tabId: string | undefined): boolean {
  return Boolean(tabId) && autoDelegatedTurns.has(tabId as string);
}
