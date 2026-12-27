/**
 * SA4E-445 — an empty get_file_skeleton result tells the model what to do.
 *
 * Live (Antigravity session 01a2a83a): four `.java` files returned
 * `[FOUND 0 SKELETON LINES]` with isError:false and no hint.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createToolFeedbackExtension } from '../tool-feedback-extension.js';

const ENGINE_EMPTY = '{"content":[{"type":"text","text":"[FOUND 0 SKELETON LINES | BUDGET_USED: 0 tokens]\\n[RESULT_ID: x | TRUNCATED: false | TOKENS: 12]"}],"isError":false}';

/** A tool_result handler bound to a tmp workspace holding one Java file. */
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-skel-'));
  fs.mkdirSync(path.join(root, 'core'), { recursive: true });
  fs.writeFileSync(path.join(root, 'core', 'Expression.java'), 'class A {\n}\n');
  const h: Record<string, (e: any) => any> = {};
  createToolFeedbackExtension({ workspaceRoot: root }).factory(
    { on: (ev: string, fn: (e: any) => any) => { h[ev] = fn; return () => {}; } } as never);
  h.agent_start({});
  return (file: string, text = ENGINE_EMPTY) => h.tool_result({
    toolName: 'get_file_skeleton', toolCallId: `c-${file}`, input: { file_path: file },
    content: [{ type: 'text', text }], isError: false,
  });
}

describe('SA4E-445 empty get_file_skeleton', () => {
  it('existing file → says it exists, engine has no skeleton, use read_code_block', () => {
    const patch = setup()('core/Expression.java');
    const text = patch.content[0].text as string;
    expect(text).toMatch(/^EMPTY_SKELETON:/);
    expect(text).toContain('exists (3 lines)');
    expect(text).toContain('read_code_block');
    expect(patch.isError).toBeUndefined(); // never trips REPETITIVE_TOOL_FAILURE
  });

  it('missing file → says it was not found', () => {
    expect(setup()('core/Ghost.java').content[0].text).toContain('was NOT found');
  });

  it('a non-empty skeleton passes through untouched', () => {
    const patch = setup()('core/Expression.java', '[FOUND 4 SKELETON LINES]\nclass A');
    expect(patch?.content?.[0]?.text ?? '').not.toContain('EMPTY_SKELETON');
  });
});
