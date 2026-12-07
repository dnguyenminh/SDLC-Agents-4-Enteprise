/**
 * Group C (design-c §8.4): module-private negotiation state — per-caller helper counters,
 * warn-once sets, and the per-bus `peer:deregistered` cleanup listener.
 */
import { logger } from '../../logger.js';
import { NEGOTIATION_HELPERS_CONCURRENT_PER_CALLER } from './negotiation-constants.js';
import { removeTabEdges } from './wait-graph.js';
import type { PeerBus } from './bus.js';

const helperCounts = new Map<string, number>();
const warned = new Set<string>();
/** The listener is added once per bus (a WeakSet guard is the whole lifetime story). */
const wiredBuses = new WeakSet<PeerBus>();

/** Current number of concurrent helpers reserved by `caller`. */
export function helperCount(caller: string): number {
  return helperCounts.get(caller) ?? 0;
}

/** True when `caller` may reserve one more helper. */
export function helperSlotFree(caller: string): boolean {
  return helperCount(caller) < NEGOTIATION_HELPERS_CONCURRENT_PER_CALLER;
}

/** Reserves a helper slot. The caller must pair this with `releaseHelper` in a `finally`. */
export function reserveHelper(caller: string): void {
  helperCounts.set(caller, helperCount(caller) + 1);
}

export function releaseHelper(caller: string): void {
  const n = helperCount(caller) - 1;
  if (n <= 0) helperCounts.delete(caller);
  else helperCounts.set(caller, n);
}

/** Logs a warning once per key (ids and codes only, never content). */
export function warnOnce(key: string, message: string, meta: Record<string, unknown>): void {
  if (warned.has(key)) return;
  warned.add(key);
  logger.warn(message, meta);
}

/** Subscribes ONE `peer:deregistered` cleanup per bus. */
export function ensureCleanupListener(bus: PeerBus): void {
  if (wiredBuses.has(bus)) return;
  wiredBuses.add(bus);
  bus.on('peer:deregistered', (e: { tabId: string }) => {
    helperCounts.delete(e.tabId);
    removeTabEdges(e.tabId);
  });
}

export function resetNegotiationCounters(): void {
  helperCounts.clear();
  warned.clear();
}
