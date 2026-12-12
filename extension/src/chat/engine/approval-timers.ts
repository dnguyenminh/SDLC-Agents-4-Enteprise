/**
 * B3 — timer arming for ToolApprovalGate.
 * `timeoutMs <= 0` (NO_APPROVAL_TIMEOUT) arms NO reject timer: the gate waits
 * for the user indefinitely. A non-aborting reminder may still fire once.
 */
import { NO_APPROVAL_TIMEOUT } from './ApprovalGateTypes';

type Handle = ReturnType<typeof setTimeout>;

/** Inputs for {@link armApprovalTimers}. */
export interface ArmTimersOptions {
  timeoutMs: number;
  warningMs: number;
  /** Called when the reject timer elapses (never called when timeoutMs <= 0). */
  onTimeout: () => void;
  /** Called once when the warning/reminder elapses; never aborts the approval. */
  onEscalation?: (remainingMs: number) => void;
}

/** Timer handles created for one pending approval. */
export interface ApprovalTimers {
  timer?: Handle;
  warningTimer?: Handle;
}

function unref(handle: Handle): Handle {
  if (typeof handle === 'object' && handle !== null && 'unref' in handle) handle.unref();
  return handle;
}

/**
 * Arm the reject timer (only when a timeout is configured) and the optional
 * non-aborting reminder timer.
 * @param opts - Timer configuration and callbacks
 * @returns Handles to clear when the approval resolves
 */
export function armApprovalTimers(opts: ArmTimersOptions): ApprovalTimers {
  const hasTimeout = opts.timeoutMs > NO_APPROVAL_TIMEOUT;
  const timer = hasTimeout ? unref(setTimeout(opts.onTimeout, opts.timeoutMs)) : undefined;
  if (!opts.onEscalation || opts.warningMs <= 0) return { timer };
  const remaining = hasTimeout ? opts.timeoutMs - opts.warningMs : 0;
  const onEscalation = opts.onEscalation;
  const warningTimer = unref(setTimeout(() => onEscalation(remaining), opts.warningMs));
  return { timer, warningTimer };
}
