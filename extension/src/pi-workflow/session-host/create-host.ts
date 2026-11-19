/**
 * PiAgentSessionHost — SA4E-334 Option A.
 * Real pi-coding-agent AgentSession per workspaceRoot with model runtime,
 * budget governance, skeleton/engine context (INV-2 parity), and peer wiring.
 */
import * as path from 'node:path';
import { debugLog } from '../../debug-logger';
import { halveSteeringCap } from '../../pi-agent/budget-gate.js';
import { DEFAULT_AUTO_CHUNK_CONFIG } from '../../pi-agent/context-budget-auto-split.js';
import { runSessionBudgetGate } from '../../pi-agent/session-budget-gate.js';
import { measureStaticTokensForProvider } from '../../pi-agent/token-counter.js';
import { buildWorkspaceSystemPrompt } from '../pi-coding-tools.js';
import { createSkeletonRuntime } from '../skeleton/skeleton-wiring.js';
import { resolveSessionGovernance, loadSessionContextFiles } from './governance.js';
import { createModelRuntime } from './model-resolution.js';
import { buildSessionLoadout, tokensOfNames } from './loadout.js';
import { createSessionPromptTurn } from './turn-executor.js';
import { wirePeerSession } from './peer-approval.js';
import { EngineSseClient } from '../../pi-agent/engine-sse-client.js';
import { executeStagedPatch } from '../../pi-agent/engine-patch-bridge.js';
import { allEngineContextFiles, initEngineContext } from './engine-context.js';
import { buildHostCustomTools, buildHostResourceLoader, resolveHostSkeletonSections } from './host-resources.js';
import { disableCompactionInMemory } from './session-eviction-hook.js';
import type { SessionHost, SessionHostOptions } from './types.js';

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

function resolveWorkspacePrompt(opts: SessionHostOptions): string {
  const base = buildWorkspaceSystemPrompt(opts.workspaceRoot);
  if (!opts.personaBody) return base;
  debugLog(`[PiSessionHost] persona injected for agent ${opts.activeAgentId ?? '(unknown)'} (${opts.personaBody.length} chars)`);
  return `${base}\n\n--- Agent Persona ---\n${opts.personaBody}`;
}

function initSessionManagers(
  piCoding: typeof import('@earendil-works/pi-coding-agent'),
  opts: SessionHostOptions,
  agentDir: string,
): { settingsManager: unknown; sessionManager: unknown } {
  const settingsManager = (opts.settingsManager as never) ?? piCoding.SettingsManager.create(opts.workspaceRoot, agentDir);
  try {
    (settingsManager as { setImageAutoResize?: (v: boolean) => void })?.setImageAutoResize?.(false);
  } catch { /* best-effort — test mocks lack this method */ }
  const sessionDir = path.join(opts.workspaceRoot, '.pi', 'sessions');
  const sessionManager = (opts.sessionManager as never) ?? piCoding.SessionManager.create(opts.workspaceRoot, sessionDir);
  return { settingsManager, sessionManager };
}

function buildAllowlist(effectiveMinLoadout: boolean, baseTools: readonly string[], fullLoadout: readonly string[]): string[] {
  const source = effectiveMinLoadout ? [...baseTools] : fullLoadout;
  return source.filter((n, i, all) => typeof n === 'string' && n && all.indexOf(n) === i);
}

