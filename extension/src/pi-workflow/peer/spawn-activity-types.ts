/**
 * SA4E-445 — the shared TYPES of the sub-agent ACTIVITY registry.
 *
 * WHY: the parent must see WHICH actions its sub-agents perform and HOW MANY
 * in total, rendered directly BELOW the spawn tool call it owns. These types
 * describe that summary (the registry owns the state, the bridge forwards it,
 * the webview renders it).
 *
 * Invariants:
 *  - the model NEVER writes this state — the host does (record → forward);
 *  - `total` is ALWAYS the true number of tool calls seen (never capped);
 *  - `agents` keeps the spawn order (the order the children were registered).
 */

/** ONE action type (a tool name) with how many times the agent ran it. */
export interface SpawnActivityAction {
  name: string;
  count: number;
}

/** The activity of ONE spawned sub-agent. */
export interface SpawnActivityAgent {
  tabId: string;
  role: string;
  title?: string;
  /** The action types with their counts (sorted by count desc, then name asc). */
  actions: SpawnActivityAction[];
  /** The TRUE number of tool calls this agent performed. */
  total: number;
}

/** The live summary of ONE spawn (one spawn tool call). */
export interface SpawnActivitySnapshot {
  /** The tab that CALLED the spawn tool (the transcript that owns the block). */
  parentTabId: string;
  /** The tool-call id of peer_spawn_tab / peer_spawn_parallel. */
  spawnToolCallId: string;
  agents: SpawnActivityAgent[];
  /** The aggregate over every agent of this spawn. */
  total: number;
}

/** The registration of the children of ONE spawn tool call. */
export interface SpawnActivityRegistration {
  spawnToolCallId: string;
  parentTabId: string;
  agents: Array<{ tabId: string; role: string; title?: string }>;
}
