/**
 * SA4E-445 AA4 — the DTO of the CLAIM-CHECK pointer.
 *
 * A peer reply that does not fit into the caller's context is stored in the
 * KB (the USER still sees the full text through the UI hydration bridge) and
 * the caller receives THIS pointer instead of the raw text.
 *
 * It lives in `models/` because it travels on the wire: it is the value of
 * the `reply` field of a peer tool result.
 */
import { z } from 'zod';

export const CompactPeerReplyPointerSchema = z.object({
  /** The KB entry id of the full reply (null when the KB write failed). */
  replyKbId: z.number().nullable(),
  /** The peer tab the reply came from. */
  tabId: z.string(),
  /** The length of the FULL reply (the caller's context cost avoided). */
  chars: z.number(),
  /** The first chars of the reply — enough to recognise the content. */
  preview: z.string(),
  /** Where the full reply lives. */
  note: z.string(),
});

export type CompactPeerReplyPointer = z.infer<typeof CompactPeerReplyPointerSchema>;