/** Assembles one AgentSession-backed host with governance, skeleton, engine context, and loadout. */
export async function createHost(opts: SessionHostOptions): Promise<SessionHost> {
  const { workspaceRoot, providerId } = opts;
  const piCoding = await import('@earendil-works/pi-coding-agent');
  const agentDir = piCoding.getAgentDir();
  const { modelRuntime, model } = await createModelRuntime(piCoding, opts);
  const { settingsManager: rawSettingsManager, sessionManager } = initSessionManagers(piCoding, opts, agentDir);
  const workspacePrompt = resolveWorkspacePrompt(opts);
  const { budget, shouldCompress, tier } = resolveSessionGovernance(
    piCoding, opts, model, workspaceRoot, agentDir, workspacePrompt,
  );
  // DEFECT-CHAT16K-10: disable SDK built-in LLM auto-compaction purely in-memory
  // on small tier (<=16K) so deterministic SA4E-421 eviction owns context control.
  const settingsManager = tier === 'small' && rawSettingsManager && typeof rawSettingsManager === 'object'
    ? disableCompactionInMemory(rawSettingsManager as object)
    : rawSettingsManager;
  // DEFECT-LIVE-01: init engineCtx first; skip legacy skeleton when engine RepoMap is pinned.
  const engineCtx = await initEngineContext(opts.engineSessionConfig, budget.staticBudget, undefined, {
    includeScratchpadHint: opts.enableScratchpadHint,
  });
  const engineFiles = allEngineContextFiles(engineCtx);
  const skeletonRuntime = createSkeletonRuntime(opts.mcpBridge);
  const sections = await resolveHostSkeletonSections(skeletonRuntime, workspaceRoot, budget.staticBudget, engineCtx);
  const { baseTools, bridgeTools, loadout } = await buildSessionLoadout(budget, opts, () => engineCtx.pin);
  const gateFiles = [
    ...loadSessionContextFiles(piCoding, workspaceRoot, agentDir),
    ...skeletonRuntime.injector.gateEntries(sections),
    ...engineFiles,
  ];
  const runtimeStaticCount = await measureStaticTokensForProvider(
    { providerId, baseUrl: opts.baseUrl, modelId: (model as { id?: string } | undefined)?.id ?? opts.configuredModelId },
    gateFiles, workspacePrompt, { compress: shouldCompress },
  );
  const gate = runSessionBudgetGate(budget, {
    loadFiles: () => gateFiles,
    workspacePrompt,
    toolSchemaTokens: loadout.schemaTokens,
    minToolSchemaTokens: tokensOfNames(baseTools),
    shouldCompress,
    runtimeStaticCount,
  });
  skeletonRuntime.injector.telemetry(sections, gate);
  const finalCompress = gate.shouldCompress;
  const tierSmall = tier === 'small';
  const steeringBudget = tierSmall && DEFAULT_AUTO_CHUNK_CONFIG.incrementalSteering
    ? halveSteeringCap(gate.steeringBudget)
    : gate.steeringBudget;
  const peer = wirePeerSession(opts, providerId);
  const autoLean = tierSmall && budget.nCtx <= 4096 && DEFAULT_AUTO_CHUNK_CONFIG.leanLoadout;
  const effectiveMinLoadout = gate.minLoadout || autoLean;
  const effectiveToolSchemaTokens = effectiveMinLoadout ? tokensOfNames(baseTools) : loadout.schemaTokens;
  const rawModelMax = (model as { maxTokens?: number; maxOutputTokens?: number } | undefined)?.maxTokens
    ?? (model as { maxOutputTokens?: number } | undefined)?.maxOutputTokens;
  const modelMaxTokens = typeof rawModelMax === 'number' && rawModelMax > 0
    ? Math.floor(rawModelMax)
    : Math.max(budget.reserveOutput, Math.floor(budget.nCtx * 0.25));
  const resourceLoader = buildHostResourceLoader(piCoding, {
    opts, agentDir, settingsManager, workspacePrompt, budget, steeringBudget,
    tierSmall, finalCompress, peerExtensionFactories: peer.extensionFactories,
    skeletonRuntime, sections, engineCtx, engineFiles,
    toolSchemaTokens: effectiveToolSchemaTokens,
    dropSteeringEscalated: gate.outcome.escalations.includes('drop-steering'),
    modelMaxTokens,
  });
  if (!opts.resourceLoader && typeof (resourceLoader as { reload?: () => Promise<void> }).reload === 'function') {
    await (resourceLoader as { reload: () => Promise<void> }).reload();
  }

  const allowlist = buildAllowlist(effectiveMinLoadout, baseTools, loadout.loadout);
  debugLog(`[PiSessionHost] tool allowlist: ${allowlist.length} names`);
  const customTools = buildHostCustomTools(piCoding, {
    opts, skeletonRuntime, bridgeTools, peerToolDefs: peer.peerToolDefs, getEnginePin: () => engineCtx.pin,
  });
  const { session } = await piCoding.createAgentSession({
    cwd: workspaceRoot, modelRuntime: modelRuntime as never, model: model as never,
    resourceLoader: resourceLoader as never, sessionManager: sessionManager as never,
    settingsManager: settingsManager as never, customTools: customTools as never, tools: allowlist,
  });

  debugLog(`[PiSessionHost] session ready (cwd=${workspaceRoot})`);
  const getFile = (): string | undefined => {
    try { return (sessionManager as { getSessionFile?: () => string })?.getSessionFile?.(); } catch { return undefined; }
  };
  const sseClient = startHostEngineSse(opts, engineCtx.pin?.runId);
  return {
    getSessionFile: getFile,
    getEnginePin: () => engineCtx.pin,
    ...(engineCtx.pin?.runId && opts.engineSessionConfig
      ? { executeStagedPatch: (p, g) => executeStagedPatch(opts.engineSessionConfig!, engineCtx.pin, p, g) }
      : {}),
    abort: async () => { try { await (session as { abort?: () => Promise<void> }).abort?.(); } catch { /* best-effort */ } },
    dispose: () => {
      try { sseClient?.dispose(); } catch { /* best-effort */ }
      try { (session as { dispose?: () => void }).dispose?.(); } catch { /* best-effort */ }
    },
    promptTurn: createSessionPromptTurn(session, tier, budget, getFile, peer.turnOriginTracker, opts.strictScratchpad),
  };
}
