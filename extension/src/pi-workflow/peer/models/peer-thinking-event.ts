/**
 * Payload of the bus event `peer:thinking-live` (A4): a coalesced chunk of a
 * worker's reasoning text, routed to the worker tab. Never persisted or logged.
 */
import { z } from 'zod';

/** Runtime schema for the event (validated at the bridge boundary). */
export const PeerThinkingLiveEventSchema = z.object({
  tabId: z.string().min(1),
  text: z.string().min(1),
});

/** Worker thinking chunk addressed to its tab. */
export type PeerThinkingLiveEvent = z.infer<typeof PeerThinkingLiveEventSchema>;
