/**
 * SA4E-445 coordinator gate — SDK active-tool layer (COORDINATOR-GATE-DESIGN §3.2/§3.4).
 *
 * While a tab awaits its spawned children, engine exploration tools (read/grep/
 * find/ls/code_search/…) are SDK built-ins with NO per-call seam. The host
 * therefore replaces the ACTIVE tool set via `setActiveToolsByName` (applies on
 * the next agent request), restoring the original allowlist when children settle.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockCreateHost, host } = vi.hoisted(() => {
  const host = {
    setCoordinatorGate: vi.fn(),
    abort: vi.fn(async () => undefined),
    dispose: vi.fn(),
    promptTurn: vi.fn(),
    getSessionFile: vi.fn(() => undefined),
  };
  return { mockCreateHost: vi.fn(async () => host), host };
});

vi.mock('../create-host.js', () => ({ createHost: mockCreateHost }));
vi.mock('../../debug-logger', () => ({ debugLog: vi.fn() }));

import { applyCoordinatorToolGate, coordinatorActiveTools } from '../coordinator-tool-gate.js';
import { clearSessionHostCache, ensureSessionHost, setSessionHostToolGate } from '../registry.js';

const DENIED = [
  'read', 'read_code_block', 'read_method', 'grep', 'find', 'ls', 'code_search',
  'get_curated_context', 'get_workspace_info',
  'peer_close_tab', 'bash', 'powershell', 'sandbox_exec', 'write', 'edit', 'apply_patch',
  // MCP bridge + generic escape hatches + third-party/extension tools:
  'find_tools', 'execute_dynamic_tool', 'tool_search',
  'jira_get_issue', 'mem_ingest', 'drawio_export_png', 'export_docx', 'playwright_navigate',
];
const ALLOWED = [
  'peer_status', 'peer_wait', 'peer_list', 'peer_cancel',
  'worker_findings_recall', 'mem_search', 'peer_send', 'peer_spawn_tab', 'peer_spawn_parallel',
];
const ALLOWLIST = [...DENIED, ...ALLOWED];

beforeEach(() => {
  clearSessionHostCache();
  vi.clearAllMocks();
});

describe('coordinatorActiveTools (pure)', () => {
  it('closes the gate: every DENY_SET tool is removed, recall/spawn/send stay', () => {
    const active = coordinatorActiveTools(ALLOWLIST, true);
    expect(active).toEqual(ALLOWED);
    for (const denied of DENIED) expect(active).not.toContain(denied);
    expect(active).toContain('worker_findings_recall');
    expect(active).toContain('mem_search'); // design: recall path is allowed
  });

  it('blocks shell/exec and mutations while waiting (the premature-report hole)', () => {
    const active = coordinatorActiveTools(ALLOWLIST, true);
    for (const tool of ['bash', 'powershell', 'sandbox_exec', 'write', 'edit']) {
      expect(active, tool).not.toContain(tool);
    }
  });

  it('blocks MCP/dynamic/extension tools too (allowlist — a blocklist would leak them)', () => {
    const active = coordinatorActiveTools(ALLOWLIST, true);
    for (const tool of [
      'find_tools', 'execute_dynamic_tool', 'tool_search',
      'jira_get_issue', 'drawio_export_png', 'export_docx', 'playwright_navigate',
    ]) {
      expect(active, tool).not.toContain(tool);
    }
  });

  it('opens the gate: returns the FULL allowlist as a copy (loadout never mutated)', () => {
    const active = coordinatorActiveTools(ALLOWLIST, false);
    expect(active).toEqual(ALLOWLIST);
    expect(active).not.toBe(ALLOWLIST);
  });
});

describe('applyCoordinatorToolGate (session seam)', () => {
  it('calls setActiveToolsByName with the filtered set when closed', () => {
    const session = { setActiveToolsByName: vi.fn() };
    applyCoordinatorToolGate(session, ALLOWLIST, true);
    expect(session.setActiveToolsByName).toHaveBeenCalledWith(ALLOWED);
  });

  it('restores the full allowlist when opened', () => {
    const session = { setActiveToolsByName: vi.fn() };
    applyCoordinatorToolGate(session, ALLOWLIST, false);
    expect(session.setActiveToolsByName).toHaveBeenCalledWith(ALLOWLIST);
  });

  it('is a no-op for a session without the setter (older SDK / mocks)', () => {
    expect(() => applyCoordinatorToolGate({}, ALLOWLIST, true)).not.toThrow();
  });

  it('swallows a throwing setter (a gate failure must never break the turn)', () => {
    const session = { setActiveToolsByName: () => { throw new Error('boom'); } };
    expect(() => applyCoordinatorToolGate(session, ALLOWLIST, true)).not.toThrow();
  });
});

describe('setSessionHostToolGate (cached host)', () => {
  it('closes and re-opens the gate on the tab host', async () => {
    await ensureSessionHost({ workspaceRoot: '/ws', tabId: 'tab-1' } as never);
    expect(await setSessionHostToolGate('/ws', 'tab-1', true)).toBe(true);
    expect(host.setCoordinatorGate).toHaveBeenCalledWith(true);
    expect(await setSessionHostToolGate('/ws', 'tab-1', false)).toBe(true);
    expect(host.setCoordinatorGate).toHaveBeenLastCalledWith(false);
  });

  it('is a no-op for an unknown tab and for tabId="default"', async () => {
    expect(await setSessionHostToolGate('/ws', 'missing', true)).toBe(false);
    expect(await setSessionHostToolGate('/ws', 'default', true)).toBe(false);
  });

  it('reports false when the host gate throws (best-effort)', async () => {
    host.setCoordinatorGate.mockImplementationOnce(() => { throw new Error('boom'); });
    await ensureSessionHost({ workspaceRoot: '/ws', tabId: 'tab-1' } as never);
    expect(await setSessionHostToolGate('/ws', 'tab-1', true)).toBe(false);
  });
});
