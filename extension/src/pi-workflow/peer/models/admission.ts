/**
 * Group C (design-c §4): payload carried in `PeerError.details` for PEER_011 / PEER_012
 * and the verdict of receiver admission.
 */
import { z } from 'zod';
import { ScopeVerdictSchema } from './responsibility-profile.js';

export const RejectionPayloadSchema = z.object({
  code: z.enum(['PEER_011', 'PEER_012']),
  /** Fixed vocabulary, no peer content. */
  reason: z.string().max(160),
  /** True only for PEER_012. */
  retryable: z.boolean(),
  /** ALWAYS computed, also for PEER_012. */
  scopeVerdict: ScopeVerdictSchema,
  receiverStatus: z.enum(['idle', 'busy']).optional(),
  busyForMs: z.number().int().nonnegative().optional(),
  suggestedRole: z.string().optional(),
  summary: z.string().max(240).optional(),
});
export type RejectionPayload = z.infer<typeof RejectionPayloadSchema>;

export const AdmissionVerdictSchema = z.discriminatedUnion('admit', [
  z.object({ admit: z.literal(true) }),
  z.object({ admit: z.literal(false), rejection: RejectionPayloadSchema }),
]);
export type AdmissionVerdict = z.infer<typeof AdmissionVerdictSchema>;
