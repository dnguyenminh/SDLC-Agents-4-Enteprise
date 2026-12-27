/**
 * SA4E-369/445 — the session-gateway module state: the captured provider
 * context (first-winner) and the REAL context windows learned from provider
 * exceed_context_size_error messages.
 */
import { parseExceedContextWindow } from '../pi-adapter-context-probe.js';
import { debugLog } from '../../debug-logger.js';
import type { PeerProviderContext, PeerSessionRequest } from './types.js';

/** Captured at the FIRST host creation (wirePeerSession) — first-winner. */
let providerContext: PeerProviderContext | undefined;

/**
 * SA4E-445 — REAL context window learned from provider exceed_context_size_error
 * messages. The provider is ground truth: probes/config can be stale or wrong
 * (UAT: everything assumed 16384 while the server enforced 8960, so worker
 * requests died with "11482 > 8960"). Learned values feed EVERY subsequent host
 * (workers included), so budgets scale to the real window automatically.
 */
const learnedNCtx = new Map<string, number>();

/** Map key for the learned-window cache (provider + model identity). */
export function nCtxKey(providerId?: string, modelId?: string): string {
  return `${providerId || '?'}:${modelId || '?'}`;
}

/** Record the real window parsed from a provider exceed error; returns it. */
export function learnNCtx(
  providerId: string | undefined,
  modelId: string | undefined,
  raw: string,
): number | undefined {
  const n = parseExceedContextWindow(raw);
  if (!n) return undefined;
  const key = nCtxKey(providerId, modelId);
  if (learnedNCtx.get(key) !== n) {
    learnedNCtx.set(key, n);
    debugLog(`[SessionGateway] learned real nCtx=${n} for ${key} (provider exceed error)`);
  }
  return n;
}

/** Learned real window for a provider/model pair (undefined = not learned yet). */
export function getLearnedNCtx(providerId?: string, modelId?: string): number | undefined {
  return learnedNCtx.get(nCtxKey(providerId, modelId));
}

/**
 * First-winner capture (I-1): the first host creation pins the provider
 * context. SA4E-454 dot 8: a MISSING `onContextUsage` sink is filled in from
 * a later capture — provider/credentials stay first-winner, but the live
 * worker gauge must never be dropped (it was a dead no-op before).
 *
 * SA4E-454 dot 8.4.1 Muc 3 — `opts.force === true` (the COORDINATOR / non-worker
 * host) ALWAYS overwrites provider/model/baseUrl/key/nCtx/bridge: the first-winner
 * rule pinned `Bonsai-8B` forever after a model switch (dogfood 2026-12-16:
 * 13/13 subagents still ran the OLD model). Worker hosts keep first-winner so
 * they can NEVER overwrite the coordinator's credentials. The old
 * `onContextUsage` survives only when the new capture lacks one.
 */
export function setProviderContext(context: PeerProviderContext, opts?: { force?: boolean }): void {
  if (providerContext && opts?.force !== true) {
    if (!providerContext.onContextUsage && context.onContextUsage) {
      providerContext = { ...providerContext, onContextUsage: context.onContextUsage };
    }
    return;
  }
  providerContext = providerContext && opts?.force === true
    ? { ...context, onContextUsage: context.onContextUsage ?? providerContext.onContextUsage }
    : context;
}

/** Accessor for the active provider context (used for concurrency limit resolution). */
export function getProviderContext(): PeerProviderContext | undefined {
  return providerContext;
}

/** Test hook — nothing survives between suites (I-9). */
export function resetProviderContext(): void {
  providerContext = undefined;
}

/** Test hook — clear the learned-window cache between suites (I-9). */
export function resetLearnedNCtx(): void {
  learnedNCtx.clear();
}

/**
 * SA4E-445 self-heal — learn the real window from a provider overflow and
 * report whether it is NEWLY learned (i.e. smaller than what we had). Only a
 * newly learned window triggers an in-place rebuild+retry; once a window is
 * known, later overflows rethrow so the delegation retry round handles them
 * instead of looping on the same too-big task.
 */
export function learnNewNCtx(req: PeerSessionRequest, raw: string): { learned?: number; isNew: boolean } {
  try {
    const providerId = req.providerId || providerContext?.providerId;
    const modelId = req.configuredModelId || providerContext?.configuredModelId;
    const prev = getLearnedNCtx(providerId, modelId);
    const learned = learnNCtx(providerId, modelId, raw);
    return { learned, isNew: learned !== undefined && prev !== learned };
  } catch {
    return { isNew: false };
  }
}
