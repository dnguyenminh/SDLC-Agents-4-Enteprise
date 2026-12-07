/**
 * SA4E-445 — the host-owned REGISTRY of sub-agent activity.
 *
 * WHY: the parent must see WHICH actions its sub-agents perform and HOW MANY
 * in total, LIVE, directly BELOW the spawn tool call it owns. The spawn tools
 * REGISTER their children, the worker's tool events are RECORDED here, and the
 * chat bridge forwards the fresh snapshot.
 *
 * Invariants: the model NEVER writes this state; `total` is ALWAYS the true
 * number of tool calls seen (never capped); a registration is IDEMPOTENT per
 * tool-call id and a SECOND one ADDS the agents; a child that dies simply stops
 * changing the snapshot.
 *
 * MEMORY CAPS: MAX_TRACKED_SPAWNS (64) tracked spawns (the OLDEST is evicted
 * first) + MAX_ACTION_NAMES_PER_AGENT (32) distinct action names per agent
 * (the SMALLEST count is evicted — the top counts win). The TOTALS are NEVER
 * capped: they always count every tool call.
 */
import type {
  SpawnActivityAction,
  SpawnActivityAgent,
  SpawnActivityRegistration,
  SpawnActivitySnapshot,
} from './spawn-activity-types.js';
import { isSyntheticGuardEvent } from '../turn-trip.js';

/** Upper bound of tracked spawns (the oldest is evicted first). */
export const MAX_TRACKED_SPAWNS = 64;

/** Upper bound of distinct action names kept per agent (the top counts win). */
export const MAX_ACTION_NAMES_PER_AGENT = 32;

/** The mutable state of ONE spawned agent. */
interface AgentState {
  tabId: string;
  role: string;
  title?: string;
  /** action name → how many times it ran (capped, top counts kept). */
  counts: Map<string, number>;
  /** The TRUE number of tool calls (never capped). */
  total: number;
}

/** The mutable state of ONE spawn (one spawn tool call). */
interface SpawnState {
  spawnToolCallId: string;
  parentTabId: string;
  agents: Map<string, AgentState>;
  /** The child tab ids in registration order (the spawn order). */
  order: string[];
  /** The TRUE aggregate over every agent of this spawn (never capped). */
  total: number;
}

/** The tracked spawns (tool-call id → state), in registration order. */
const spawns = new Map<string, SpawnState>();

/** child tab id → the id of the spawn that owns it. */
const childIndex = new Map<string, string>();

/** Evict the oldest spawns until the registry is back inside its cap. */
function evictOldestSpawns(): void {
  while (spawns.size > MAX_TRACKED_SPAWNS) {
    const oldest = spawns.keys().next();
    if (oldest.done) return;
    const state = spawns.get(oldest.value);
    if (state) for (const tabId of state.order) childIndex.delete(tabId);
    spawns.delete(oldest.value);
  }
}

/** Add ONE child to a spawn (an already known child is left untouched). */
function addAgent(state: SpawnState, agent: { tabId: string; role: string; title?: string }): void {
  if (state.agents.has(agent.tabId)) return;
  state.agents.set(agent.tabId, {
    tabId: agent.tabId, role: agent.role ?? '', title: agent.title,
    counts: new Map<string, number>(), total: 0,
  });
  state.order.push(agent.tabId);
  childIndex.set(agent.tabId, state.spawnToolCallId);
}

/**
 * Register the children of ONE spawn tool call.
 * Idempotent per `spawnToolCallId`; a second call ADDS the new agents.
 */
export function registerSpawnActivity(reg: SpawnActivityRegistration): void {
  if (!reg || !reg.spawnToolCallId) return;
  let state = spawns.get(reg.spawnToolCallId);
  if (!state) {
    state = {
      spawnToolCallId: reg.spawnToolCallId, parentTabId: reg.parentTabId,
      agents: new Map<string, AgentState>(), order: [], total: 0,
    };
    spawns.set(reg.spawnToolCallId, state);
    evictOldestSpawns();
  }
  for (const agent of reg.agents ?? []) {
    if (!agent || !agent.tabId) continue;
    addAgent(state, agent);
  }
}

