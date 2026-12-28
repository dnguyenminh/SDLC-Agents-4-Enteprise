/**
 * Unit tests for client-side workspace write containment & nested subdirectory creation.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SandboxViolationError } from '../../sandbox/client-sandbox-constants.js';
import { atomicWriteLocalFile, resolveContainedWriteTarget } from '../local-write-containment.js';

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function mkDir(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(d);
  return d;
}

describe('local-write-containment (client-side write/edit security)', () => {
  it('allows nested non-existent subdirectories inside workspace after ancestor realpath check', async () => {
    const ws = mkDir('lwc-ws-');
    const target = resolveContainedWriteTarget(ws, 'documents/SA4E-500/diagrams/flow.drawio');
    expect(target.relPath).toBe('documents/SA4E-500/diagrams/flow.drawio');
    await atomicWriteLocalFile(target.absPath, '<mxfile/>');
    expect(fs.readFileSync(target.absPath, 'utf8')).toBe('<mxfile/>');
  });

  it('rejects path traversal, root overwrite, and UNC paths', () => {
    const ws = mkDir('lwc-ws-');
    expect(() => resolveContainedWriteTarget(ws, '../escape.ts')).toThrow(SandboxViolationError);
    expect(() => resolveContainedWriteTarget(ws, '.')).toThrow(SandboxViolationError);
    expect(() => resolveContainedWriteTarget(ws, '\\\\evil\\share\\file.ts')).toThrow(SandboxViolationError);
  });

  it('rejects nested subdirectory creation under an escaping junction/symlink ancestor', () => {
    const ws = mkDir('lwc-ws-');
    const outside = mkDir('lwc-out-');
    const linkDir = path.join(ws, 'linked-out');
    let linked = false;
    try {
      fs.symlinkSync(outside, linkDir, 'junction');
      linked = true;
    } catch { /* OS sandbox disallows junctions — skip */ }
    if (!linked) return;
    expect(() => resolveContainedWriteTarget(ws, 'linked-out/new-sub/leak.md')).toThrow(/SYMLINK_ESCAPE_FORBIDDEN/);
    expect(fs.existsSync(path.join(outside, 'new-sub'))).toBe(false);
  });
});
