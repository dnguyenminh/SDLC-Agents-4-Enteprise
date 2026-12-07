/**
 * Group C (design-c §8.2): the caller-side negotiator. Orchestration only: parse, resolve `kind`, send
 * through the receiving bus (admission runs THERE), classify a rejection, run the ladder.
 * Deterministic (no LLM). It never throws: internal failures become `unresolved` and are logged
 * (ids and codes only, never content). Before delivery it is bounded; after delivery a blocking wait
 * lasts as long as the receiver works (no timeout, user decision) but is cancellable by the caller's signal.
 */
import { logger } from '../../logger.js';
import { RejectionPayloadSchema, type RejectionPayload } from './models/admission.js';
import { PeerRequestKindSchema, PeerSendBaseSchema, type DelegationRequest, type PeerRequestKind } from './models/delegation-request.js';
import type { LoopState, NegotiateFn, PlanContext, ResolvedDeps } from './models/negotiator-deps.js';
import type { DelegationResolution, NegotiationContext } from './models/resolution.js';
import { planStep, type Plan } from './ladder-state.js';
import { execSpawn, execWait, noteHelperFailure, shapeSelf, shapeUnresolved } from './ladder-executors.js';
import { warnOnce } from './negotiation-state.js';
import { ancestryKnown, isAncestorOf } from './peer-ancestry.js';
import { ABORTED, sendOrAbort } from './send-abort.js';
import type { PeerError, PeerErrorEnvelope, SendResult } from './types.js';

type Attempt =
  | { kind: 'sent'; result: SendResult }
  | { kind: 'aborted' }
  | { kind: 'rejected'; rej: RejectionPayload }
  | { kind: 'error'; envelope: PeerErrorEnvelope };

const toEnvelope = (err: PeerError): PeerErrorEnvelope => ({ error: { code: err.code, message: err.message, details: err.details } });

/** A PEER_011/012 with unparsable details degrades to a retryable PEER_012 with an unknown scope. */
function parseRejection(err: PeerError): RejectionPayload {
  const ok = RejectionPayloadSchema.safeParse(err.details);
  if (ok.success) return ok.data;
  logger.warn('peer rejection payload unparsable', { code: err.code });
  return { code: 'PEER_012', reason: 'receiver busy (peer turn)', retryable: true, scopeVerdict: 'unknown' };
}

/** One send through the receiving bus. Bus rejections are classified, never thrown. */
async function attempt(deps: ResolvedDeps, ctx: NegotiationContext, req: DelegationRequest): Promise<Attempt> {
  if (ctx.signal?.aborted) return { kind: 'aborted' };
  try {
    const raced = await sendOrAbort(ctx, () => deps.send(req, ctx.images));
    return raced === ABORTED ? { kind: 'aborted' } : { kind: 'sent', result: raced };
  } catch (err) {
    const pe = err as PeerError;
    if (pe?.code === 'PEER_011' || pe?.code === 'PEER_012') return { kind: 'rejected', rej: parseRejection(pe) };
    if (typeof pe?.code === 'string' && pe.code.startsWith('PEER_')) return { kind: 'error', envelope: toEnvelope(pe) };
    return { kind: 'error', envelope: { error: { code: 'PEER_003', message: err instanceof Error ? err.message : String(err) } } };
  }
}

/** Delivered shape (raw reply; `executeNegotiated` frames it once). A failed/cancelled task keeps the legacy shape. */
function delivered(result: SendResult, kind: 'delivered' | 'waited', extra: Partial<DelegationResolution> = {}): DelegationResolution | PeerErrorEnvelope {
  if (result.error) return { error: result.error };
  return { resolution: kind, taskId: result.taskId, state: result.state, ...(result.reply !== undefined ? { reply: result.reply } : {}), ...extra };
}

/** The caller's turn was cancelled while a delivered request was pending: the receiver keeps working. */
function cancelledWait(deps: ResolvedDeps, req: DelegationRequest): DelegationResolution {
  logger.info('peer wait cancelled by caller', { from: req.fromTabId, to: req.toTabId });
  const taskId = deps.bus.deps.tasks.latestActiveTaskId(req.fromTabId, req.toTabId);
  return {
    resolution: 'delivered', state: 'running', cancelledWait: true, ...(taskId ? { taskId } : {}),
    instruction: 'Cancelled while waiting. The receiver keeps working; check peer_list or peer_status later.',
  };
}

/** Resolves `kind`: the host forces `request` for an ancestor and never trusts `notify` without known ancestry. */
function resolveKind(deps: ResolvedDeps, caller: string, to: string, asked: PeerRequestKind | undefined): { kind: PeerRequestKind; isAncestor: boolean } {
  const { registry } = deps.bus.deps;
  const isAncestor = isAncestorOf(registry, caller, to);
  if (isAncestor) return { kind: 'request', isAncestor };
  const known = ancestryKnown(registry, caller);
  if (!known) warnOnce(`ancestry|${caller}`, 'peer ancestry missing', { tabId: caller });
  return { kind: asked === 'notify' && !known ? 'task' : (asked ?? 'task'), isAncestor };
}

/** Reads `kind` apart from the base fields: a bad `kind` alone never rejects a deliverable message. */
function readKind(params: unknown, tabId: string): PeerRequestKind | undefined {
  const raw = (params as { kind?: unknown } | undefined)?.kind;
  if (raw === undefined) return undefined;
  const ok = PeerRequestKindSchema.safeParse(raw);
  if (!ok.success) logger.warn('peer_send invalid kind ignored', { tabId });
  return ok.success ? ok.data : undefined;
}

