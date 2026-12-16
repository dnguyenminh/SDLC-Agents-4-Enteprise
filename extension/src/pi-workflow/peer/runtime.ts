/**
 * SA4E-369 — peer runtime: the per-extension-host singletons (§5.6). Created
 * lazily on first session-host creation (fail-safe: chat works unchanged when
 * never initialized). Tests use initPeerRuntime/resetPeerRuntime with an
 * injected mock gateway. All state dies with the host (BR-12).
 */
import { ToolApprovalGate } from '../../chat/engine/ToolApprovalGate.js';
import { PeerBus } from './bus.js';
import { dispatchPeerTurn } from './dispatch.js';
import { AntiLoopGuards } from './guards.js';
import { PeerRegistry } from './registry.js';
import { sessionHostGateway, resetSessionHostGatewayContext, setSessionHostGatewayContext } from './session-gateway.js';
import { PeerTaskManager } from './task-manager.js';
import { PeerThreadStore } from './threads.js';
import { wireCoordinatorGate } from './coordinator-gate-wiring.js';
import { PeerApprovalWiring } from './runtime-bootstrap.js';
import type { PeerRuntime, PeerRuntimeParts } from './runtime-types.js';
import type { PeerTabManager } from './tab-types.js';
import type { PeerThinkingLiveEvent } from './models/peer-thinking-event.js';
import type { PeerInboundEvent, PeerProgressEvent, PeerProviderContext, PeerRegistryRegistration, PeerReplyEnvelopeEvent, PeerSessionGateway, PeerToolApprovalHandler, PeerToolApprovalRequest, PeerToolLiveEvent, PeerTurnSettledEvent } from './types.js';
import type { PeerContextEvent } from './types-events.js';

export type { PeerRuntime } from './runtime-types.js';

let runtime: PeerRuntime | undefined;
let peerTabManagerInstance: PeerTabManager | undefined;

/**
 * SA4E-391 multimodal: per-tab "images attached to the CURRENT user turn".
 * The turn-executor publishes a tab's images when a USER turn with images
 * starts; peer_send (from that same tab, inside that same turn) reads them so
 * the delegated task forwards the pixels to the target vision tab. Cleared
 * when the user turn settles so images never leak into a later turn.
 */
const currentTurnImages = new Map<string, import('../session-host/types.js').TurnImage[]>();

/** Publish the images of the tab's in-flight USER turn (turn-executor calls). */
export function setCurrentTurnImages(tabId: string, images?: import('../session-host/types.js').TurnImage[]): void {
  if (!tabId) return;
  if (images && images.length > 0) currentTurnImages.set(tabId, images);
  else currentTurnImages.delete(tabId);
}

/** Read (and KEEP) the tab's current-turn images — peer_send forwards them. */
export function getCurrentTurnImages(tabId: string): import('../session-host/types.js').TurnImage[] | undefined {
  return tabId ? currentTurnImages.get(tabId) : undefined;
}

/** Idempotent accessor — initializes with the real session-host gateway. */
export function initPeerRuntime(gateway: PeerSessionGateway = sessionHostGateway): PeerRuntime {
  if (runtime) return runtime;
  const approval = new PeerApprovalWiring();
  const parts = createRuntimeParts(gateway, approval);
  approval.attach(parts.bus);
  const unwireGate = wireCoordinatorGate(parts.registry); // SA4E-445 coordinator gate
  parts.bus.on('peer:deregistered', (e: { tabId: string }) => approval.rejectForTab(e.tabId));
  runtime = {
    ...parts,
    approvalGate: approval.approvalGate,
    tabManager: peerTabManagerInstance,
    dispose: () => {
      unwireGate();
      parts.bus.dispose();
      approval.approvalGate.dispose();
    },
  };
  return runtime;
}

/** Build the runtime collaborators (registry, guards, threads, tasks, bus). */
function createRuntimeParts(gateway: PeerSessionGateway, approval: PeerApprovalWiring): PeerRuntimeParts {
  const registry = new PeerRegistry();
  const guards = new AntiLoopGuards();
  const threads = new PeerThreadStore();
  const tasks = new PeerTaskManager();
  const bus: PeerBus = new PeerBus({
    registry,
    guards,
    tasks,
    threads,
    gateway,
    dispatch: (tabId: string): Promise<void> => dispatchPeerTurn(bus, tabId),
    approval: approval.approval,
  });
  return { bus, registry, guards, threads, tasks };
}

/** Accessor / Mutator for the global PeerTabManager (wired to ConversationManager). */
export function setPeerTabManager(tabManager: PeerTabManager | undefined): void {
  peerTabManagerInstance = tabManager;
  if (runtime) runtime.tabManager = tabManager;
}

