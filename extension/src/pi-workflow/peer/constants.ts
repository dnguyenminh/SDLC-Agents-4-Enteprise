/**
 * SA4E-369 — peer bounds (TDD §8.2). The ONLY place these values may be tuned
 * (C-4). MAX_PINGPONG_TURNS is LOCKED (AC3); the rest are TDD-tunable internal
 * constants. No settings keys exist — zero-config by design (AC7, D5).
 */
import { getSetting } from '../../config/settings-migration.js';

/** Per-pair consecutive agent→agent turn cap (LOCKED — STATUS AC3). */
export const MAX_PINGPONG_TURNS = 5;

/** Per-tab inbound rate limit: max sends per rolling window. */
export const RATE_LIMIT_MAX = 10;

/** Rolling rate window length (ms). */
export const RATE_WINDOW_MS = 60_000;

/** Per-pair conversation thread bound (FIFO eviction on append). */
export const THREAD_MAX_ENTRIES = 50;

/**
 * SA4E-445 v2.7 (user decision): workers run WITHOUT a timeout - a worker works
 * until it finishes (like a team member). 0 = wait until the task is terminal;
 * a worker is still ended by cancel / tab close / the doom-loop guard.
 */
export const NO_TIMEOUT = 0;
/** Blocking caller wait (PEER_006 only when a caller passes an explicit timeout). */
export const BLOCKING_TIMEOUT_MS = NO_TIMEOUT;

/**
 * SA4E-445 D4 — the maximum time a BLOCKING spawn may wait for its child.
 *
 * UAT (2026-11-26): one `peer_spawn_tab` blocked for 20.25 minutes — the
 * parent froze inside the tool call, its watchdog fired, and the whole worker
 * tree was killed while the child was still running. A blocking spawn is now
 * bounded: on expiry the caller gets PEER_006 plus the task id (the child
 * keeps running and can still be waited on with peer_wait).
 *
 * Env `SDLC_BLOCKING_SPAWN_TIMEOUT_MS` overrides; 0 = wait forever.
 */
export const BLOCKING_SPAWN_TIMEOUT_MS = 10 * 60 * 1000;

