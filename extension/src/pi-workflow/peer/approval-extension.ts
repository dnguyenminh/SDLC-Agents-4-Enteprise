/**
 * SA4E-369 — the inline session extension that gates the peer-turn tool calls.
 */
import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import type { PeerToolApprovalHandler, TurnOriginTracker } from './types.js';
import { READ_ONLY_PEER_TOOLS } from './approval-read-only-tools.js';

/** The verdict of one gated peer-turn tool call (undefined = allow). */
type PeerToolCallOutcome = { block: boolean; reason: string; terminate?: boolean } | undefined;

/** The subset of the SDK tool_call event the peer gate needs. */
interface PeerToolCallEvent {
  toolCallId: string;
  toolName: unknown;
  input?: unknown;
}

/**
 * Inline session extension: routes tool calls of a `turnOrigin === 'peer'`
 * turn through the approval handler — EXCEPT read-only tools (auto-approved).
 * Returns `undefined` (allow) for user turns so existing behavior is
 * byte-identical (TC-802).
 */
export function createPeerApprovalExtension(
  tracker: TurnOriginTracker,
  gate: PeerToolApprovalHandler | undefined,
  tabId: string,
): InlineExtension {
  return {
    name: 'sa4e-peer-approval-gate',
    hidden: true,
    factory: (pi) => {
      pi.on('tool_call', async (event) => handlePeerToolCall(tracker, gate, tabId, event));
    },
  };
}

/** The peer-turn verdict of one tool call (undefined = allow). */
async function handlePeerToolCall(
  tracker: TurnOriginTracker,
  gate: PeerToolApprovalHandler | undefined,
  tabId: string,
  event: PeerToolCallEvent,
): Promise<PeerToolCallOutcome> {
  if (tracker.current !== 'peer') return undefined; // user turns unchanged (AC8)
  // P0: read-only tools never mutate → auto-approve (no human needed).
  if (READ_ONLY_PEER_TOOLS.has(String(event.toolName))) return undefined;
  if (!gate) return noGateOutcome();
  const res = await gate.requestApproval({
    toolUseId: event.toolCallId,
    toolName: String(event.toolName),
    input: (event.input ?? {}) as Record<string, unknown>,
    tabId,
  });
  return res.approved ? undefined : rejectedOutcome(res.reason);
}

/** The fail-closed verdict when no approval gate is wired. */
function noGateOutcome(): PeerToolCallOutcome {
  return { block: true, reason: 'Peer-turn tool call blocked: no approval gate available (fail-closed).' };
}

/** The blocked verdict of a rejected peer-turn tool call. */
function rejectedOutcome(reason?: string): PeerToolCallOutcome {
  return {
    block: true,
    reason: `Peer-turn tool call not approved: ${reason ?? 'rejected'}`,
    terminate: true, // abort the turn after the blocked batch (TC-108)
  };
}
