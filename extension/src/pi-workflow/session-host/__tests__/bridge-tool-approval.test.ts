/**
 * SA4E-445 — the in-chat approval hook of mutating / non-allowlisted chained
 * tool targets: the broker card answer maps to allow/deny, fail-closed with
 * no chat panel listening, and a 'session' answer skips the second card for
 * the SAME tool only (a different tool asks again).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('vscode', () => ({}));
vi.mock('../../../debug-logger.js', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
import {
  onSandboxApprovalPending, resetSandboxApprovalBroker, resolveSandboxApproval,
} from '../sandbox-approval-broker.js';
import { createBridgeToolApprovalHook } from '../bridge-tool-approval.js';

/** Answer every card with `scope`, recording the requests. */
function answerWith(scope: string) {
  const seen: Array<Record<string, unknown>> = [];
  const unsub = onSandboxApprovalPending((req) => {
    seen.push(req as unknown as Record<string, unknown>);
    queueMicrotask(() => resolveSandboxApproval(req.toolId, scope as never));
  });
  return { seen, unsub };
}

describe('createBridgeToolApprovalHook', () => {
  beforeEach(() => resetSandboxApprovalBroker());

  it('no chat panel listening ⇒ deny (fail-closed)', async () => {
    const hook = createBridgeToolApprovalHook();
    expect(await hook('mem_ingest_file', { file_path: 'a.md' })).toBe(false);
  });

  it('an allow answer runs the tool; the card carries the concrete tool name + key', async () => {
    const { seen, unsub } = answerWith('once');
    const hook = createBridgeToolApprovalHook({ tabId: 'tab-1', workspaceRoot: 'C:/ws' });
    expect(await hook('mem_ingest_file', { file_path: 'documents/BRD.md' })).toBe(true);
    unsub();
    expect(seen).toHaveLength(1);
    const req = seen[0] as {
      key: string; tabId?: string; displayToolName?: string;
      info: { executable: string; title?: string; cwd: string; args: string[] };
    };
    expect(req.key).toBe('tool:mem_ingest_file');
    expect(req.tabId).toBe('tab-1');
    expect(req.displayToolName).toBe('mem_ingest_file');
    expect(req.info.executable).toBe('mem_ingest_file');
    expect(req.info.title).toContain('mem_ingest_file');
    expect(req.info.cwd).toBe('C:/ws');
    expect(req.info.args.join(' ')).toContain('file_path=documents/BRD.md');
  });

  it('a denied card fails closed', async () => {
    const { unsub } = answerWith('deny');
    const hook = createBridgeToolApprovalHook();
    expect(await hook('future_custom_tool', {})).toBe(false);
    unsub();
  });

  it('a session answer skips the second card for the SAME tool only', async () => {
    const { seen, unsub } = answerWith('session');
    const hook = createBridgeToolApprovalHook();
    expect(await hook('mem_ingest_files', {})).toBe(true);
    expect(await hook('mem_ingest_files', {})).toBe(true); // remembered — no 2nd card
    expect(seen).toHaveLength(1);
    // A DIFFERENT tool is NOT covered by the session allowance — it asks again.
    expect(await hook('other_tool', {})).toBe(true);
    expect(seen).toHaveLength(2);
    unsub();
  });
});