export function getPeerTabManager(): PeerTabManager | undefined {
  return peerTabManagerInstance ?? runtime?.tabManager;
}

/** Test/diagnostic + wiring accessor — the live runtime or not-initialized. */
export function peekPeerRuntime(): PeerRuntime | undefined {
  return runtime;
}

/** S-02 (a)/(b) — the runtime-owned ToolApprovalGate (human-resolution entry). */
export function getPeerApprovalGate(): ToolApprovalGate {
  return initPeerRuntime().approvalGate;
}

/**
 * S-02 (a): the fail-closed approval handler that MUST be passed into EVERY
 * ensureSessionHost call — user-path included — so the host cache can never
 * keep a first-winner entry whose peer tool calls would block instantly
 * (approval.ts `!gate ⇒ block`). Undefined only if peer init failed; the host
 * then runs WITHOUT peer tools — the same fail-closed contract (never bypass).
 */
export function peerApprovalGateOrUndefined(): PeerToolApprovalHandler | undefined {
  try {
    return initPeerRuntime().bus.deps.approval ?? undefined;
  } catch {
    return undefined;
  }
}

/** S-02 (b): UI-bridge subscription to `peer:approval-pending`; returns unsubscribe. */
export function onPeerApprovalPending(
  listener: (req: Pick<PeerToolApprovalRequest, 'toolUseId' | 'toolName' | 'tabId'>) => void,
): () => void {
  const bus = initPeerRuntime().bus;
  bus.on('peer:approval-pending', listener);
  return () => bus.off('peer:approval-pending', listener);
}

/** AC4: UI-bridge subscription to `peer:inbound` (receiving-tab badge + prefix row). */
export function onPeerInbound(listener: (event: PeerInboundEvent) => void): () => void {
  const bus = initPeerRuntime().bus;
  bus.on('peer:inbound', listener);
  return () => bus.off('peer:inbound', listener);
}

/** AC4: UI-bridge subscription to `peer:turn-settled` (receiving-tab reply row). */
export function onPeerTurnSettled(listener: (event: PeerTurnSettledEvent) => void): () => void {
  const bus = initPeerRuntime().bus;
  bus.on('peer:turn-settled', listener);
  return () => bus.off('peer:turn-settled', listener);
}

/** UI-bridge subscription to `peer:progress` (background/headless worker status notifications). */
export function onPeerProgress(listener: (event: PeerProgressEvent) => void): () => void {
  const bus = initPeerRuntime().bus;
  bus.on('peer:progress', listener);
  return () => bus.off('peer:progress', listener);
}

/** A4: UI-bridge subscription to `peer:thinking-live` (worker reasoning → tab transcript). */
export function onPeerThinkingLive(listener: (event: PeerThinkingLiveEvent) => void): () => void {
  const bus = initPeerRuntime().bus;
  bus.on('peer:thinking-live', listener);
  return () => bus.off('peer:thinking-live', listener);
}
/** SA4E-445: UI-bridge subscription to `peer:tool-live` (worker tool activity → tab transcript). */
export function onPeerToolLive(listener: (event: PeerToolLiveEvent) => void): () => void {
  const bus = initPeerRuntime().bus;
  bus.on('peer:tool-live', listener);
  return () => bus.off('peer:tool-live', listener);
}

/** SA4E-445 FIX: UI-bridge subscription to `peer:context` (the WORKER tab gauge). */
export function onPeerContext(listener: (event: PeerContextEvent) => void): () => void {
  const bus = initPeerRuntime().bus;
  bus.on('peer:context', listener);
  return () => bus.off('peer:context', listener);
}

/** SA4E-445 Z5: UI-bridge subscription to `peer:reply-envelope` (the inbound claim-check envelope). */
export function onPeerReplyEnvelope(listener: (event: PeerReplyEnvelopeEvent) => void): () => void {
  const bus = initPeerRuntime().bus;
  bus.on('peer:reply-envelope', listener);
  return () => bus.off('peer:reply-envelope', listener);
}

/** Registers a tab's identity + session-creation inputs (I-1); `force` (coordinator) overwrites the capture (dot 8.4.1). */
export function ensurePeerRuntimeForTab(
  meta: PeerRegistryRegistration & { tabId: string },
  providerContext?: PeerProviderContext, captureOpts?: { force?: boolean },
): PeerRuntime {
  const rt = initPeerRuntime();
  if (providerContext) setSessionHostGatewayContext(providerContext, captureOpts);
  rt.registry.register(meta.tabId, meta);
  return rt;
}

/** Test hook — full teardown between suites (I-9: nothing survives). */
export function resetPeerRuntime(): void {
  runtime?.dispose();
  runtime = undefined;
  peerTabManagerInstance = undefined;
  resetSessionHostGatewayContext();
}
