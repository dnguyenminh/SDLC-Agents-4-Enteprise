/**
 * SA4E-445 — wire the AwaitingChildren tracker to the per-tab session host:
 * registerChildren closes the tab's SDK active-tool set (engine exploration +
 * poll), clearChildren restores it. Covers peer workers AND main-chat
 * coordinators (both own a session host).
 */
import { setSessionHostToolGate } from '../session-host/registry.js';
import type { PeerRegistry } from './registry.js';
import { setGateApplier } from './worker-children.js';

/** Install the gate applier; returns the disposer used by runtime teardown. */
export function wireCoordinatorGate(registry: PeerRegistry): () => void {
  setGateApplier((tabId, closed) => {
    const ws = registry.getEntry(tabId)?.workspaceRoot ?? '';
    void setSessionHostToolGate(ws, tabId, closed).catch(() => { /* best-effort */ });
  });
  return () => setGateApplier(undefined);
}
