/**
 * In-chat approval broker + the Memento store: the chat answer resolves the
 * pending request; workspace / global answers persist and skip the next card;
 * no listener or an abort is "deny" (fail-closed).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('vscode', () => ({}));
vi.mock('../../../debug-logger.js', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
import {
  onSandboxApprovalPending, requestSandboxApproval, resetSandboxApprovalBroker, resolveSandboxApproval, setSandboxApprovalStore,
} from '../sandbox-approval-broker.js';
import { createMementoApprovalStore } from '../../../chat-panel/sandbox-approval-store.js';
import { toApprovalScope } from '../sandbox-approval-types.js';

const info = { executable: 'node', args: ['-e', '1'], rule: 'DANGEROUS_ARG_FORBIDDEN', detail: 'node -e', cwd: '/ws' };
/** An in-memory Memento. */
function memento() {
  const data = new Map<string, unknown>();
  return { get: (k: string) => data.get(k), update: async (k: string, v: unknown) => { data.set(k, v); }, keys: () => [...data.keys()] } as never;
}
/** Answer every card with `scope`. */
function answerWith(scope: string) {
  return onSandboxApprovalPending((req) => { queueMicrotask(() => resolveSandboxApproval(req.toolId, scope as never)); });
}

describe('sandbox approval broker', () => {
  beforeEach(() => resetSandboxApprovalBroker());

  it('no chat panel listening ⇒ deny', async () => {
    expect(await requestSandboxApproval(info, 'node -e', 'tab-1')).toBe('deny');
  });

  it('the card carries the tab id and the answer resolves the request', async () => {
    const seen: string[] = [];
    onSandboxApprovalPending((req) => { seen.push(req.tabId ?? ''); queueMicrotask(() => resolveSandboxApproval(req.toolId, 'once')); });
    expect(await requestSandboxApproval(info, 'node -e', 'tab-1')).toBe('once');
    expect(seen).toEqual(['tab-1']);
  });

  it('a turn abort while waiting ⇒ deny', async () => {
    onSandboxApprovalPending(() => { /* the user never answers */ });
    const ac = new AbortController();
    const p = requestSandboxApproval(info, 'node -e', 'tab-1', ac.signal);
    ac.abort();
    expect(await p).toBe('deny');
  });

  it('"Allow in this workspace" persists and the next request skips the card', async () => {
    const ws = memento();
    setSandboxApprovalStore(createMementoApprovalStore(ws, memento()));
    const cards = vi.fn();
    const unsubAnswer = answerWith('workspace');
    const unsubCards = onSandboxApprovalPending(cards);
    expect(await requestSandboxApproval(info, 'node -e')).toBe('workspace');
    unsubAnswer();
    unsubCards();
    // Persisted ⇒ allowed with NO chat panel listening at all (no card).
    expect(await requestSandboxApproval(info, 'node -e')).toBe('workspace');
    expect(cards).toHaveBeenCalledTimes(1);
    // Another key is NOT covered by the node -e allowance.
    expect(await requestSandboxApproval({ ...info, detail: 'python -c' }, 'python -c')).toBe('deny');
  });

  it('"Allow in all workspaces" is stored in the global Memento', async () => {
    const global = memento();
    const store = createMementoApprovalStore(memento(), global);
    setSandboxApprovalStore(store);
    answerWith('global');
    await requestSandboxApproval(info, 'node -e');
    expect(createMementoApprovalStore(memento(), global).allowedScope('node -e')).toBe('global');
  });

  it('unknown webview input is fail-closed', () => {
    expect(toApprovalScope('everything', 'approve')).toBe('once');
    expect(toApprovalScope(undefined, 'reject')).toBe('deny');
    expect(toApprovalScope('session', 'approve')).toBe('session');
  });
});
