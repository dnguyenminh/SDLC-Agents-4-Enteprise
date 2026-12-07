/**
 * SA4E-445 — the concurrency limit of a parallel spawn.
 *
 * Moved out of tab-tools.ts so every file stays inside the 200-line budget.
 * The logic is UNCHANGED — it is a move.
 */
import { getSessionHostGatewayContext } from './session-gateway.js';
import { isLocalLlm } from './spawn-register.js';
import type { PeerBus } from './bus.js';

/** SA4E-445 — the concurrency limit of a parallel spawn (local models are slow). */
export function resolveConcurrencyLimit(bus: PeerBus, callerTabId: string): number {
  const callerEntry = bus.deps.registry.getEntry(callerTabId);
  const ctx = getSessionHostGatewayContext();
  return isLocalLlm(callerEntry, ctx) ? 2 : 5;
}
