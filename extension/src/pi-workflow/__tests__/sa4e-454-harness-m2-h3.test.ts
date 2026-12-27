/**
 * SA4E-454 M2 (bit H3) — the command-exec recording, the schema backward
 * compatibility and the Execution Proof Gate unit suite.
 *
 * The schema change is proven BACKWARD COMPATIBLE (an old entry without
 * `command`/`exitCode` still validates) and the observe wiring records the
 * REAL command + exit code of a finished terminal tool call.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LedgerEntrySchema, LedgerFileSchema } from '../peer/models/evidence-ledger.js';
import {
  isTerminalToolName, canonicalCommandTool, buildCommandString, parseExitCode, recordCommandExec,
} from '../peer/evidence-ledger-command.js';
import { recordEvidenceResultBeforeCheckpoint } from '../session-host/evidence-ledger-observe.js';
import { emptyLedger, loadLedger, saveLedger } from '../peer/evidence-ledger.js';
import { downgradeExecutionProof, NO_COMMAND_NOTE, exitCodeNote } from '../peer/report-execution-proof-pass.js';
import type { GuardContext } from '../session-host/repetitive-guard-context.js';

const tmpDirs: string[] = [];

/** A temp workspace with its own .pi sessions tree. */
function makeWorkspace(prefix: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  tmpDirs.push(root);
  return root;
}

/** A GuardContext double bound to ONE workspace + ledger. */
function guardOf(root: string, ledger: ReturnType<typeof emptyLedger>): GuardContext {
  return { ledger, workspaceRoot: root } as unknown as GuardContext;
}

/** The sandbox tool result contract ({details:{exitCode}} + the text prefix). */
function sandboxResult(exitCode: number): unknown {
  return { content: [{ type: 'text', text: `exitCode=${exitCode}` }], details: { ok: true, exitCode } };
}

