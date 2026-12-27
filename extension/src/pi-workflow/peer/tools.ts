/**
 * SA4E-369 — session tools peer_list / peer_send / peer_status (D4), built in
 * the SA4E-360 custom-tool shape (create-host customTools pool). Handlers wrap
 * every failure into the pi-a2a error envelope { error: { code, message } }.
 * Message content is NEVER logged (§7.3).
 *
 * SA4E-445 — this file is now a thin FACADE: the implementation was split into
 * cohesive modules so every file stays inside the repo standard
 * (≤200 lines/file, ≤20 lines/function). The public API is UNCHANGED — every
 * caller keeps importing from `tools.js`.
 *
 * - peer-tools-shared.ts — the tool shape + the coordinator gate
 * - peer-tools-list.ts   — the peer_list tool
 * - peer-tools-send.ts   — the peer_send tool
 * - peer-tools-status.ts — the peer_status tool
 * - peer-tools-wait.ts   — the peer_wait tool
 * - peer-tools-cancel.ts — the peer_cancel tool (SA4E-445 fix #6)
 */
import { buildPeerListTool } from './peer-tools-list.js';
import { buildPeerSendTool } from './peer-tools-send.js';
import { buildPeerStatusTool } from './peer-tools-status.js';
import { buildPeerWaitTool } from './peer-tools-wait.js';
import { buildPeerCancelTool } from './peer-tools-cancel.js';
import { buildPeerSpawnTabTool, buildPeerCloseTabTool, buildPeerSpawnParallelTool } from './tab-tools.js';
import { buildWorkerFindingsRecallTool } from './worker-findings-tool.js';
import { buildContextRecallTool } from '../../chat/compact/context-recall-tool.js';
import { buildAgentStateTool } from './agent-state-tool.js';
import { buildAskHumanTool } from './ask-human-tool.js';
import type { BriefLlm } from './subagent-prompt.js';
import type { PeerTabManager } from './tab-types.js';
import type { NegotiateFn } from './models/negotiator-deps.js';
import type { PeerBus } from './bus.js';
import type { PeerToolDefinition } from './peer-tools-shared.js';

export { buildPeerListTool, buildPeerSendTool, buildPeerStatusTool, buildPeerWaitTool, buildPeerCancelTool };
export { buildPeerSpawnTabTool, buildPeerCloseTabTool, buildPeerSpawnParallelTool };
export { PEER_SEND_PROTOCOL_GUIDELINES } from './peer-tools-send.js';
export type { PeerToolDefinition } from './peer-tools-shared.js';

/** The peer tools bound to one calling tab (registration point: create-host). */
export function buildPeerTools(callerTabId: string, bus: PeerBus, tabManager?: PeerTabManager, llm?: BriefLlm, negotiate?: NegotiateFn): PeerToolDefinition[] {
  const workspaceRoot = bus.deps.registry.getEntry(callerTabId)?.workspaceRoot ?? '';
  return [
    buildPeerListTool(callerTabId, bus),
    // SA4E-445 fix #7: the queryable agent-state registry (scope ownership).
    buildAgentStateTool(callerTabId),
    // SA4E-445 (12-Factor F7): model-initiated human contact.
    buildAskHumanTool(callerTabId, bus),
    buildPeerSendTool(callerTabId, bus, negotiate),
    buildPeerStatusTool(callerTabId, bus),
    buildPeerWaitTool(callerTabId, bus),
    buildPeerCancelTool(callerTabId, bus),
    buildPeerSpawnTabTool(callerTabId, bus, tabManager, llm),
    buildPeerCloseTabTool(callerTabId, bus, tabManager),
    buildPeerSpawnParallelTool(callerTabId, bus, tabManager, llm),
    // SA4E-445 v2.6: worker findings live in the KB — the coordinator recalls on demand.
    buildWorkerFindingsRecallTool(callerTabId, bus, llm),
    // SA4E-445: compacted single-session history lives in the KB — recall on demand.
    buildContextRecallTool(callerTabId, workspaceRoot, llm),
  ];
}
