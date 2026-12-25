import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveExecutableForPlatform, runSandboxLocal } from '../client-sandbox-execution.js';

const origPath = process.env.PATH;
const origPathext = process.env.PATHEXT;
let tmpDir: string | undefined;

afterEach(() => {
  process.env.PATH = origPath;
  process.env.PATHEXT = origPathext;
  if (tmpDir) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    tmpDir = undefined;
  }
});

describe('client-sandbox-execution root-cause fixes', () => {
  it('prefers .exe over an earlier .cmd shim on win32 PATH', () => {
    if (process.platform !== 'win32') return;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-shim-'));
    const shimDir = path.join(tmpDir, 'shims');
    const realDir = path.join(tmpDir, 'real');
    fs.mkdirSync(shimDir);
    fs.mkdirSync(realDir);
    const cmdPath = path.join(shimDir, 'fakepy.cmd');
    const exePath = path.join(realDir, 'fakepy.exe');
    fs.writeFileSync(cmdPath, '@echo off\r\n');
    fs.writeFileSync(exePath, '');
    process.env.PATH = `${shimDir}${path.delimiter}${realDir}`;
    process.env.PATHEXT = '.COM;.EXE;.BAT;.CMD';
    expect(resolveExecutableForPlatform('fakepy').toLowerCase()).toBe(exePath.toLowerCase());
  });

  it('falls back to .cmd shim when no .exe/.com exists on win32 PATH', () => {
    if (process.platform !== 'win32') return;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-shim-'));
    const shimDir = path.join(tmpDir, 'shims');
    fs.mkdirSync(shimDir);
    const cmdPath = path.join(shimDir, 'onlycmd.cmd');
    fs.writeFileSync(cmdPath, '@echo off\r\n');
    process.env.PATH = shimDir;
    process.env.PATHEXT = '.COM;.EXE;.BAT;.CMD';
    expect(resolveExecutableForPlatform('onlycmd').toLowerCase()).toBe(cmdPath.toLowerCase());
  });

  it('does not double the error-code prefix in stderr for SandboxViolationError', async () => {
    const res = await runSandboxLocal('python', ['-c', 'print(1)'], process.cwd(), 5000);
    expect(res.isPolicyError).toBe(true);
    expect(res.stderr).toMatch(/^DANGEROUS_ARG_FORBIDDEN: /);
    expect(res.stderr).not.toContain('DANGEROUS_ARG_FORBIDDEN: DANGEROUS_ARG_FORBIDDEN:');
  });
});
