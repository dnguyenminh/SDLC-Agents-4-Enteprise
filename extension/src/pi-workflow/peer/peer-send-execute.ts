/**
 * Group C (design-c §8.5): the two bodies of `peer_send`. `executeLegacy` is today's behaviour
 * (used when no negotiator is wired). `executeNegotiated` runs the accept/reject protocol and is the
 * SINGLE framing point: delivered/waited replies are framed once with wrapPeerReply; a spawned helper
 * reply is already framed and only passes through `truncateFramedReply`.
 */
import { wrapPeerReply, truncateFramedReply } from './envelope.js';
import { NEGOTIATION_HELPER_REPLY_CAP } from './negotiation-constants.js';
import { realSleep } from './negotiation-sleep.js';
import { getCurrentTurnImages } from './runtime.js';
import { peekPeerRuntime } from './runtime.js';
import { envelopeOf, textResult } from './tool-results.js';
import { compactPeerToolReply, MAX_INLINE_REPLY_CHARS } from './peer-reply-compaction.js';
import type { PeerBus } from './bus.js';
import type { NegotiateFn } from './models/negotiator-deps.js';
import type { DelegationResolution } from './models/resolution.js';
import type { SendResult } from './types.js';

const BAD_PARAMS = { error: { code: 'PEER_010', message: 'peer_send requires a non-empty tabId and message.' } };

/** SA4E-445 AA4: the stop hint of the ping-pong cap (PEER_004). */
export const PEER_004_STOP_HINT =
  'Ping-pong cap reached on this tab. STOP calling peer_send to it and synthesize now.';

/** The error envelope + the stop hint of a PEER_004 rejection. */
function peerSendError(err: unknown): { envelope: unknown; isError: boolean; hint?: string } {
  const envelope = envelopeOf(err) as { error?: { code?: string } };
  if (envelope?.error?.code !== 'PEER_004') return { envelope, isError: false };
  return { envelope, isError: true, hint: PEER_004_STOP_HINT };
}

/** The workspace root of the caller (the KB of the parent session). */
function workspaceRootOf(bus: PeerBus, callerTabId: string): string {
  return bus?.deps?.registry?.getEntry?.(callerTabId)?.workspaceRoot ?? '';
}

/**
 * SA4E-445 AA4 — resolve the target tab id (exact id OR unique >=8-char
 * prefix — the coordinator only knows the short id shown in the prompt).
 */
export function resolveTargetTabId(tabId: string): string {
  if (!tabId) return tabId;
  const registry = peekPeerRuntime()?.registry;
  return registry?.resolveTabId(tabId) ?? tabId;
}

/**
 * SA4E-445 AA4 — the reply of a peer send.
 *
 * The ENVELOPE shape is a contract (`details.reply` carries the framed reply,
 * `details.taskId` / `details.state` the rest) — it is NEVER flattened to a
 * bare string. Only the `reply` FIELD is claim-checked: a reply that does not
 * fit into the caller's context becomes the compact pointer.
 */
async function replyResult(
  bus: PeerBus, callerTabId: string, targetTabId: string, role: string,
  result: SendResult, framed: string,
): Promise<unknown> {
  const pointer = await compactPeerToolReply({
    callerTabId,
    workspaceRoot: workspaceRootOf(bus, callerTabId),
    targetTabId,
    role,
    title: role,
    reply: framed,
    bus,
  });
  return textResult({ ...result, reply: pointer ?? framed });
}

/** Today's `peer_send`: send straight to the bus. */
export async function executeLegacy(callerTabId: string, bus: PeerBus, params: unknown): Promise<unknown> {
  const p = (params ?? {}) as { tabId?: string; message?: string; async?: boolean; mode?: 'queue' | 'replace' };
  if (typeof p.tabId !== 'string' || p.tabId.length === 0 || typeof p.message !== 'string' || p.message.trim().length === 0) {
    return textResult(BAD_PARAMS);
  }
  // SA4E-445 AA4: the short tab id shown in the prompt is resolved here.
  const targetTabId = bus.deps.registry.resolveTabId(p.tabId) ?? p.tabId;

  // SA4E-445 fix #6: mode 'replace' cancels current task on target before sending
  if (p.mode === 'replace') {
    const runtime = peekPeerRuntime();
    if (runtime) {
      const { markPeerCancelled } = await import('./peer-cancel.js');
      markPeerCancelled(targetTabId);
    }
    const targetEntry = bus.deps.registry.getEntry(targetTabId);
    if (targetEntry?.workspaceRoot) {
      const { abortSessionHost } = await import('../session-host/registry.js');
      try {
        await abortSessionHost(targetEntry.workspaceRoot, targetTabId);
      } catch { /* ignore */ }
    }
    // Also clear queued tasks for this tab
    bus.deps.tasks.cancelQueuedFor(targetTabId, (id) => ({ code: 'PEER_009', message: `Task ${id} cancelled by peer_send replace mode` }));
  }

  try {
    // SA4E-391 multimodal: carry the sender's current-turn images so a vision peer can read them.
    const images = getCurrentTurnImages(callerTabId);
    const result: SendResult = await bus.send(callerTabId, targetTabId, p.message, p.async ? 'async' : 'blocking', 'agent', images);
    if (result.error) return textResult({ error: result.error });
    if (result.reply === undefined) return textResult(result);
    // S-05: the peer's reply is untrusted agent-to-agent content, framed with the target tab id.
    const framed = wrapPeerReply(targetTabId, result.reply);
    return await replyResult(bus, callerTabId, targetTabId, 'peer', result, framed);
  } catch (err) {
    const failure = peerSendError(err);
    return textResult({ ...(failure.envelope as object), isError: failure.isError, ...(failure.hint ? { hint: failure.hint } : {}) });
  }
}

