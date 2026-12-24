/**
 * SA4E-445 — register a spawned worker tab in the peer registry.
 *
 * Extracted from tab-tools.ts (fix #7) so the async spawn path can live in its
 * own module without a circular import. The logic is UNCHANGED — it is a move.
 */
import { readProviderTurnConfig } from '../pi-provider-config-bridge.js';
import { getSessionHostGatewayContext, getLearnedNCtx } from './session-gateway.js';
import { resolveAgentPersona, type AgentPersonaInfo } from './agent-persona.js';
import type { PeerBus } from './bus.js';
import { inheritsReadOnly } from './turn-access-mode.js';

/**
 * The first REAL model id (never the 'auto' placeholder).
 *
 * SA4E-445 (UAT 23:00): workers inherited configuredModelId='' → fell to
 * 'auto' → a small 8960 model while the coordinator ran qwen-text (32K),
 * so every worker overflowed. Workers MUST inherit the coordinator's REAL
 * model (settings/gateway/registry), not the 'auto' placeholder.
 */
export function firstRealModel(...vals: Array<string | undefined>): string | undefined {
  return vals.find(
    (v) => typeof v === 'string' && v.trim().length > 0 && v.trim().toLowerCase() !== 'auto',
  );
}

/**
 * SA4E-445 Bug #1: tab label must ALWAYS include the real role name.
 * A free-form title alone (e.g. "Code Review - extension/src") would make
 * viewers think there is a separate "Code Review" agent when the real role
 * is `dev-agent`. Format: `{agent.name} — {title}` when title is present,
 * otherwise just `{agent.name}`.
 */
export function buildAgentName(agentName: string, title?: string): string {
  const trimmed = title?.trim();
  if (!trimmed) return agentName;
  // Avoid duplication when title already contains the agent name
  if (trimmed.toLowerCase().includes(agentName.toLowerCase())) return trimmed;
  return `${agentName} — ${trimmed}`;
}

