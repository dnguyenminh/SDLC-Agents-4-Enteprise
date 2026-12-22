/**
 * SA4E-445 fix #7 — the shared context of the two delegation branches.
 *
 * Extracted from auto-delegate.ts so the ASYNC branch (delegation-background.ts)
 * and the BLOCKING branch (delegation-blocking.ts) can share one context type
 * without importing the facade (which would be a circular import).
 */
import type { PeerBus } from './bus.js';
import type { getPeerTabManager } from './runtime.js';
import type { PrefetchBridge } from './worker-scope-prefetch.js';

/** The tab manager handle the delegation needs (visible worker tabs). */
export type DelegateTabManager = NonNullable<ReturnType<typeof getPeerTabManager>>;

/** The delegation context shared by the blocking and the background branch. */
export interface DelegateContext {
  callerTabId: string;
  bus: PeerBus;
  tabManager: DelegateTabManager;
  workspaceRoot: string;
  effectiveScopes: string[];
  /**
   * SA4E-445 Z1: the REAL context window of the coordinator (the worker
   * inherits it). It decides the file ceiling stated in the worker prompt:
   * 10 files on 16K, 25 on a big window.
   */
  nCtxDetected?: number;
  /**
   * SA4E-445 Z2: the MCP bridge used for the HOST-side scope pre-fetch
   * (one `get_module_context` call per worker scope). Optional — the
   * pre-fetch fails open when the bridge is absent.
   */
  mcpBridge?: PrefetchBridge;
  /**
   * SA4E-445 UAT-7e010c33 (U1): the REAL code directories that NO worker
   * covered (the gaps of the delegation). The coordinator may ONLY name a gap
   * from this list — it must never invent a service/file/migration name.
   */
  unscannedDirs?: string[];
  /** SA4E-454 Part 1: access mode — 'read-only' strips write/edit tools from worker loadout. */
  accessMode?: 'read-only' | 'write';
}

/** The result of one auto-delegation call (injected into the model prompt). */
export interface AutoDelegateResult {
  /** Short summary (with findings) to inject into the model prompt. */
  summary: string;
  /** Number of fulfilled worker runs across all rounds. */
  workerCount: number;
}
