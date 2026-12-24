/**
 * SA4E-445 — per-tab access mode of the CURRENT turn (single source of truth).
 *
 * Moved out of pi-workflow-adapter/adapter-auto-delegate.ts so the peer layer
 * (spawn registration) can read it without importing the adapter. A worker
 * spawned by a READ-ONLY coordinator turn must itself be read-only, even when
 * the model calls peer_spawn_tab without the `readOnly` flag.
 */

/** The access mode resolved by the StrategyDecider for one turn. */
export type TurnAccessMode = 'read-only' | 'write';

/** SA4E-454: per-tab accessMode from the latest StrategyDecider decision (default 'write'). */
const turnAccessModes = new Map<string, TurnAccessMode>();

/** Read the resolved accessMode for a tab's current turn (fail-open 'write'). */
export function getTurnAccessMode(tabId: string): TurnAccessMode {
  return turnAccessModes.get(tabId) ?? 'write';
}

/** Record the accessMode for a tab's current turn (also reset at turn start). */
export function setTurnAccessMode(tabId: string, mode: TurnAccessMode): void {
  turnAccessModes.set(tabId, mode);
}

/**
 * True when a worker spawned by `callerTabId` must run read-only.
 *
 * SA4E-445: a manual peer_spawn_tab from a READ-ONLY coordinator turn omitted
 * `readOnly`, so the worker got write/shell tools in a review task. Read-only
 * is inherited from the caller's turn and from a read-only parent worker.
 * @param callerTabId - The spawning tab
 * @param requested - The `readOnly` flag of the spawn call (if any)
 * @param callerReadOnly - The caller's own registry `readOnly` flag (if any)
 * @returns true when the worker loadout must strip write/edit/shell
 */
export function inheritsReadOnly(callerTabId: string, requested?: boolean, callerReadOnly?: boolean): boolean {
  if (requested === true || callerReadOnly === true) return true;
  return getTurnAccessMode(callerTabId) === 'read-only';
}
