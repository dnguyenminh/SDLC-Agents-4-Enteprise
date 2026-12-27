/**
 * Group C (design-c §4): wire/in-process shapes of a delegation request.
 * Size limits stay in `bus.assertSendable` (PEER_010 with details.max), not here.
 */
import { z } from 'zod';

export const PeerRequestKindSchema = z.enum(['task', 'request', 'notify']);
export type PeerRequestKind = z.infer<typeof PeerRequestKindSchema>;

/**
 * In-process parse of the `peer_send` params. VALIDATION ONLY: the parsed (trimmed)
 * message is never forwarded; the original `params.message` is sent unchanged.
 */
export const PeerSendParamsSchema = z.object({
  tabId: z.string().min(1),
  message: z.string().trim().min(1),
  async: z.boolean().optional(),
  kind: PeerRequestKindSchema.optional(),
  /** SA4E-445 fix #6: 'replace' cancels the target's current task first (mirrors the wire schema). */
  mode: z.enum(['queue', 'replace']).optional(),
});
export type PeerSendParams = z.infer<typeof PeerSendParamsSchema>;

/** The `kind`-less variant: a bad `kind` alone must not reject a deliverable message. */
export const PeerSendBaseSchema = PeerSendParamsSchema.omit({ kind: true });

export const DelegationRequestSchema = z.object({
  fromTabId: z.string().min(1),
  toTabId: z.string().min(1),
  message: z.string().min(1),
  mode: z.enum(['blocking', 'async']),
  /** Always resolved by the host before the bus is called. */
  kind: PeerRequestKindSchema,
});
export type DelegationRequest = z.infer<typeof DelegationRequestSchema>;
