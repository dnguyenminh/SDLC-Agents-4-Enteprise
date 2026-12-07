/**
 * SA4E-445 — the SPAWN-side API of the sub-agent activity registry.
 *
 * WHY: the parent must see the sub-agent's actions LIVE, right below the spawn
 * tool call. Every spawn path (single / blocking parallel / async parallel)
 * registers its child HERE, so the three paths can never drift apart.
 *
 * Invariants:
 *  - a spawn WITHOUT a tool-call id registers NOTHING (the tool may be invoked
 *    programmatically — there is no tool block to anchor an activity block to);
 *  - the registration is idempotent per tool-call id, so a parallel spawn can
 *    register its N children one by one without losing the earlier ones.
 */
import { registerSpawnActivity } from './spawn-activity-registry.js';

/** The identity of ONE spawned child (what the activity block shows). */
export interface SpawnActivityChild {
  tabId: string;
  role: string;
  title?: string;
}

/** Register ONE spawned child under the spawn tool call (the activity anchor). */
export function registerChildActivity(
  toolCallId: string | undefined,
  parentTabId: string,
  child: SpawnActivityChild,
): void {
  if (!toolCallId) return;
  registerSpawnActivity({
    spawnToolCallId: toolCallId,
    parentTabId,
    agents: [child],
  });
}
