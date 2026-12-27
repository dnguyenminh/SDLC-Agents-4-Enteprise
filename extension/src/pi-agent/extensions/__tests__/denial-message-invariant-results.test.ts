/**
 * SA4E-445 Contract B — DENIAL MESSAGE INVARIANT (results layer: sandbox
 * violations, staged-patch refusals, the standard builder + the no-silent-
 * denial source scan). Split from denial-message-invariant.test.ts (the
 * 200-line file gate) — the hook-verdict + bridge layers live there.
 */
import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { sandboxErrorResult } from '../../../pi-workflow/session-host/sandbox-exec-results.js';
import { DENIED_FOR_SESSION_TEXT } from '../../../pi-workflow/session-host/sandbox-dangerous-confirm.js';
import { SandboxViolationError } from '../../../pi-workflow/sandbox/client-sandbox-constants.js';
import { isWellFormedDenial, NEXT_STEP_MARKER, denialToolResult } from '../../../pi-workflow/session-host/denial-message.js';

vi.mock('../../../pi-agent/engine-patch-bridge.js', () => ({
  executeStagedPatch: vi.fn(async () => ({ ok: false, status: 'DISCARDED', changeSetId: 'cs-1' })),
}));

describe('Contract B — sandbox + staged-patch refusals', () => {
  it('sandbox violation: isError + rule at the start + next step', () => {
    const res = sandboxErrorResult(new SandboxViolationError('DANGEROUS_ARG_FORBIDDEN', 'python -c'));
    expect(res.isError).toBe(true);
    const text = res.content[0].text;
    expect(text).toMatch(/^DANGEROUS_ARG_FORBIDDEN/);
    expect(isWellFormedDenial(text)).toBe(true);
  });

  it('session-denied sandbox text carries the next step', () => {
    expect(DENIED_FOR_SESSION_TEXT).toContain(NEXT_STEP_MARKER);
    expect(isWellFormedDenial(DENIED_FOR_SESSION_TEXT)).toBe(true);
  });

  it('a DISCARDED staged patch is a TOP-LEVEL isError denial (was details-only)', async () => {
    const { wrapWriteToolsWithStagedPatch } = await import('../../../pi-workflow/session-host/engine-safe-tools.js');
    const baseWrite = {
      name: 'write',
      execute: vi.fn(async () => ({ content: [], details: {} })),
    };
    const [tool] = wrapWriteToolsWithStagedPatch(undefined, {
      workspaceRoot: 'c:/ws',
      engineSessionConfig: { baseUrl: 'http://engine.test' } as never,
      getEnginePin: () => ({ runId: 'run-1', sessionId: 's', indexSnapshotId: 'snap' }) as never,
      baseWriteTool: baseWrite as never,
      patchApprovalGate: () => ({ decision: 'REJECTED', reason: 'no gate' }),
    });
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'patch-inv-'));
    try {
      fs.writeFileSync(path.join(ws, 'f.ts'), 'old', 'utf8');
      const res = await tool!.execute('id-1', { path: 'f.ts', content: 'new' }, undefined, undefined, { cwd: ws } as never) as { isError?: boolean; content: Array<{ text: string }> };
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain('Staged patch discarded');
      expect(isWellFormedDenial(res.content[0].text)).toBe(true);
    } finally { fs.rmSync(ws, { recursive: true, force: true }); }
  });
});

describe('Contract B — the standard builder + no-silent-denial source scan', () => {
  it('denialToolResult carries isError top-level + the marker', () => {
    const res = denialToolResult({ what: "Blocked: 'x'", why: 'policy', nextStep: 'do Y' });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(NEXT_STEP_MARKER);
    expect(res.details.denial).toBe(true);
  });

  it('SOURCE SCAN: every bridge denial literal carries `isError: true` (no silent denial)', () => {
    // The two modules where silent denials lived — every `details: { error:`
    // (a denial payload) must sit in a literal that also sets isError: true.
    for (const file of ['bridge-denials.ts', 'bridge-execute-handler.ts']) {
      const src = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
      for (const m of src.matchAll(/details:\s*{\s*error:/g)) {
        const window = src.slice(Math.max(0, m.index! - 600), m.index! + 200);
        expect(window, `${file}: denial at offset ${m.index} lacks isError`).toContain('isError: true');
      }
    }
  });
});
