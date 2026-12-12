/**
 * Group C (design-c §4): how a delegation ended, plus the plain-TS ladder state.
 */
import { z } from 'zod';
import type { TurnImage } from '../../session-host/types.js';
import { RejectionPayloadSchema } from './admission.js';
import { CompactPeerReplyPointerSchema } from './compact-reply-pointer.js';
import type { ScopeVerdict } from './responsibility-profile.js';

export const ResolutionKindSchema = z.enum(['delivered', 'self', 'waited', 'spawned', 'unresolved']);

/** Success shapes keep today's fields (taskId, state, reply) and add `resolution`. */
export const DelegationResolutionSchema = z.object({
  resolution: ResolutionKindSchema,
  rejected: RejectionPayloadSchema.optional(),
  attempts: z.number().int().min(1).max(4).optional(),
  waitedMs: z.number().int().nonnegative().optional(),
  taskId: z.string().optional(),
  state: z.string().optional(),
  /**
   * RAW for delivered/waited (framed once by executeNegotiated); already framed for spawned.
   *
   * SA4E-445 AA4: a reply too large for the caller's context is claim-checked
   * — the field then carries the COMPACT POINTER, not the raw text.
   */
  reply: z.union([z.string(), CompactPeerReplyPointerSchema]).optional(),
  helperRole: z.string().optional(),
  cancelledWait: z.boolean().optional(),
  instruction: z.string().max(240).optional(),
  /** Present only when resolution = 'unresolved'. */
  error: z.object({
    code: z.literal('PEER_013'),
    message: z.string(),
    details: z.object({ reasons: z.array(z.string()) }).optional(),
  }).optional(),
});
export type DelegationResolution = z.infer<typeof DelegationResolutionSchema>;

/** Input of `decideNext` (plain TS, not on the wire). */
export interface LadderState {
  code: 'PEER_011' | 'PEER_012';
  receiverIsAncestor: boolean;
  receiverWaitingOnCaller: boolean;
  receiverGone: boolean;
  callerVerdict: ScopeVerdict;
  callerCanExecute: boolean;
  taskNeedsExecution: boolean;
  callerCanSelf: boolean;
  receiverScopeVerdict: ScopeVerdict;
  busyForMs: number;
  retriesUsed: number;
  helperAllowed: boolean;
}

export type LadderStep =
  | { step: 'self' }
  | { step: 'wait'; delayMs: number }
  | { step: 'spawn' }
  | { step: 'unresolved'; why: string };

export type SleepOutcome = 'elapsed' | 'aborted' | 'receiver-gone';
export interface SleepOptions { signal?: AbortSignal; until?: Promise<'receiver-gone'> }

/** Injected so tests fix jitter and time. */
export interface NegotiationContext {
  callerTabId: string;
  signal?: AbortSignal;
  /** Current-turn images, passed on the first send and every ladder retry. */
  images?: TurnImage[];
  random: () => number;
  sleep: (ms: number, opts?: SleepOptions) => Promise<SleepOutcome>;
  now: () => number;
}
