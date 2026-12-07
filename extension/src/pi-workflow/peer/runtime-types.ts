/**
 * SA4E-369 — the peer runtime shapes: the runtime singleton and the
 * collaborators created together with it (§5.6).
 */
import type { ToolApprovalGate } from '../../chat/engine/ToolApprovalGate.js';
import type { PeerBus } from './bus.js';
import type { AntiLoopGuards } from './guards.js';
import type { PeerRegistry } from './registry.js';
import type { PeerTabManager } from './tab-types.js';
import type { PeerTaskManager } from './task-manager.js';
import type { PeerThreadStore } from './threads.js';

export interface PeerRuntime {
  bus: PeerBus;
  registry: PeerRegistry;
  guards: AntiLoopGuards;
  threads: PeerThreadStore;
  tasks: PeerTaskManager;
  /** S-02: runtime-owned gate — the webview resolves peer approvals here. */
  approvalGate: ToolApprovalGate;
  tabManager?: PeerTabManager;
  dispose(): void;
}

/** The runtime collaborators created together (registry, guards, threads, tasks, bus). */
export interface PeerRuntimeParts {
  bus: PeerBus;
  registry: PeerRegistry;
  guards: AntiLoopGuards;
  threads: PeerThreadStore;
  tasks: PeerTaskManager;
}