/** True when the caller runs a LOCAL model (ollama / lmstudio / onnx). */
export function isLocalLlm(
  callerEntry?: { providerId?: string; model?: string; configuredModelId?: string },
  ctx?: { providerId?: string; baseUrl?: string; configuredModelId?: string },
): boolean {
  const provider = (callerEntry?.providerId || ctx?.providerId || '').toLowerCase();
  const baseUrl = (ctx?.baseUrl || '').toLowerCase();
  const model = (callerEntry?.model || callerEntry?.configuredModelId || ctx?.configuredModelId || '').toLowerCase();
  if (['ollama', 'lmstudio', 'onnx'].includes(provider)) return true;
  if (baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1')) return true;
  if (model.includes('ollama') || model.includes('local')) return true;
  return false;
}

/** The options of one spawned tab registration. */
export interface SpawnedTabOptions {
  role: string;
  title?: string;
  model?: string;
  skipPersona?: boolean;
  isVerifier?: boolean;
  readOnly?: boolean;
}

/** The model + context size a spawned worker must inherit. */
interface WorkerModelPlan {
  workerModel: string;
  nCtxDetected?: number;
  depth: number;
}

/** The REAL model id the worker inherits (never the 'auto' placeholder). */
function inheritWorkerModel(
  opts: SpawnedTabOptions, agent: AgentPersonaInfo,
  ctx: { configuredModelId?: string } | undefined,
  callerEntry: { configuredModelId?: string } | undefined,
): string {
  // SA4E-445 (UAT 23:00): workers inherited configuredModelId='' → fell to
  // 'auto' → a small 8960 model while the coordinator ran qwen-text (32K),
  // so every worker overflowed. Workers MUST inherit the coordinator's REAL
  // model (settings/gateway/registry), not the 'auto' placeholder.
  const settingsModel = readProviderTurnConfig().configuredModelId;
  return firstRealModel(
    opts.model,
    ctx?.configuredModelId,
    callerEntry?.configuredModelId,
    settingsModel,
    agent.model,
  ) ?? 'auto';
}

/** Resolve the model and the context window the worker inherits. */
function planWorkerModel(
  bus: PeerBus, callerTabId: string,
  opts: SpawnedTabOptions, agent: AgentPersonaInfo,
): WorkerModelPlan {
  const callerEntry = bus.deps.registry.getEntry(callerTabId);
  const ctx = getSessionHostGatewayContext();
  const local = isLocalLlm(callerEntry, ctx);
  const workerModel = inheritWorkerModel(opts, agent, ctx, callerEntry);
  const learned = getLearnedNCtx(callerEntry?.providerId, workerModel);
  // SA4E-445 / A8: inherit the window a tab with the SAME model already
  // detected (the coordinator usually detected it first). Without it the
  // worker started with the 128 000-token default and overflowed the real
  // 16 384-token window on its first turn.
  const inherited = bus.deps.registry.detectedNCtxForModel(workerModel);
  const nCtxDetected = local
    ? (learned ?? inherited ?? ctx?.nCtxDetected ?? 16384)
    : (ctx?.nCtxDetected ?? inherited ?? learned);
  // SA4E-445: recursion depth = caller depth + 1 (user tab = 0 → worker = 1 …).
  const depth = (callerEntry?.depth ?? 0) + 1;
  return { workerModel, nCtxDetected, depth };
}

/** The identity fields of the registry row (model + agent + provider). */
function buildIdentityFields(
  callerEntry: { providerId?: string } | undefined,
  agent: AgentPersonaInfo,
  agentName: string,
  plan: WorkerModelPlan,
): Record<string, unknown> {
  return {
    providerId: callerEntry?.providerId ?? '',
    configuredModelId: plan.workerModel,
    activeAgentId: agent.id,
    agentName,
    role: agent.role,
    capabilities: agent.capabilities,
    advertise: agent.advertise,
    model: plan.workerModel,
    status: 'idle',
  };
}

/** The registry flags of a spawned worker (persona / peer / verifier / read-only). */
function buildRegistryFlags(opts: SpawnedTabOptions, agent: AgentPersonaInfo): Record<string, unknown> {
  return {
    // SA4E-445 item 1: carry the persona body so the spawned session host
    // injects the agent's specialty system prompt (was always undefined).
    // SA4E-445: skipPersona — auto-delegated REVIEW workers get NO coding
    // persona (a "Developer" persona makes a review task read as "write code").
    ...(!opts.skipPersona && agent.personaBody ? { personaBody: agent.personaBody } : {}),
    // SA4E-445 item 3: spawned tabs are peer workers → explicit flag so the
    // loadout strips peer_* tools and never relies on the tabId heuristic.
    spawnedByPeer: true,
    // SA4E-445: verifier workers get a LEAN host (no skeleton — they verify
    // cited file:line, not navigate the repo).
    ...(opts.isVerifier ? { isVerifier: true } : {}),
    // SA4E-445 P2 (§11.9): review workers run READ-ONLY — the host loadout
    // strips write/edit/shell so a review tier cannot mutate the repo.
    ...(opts.readOnly ? { readOnly: true } : {}),
  };
}

/** The registry row of a spawned worker tab. */
function buildRegistryEntry(
  bus: PeerBus, callerTabId: string, workspaceRoot: string,
  opts: SpawnedTabOptions, agent: AgentPersonaInfo, agentName: string, plan: WorkerModelPlan,
): Record<string, unknown> {
  const callerEntry = bus.deps.registry.getEntry(callerTabId);
  return {
    workspaceRoot,
    ...buildIdentityFields(callerEntry, agent, agentName, plan),
    ...buildRegistryFlags(opts, agent),
    depth: plan.depth,
    parentTabId: callerTabId, // Group C: ancestry for reverse requests
    ...(plan.nCtxDetected ? { nCtxDetected: plan.nCtxDetected } : {}),
  };
}


/** Register the spawned tab in the peer registry (the single identity source). */
export function registerSpawnedTab(
  bus: PeerBus, callerTabId: string, newTabId: string, workspaceRoot: string,
  opts: SpawnedTabOptions,
): void {
  const agent = resolveAgentPersona(opts.role, workspaceRoot);
  const agentName = buildAgentName(agent.name, opts.title);
  const plan = planWorkerModel(bus, callerTabId, opts, agent);
  // SA4E-445: a child never gains more access than the turn that spawned it.
  const callerEntry = bus.deps.registry.getEntry(callerTabId) as { readOnly?: boolean } | undefined;
  const effective = { ...opts, readOnly: inheritsReadOnly(callerTabId, opts.readOnly, callerEntry?.readOnly) };
  const entry = buildRegistryEntry(bus, callerTabId, workspaceRoot, effective, agent, agentName, plan);
  bus.deps.registry.register(newTabId, entry as any);
}
