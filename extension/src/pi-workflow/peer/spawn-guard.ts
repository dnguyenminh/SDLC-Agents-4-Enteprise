/**
 * SA4E-445 D2 — spawn guard: a worker MUST inherit a KNOWN workspace root.
 *
 * UAT (2026-11-26) root cause: `peer_spawn_tab` / `peer_spawn_parallel` read
 * `callerEntry?.workspaceRoot ?? ''`. When the caller had already been
 * deregistered (its turn timed out, its tab was closed) the child was
 * registered with an EMPTY root — and `resolveContainedPath('', rel)` resolved
 * against `process.cwd()` (the Kiro install directory), so the child READ and
 * WROTE files outside the workspace (`documents/SECURITY-REPORT.md` in the
 * install dir was overwritten).
 *
 * This module is the single fail-fast gate: an unknown caller or an unknown
 * workspace root ⇒ PEER_014, zero state (no tab, no task, no registry row).
 */
import { PEER_MESSAGES, peerError } from './errors.js';
import { getMaxPeerDepth } from './constants.js';
import { textResult } from './tool-results.js';
import type { PeerBus } from './bus.js';
import type { PeerError } from './types.js';

/** SA4E-445: true when the caller has reached the max recursion depth (leaf). */
export function atMaxDepth(bus: PeerBus, callerTabId: string): boolean {
  return (bus.deps.registry.getEntry(callerTabId)?.depth ?? 0) >= getMaxPeerDepth();
}

/**
 * SA4E-445 fix #7 — a REVIEW worker is a LEAF: it may not spawn other agents.
 *
 * UAT 2026-11-27: the security reviewer spawned a nested worker ("Write
 * protocol report", 203 tool calls, 81 files) which duplicated the review work
 * and blew the wall-clock budget. A reviewer reports; the coordinator
 * delegates.
 */
export function reviewWorkerSpawnRefusal(bus: PeerBus, callerTabId: string): string | undefined {
  const identity = bus.deps.registry.peekIdentity(callerTabId);
  if (identity?.readOnly !== true) return undefined;
  return 'REVIEW_WORKER_LEAF — a read-only review worker may not spawn other agents. Report your findings instead.';
}

/** Standard error result for a depth-limit rejection. */
export function depthLimitResult(): unknown {
  return textResult({
    error: {
      code: 'PEER_003',
      message: `Max delegation depth (${getMaxPeerDepth()}) reached — this worker is a leaf and cannot spawn sub-agents.`,
    },
  });
}

/** Guard verdict — the caller may spawn only when `ok` is true. */
export type SpawnWorkspaceGuard =
  | { ok: true; workspaceRoot: string }
  | { ok: false; error: PeerError };

/**
 * Resolve the workspace root a spawned worker MUST inherit.
 *
 * @param bus peer bus that owns the registry (the single source of identity)
 * @param callerTabId the tab that asks for the spawn
 */
export function resolveSpawnWorkspaceRoot(bus: PeerBus, callerTabId: string): SpawnWorkspaceGuard {
  const entry = bus.deps.registry.getEntry(callerTabId);
  if (!entry) {
    return {
      ok: false,
      error: peerError('PEER_014', PEER_MESSAGES.PEER_014(callerTabId, 'the caller tab is not registered')),
    };
  }
  const root = (entry.workspaceRoot ?? '').trim();
  if (!root) {
    return {
      ok: false,
      error: peerError('PEER_014', PEER_MESSAGES.PEER_014(callerTabId, 'the caller workspace root is unknown')),
    };
  }
  return { ok: true, workspaceRoot: root };
}
