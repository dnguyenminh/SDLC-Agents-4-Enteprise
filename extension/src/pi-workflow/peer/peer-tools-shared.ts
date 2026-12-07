/**
 * SA4E-369 — the shared shape + coordinator gate of the session peer tools.
 */
import { COORDINATOR_ALLOW_TOOLS, COORDINATOR_STEER_MESSAGE } from './constants.js';
import { hasPendingChildren } from './worker-children.js';
import type { PeerBus } from './bus.js';

/** pi-coding-agent ToolDefinition structural shape (avoids import weight). */
export interface PeerToolDefinition {
  name: string;
  label: string;
  description: string;
  parameters: unknown;
  promptSnippet?: string;
  promptGuidelines?: string[];
  execute: (toolCallId: string, params: unknown, signal?: AbortSignal) => Promise<unknown>;
}

/**
 * SA4E-445: coordinator gate — while W awaits its spawned children, poll/discover
 * tools are DENIED with a steer message (the summary arrives automatically).
 * Turn survives; the model is redirected instead of killed (unlike the anti-loop guard).
 * The SDK active set is ALSO replaced by COORDINATOR_ALLOW_TOOLS at the host
 * (setCoordinatorGate → setActiveToolsByName), which covers engine/MCP/extension
 * tools; this per-call check is the defense-in-depth for peer tools.
 */
export function coordinatorGate(bus: PeerBus, callerTabId: string, toolName: string): string | undefined {
  if (COORDINATOR_ALLOW_TOOLS.has(toolName)) return undefined;
  if (!hasPendingChildren(callerTabId, bus.deps.tasks)) return undefined;
  return COORDINATOR_STEER_MESSAGE;
}