/** Frames the reply of a resolution exactly once (see file header). */
export function frameResolution(res: DelegationResolution, toTabId: string): DelegationResolution {
  if (typeof res.reply !== 'string') return res;
  if (res.resolution === 'spawned') return { ...res, reply: truncateFramedReply(res.reply, NEGOTIATION_HELPER_REPLY_CAP) };
  return { ...res, reply: wrapPeerReply(toTabId, res.reply) };
}

/**
 * SA4E-445 AA4 — the claim-check of a NEGOTIATED resolution reply.
 *
 * LIVE EVIDENCE (session `67fda168`): the coordinator's `peer_send` returned a
 * 16K–25K raw `<think>` monologue straight into its own 16K context; the
 * coordinator then degenerated into a `peer_send` spam (12 calls → `PEER_004`
 * → `circuit-breaker`).
 *
 * The framing happens FIRST (the preview must keep the [PEER REPLY] markers —
 * the untrusted-content contract), then the claim-check stores the framed text
 * in the KB + pushes it to the UI. The caller gets the compact pointer.
 */
async function compactResolutionReply(
  bus: PeerBus, callerTabId: string, targetTabId: string, res: DelegationResolution,
): Promise<DelegationResolution> {
  if (typeof res.reply !== 'string' || res.reply.length <= MAX_INLINE_REPLY_CHARS) return res;
  const pointer = await compactPeerToolReply({
    callerTabId,
    workspaceRoot: workspaceRootOf(bus, callerTabId),
    targetTabId,
    role: 'peer',
    title: 'peer',
    reply: res.reply,
    bus,
  });
  return pointer ? { ...res, reply: pointer } : res;
}

/** The negotiated `peer_send`. Never throws. */
export async function executeNegotiated(
  callerTabId: string, bus: PeerBus, negotiate: NegotiateFn, params: unknown, signal?: AbortSignal,
): Promise<unknown> {
  const rawTabId = (params as { tabId?: string } | undefined)?.tabId ?? '';
  const p = (params ?? {}) as { mode?: 'queue' | 'replace' };
  // SA4E-445 AA4: the short tab id shown in the prompt is resolved BEFORE the
  // negotiation (the kind + the task lookup use the full id).
  const targetTabId = resolveTargetTabId(rawTabId);
  const resolvedParams = targetTabId && targetTabId !== rawTabId
    ? { ...(params as Record<string, unknown>), tabId: targetTabId }
    : params;

  // SA4E-445 fix #6: mode 'replace' cancels current task on target before sending
  if (p.mode === 'replace') {
    const runtime = peekPeerRuntime();
    if (runtime) {
      const { markPeerCancelled } = await import('./peer-cancel.js');
      markPeerCancelled(targetTabId);
    }
    const targetEntry = bus.deps.registry.getEntry(targetTabId);
    if (targetEntry?.workspaceRoot) {
      const { abortSessionHost } = await import('../session-host/registry.js');
      try {
        await abortSessionHost(targetEntry.workspaceRoot, targetTabId);
      } catch { /* ignore */ }
    }
    // Also clear queued tasks for this tab
    bus.deps.tasks.cancelQueuedFor(targetTabId, (id) => ({ code: 'PEER_009', message: `Task ${id} cancelled by peer_send replace mode` }));
  }

  const out = await negotiate(
    { callerTabId, signal, images: getCurrentTurnImages(callerTabId), random: Math.random, sleep: realSleep, now: Date.now },
    resolvedParams,
  );
  if (!('resolution' in out)) return textResult(out);
  // SA4E-445 AA4: frame once, then claim-check a reply that is too large.
  const framed = frameResolution(out, targetTabId);
  return textResult(await compactResolutionReply(bus, callerTabId, targetTabId, framed));
}
