/**
 * SA4E-394 — BR-20 per-tool matrix, part 2 (STC TC-312 / TC-313 / TC-314).
 * Real execution contexts: the Atlassian tools run against a RECORDING stub
 * HTTP client (no network — QA-prescribed, STC TC-312 "Atlassian stubbed"),
 * and sandbox_run runs against a record-and-return executor stub (STC TC-314
 * "executor stub records resolved host path"). mem_ingest_file (TC-308) runs
 * the real SQLite ingest pipeline in per-tool-base-dir.mem-ingest.test.ts and
 * embed_image (TC-309) in the extension package (TC-702 contract parity).
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { MultiWorktreePathResolver } from '../multi-worktree-path-resolver.js';
import { setSharedPathResolver, resetSharedPathResolver } from '../path-resolver-provider.js';
import { createWorktreeFixture, type MultiWorktreeFixture } from './multi-worktree-fixture.js';
import { WorkspaceAllowlist } from '../workspace-allowlist.js';
import { silentLogger } from '../../__tests__/sa4e-testkit.js';
import { createSandboxHandlers } from '../../modules/sandbox/tools/tool-handlers.js';

const ALLOWLIST_MSG = 'is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS';
const CONTAINMENT_MSG = 'is outside workspace root';

let fx: MultiWorktreeFixture;
let resolver: MultiWorktreePathResolver;

beforeAll(() => {
  fx = createWorktreeFixture();
  fs.mkdirSync(path.join(fx.wtB, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(fx.wtB, 'docs', 'plan.md'), '# plan wt-b\n');
  const allowlist = WorkspaceAllowlist.load(fx.main, fx.logger, {
    MCP_WORKSPACE_ROOTS: fx.allowlistEnv,
  } as NodeJS.ProcessEnv);
  resolver = new MultiWorktreePathResolver(allowlist, fx.main, fx.logger);
  setSharedPathResolver(resolver);
});

afterAll(() => {
  resetSharedPathResolver();
  fx.cleanup();
});

function text(r: any): string { return String(r?.content?.[0]?.text ?? ''); }
function isErrorRes(r: any): boolean { return Boolean(r?.isError); }
function sessId(): string { return `sess_${'a'.repeat(12)}`; }

describe('TC-314 — sandbox_run (path argument `file`, pre-mount resolution)', () => {
  it('S1 (AC1): file + base_dir → executor receives the resolved host path', async () => {
    const { run, stubManager } = sandboxHandler();
    await run({ file: 'script.py', runtime: 'python', sessionId: sessId(), base_dir: fx.wtB });
    expect((stubManager.execute as any).mock.calls[0][1]).toContain(path.join(fx.wtB, 'script.py'));
  });
});

describe('TC-314 — full matrix', () => {
  it('S2 (AC2): unregistered root → PATH_REJECTED..., zero execution (BR-23)', async () => {
    const { run, stubManager } = sandboxHandler();
    const r = await run({ file: 'script.py', runtime: 'python', sessionId: sessId(), base_dir: fx.wtUnreg });
    expect(isErrorRes(r)).toBe(true);
    expect(text(r)).toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(text(r)).toContain(ALLOWLIST_MSG);
    expect(stubManager.calls()).toHaveLength(0);
  });

  it('S3 (AC3): base_dir omitted → sandbox-internal file semantics unchanged', async () => {
    const { run, stubManager } = sandboxHandler();
    await run({ file: 'script.py', runtime: 'python', sessionId: sessId() });
    expect((stubManager.execute as any).mock.calls[0][1]).toContain('script.py');
  });

  it('S4/S5 (AC4): absolute outside + ../ traversal rejected, no execution', async () => {
    const { run, stubManager } = sandboxHandler();
    const r = await run({ file: path.join(fx.outside, 'evil.py'), runtime: 'python', sessionId: sessId(), base_dir: fx.wtB });
    expect(text(r)).toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    const r2 = await run({ file: '../../../outside/evil.py', runtime: 'sh', sessionId: sessId(), base_dir: fx.wtB });
    expect(text(r2)).toContain(CONTAINMENT_MSG);
    expect(stubManager.calls()).toHaveLength(0);
  });
});

/** Sandbox fixture — executor stub records every executed command. */
function sandboxHandler() {
  const commands: string[] = [];
  const stubManager = {
    execute: vi.fn(async (_s: string, command: string) => {
      commands.push(command);
      return { exitCode: 0, stdout: 'ran', stderr: '', durationMs: 1 };
    }),
  };
  const config = { commandTimeoutDefault: 5 } as never;
  const handlers = createSandboxHandlers(stubManager as unknown as never, config, silentLogger(), resolver);
  return {
    run: handlers.get('sandbox_run')!,
    stubManager: {
      execute: stubManager.execute,
      calls: () => commands,
    },
  };
}
