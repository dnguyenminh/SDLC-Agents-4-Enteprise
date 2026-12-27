/**
 * In-chat approval broker of `sandbox_exec` DANGEROUS_ARG_FORBIDDEN calls.
 *
 * The session host (pi-workflow) cannot reach the chat webview directly; the
 * chat panel subscribes here (sandbox-approval-bridge.ts) and renders an
 * inline card (Allow once / in this chat session / in this workspace / in all
 * workspaces / Deny) in the chat of the tab that runs the turn. The webview
 * answer (`chat:toolApproval` + `scope`) resolves the pending request.
 *
 * Fail-closed: no chat panel listening ⇒ "deny"; a turn abort ⇒ "deny". A
 * pending request has NO timeout (the user may need time to read the command).
 * A key already allowed for the workspace / all workspaces skips the card.
 */
import { randomUUID } from 'node:crypto';
import type { DangerousArgInfo } from './sandbox-dangerous-confirm.js';
import type { SandboxApprovalScope, SandboxApprovalStore } from './sandbox-approval-types.js';
import { debugError } from '../../debug-logger.js';

/** One approval request shown in the chat. */
export interface SandboxApprovalRequest {
  toolId: string;
  /** The tab whose turn is blocked (the card is rendered there). */
  tabId?: string;
  /** The allowance key (`executable + flag`, e.g. "node -e"). */
  key: string;
  info: DangerousArgInfo;
  /** SA4E-445: the card's tool label (sandbox requests keep "sandbox_exec"). */
  displayToolName?: string;
}

type PendingListener = (req: SandboxApprovalRequest) => void;

const listeners = new Set<PendingListener>();
const pending = new Map<string, (scope: SandboxApprovalScope) => void>();
let store: SandboxApprovalStore | undefined;
let policyOverrideChecker: ((key: string) => boolean) | undefined;

/** Install the persistent store (the chat panel owns the VS Code Mementos). */
export function setSandboxApprovalStore(next: SandboxApprovalStore | undefined): void {
  store = next;
}

/** True when `key` (e.g. `tool:grep` or `python -c`) is explicitly denied by the user. */
export function isToolDeniedByUser(key: string): boolean {
  return Boolean(store?.deniedScope?.(key));
}

/**
 * SEC-483-03: Install a server-policy override check. When it returns true for
 * a key (e.g. backend mandates `requireApproval === 'always'`), any saved
 * workspace/global Memento grant is ignored and the user is prompted again.
 */
export function setToolPolicyOverrideChecker(checker: ((key: string) => boolean) | undefined): void {
  policyOverrideChecker = checker;
}

/** Subscribe the chat panel to pending requests. @returns the unsubscribe function */
export function onSandboxApprovalPending(listener: PendingListener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * Ask the user (in the chat) how to treat one blocked call.
 * @param info the blocked call
 * @param key the allowance key (`executable + flag`)
 * @param tabId the tab that runs the turn
 * @param signal the turn abort signal (an abort resolves "deny")
 * @param displayToolName SA4E-445: the card's tool label (tool approvals)
 */
export async function requestSandboxApproval(
  info: DangerousArgInfo, key: string, tabId?: string, signal?: AbortSignal,
  displayToolName?: string,
): Promise<SandboxApprovalScope> {
  if (store?.deniedScope?.(key)) return 'deny';
  const overridden = policyOverrideChecker?.(key) === true;
  const persisted = store?.allowedScope(key);
  if (persisted && !overridden) return persisted;
  if (listeners.size === 0 || signal?.aborted) return 'deny';
  const scope = await waitForAnswer(
    { toolId: `sandbox-${randomUUID()}`, tabId, key, info, ...(displayToolName ? { displayToolName } : {}) },
    signal,
  );
  if (!overridden && (scope === 'workspace' || scope === 'global')) await rememberSafely(key, scope);
  return scope;
}

/** Publish the request and wait for the webview answer (or the abort). */
function waitForAnswer(req: SandboxApprovalRequest, signal?: AbortSignal): Promise<SandboxApprovalScope> {
  return new Promise<SandboxApprovalScope>((resolve) => {
    const settle = (scope: SandboxApprovalScope): void => {
      if (!pending.delete(req.toolId)) return;
      signal?.removeEventListener('abort', onAbort);
      resolve(scope);
    };
    const onAbort = (): void => settle('deny');
    pending.set(req.toolId, settle);
    signal?.addEventListener('abort', onAbort, { once: true });
    for (const l of [...listeners]) {
      // A dead panel must not break the turn; the request stays pending for the others.
      try { l(req); } catch (err) { debugError('[sandbox_exec] approval listener failed', err as Error); }
    }
  });
}

/** Persist an allowance; a store failure keeps the CURRENT call allowed (logged). */
async function rememberSafely(key: string, scope: 'workspace' | 'global'): Promise<void> {
  try { await store?.remember(key, scope); } catch (err) { debugError(`[sandbox_exec] could not persist "${key}" (${scope})`, err as Error); }
}

/**
 * Resolve a pending request from the webview answer.
 * @returns true when this broker owned `toolId` (the other gates are skipped)
 */
export function resolveSandboxApproval(toolId: string, scope: SandboxApprovalScope): boolean {
  const settle = pending.get(toolId);
  if (!settle) return false;
  settle(scope);
  return true;
}

/** Test hook: drop every listener + the store + override checker and deny every pending request. */
export function resetSandboxApprovalBroker(): void {
  listeners.clear();
  store = undefined;
  policyOverrideChecker = undefined;
  for (const settle of [...pending.values()]) settle('deny');
}
