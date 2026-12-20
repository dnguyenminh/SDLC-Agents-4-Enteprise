/**
 * SA4E-335 SEC-06 — evaluateBashDestructiveGuard branch tests (mode-independent
 * PEND). Pattern-level tests live in bash-command-patterns.test.ts; shared
 * samples in bash-approval-branch.fixture.ts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../debug-logger', () => ({
  debugLog: vi.fn(),
  debugError: vi.fn(),
  redactSensitive: (s: string) => s,
}));

import { debugLog } from '../../debug-logger';
import { ToolApprovalGate } from '../../chat/engine/ToolApprovalGate';
import { evaluateBashDestructiveGuard, NO_BASH_COMMAND } from '../bash-approval-branch';
import { SAFE_SAMPLES } from './bash-approval-branch.fixture';

type Mode = 'autopilot' | 'supervised';

function makeDeps(mode: Mode = 'autopilot') {
  const approvalGate = new ToolApprovalGate();
  const onApprovalPending = vi.fn();
  return {
    approvalGate,
    onApprovalPending,
    getMode: () => mode,
  };
}

function req(toolUseId: string, command?: unknown) {
  return {
    toolName: 'bash',
    toolUseId,
    input: (command === undefined ? {} : { command }) as Record<string, unknown>,
  };
}

describe('evaluateBashDestructiveGuard — SEC-06 closure (mode-independent PEND)', () => {
  beforeEach(() => vi.mocked(debugLog).mockClear());

  it.each(['autopilot', 'supervised'] as Mode[])(
    'pends destructive commands in %s mode (the incident command included)',
    async (mode) => {
      const deps = makeDeps(mode);
      const id = `tu-${mode}`;
      const pending = evaluateBashDestructiveGuard(
        req(id, 'docker volume rm backend_postgres_data'),
        deps
      );
      await new Promise((r) => setTimeout(r, 5));
      expect(deps.approvalGate.hasPending(id), 'must reach the real gate').toBe(true);
      deps.approvalGate.resolveApproval(id, 'reject');
      const result = await pending;
      expect(result?.approved).toBe(false);
      expect(deps.onApprovalPending).toHaveBeenCalledWith('bash', id);
    }
  );

  it('approves ONLY after an explicit human approval', async () => {
    const deps = makeDeps('autopilot');
    const id = 'tu-approve';
    const pending = evaluateBashDestructiveGuard(
      req(id, 'docker compose down -v'),
      deps
    );
    await new Promise((r) => setTimeout(r, 5));
    deps.approvalGate.resolveApproval(id, 'approve');
    expect((await pending)?.approved).toBe(true);
  });

  it('returns null (legacy path) for non-destructive commands', async () => {
    for (const command of SAFE_SAMPLES) {
      const result = await evaluateBashDestructiveGuard(
        req(`tu-safe-${Math.random().toString(36).slice(2)}`, command),
        makeDeps('autopilot')
      );
      expect(result, command).toBeNull();
    }
  });

  it('returns null when the input carries no inspectable command (SEC-08 → legacy path, never silent auto-approve of nothing)', async () => {
    for (const input of [{}, { command: null }, { command: 42 }, { cmd: 'rm -rf /' }]) {
      const deps = makeDeps('autopilot');
      const result = await evaluateBashDestructiveGuard(
        { toolName: 'bash', toolUseId: 'tu-malformed', input },
        deps
      );
      expect(result).toBeNull();
      expect(deps.onApprovalPending).not.toHaveBeenCalled();
    }
  });

  it('SEC-05: emits a structured tool_approval audit record with the matched category', async () => {
    const deps = makeDeps('autopilot');
    const pending = evaluateBashDestructiveGuard(
      req('tu-audit', 'docker volume prune -f'),
      deps
    );
    await new Promise((r) => setTimeout(r, 5));
    deps.approvalGate.resolveApproval('tu-audit', 'reject');
    await pending;
    const auditLine = vi
      .mocked(debugLog)
      .mock.calls.map((c) => String(c[0]))
      .find((line) => line.includes('tool_approval'));
    expect(auditLine).toBeDefined();
    expect(auditLine).toContain('tool=bash');
    expect(auditLine).toContain('decision=require-approval');
    expect(auditLine).toContain('mode=autopilot');
    expect(auditLine).toContain('matchedPattern=DESTRUCTIVE_BASH_');
    expect(auditLine).toContain('commandHash=');
    expect(auditLine).toContain('commandLength=');
  });

  it('SEC-05: audit uses NO_BASH_COMMAND when there is no command to inspect', async () => {
    const deps = makeDeps('autopilot');
    await evaluateBashDestructiveGuard(
      { toolName: 'bash', toolUseId: 'tu-nocmd', input: {} },
      deps
    );
    const auditLine = vi
      .mocked(debugLog)
      .mock.calls.map((c) => String(c[0]))
      .find((line) => line.includes('tool_approval'));
    expect(auditLine).toContain(`matchedPattern=${NO_BASH_COMMAND}`);
  });

  it('non-destructive commands emit no audit record (unchanged legacy behavior)', async () => {
    vi.mocked(debugLog).mockClear();
    await evaluateBashDestructiveGuard(req('tu-quiet', 'ls -la'), makeDeps('autopilot'));
    expect(
      vi.mocked(debugLog).mock.calls.some((c) => String(c[0]).includes('tool_approval'))
    ).toBe(false);
  });
});
