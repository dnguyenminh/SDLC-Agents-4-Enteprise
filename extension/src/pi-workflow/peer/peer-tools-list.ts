/**
 * SA4E-369 — the peer_list tool (D4): the other chat tabs available for
 * agent-to-agent messaging.
 */
import { Type } from 'typebox';
import { EMPTY_PEER_LIST_HINT } from '../session-host/delegation-nudge.js';
import { textResult } from './tool-results.js';
import { coordinatorGate } from './peer-tools-shared.js';
import type { PeerToolDefinition } from './peer-tools-shared.js';
import type { PeerBus } from './bus.js';

/** The discovery guidelines of peer_list. */
function peerListGuidelines(): string[] {
  return [
    'Call peer_list first to discover peers BEFORE peer_send.',
    'Each peer row describes who it is and what it can do: `role` (e.g. sa-agent, qa-agent), `capabilities` (tags like design, test, security, vision), `advertise` (a plain-language "ask me for …" blurb) and `model`.',
    'To delegate a task, pick the peer whose role/capabilities/advertise best match what you need — e.g. architecture/design → a peer with "design", writing tests → "test", reading an image → "vision".',
    'If no peer matches the capability the task needs, tell the user instead of delegating blindly.',
  ];
}

export function buildPeerListTool(callerTabId: string, bus: PeerBus): PeerToolDefinition {
  return {
    name: 'peer_list',
    label: 'Peer list',
    description: 'List the other chat tabs (peers) available for agent-to-agent messaging in this window.',
    parameters: Type.Object({}),
    promptSnippet: 'Peer tabs available for agent-to-agent messaging',
    promptGuidelines: peerListGuidelines(),
    execute: async () => executePeerList(callerTabId, bus),
  };
}

/** The peer_list handler — the discovered peers (or the spawn nudge). */
async function executePeerList(callerTabId: string, bus: PeerBus): Promise<unknown> {
  const deny = coordinatorGate(bus, callerTabId, 'peer_list');
  if (deny) return textResult({ error: { code: 'COORDINATOR_GATE', message: deny } });
  const listed = bus.list(callerTabId);
  // SA4E-445: small models read an empty peer_list as "no workers" and do
  // the task alone. Nudge them to SPAWN workers at the decision point.
  if (listed.peers.length === 0) {
    return textResult({ ...listed, hint: EMPTY_PEER_LIST_HINT });
  }
  return textResult(listed);
}
