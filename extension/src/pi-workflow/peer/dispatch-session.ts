/**
 * SA4E-445 — the SESSION seam of the dispatch loop: the session-creation request
 * (SEC-08 — every input comes from ONE registry entry) and the provenance header
 * stamped from the RECEIVING bus's own Registry (SEC-01/C1 L1 — anti-spoof).
 * (Split out of dispatch.ts — one concern per file, ≤20 lines per function.)
 */
import type { PeerBus } from './bus.js';
import type { PeerPromptEnvelope } from './envelope.js';
import type { PeerRegistryEntry, PeerSessionRequest, PeerTask } from './types.js';
import type { SessionWorkerFlags } from './dispatch-session-types.js';

/** SEC-08: ALL session-creation inputs from ONE deep-copied registry entry. */
export function sessionRequest(bus: PeerBus, peer: PeerRegistryEntry): PeerSessionRequest {
  const p = peer as PeerRegistryEntry & { nCtxDetected?: number };
  return {
    workspaceRoot: peer.workspaceRoot,
    providerId: peer.providerId,
    configuredModelId: peer.configuredModelId,
    role: peer.role,
    activeAgentId: peer.activeAgentId,
    tabId: peer.tabId,
    peerApprovalGate: bus.deps.approval,
    ...sessionWorkerFlags(peer),
    // SA4E-445 AA3: the parent tab (the `submit_finding` fallback owner).
    ...(peer.parentTabId ? { parentTabId: peer.parentTabId } : {}),
    // SA4E-445: forward the recursion depth so the loadout can keep peer tools
    // while below MAX_PEER_DEPTH (recursive delegation).
    depth: peer.depth ?? 0,
    ...(p.nCtxDetected ? { nCtxDetected: p.nCtxDetected } : {}),
  };
}

/** Header stamped from the RECEIVING bus's own Registry — never from content. */
export function envelopeHeader(bus: PeerBus, task: PeerTask): PeerPromptEnvelope {
  const sender = bus.entryOf(task.fromTabId);
  return {
    v: 1 as const,
    kind: 'peer-inbound' as const,
    fromTabId: task.fromTabId,
    fromAgentName: sender?.agentName ?? 'unknown', // sender may have closed mid-flight
    fromRole: sender?.role ?? 'unknown',
    taskId: task.taskId,
    sentAt: task.createdAt,
  };
}

/** The optional worker markers forwarded from the registry entry. */
function sessionWorkerFlags(peer: PeerRegistryEntry): SessionWorkerFlags {
  return {
    // SA4E-445 item 1: forward the persona body captured at spawn time.
    ...(peer.personaBody ? { personaBody: peer.personaBody } : {}),
    // SA4E-445 item 3: forward the explicit peer-worker marker (registry).
    ...(peer.spawnedByPeer ? { isPeerWorker: true } : {}),
    // SA4E-445: verifier workers get a lean host (no skeleton).
    ...(peer.isVerifier ? { isVerifier: true } : {}),
    // SA4E-445 P2 (§11.9): review workers run READ-ONLY — the host loadout
    // strips write/edit/shell so a review tier cannot mutate the repo.
    ...(peer.readOnly ? { readOnly: true } : {}),
  };
}
