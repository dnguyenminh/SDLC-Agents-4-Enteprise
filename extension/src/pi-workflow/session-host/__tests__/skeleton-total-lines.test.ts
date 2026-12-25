import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { skeletonResultPatch, skeletonTotalLinesPatch } from '../empty-skeleton-patch.js';
import type { FeedbackResultEvent } from '../models/tool-feedback.js';

let tmpDir: string;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skel-lines-')); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

function makeEvent(filePath: string, text: string, isError = false, toolName = 'get_file_skeleton'): FeedbackResultEvent {
  return {
    toolName,
    toolCallId: 'tc-1',
    input: { file_path: filePath },
    content: [{ type: 'text', text }],
    isError,
  };
}

describe('skeletonTotalLinesPatch / skeletonResultPatch', () => {
  it('appends [file totalLines: N] to a non-empty skeleton', () => {
    const file = path.join(tmpDir, 'Sample.java');
    fs.writeFileSync(file, 'a\nb\nc\nd\ne');
    const patch = skeletonResultPatch(tmpDir, makeEvent('Sample.java', 'class Sample {}'));
    expect(patch?.content[0]?.text).toBe('class Sample {}\n[file totalLines: 5]');
  });

  it('does not double-append when totalLines is already present', () => {
    const file = path.join(tmpDir, 'Sample.java');
    fs.writeFileSync(file, 'a\nb\nc');
    const patch = skeletonTotalLinesPatch(tmpDir, makeEvent('Sample.java', 'class Sample {}\n[file totalLines: 3]'));
    expect(patch).toBeUndefined();
  });

  it('fails open when file does not exist', () => {
    const patch = skeletonTotalLinesPatch(tmpDir, makeEvent('Missing.java', 'class Missing {}'));
    expect(patch).toBeUndefined();
  });

  it('delegates empty skeletons to emptySkeletonPatch guidance', () => {
    const file = path.join(tmpDir, 'Empty.java');
    fs.writeFileSync(file, 'x\ny\nz');
    const patch = skeletonResultPatch(tmpDir, makeEvent('Empty.java', '[FOUND 0 SKELETON LINES | BUDGET_USED: 0 tokens]'));
    expect(patch?.content[0]?.text).toContain('EMPTY_SKELETON:');
    expect(patch?.content[0]?.text).toContain('3 lines');
  });

  it('ignores non-skeleton tools and error results', () => {
    const file = path.join(tmpDir, 'Sample.java');
    fs.writeFileSync(file, 'a\nb');
    expect(skeletonResultPatch(tmpDir, makeEvent('Sample.java', 'hi', true))).toBeUndefined();
    expect(skeletonResultPatch(tmpDir, makeEvent('Sample.java', 'hi', false, 'read'))).toBeUndefined();
  });
});
