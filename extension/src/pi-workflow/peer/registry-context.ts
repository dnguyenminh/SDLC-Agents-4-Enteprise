/**
 * SA4E-445 / A8 — the context-window inheritance of the peer registry.
 *
 * A worker tab inherits the REAL context window of a tab that runs the SAME
 * model (the coordinator usually detected it first). Without the inheritance
 * the worker started with the 128 000-token default and overflowed the real
 * 16 384-token window on its first turn.
 *
 * The smallest positive value wins: it is the strictest real limit, so the
 * worker cannot overflow.
 *
 * (Split out of registry.ts — the registry file must stay <= 200 lines.)
 */
import type { PeerRegistryEntry } from './types.js';

/**
 * The smallest detected context window of the tabs that run `model`.
 *
 * @returns undefined when no tab of that model detected a window yet
 */
export function detectedNCtxForModel(
  entries: Iterable<PeerRegistryEntry>,
  model: string,
): number | undefined {
  if (!model) return undefined;
  const found: number[] = [];
  for (const e of entries) {
    if (e.model !== model && e.configuredModelId !== model) continue;
    const n = e.nCtxDetected;
    if (typeof n === 'number' && n > 0) found.push(n);
  }
  return found.length > 0 ? Math.min(...found) : undefined;
}