/** Effective blocking-spawn budget (env override; 0 = wait forever). */
export function blockingSpawnTimeoutMs(): number {
  const raw = Number(process.env.SDLC_BLOCKING_SPAWN_TIMEOUT_MS ?? BLOCKING_SPAWN_TIMEOUT_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : BLOCKING_SPAWN_TIMEOUT_MS;
}

/** SA4E-445 fix #7: max delegation rounds per auto-delegation call (divide-and-conquer bound). */
export const MAX_DELEGATION_ROUNDS = 6;

/**
 * SA4E-454: the delegation wall-clock ceiling is UNLIMITED BY DEFAULT (0 = NO_TIMEOUT).
 * A valid multi-agent session must let its Doers AND Verifiers finish — the old
 * 30-min cut aborted 7 healthy verifiers at 30:29 (session `6f78afd9`) even
 * though every one of them was making real progress. Runaway loops are already
 * bounded by progress guards (MAX_DELEGATION_ROUNDS, death budgets,
 * circuit-breaker, worker watchdog, user Cancel). The env override
 * SDLC_DELEGATION_BUDGET_MS still caps it explicitly for benchmark/test.
 */
export const DELEGATION_TOTAL_BUDGET_MS = NO_TIMEOUT;

/**
 * SA4E-445 fix #7: the max consecutive deaths tolerated per scope. 2 = the
 * first death is recreated once, the second death abandons the scope.
 * SA4E-454 dot 8.7.17: this is the budget for DETERMINISTIC deaths only
 * (circuit-breaker / overflow / unknown). A TRANSIENT death (rate limit /
 * timeout / network) gets `MAX_TRANSIENT_DEATHS_PER_SCOPE` — the coordinator
 * follows the worker until it DELIVERS, it does not abandon a recoverable scope.
 */
export const MAX_CONSECUTIVE_DEATHS_PER_SCOPE = 2;

/**
 * SA4E-454 dot 8.7.17 (user: "coordinator phải follow worker đến khi có kết
 * quả"): a scope whose worker died from a TRANSIENT error (429 / timeout /
 * network) is followed up to 5 recreates (bounded by the 30-min delegation
 * budget), so a rate-limit storm no longer abandons scopes as GAPs.
 */
export const MAX_TRANSIENT_DEATHS_PER_SCOPE = 5;

/** Hard cap on the per-tab inbound FIFO queue (overflow → PEER_005). */
export const INBOUND_QUEUE_CAP = 20;

/**
 * Terminal tasks are deleted after this retention (bounded store).
 *
 * SA4E-445 U1 (UAT 2026-11-28): 60 seconds was SHORTER than the sequential
 * settle loop — a worker that finished first was deleted before the
 * coordinator reached it, `awaitTerminal` answered PEER_008 and its whole
 * report was thrown away. The retention now matches the delegation budget so
 * a settled task is always readable inside the round that spawned it.
 *
 * SA4E-454: 4 hours — sessions may now run unbounded (budget = 0); an early
 * finisher must stay readable in TaskManager until the coordinator collects
 * it, no matter how long the round took (PEER_008 on a valid report again).
 */
export const POST_TERMINAL_RETENTION_MS = 4 * 60 * 60_000;

/**
 * SA4E-445 — default max recursion depth for parent↔subagent delegation. 0 = user tab,
 * 1 = worker spawned by the user, 2 = sub-worker spawned by a worker, … A worker
 * at depth >= the limit cannot spawn further (bounded tree, not infinite).
 *
 * User-configurable via `sdlcAgents.peer.maxDepth` (Settings). This constant is
 * the fallback default when the setting is absent/invalid.
 */
export const DEFAULT_MAX_PEER_DEPTH = 3;

/** SA4E-445: effective max peer depth from settings (fallback = DEFAULT_MAX_PEER_DEPTH). */
export function getMaxPeerDepth(): number {
  const v = getSetting<number>('peer.maxDepth', 'peer.maxDepth', DEFAULT_MAX_PEER_DEPTH);
  return Number.isFinite(v) && v >= 1 ? Math.floor(v) : DEFAULT_MAX_PEER_DEPTH;
}

/** Per message size cap (v1.1 SEC-03/C2 — PEER_010, zero-state, pre-guard). */
export const PEER_MESSAGE_MAX_CHARS = 16_000;

/** B3 (user decision): peer tool approvals NEVER auto-reject — the gate waits
 *  for the user indefinitely. Still exported so tests/docs can assert it. */
export const PEER_APPROVAL_TIMEOUT_MS = 0;

/** B3: delay before a NON-aborting "still waiting for your approval" reminder. */
export const PEER_APPROVAL_REMINDER_MS = 60_000;

/**
 * D4/AC7 — the 5 a2a session tools. MUST also be listed in the session
 * tool ALLOWLIST (session-host/loadout.ts): the pi-coding-agent SDK filters
 * customTools THROUGH the allowlist (AgentSession isAllowedTool), so a
 * customTool absent from the allowlist never reaches the model's tool pool.
 * This was the UAT root cause layer 2: the tools were wired as customTools
 * (all peer tests assert at that level) yet silently dropped for EVERY tab.
 */
export const PEER_TOOL_NAMES = [
  'peer_list',
  'peer_send',
  'peer_status',
  'peer_wait',
  'peer_spawn_tab',
  'peer_close_tab',
  'peer_spawn_parallel',
  // SA4E-445 v2.6: coordinator reads stored worker findings from the KB on demand.
  'worker_findings_recall',
  // SA4E-445 fix #7: queryable state of every delegated agent run (scope,
  // alive/dead, attempt, files covered) — the duplicate-prevention source of truth.
  'peer_agents',
] as const;

/**
 * SA4E-445: worker-turn watchdog budget (deadlock breaker). A hung worker turn
 * (no progress, no reject) is aborted after this so the coordinator unblocks.
 * Env SDLC_WORKER_TIMEOUT_MS overrides; 0 disables.
 */
export const WORKER_WATCHDOG_MS = 20 * 60 * 1000;

/**
 * SA4E-445 coordinator gate — ALLOWLIST while a tab awaits its spawned children.
 *
 * Deliberately NOT a blocklist: a blocklist can never cover MCP bridge tools
 * (jira_*, drawio_*, export_*, playwright_*, db_*…), `find_tools` /
 * `execute_dynamic_tool` (generic escape hatch), third-party Pi extension tools,
 * or tools added in the future. While the gate is closed the SDK active set is
 * replaced by these names ONLY — everything else is undeclared to the model.
 *
 * Allowed: stored-findings recall + semantic recall + report/delegate.
 * The final report is written in the continuation turn, which runs with the
 * gate OPEN (clearChildren → restore the full allowlist).
 */
export const COORDINATOR_ALLOW_TOOLS: ReadonlySet<string> = new Set([
  'worker_findings_recall',
  'mem_search',
  'peer_send',
  'peer_spawn_tab',
  'peer_spawn_parallel',
  // SA4E-445 fix #7: the coordinator MUST be able to query the agent states
  // (who owns which scope) while it waits for its children.
  'peer_agents',
  // Coordinator lifecycle tools MUST stay open while the gate is closed so the
  // coordinator can wait/poll/list/cancel its own workers instead of re-spawning.
  'peer_wait',
  'peer_status',
  'peer_list',
  'peer_cancel',
]);

/**
 * Steer returned to the model when the coordinator gate denies a tool call.
 * Model-facing only (design §3.3): structured, no paths/secrets (SEC-04).
 */
export const COORDINATOR_STEER_MESSAGE =
  'COORDINATOR-GATE: your subagent task(s) are still running — their consolidated summary will be ' +
  'delivered to you automatically. Do NOT poll or explore. Allowed now: worker_findings_recall ' +
  '(stored findings), mem_search (recall), peer_send, peer_spawn_* (delegate more), or END YOUR TURN ' +
  'and wait for the continuation.';
