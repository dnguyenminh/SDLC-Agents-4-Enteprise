/**
 * PiAgentSessionHost — SA4E-334 Option A.
 * Real pi-coding-agent AgentSession per workspaceRoot with model runtime,
 * budget governance, skeleton/engine context (INV-2 parity), and peer wiring.
 *
 * SA4E-445 PHẦN 9 — the file is a FACADE: the concerns live in
 *   - create-host-context.ts   (the prompt + the governance + the loadout),
 *   - create-host-gate.ts      (the budget gate measurement + escalation),
 *   - create-host-assembly.ts  (the resource loader + the tools + the session),
 *   - create-host-surface.ts   (the returned SessionHost surface).
 * The repo standard keeps every file inside 200 lines and every function
 * inside 20 lines — the host assembly is too big for one file.
 */
import { debugLog } from '../../debug-logger';
import { createHostSurface } from './create-host-surface.js';
import { wirePeerSession } from './peer-approval.js';
import { cleanupExpiredEvidenceStores } from './session-evidence-store.js';
import { prepareHostParts, type HostParts } from './create-host-context.js';
import { resolveHostGate, type HostGate } from './create-host-gate.js';
import {
  buildAllowlist, buildLoader, buildTools, createAgentSession, effectiveSchemaTokens,
  isMinLoadout, logAllowlist, resolveModelMaxTokens, sessionFileAccessor, withMountedTools,
  type HostAssemblyInput,
} from './create-host-assembly.js';
import { EngineSseClient } from '../../pi-agent/engine-sse-client.js';
import type { PeerSessionWiring } from './peer-approval.js';
import type { SessionHost, SessionHostOptions } from './types.js';
import { createToolLockState } from './session-tool-lock.js';
import { createCoordinatorGateState } from './coordinator-tool-gate.js';
import { startKbLessonPrewarm } from './kb-lesson-prewarm.js';

/** The engine SSE client of ONE host (the durable engine run stream). */
function startHostEngineSse(opts: SessionHostOptions, runId: string | undefined): EngineSseClient | undefined {
  if (opts.enableEngineSse === false || !runId || !opts.engineSessionConfig) return undefined;
  const client = new EngineSseClient({
    config: opts.engineSessionConfig,
    runId,
    onEvent: (evt) => { opts.onEngineEvent?.(evt); },
    onResync: opts.onEngineResync,
    onError: (err) => { debugLog(`[PiSessionHost] engine SSE error: ${err instanceof Error ? err.message : String(err)}`); },
  });
  client.start();
  return client;
}

/** Reload the SDK resource loader (the context files are read from disk). */
async function reloadResourceLoader(opts: SessionHostOptions, resourceLoader: unknown): Promise<void> {
  if (opts.resourceLoader) return;
  const reload = (resourceLoader as { reload?: () => Promise<void> }).reload;
  if (typeof reload !== 'function') return;
  await reload.call(resourceLoader);
}

/** The assembly input of ONE host (the parts + the gate + the peer wiring). */
function buildAssemblyInput(
  parts: HostParts, gate: HostGate, peer: PeerSessionWiring,
): HostAssemblyInput {
  const effectiveMinLoadout = isMinLoadout(parts, gate.gate.minLoadout);
  return {
    parts, gate,
    peerToolDefs: peer.peerToolDefs,
    peerExtensionFactories: peer.extensionFactories,
    effectiveMinLoadout,
    effectiveToolSchemaTokens: effectiveSchemaTokens(parts, effectiveMinLoadout),
    modelMaxTokens: resolveModelMaxTokens(parts.model, parts.governance.budget),
    // SA4E-454 dot 8.5 Muc 2: the fail-open digest LLM of the DEEP compaction.
    deepCompactionLlm: peer.compactLlm,
  };
}

/**
 * The ACTIVE tools of the host session.
 *
 * SA4E-445 PHẦN 11 (EE9): the mounted host-owned tools (the custom ones) are
 * ENABLED — otherwise `submit_finding` was inactive on a non-leaf worker and
 * the synthesis lock kept an EMPTY schema set.
 */
function activeToolsOf(
  input: HostAssemblyInput, parts: HostParts,
): { allowlist: string[]; customTools: ReturnType<typeof buildTools> } {
  const allowlist = buildAllowlist(
    input.effectiveMinLoadout, parts.loadout.baseTools, parts.loadout.loadout.loadout,
    parts.loadout.loadout.smallTierProtected,
  );
  const customTools = buildTools(input);
  const activeTools = withMountedTools(allowlist, customTools, {
    chatInput: parts.opts.chatInput,
    nCtx: parts.governance.budget.nCtx,
  });
  logAllowlist(activeTools);
  return { allowlist: activeTools, customTools };
}
/** Assembles one AgentSession-backed host with governance, skeleton, engine context, and loadout. */
export async function createHost(opts: SessionHostOptions): Promise<SessionHost> {
  try { cleanupExpiredEvidenceStores(opts.workspaceRoot); } catch { /* fail-open */ }
  const parts = await prepareHostParts(opts);
  const gate = await resolveHostGate(parts);
  const peer = wirePeerSession(opts, opts.providerId);
  const input = buildAssemblyInput(parts, gate, peer);
  // SA4E-454 1B-D: the allowlist is needed BEFORE the loader so the shared
  // lock/gate states exist when the tool_call hook extensions are registered.
  const { allowlist, customTools } = activeToolsOf(input, parts);
  const toolLockState = createToolLockState(allowlist);
  const coordinatorGateState = createCoordinatorGateState(allowlist);
  const resourceLoader = buildLoader({ ...input, toolLockState, coordinatorGateState });
  await reloadResourceLoader(opts, resourceLoader);
  const session = await createAgentSession(input, resourceLoader, customTools, allowlist);
  const sseClient = startHostEngineSse(opts, parts.runtime.engineCtx.pin?.runId);
  const memSearchTool = parts.loadout.bridgeTools.find((t) => t.name === 'mem_search');
  if (memSearchTool) {
    const key = opts.tabId ?? opts.workspaceRoot;
    void startKbLessonPrewarm(
      key,
      async (query, signal) => {
        const res = await memSearchTool.execute(`prewarm-${Date.now()}`, { query, detail: true }, signal);
        return (res?.content ?? []).map((c) => ('text' in c ? String(c.text ?? '') : '')).join('\n');
      },
      { nCtx: parts.governance.budget.nCtx, maxTokens: input.modelMaxTokens },
    );
  }
  return createHostSurface({
    session, getFile: sessionFileAccessor(parts.governance.sessionManager), sseClient,
    enginePin: parts.runtime.engineCtx.pin, opts, allowlist, peer,
    tier: parts.governance.tier, budget: parts.governance.budget,
    toolLockState, coordinatorGateState,
  });
}