afterEach(() => {
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

describe('SA4E-454 M2 H3 — the schema is 100% backward compatible', () => {
  it('an OLD entry (no command/exitCode) still validates; a NEW entry parses', () => {
    const old = LedgerEntrySchema.safeParse({
      id: 'e1', tool: 'read', kind: 'file-read', args: {}, symbols: [], found: true, at: '2026-12-12T00:00:00.000Z',
    });
    expect(old.success).toBe(true);
    const fresh = LedgerEntrySchema.safeParse({
      id: 'e2', tool: 'bash', kind: 'command-exec', args: { command: 'npx vitest run' },
      command: 'npx vitest run', exitCode: 1, symbols: [], found: true, at: '2026-12-12T00:00:00.000Z',
    });
    expect(fresh.success).toBe(true);
    const file = LedgerFileSchema.safeParse({
      version: 1, sessionId: 's', workspaceRoot: '/w', updatedAt: '', entries: [], cursor: { findings: [], activeId: null },
    });
    expect(file.success).toBe(true);
  });
});

describe('SA4E-454 M2 H3 — the command-exec recording', () => {
  it('shell aliases map to the canonical terminal tools', () => {
    expect(isTerminalToolName('bash') && isTerminalToolName('powershell') && isTerminalToolName('sandbox_exec')).toBe(true);
    expect(isTerminalToolName('read_code_block')).toBe(false);
    expect(canonicalCommandTool('powershell')).toBe('bash');
    expect(canonicalCommandTool('sandbox_exec')).toBe('bash');
    expect(canonicalCommandTool('run_command')).toBe('run_command');
    expect(canonicalCommandTool('execute_command')).toBe('execute_command');
  });

  it('the command string comes from the REAL args (command, or executable+args)', () => {
    expect(buildCommandString({ command: 'npm test' })).toBe('npm test');
    expect(buildCommandString({ executable: 'npx', args: ['tsc', '--noEmit'] })).toBe('npx tsc --noEmit');
    expect(buildCommandString(undefined)).toBe('{}');
  });

  it('the exit code comes from details, then from the result text; unknown stays UNDEFINED', () => {
    expect(parseExitCode(sandboxResult(3))).toBe(3);
    expect(parseExitCode({ content: [{ type: 'text', text: 'exitCode=7\ncwd=.' }] })).toBe(7);
    expect(parseExitCode({ content: [{ type: 'text', text: 'no code here' }] })).toBeUndefined();
    expect(parseExitCode(undefined)).toBeUndefined();
  });

  it('recordCommandExec stores the entry; a RE-RUN is a DISTINCT entry (no dedupe)', () => {
    const ledger = emptyLedger('s1', '/w');
    const first = recordCommandExec(ledger, 'powershell', { command: 'npx vitest run' }, sandboxResult(1), false);
    const second = recordCommandExec(ledger, 'powershell', { command: 'npx vitest run' }, sandboxResult(0), false);
    expect(first).toMatchObject({ tool: 'bash', kind: 'command-exec', command: 'npx vitest run', exitCode: 1 });
    expect(second).toMatchObject({ tool: 'bash', kind: 'command-exec', exitCode: 0 });
    expect(first!.id).not.toBe(second!.id);
    expect(ledger.entries).toHaveLength(2);
  });

  it('the OBSERVE wiring records a terminal call with its REAL command + exit code', () => {
    const root = makeWorkspace('sa4e454-observe');
    const ledger = emptyLedger('tab-observe', root);
    const ctx = guardOf(root, ledger);
    const terminal = { toolCallId: 'c1', toolName: 'powershell', args: { command: 'npx vitest run' }, result: sandboxResult(0) };
    recordEvidenceResultBeforeCheckpoint(ctx, terminal, 'powershell', { command: 'npx vitest run' }, false);
    expect(ledger.entries.find((e) => e.kind === 'command-exec')).toMatchObject({ tool: 'bash', command: 'npx vitest run', exitCode: 0 });
    expect(loadLedger('tab-observe', root).entries.some((e) => e.kind === 'command-exec')).toBe(true);
    const read = { toolCallId: 'r1', toolName: 'read_code_block', args: { file_path: 'a.ts', start_line: 1, end_line: 5 }, result: 'text' };
    recordEvidenceResultBeforeCheckpoint(ctx, read, 'read_code_block', { file_path: 'a.ts', start_line: 1, end_line: 5 }, false);
    expect(ledger.entries.some((e) => e.kind === 'file-read')).toBe(true);
  });
});

describe('SA4E-454 M2 H3 — the Execution Proof Gate unit', () => {
  it('a success claim with no command gets the UNVERIFIED note; proposals/failures are skipped', () => {
    const root = makeWorkspace('sa4e454-h3-unit');
    const lines = ['- vitest passed, all green.', '- Nên chạy vitest để xác nhận.', '- vitest failed with 3 errors.'];
    const out = [...lines];
    expect(downgradeExecutionProof(lines, out, root, 'session-h3u')).toBe(1);
    expect(out[0]).toContain(NO_COMMAND_NOTE);
    expect(out[1]).toBe(lines[1]);
    expect(out[2]).toBe(lines[2]);
  });

  it('the NEAREST matching command with an exit code decides (re-run success clears it)', () => {
    const root = makeWorkspace('sa4e454-h3-nearest');
    const ledger = emptyLedger('session-nearest', root);
    recordCommandExec(ledger, 'powershell', { command: 'npx vitest run' }, sandboxResult(1), false);
    recordCommandExec(ledger, 'powershell', { command: 'npx vitest run' }, sandboxResult(0), false);
    saveLedger(ledger);
    const lines = ['- vitest passed sau khi sửa.'];
    const out = [...lines];
    expect(downgradeExecutionProof(lines, out, root, 'session-nearest')).toBe(0);
    expect(out[0]).toBe(lines[0]);
    expect(exitCodeNote(1)).toBe('[SYSTEM-CHECK CONTRADICTION — command exited with code 1]');
  });

  it('no sessionId ⇒ the gate never judges', () => {
    const lines = ['- vitest passed, all green.'];
    const out = [...lines];
    expect(downgradeExecutionProof(lines, out, os.tmpdir())).toBe(0);
    expect(out[0]).toBe(lines[0]);
  });
});