/** Find the spawn + agent that own a child tab. */
function findAgentByTab(tabId: string): { state: SpawnState; agent: AgentState } | undefined {
  const spawnId = childIndex.get(tabId);
  if (!spawnId) return undefined;
  const state = spawns.get(spawnId);
  if (!state) return undefined;
  const agent = state.agents.get(tabId);
  if (!agent) return undefined;
  return { state, agent };
}

/** The name with the smallest count (the first one on a tie). */
function smallestCountName(counts: Map<string, number>): string {
  let smallestName = '';
  let smallest = Number.POSITIVE_INFINITY;
  for (const [key, count] of counts) {
    if (count < smallest) {
      smallest = count;
      smallestName = key;
    }
  }
  return smallestName;
}

/** Bump one action name, keeping only the top MAX_ACTION_NAMES_PER_AGENT. */
function bumpCount(agent: AgentState, name: string): void {
  const current = agent.counts.get(name);
  if (current !== undefined) {
    agent.counts.set(name, current + 1);
    return;
  }
  if (agent.counts.size < MAX_ACTION_NAMES_PER_AGENT) {
    agent.counts.set(name, 1);
    return;
  }
  const evicted = smallestCountName(agent.counts);
  if (evicted) agent.counts.delete(evicted);
  agent.counts.set(name, 1);
}

/** The snapshot of ONE agent (the chips sorted by count desc, then name asc). */
function agentSnapshot(agent: AgentState): SpawnActivityAgent {
  const actions: SpawnActivityAction[] = [];
  for (const [name, count] of agent.counts) actions.push({ name, count });
  actions.sort((a, b) => (b.count - a.count) || a.name.localeCompare(b.name));
  return { tabId: agent.tabId, role: agent.role, title: agent.title, actions, total: agent.total };
}

/** The fresh snapshot of ONE spawn (its agents in spawn order). */
function snapshotOf(state: SpawnState): SpawnActivitySnapshot {
  const agents: SpawnActivityAgent[] = [];
  for (const tabId of state.order) {
    const agent = state.agents.get(tabId);
    if (agent) agents.push(agentSnapshot(agent));
  }
  return { parentTabId: state.parentTabId, spawnToolCallId: state.spawnToolCallId, agents, total: state.total };
}

/**
 * Record ONE tool call of a spawned child and return the fresh snapshot of the
 * spawn that owns it. Returns undefined for an unknown child (a worker that was
 * not spawned by a spawn tool ⇒ no activity block).
 *
 * The caller MUST record only on the START phase — the end phase of the same
 * tool call would double-count it.
 *
 * SA4E-445 FIX (UAT 2026-11-30): the SYNTHETIC guard events (the doom-loop
 * `circuit-breaker` and the neutral `context-checkpoint`) are NOT tool calls —
 * counting them made the activity chips claim work the agent never did.
 */
export function recordSpawnAction(childTabId: string, actionName: string): SpawnActivitySnapshot | undefined {
  if (!childTabId || !actionName) return undefined;
  if (isSyntheticGuardEvent(actionName)) return undefined;
  const found = findAgentByTab(childTabId);
  if (!found) return undefined;
  bumpCount(found.agent, actionName);
  found.agent.total += 1;
  found.state.total += 1;
  return snapshotOf(found.state);
}

/** The current snapshot of ONE spawn (undefined when it is not tracked). */
export function getSpawnActivity(spawnToolCallId: string): SpawnActivitySnapshot | undefined {
  const state = spawns.get(spawnToolCallId);
  return state ? snapshotOf(state) : undefined;
}

/** Test hook — drop every tracked spawn (mirrors `resetAgentRuns()`). */
export function resetSpawnActivities(): void {
  spawns.clear();
  childIndex.clear();
}
