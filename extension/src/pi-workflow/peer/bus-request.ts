/**
 * Group C (design-c §7.1): sends a delegation request through the RECEIVING bus with the admission
 * hook, so a rejection is thrown inside Tick-1 with zero residue (PEER_011 / PEER_012).
 */
import type { TurnImage } from '../session-host/types.js';
import type { PeerBus } from './bus.js';
import { PEER_MESSAGES, peerError } from './errors.js';
import type { AdmissionVerdict } from './models/admission.js';
import type { DelegationRequest } from './models/delegation-request.js';
import type { ReceiverAdmission } from './receiver-admission.js';
import type { SendResult } from './types.js';

/** `notify` gets the status half only (never PEER_011); task/request get the full check. */
function verdictFor(admission: ReceiverAdmission, req: DelegationRequest): AdmissionVerdict {
  return req.kind === 'notify' ? admission.evaluateStatus(req) : admission.evaluate(req);
}

/** Throws the PeerError for a rejected verdict. Role and tab id come from the registry, not the payload. */
export function throwIfRejected(v: AdmissionVerdict, toTabId: string, role: string): void {
  if (v.admit) return;
  const r = v.rejection;
  const msg = r.code === 'PEER_011' ? PEER_MESSAGES.PEER_011(role, r.reason) : PEER_MESSAGES.PEER_012(toTabId, role);
  throw peerError(r.code, msg, r as unknown as Record<string, unknown>);
}

export type RequestSender = (req: DelegationRequest, images?: TurnImage[]) => Promise<SendResult>;

export function createRequestSender(bus: PeerBus, admission: ReceiverAdmission): RequestSender {
  return (req, images) =>
    bus.send(req.fromTabId, req.toTabId, req.message, req.mode, 'agent', images, () => {
      const role = bus.deps.registry.peekIdentity(req.toTabId)?.role ?? '';
      throwIfRejected(verdictFor(admission, req), req.toTabId, role);
    });
}
