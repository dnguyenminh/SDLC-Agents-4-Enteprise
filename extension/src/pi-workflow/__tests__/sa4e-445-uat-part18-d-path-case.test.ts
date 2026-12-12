/**
 * SA4E-445 lane D — JJ34 (P2): tool paths are canonicalised to the REAL
 * on-disk letter case (fs.realpathSync.native) so ledger/citation paths exist
 * on Linux/CI/git. Deterministic on Windows AND on case-sensitive FS: the
 * expectations branch on a runtime case-sensitivity probe, never on platform.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { canonicalizePathCase, PathCaseTracker } from '../session-host/path-case.js';
import { createToolFeedbackExtension } from '../session-host/tool-feedback-extension.js';

let root: string;
let caseInsensitive: boolean;

/** Runtime probe: does the FS resolve a wrong-case name to the real file? */
function probeCaseSensitivity(): boolean {
  fs.writeFileSync(path.join(root, 'CaseProbe.ts'), 'x');
  return fs.existsSync(path.join(root, 'caseprobe.ts'));
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'd-pc-'));
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'ExpressionParser.ts'), 'export {};\n');
  caseInsensitive = probeCaseSensitivity();
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('JJ34 — canonicalizePathCase', () => {
  it('correct-case path is returned unchanged (both FS kinds)', () => {
    expect(canonicalizePathCase(root, 'src/ExpressionParser.ts')).toBe('src/ExpressionParser.ts');
  });
  it('wrong-case path ⇒ real on-disk name on case-insensitive FS, raw on case-sensitive FS', () => {
    const raw = 'src/expressionparser.ts';
    const got = canonicalizePathCase(root, raw);
    // STC: JJ34 AC — trên Windows trả về tên thật trên đĩa; trên FS phân biệt hoa/thường trả raw
    expect(got).toBe(caseInsensitive ? 'src/ExpressionParser.ts' : raw);
  });
  it('absolute paths and missing paths are left to sanitizeToolPath / unchanged', () => {
    const abs = path.join(root, 'src', 'ExpressionParser.ts');
    expect(canonicalizePathCase(root, abs)).toBe(abs);
    expect(canonicalizePathCase(root, 'src/does-not-exist.ts')).toBe('src/does-not-exist.ts');
  });
  it('PathCaseTracker emits the hint at most once per call', () => {
    const t = new PathCaseTracker(root);
    const raw = 'src/expressionparser.ts';
    const normalized = t.normalize(raw, 'call-1');
    if (caseInsensitive) {
      expect(normalized).toBe('src/ExpressionParser.ts');
      expect(t.hintFor('call-1')).toContain('path normalized to src/ExpressionParser.ts');
      expect(t.hintFor('call-1')).toBeUndefined(); // consumed
    } else {
      expect(normalized).toBe(raw);
      expect(t.hintFor('call-1')).toBeUndefined();
    }
  });
});

describe('JJ34 — wired into the tool-feedback extension', () => {
  it('tool_call rewrites the input path to the real case and tool_result carries the hint', () => {
    const h: Record<string, (e: any) => any> = {};
    const ext = createToolFeedbackExtension({ workspaceRoot: root });
    ext.factory({ on: (ev: string, fn: (e: any) => any) => { h[ev] = fn; return () => {}; } } as never);
    h.agent_start({});
    const raw = 'src/expressionparser.ts';
    const callEvt = { toolName: 'read_code_block', toolCallId: 'jj34-1', input: { file_path: raw } };
    expect(h.tool_call(callEvt)).toBeUndefined(); // in scope-free session, no block
    if (caseInsensitive) {
      // STC: JJ34 AC — tool result và ledger dùng tên đúng chữ
      expect(callEvt.input.file_path).toBe('src/ExpressionParser.ts');
      const r = h.tool_result({
        type: 'tool_result', toolName: 'read_code_block', toolCallId: 'jj34-1',
        input: callEvt.input, isError: false, content: [{ type: 'text', text: 'content' }],
      });
      const text = r.content.map((c: any) => c.text ?? '').join('');
      expect(text).toContain('path normalized to src/ExpressionParser.ts');
    } else {
      expect(callEvt.input.file_path).toBe(raw);
    }
  });
});
