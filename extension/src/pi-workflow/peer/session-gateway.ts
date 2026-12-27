/**
 * SA4E-369 — gateway adapter to the LANDED per-tab session host (D1, D1
 * consume-as-is per DISCREPANCY DISC-2: no session-factory modification).
 * Narrows the real SessionHost.promptTurn signature to the peer seam. The
 * import is function-time safe: both sides only call across the boundary at
 * runtime, never during module load.
 *
 * SA4E-369 UAT layer-3 fix: the registry entry (SEC-08) carries per-TAB
 * identity but NEVER credentials/provider-URLs (process-wide state). The
 * gateway seam therefore merges the captured provider context — the SAME
 * SessionHostOptions fields the user path passes — into every request, so a
 * peer turn dispatching to a tab with no cached host creates the host exactly
 * like a user turn would (keyless gateway + credentials + bridge).
 */
import { ensureSessionHost, evictSessionHost } from '../session-host/registry.js';
import { PeerSessionExecutor } from './session-gateway-executor.js';
import {
  getLearnedNCtx,
  getProviderContext,
  learnNCtx,
  nCtxKey,
  resetLearnedNCtx,
  resetProviderContext,
  setProviderContext,
} from './session-gateway-state.js';
import type { PeerProviderContext, PeerSessionGateway, PeerSessionRequest, PeerSessionTurnExecutor } from './types.js';

export { learnNCtx, getLearnedNCtx, nCtxKey, resetLearnedNCtx } from './session-gateway-state.js';

/**
 * First-winner capture (I-1): the first host creation pins the provider context.
 * SA4E-454 dot 8.4.1 Muc 3: `opts.force` (coordinator host) overwrites it.
 */
export function setSessionHostGatewayContext(context: PeerProviderContext, opts?: { force?: boolean }): void {
  setProviderContext(context, opts);
}

/** Accessor for the active provider context (used for concurrency limit resolution). */
export function getSessionHostGatewayContext(): PeerProviderContext | undefined {
  return getProviderContext();
}

/** Test hook — nothing survives between suites (I-9). */
export function resetSessionHostGatewayContext(): void {
  resetProviderContext();
}

export function isLocalLlm(
  req?: { providerId?: string; configuredModelId?: string; baseUrl?: string },
  ctx?: PeerProviderContext
): boolean {
  const provider = (req?.providerId || ctx?.providerId || '').toLowerCase();
  const baseUrl = (req?.baseUrl || ctx?.baseUrl || '').toLowerCase();
  const model = (req?.configuredModelId || ctx?.configuredModelId || '').toLowerCase();

  if (['ollama', 'lmstudio', 'onnx'].includes(provider)) return true;
  if (baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1')) return true;
  if (model.includes('ollama') || model.includes('local')) return true;
  return false;
}

/**
 * Identity (registry) wins; provider fields fill in from the captured
 * context. `configuredModelId`/`providerId` fall back to the context too —
 * the registry rows seeded from `ensurePeerIdentity` defaults ('' / 'auto')
 * must not override the working provider context with emptiness.
 * Enforces local 16,384 token fallback for local LLMs to prevent exceed_context_size_error.
 */
function withProviderContext(req: PeerSessionRequest): PeerSessionRequest {
  const ctx = getProviderContext();
  if (!ctx) return req;
  return applyProviderContext(req, ctx, resolveNCtx(req, ctx));
}

/** Merge the captured provider context into the request. */
function applyProviderContext(req: PeerSessionRequest, ctx: PeerProviderContext, resolvedNCtx: number | undefined): PeerSessionRequest {
  return {
    ...req,
    baseUrl: req.baseUrl ?? ctx.baseUrl,
    apiKey: req.apiKey ?? ctx.apiKey,
    // SA4E-445: workers inherit the coordinator's MCP bridge so they get the SAME
    // context-optimization tools as the main chat (mem_search / code_search /
    // get_curated_context / read_code_block). A weak worker forces the parent to
    // compensate — worse quality + slower. The bridge's static schemas are
    // affordable now that workers skip the (huge) persona body; the small-tier
    // filter keeps only the core code-intel set.
    mcpBridge: req.mcpBridge ?? ctx.mcpBridge,
    nCtxDetected: resolvedNCtx,
    providerId: req.providerId || ctx.providerId || req.providerId,
    configuredModelId: req.configuredModelId || ctx.configuredModelId || req.configuredModelId,
    // SA4E-454 m3 Bug #5: live message_end usage of a WORKER host, reported
    // under the worker's OWN tab id (the gateway wraps the tab-aware sink).
    ...(ctx.onContextUsage
      ? { onContextUsage: (used: number, max?: number) => ctx.onContextUsage!(req.tabId, used, max) }
      : req.onContextUsage ? { onContextUsage: req.onContextUsage } : {}),
  };
}

/** Resolve the effective context window (learned → detected → local default). */
function resolveNCtx(req: PeerSessionRequest, ctx: PeerProviderContext): number | undefined {
  const isLocal = isLocalLlm(req, ctx);
  const detectedNCtx = req.nCtxDetected ?? ctx.nCtxDetected;
  // SA4E-445: empirical learning wins — the provider's exceed error is the
  // only ground truth for the real window (probes/config can lie).
  const learned = getLearnedNCtx(req.providerId || ctx.providerId, req.configuredModelId || ctx.configuredModelId);
  return learned ?? detectedNCtx ?? (isLocal ? 16384 : undefined);
}

export const sessionHostGateway: PeerSessionGateway = {
  async ensureSessionHost(req: PeerSessionRequest): Promise<PeerSessionTurnExecutor> {
    // `host` is a mutable field (not a const) so a self-heal rebuild can
    // reassign it — the work-loop's next turn then dispatches to the LEAN
    // host automatically.
    const host = await ensureSessionHost(withProviderContext(req));
    return new PeerSessionExecutor(req, withProviderContext, host);
  },
  evictSessionHost(workspaceRoot: string, tabId: string): void {
    evictSessionHost(workspaceRoot, tabId);
  },
};
