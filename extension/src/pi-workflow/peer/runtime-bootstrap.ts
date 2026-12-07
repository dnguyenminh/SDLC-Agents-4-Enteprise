/**
 * SA4E-369/445 — the runtime-owned approval wiring: the fail-closed
 * ToolApprovalGate (S-02) + the peer-turn approval handler (D6 Option A).
 * The bus is attached AFTER construction — the gate callbacks fire later.
 */
import { ToolApprovalGate } from '../../chat/engine/ToolApprovalGate.js';
import { createPeerTurnApprovalHandler } from './approval.js';
import { createPeerApprovalGate } from './approval-gate-factory.js';
import type { PeerBus } from './bus.js';
import type { PeerToolApprovalHandler } from './types.js';

/** The runtime-owned approval gate + the peer-turn approval handler. */
export class PeerApprovalWiring {
  readonly approvalGate: ToolApprovalGate;
  readonly approval: PeerToolApprovalHandler;
  private busRef: PeerBus | undefined;
  private readonly gateRejectForTab: (tabId: string) => void;

  constructor() {
    // B3: no auto-reject — waits for the user; a reminder event is non-aborting.
    const gate = createPeerApprovalGate((e) => this.busRef?.emit('peer:approval-waiting', e));
    this.approvalGate = gate.gate;
    this.gateRejectForTab = gate.rejectForTab;
    this.approval = createPeerTurnApprovalHandler(gate.gate, (req) => {
      gate.trackPending(req);
      this.busRef?.emit('peer:approval-pending', {
        tabId: req.tabId,
        toolName: req.toolName,
        toolUseId: req.toolUseId,
      });
    });
  }

  /** Attach the bus AFTER construction — the gate callbacks fire later. */
  attach(bus: PeerBus): void {
    this.busRef = bus;
  }

  /** Reject the pending approvals of a deregistered tab. */
  rejectForTab(tabId: string): void {
    this.gateRejectForTab(tabId);
  }
}