/** `notify` to a non-ancestor: forced async, status admission only, no ladder. */
async function runNotify(deps: ResolvedDeps, ctx: NegotiationContext, req: DelegationRequest): Promise<DelegationResolution | PeerErrorEnvelope> {
  const a = await attempt(deps, ctx, { ...req, mode: 'async' });
  if (a.kind === 'sent') return delivered(a.result, 'delivered');
  if (a.kind === 'rejected') return { error: { code: a.rej.code, message: a.rej.reason, details: a.rej as unknown as Record<string, unknown> } };
  return a.kind === 'error' ? a.envelope : shapeUnresolved(['aborted']);
}

type Outcome = DelegationResolution | PeerErrorEnvelope;
/** One ladder iteration ends the run (`done`), supplies a new rejection (`rej`), or just loops (`again`). */
type Advance = { done: Outcome } | { rej: RejectionPayload } | { again: true };

async function advanceSpawn(pc: PlanContext): Promise<Advance> {
  const spawned = await execSpawn(pc);
  if (spawned.outcome === ABORTED) return { done: shapeUnresolved(['aborted'], pc.rej) };
  if (spawned.outcome.ok) return { done: { resolution: 'spawned', rejected: pc.rej, helperRole: spawned.role, reply: spawned.outcome.output } };
  noteHelperFailure(pc, spawned.outcome.reason);
  return { again: true };
}

async function advanceWait(pc: PlanContext, plan: Plan, delayMs: number): Promise<Advance> {
  const slept = await execWait(pc, plan, delayMs);
  if (slept === 'aborted') return { done: shapeUnresolved(['aborted'], pc.rej) };
  if (slept === 'receiver-gone') { pc.loop.receiverGone = true; return { again: true }; }
  pc.loop.retriesUsed++;
  pc.loop.attempts++;
  const a = await attempt(pc.deps, pc.ctx, pc.req);
  if (a.kind === 'sent') return { done: delivered(a.result, 'waited', { rejected: pc.rej, attempts: Math.min(pc.loop.attempts, 4), waitedMs: pc.loop.waitedMs }) };
  if (a.kind === 'rejected') return { rej: a.rej };
  return { done: a.kind === 'error' ? a.envelope : shapeUnresolved(['aborted'], pc.rej) };
}

/** Plans (atomically) and executes one ladder step. */
async function advance(pc: PlanContext): Promise<Advance> {
  const plan = planStep(pc);
  const s = plan.step;
  if (s.step === 'self') return { done: shapeSelf(pc.rej, pc.req.message) };
  if (s.step === 'unresolved') return { done: shapeUnresolved([...pc.loop.reasons, s.why], pc.rej) };
  return s.step === 'spawn' ? advanceSpawn(pc) : advanceWait(pc, plan, s.delayMs);
}

/** Runs the ladder after a first rejection. */
async function runLadder(deps: ResolvedDeps, ctx: NegotiationContext, req: DelegationRequest, first: RejectionPayload, isAncestor: boolean): Promise<Outcome> {
  const loop: LoopState = { retriesUsed: 0, attempts: 1, waitedMs: 0, receiverGone: false, helperFailed: false, reasons: [] };
  let rej = first;
  for (;;) {
    const adv = await advance({ deps, ctx, req, rej, loop, receiverIsAncestor: isAncestor });
    if ('done' in adv) return adv.done;
    if ('rej' in adv) rej = adv.rej;
  }
}
/** The negotiation body. Wrapped by `createNegotiateFn` so it never throws. */
async function negotiate(deps: ResolvedDeps, ctx: NegotiationContext, params: unknown): Promise<DelegationResolution | PeerErrorEnvelope> {
  const base = PeerSendBaseSchema.safeParse(params);
  if (!base.success) return { error: { code: 'PEER_010', message: 'peer_send requires a non-empty tabId and message.' } };
  const { tabId } = base.data;
  const message = (params as { message: string }).message; // original, untrimmed
  const { kind, isAncestor } = resolveKind(deps, ctx.callerTabId, tabId, readKind(params, tabId));
  const mode = base.data.async ? 'async' : 'blocking';
  const req: DelegationRequest = { fromTabId: ctx.callerTabId, toTabId: tabId, message, mode, kind };
  if (kind === 'notify') return runNotify(deps, ctx, req);
  const a = await attempt(deps, ctx, req);
  if (a.kind === 'sent') return delivered(a.result, 'delivered');
  if (a.kind === 'error') return a.envelope;
  if (a.kind === 'aborted') return ctx.signal?.aborted && !deps.bus.deps.tasks.hasActiveTask(req.fromTabId, req.toTabId) ? shapeUnresolved(['aborted']) : cancelledWait(deps, req);
  return runLadder(deps, ctx, req, a.rej, isAncestor);
}

/** Builds the negotiate function; internal failures become `unresolved` (logged, never thrown). */
export function createNegotiateFn(deps: ResolvedDeps): NegotiateFn {
  return async (ctx, params) => {
    try {
      return await negotiate(deps, ctx, params);
    } catch (err) {
      logger.warn('peer negotiation failed', { callerTabId: ctx.callerTabId, code: (err as { code?: string }).code });
      return shapeUnresolved(['internal negotiation error']);
    }
  };
}

