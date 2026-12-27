/**
 * SA4E-454 dot 8.5 Muc 2 — the REAL DEEP COMPACTION of the Pi SDK.
 *
 * THE DEFECT (live `dfbfb54d`, 12/12 qwen-text 32K): the SDK default settings
 * triggered at ~50% and KEPT 20K recent tokens, so compaction never shrank
 * anything; workers died at 35–58% context with a placeholder digest.
 *
 * THE FIX — an extension on the OFFICIAL SDK hook `session_before_compact`:
 * it serialises EVERYTHING about to be dropped, folds it when it exceeds 80%
 * of the window, and asks the compact LLM for the SEVEN-SECTION summary.
 * Fail-open: any error/empty reply returns `undefined` so the SDK's own
 * default compaction runs instead (the session can never break).
 *
 * SA4E-445 FIX #8: The compaction now anchors the summary with two immutable fields:
 *   1. ORIGINAL USER GOAL (IMMUTABLE) — the original user request that started the turn
 *   2. ROLE BOUNDARIES (HARD CONSTRAINTS) — the agent's CANNOT-do / MUST / NEVER rules
 * These anchors are injected at the TOP of the compaction prompt and MUST survive
 * every compaction cycle so the coordinator never forgets the original task or
 * the role boundaries.
 *
 * Main entry point — re-exports from sub-modules.
 */
import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import { DEEP_COMPACTION_EXTENSION_NAME, DEEP_COMPACTION_TIMEOUT_MS, type DeepCompactionOptions } from './deep-compaction-types.js';
import { deepCompactionResult, withTimeout } from './deep-compaction-core.js';
import { beforeCompactHandler } from './deep-compaction-handler.js';

export { DEEP_COMPACTION_EXTENSION_NAME, DEEP_COMPACTION_TIMEOUT_MS, type DeepCompactionOptions } from './deep-compaction-types.js';
export { deepCompactionResult, withTimeout } from './deep-compaction-core.js';
export { beforeCompactHandler } from './deep-compaction-handler.js';

/** The deep-compaction extension on the OFFICIAL `session_before_compact` hook. */
export function deepCompactionExtension(opts: DeepCompactionOptions): import('@earendil-works/pi-coding-agent').InlineExtension {
  return {
    name: 'sa4e-deep-compaction',
    hidden: true,
    factory: (pi) => {
      // The SDK RUNS this hook (agent-session.js emits `session_before_compact`
      // through the extension runner); its `.d.ts` union just lags behind.
      const hooks = pi as unknown as {
        on: (event: string, handler: (event: unknown) => Promise<unknown>) => void;
      };
      hooks.on('session_before_compact', (event) => beforeCompactHandler(event, opts));
    },
  };
}