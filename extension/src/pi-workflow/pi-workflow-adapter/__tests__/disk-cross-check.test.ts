/**
 * SA4E-445 fix #7 — tests for disk cross-check of file paths and line counts.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { crossCheckAndAnnotate, verifyFileOnDisk, extractFileLineClaims } from '../disk-cross-check.js';

let tmpDir: string;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'disk-cross-check-'));
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('disk-cross-check', () => {
  it('verifyFileOnDisk: file exists with correct line count → verified', () => {
    const file = path.join(tmpDir, 'test.ts');
    fs.writeFileSync(file, 'line 1\nline 2\nline 3\n', 'utf8'); // 3 lines
    const result = verifyFileOnDisk(tmpDir, 'test.ts', 3);
    expect(result.verified).toBe(true);
    expect(result.warning).toBeUndefined();
  });

  it('verifyFileOnDisk: file exists but wrong line count → warning', () => {
    const file = path.join(tmpDir, 'test.ts');
    fs.writeFileSync(file, 'line 1\nline 2\n', 'utf8'); // 2 lines
    const result = verifyFileOnDisk(tmpDir, 'test.ts', 5);
    expect(result.verified).toBe(false);
    expect(result.warning).toContain('[UNVERIFIED: disk has 2 lines, claimed 5]');
  });

  it('verifyFileOnDisk: file not found → warning', () => {
    const result = verifyFileOnDisk(tmpDir, 'nonexistent.ts', 10);
    expect(result.verified).toBe(false);
    expect(result.warning).toContain('[UNVERIFIED: file not found on disk]');
  });

  it('verifyFileOnDisk: path outside workspace → warning', () => {
    const outside = path.join(os.tmpdir(), 'outside.ts');
    fs.writeFileSync(outside, 'x', 'utf8');
    try {
      const result = verifyFileOnDisk(tmpDir, outside, 1);
      expect(result.verified).toBe(false);
      expect(result.warning).toContain('[UNVERIFIED: path outside workspace]');
    } finally {
      fs.rmSync(outside, { force: true });
    }
  });

  it('extractFileLineClaims: finds file:line references', () => {
    const text = 'Found issue in src/main.ts:42 and src/utils.ts:100';
    const claims = extractFileLineClaims(text);
    expect(claims).toHaveLength(2);
    expect(claims[0]).toEqual({ filePath: 'src/main.ts', line: 42 });
    expect(claims[1]).toEqual({ filePath: 'src/utils.ts', line: 100 });
  });

  it('extractFileLineClaims: finds file (N lines) patterns', () => {
    const text = 'src/a.ts (123 lines)\nsrc/b.ts - 456 lines';
    const claims = extractFileLineClaims(text);
    expect(claims.length).toBeGreaterThanOrEqual(2);
    const a = claims.find(c => c.filePath === 'src/a.ts');
    const b = claims.find(c => c.filePath === 'src/b.ts');
    expect(a?.claimedLines).toBe(123);
    expect(b?.claimedLines).toBe(456);
  });

  it('extractFileLineClaims: finds markdown table rows', () => {
    const text = '| File | Lines |\n|------|-------|\n| src/a.ts | 100 lines |\n| src/b.ts | 200 lines |';
    const claims = extractFileLineClaims(text);
    expect(claims.length).toBeGreaterThanOrEqual(2);
  });

  it('crossCheckAndAnnotate: appends warnings for wrong line counts', () => {
    const file = path.join(tmpDir, 'test.ts');
    fs.writeFileSync(file, 'line 1\nline 2\n', 'utf8'); // 2 lines

    const text = 'Reviewed src/test.ts (5 lines)';
    const result = crossCheckAndAnnotate(tmpDir, text);
    expect(result).toContain('[UNVERIFIED: disk has 2 lines, claimed 5]');
    expect(result).toContain('src/test.ts');
  });

  it('crossCheckAndAnnotate: appends warnings for non-existent files', () => {
    const text = 'Reviewed src/missing.ts (10 lines)';
    const result = crossCheckAndAnnotate(tmpDir, text);
    expect(result).toContain('[UNVERIFIED: file not found on disk]');
    expect(result).toContain('src/missing.ts');
  });

  it('crossCheckAndAnnotate: no warnings when all correct', () => {
    const file = path.join(tmpDir, 'correct.ts');
    fs.writeFileSync(file, 'l1\nl2\nl3\n', 'utf8'); // 3 lines

    const text = 'Reviewed correct.ts (3 lines)';
    const result = crossCheckAndAnnotate(tmpDir, text);
    expect(result).toBe(text); // no warnings appended
  });

  it('crossCheckAndAnnotate: verifies specific line references', () => {
    const file = path.join(tmpDir, 'lines.ts');
    fs.writeFileSync(file, 'l1\nl2\n', 'utf8'); // 2 lines

    const text = 'Checked lines.ts:5'; // claims line 5 exists
    const result = crossCheckAndAnnotate(tmpDir, text);
    expect(result).toContain('[UNVERIFIED: disk has 2 lines, claimed line 5]');
  });

  it('crossCheckAndAnnotate: deduplicates warnings for same file', () => {
    const file = path.join(tmpDir, 'dup.ts');
    fs.writeFileSync(file, 'l1\n', 'utf8'); // 1 line

    const text = 'dup.ts (5 lines)\ndup.ts (10 lines)';
    const result = crossCheckAndAnnotate(tmpDir, text);
    // Should only have one warning for dup.ts in the warning block
    const warningBlock = result.split('**Disk Cross-Check Warnings:**')[1] || '';
    const warningLines = warningBlock.split('\n').filter(l => l.includes('dup.ts') && l.trim().startsWith('-'));
    expect(warningLines.length).toBe(1);
  });

  // SA4E-445 Contract C — FUTURE-PLAN GUARD: a file announced as a PLAN does
  // not exist YET BY DESIGN; it must never be labeled a false claim.
  it('extractFileLineClaims: SKIPS "will create <file>" plan items', () => {
    const claims = extractFileLineClaims('Next we will create drawio-routing.ts with ~120 lines');
    expect(claims).toEqual([]);
  });

  it('extractFileLineClaims: SKIPS Vietnamese plan items ("sẽ tạo")', () => {
    const claims = extractFileLineClaims('Bước tiếp theo: sẽ tạo file memory-router.ts');
    expect(claims).toEqual([]);
  });

  it('extractFileLineClaims: SKIPS a plan table row ("| will create x.ts | new |")', () => {
    const claims = extractFileLineClaims('| File | Status |\n|---|---|\n| will create planned-module.ts | new |');
    expect(claims).toEqual([]);
  });

  it('extractFileLineClaims: STILL verifies existing files (guard does not over-block)', () => {
    const claims = extractFileLineClaims('Reviewed coordinator-tool-gate.ts:42 and found the bug');
    expect(claims).toHaveLength(1);
    expect(claims[0].filePath).toBe('coordinator-tool-gate.ts');
    expect(claims[0].line).toBe(42);
  });

  it('crossCheckAndAnnotate: plan item gets NO [UNVERIFIED] label', () => {
    const text = '## Plan\nWe will create new-service.ts and add ~200 lines.';
    const result = crossCheckAndAnnotate(tmpDir, text);
    expect(result).not.toContain('[UNVERIFIED');
    expect(result).not.toContain('FALSE claim');
  });

  it('extractFileLineClaims: SKIPS "will create FILE X.ts (N lines)" (filler word between verb and ref)', () => {
    // The task's own example — "file" sits between the verb and the reference.
    const claims = extractFileLineClaims('I will create file drawio-routing.ts (499 lines) for the router.');
    expect(claims.find(c => c.filePath.includes('drawio-routing'))).toBeUndefined();
  });

  it('extractFileLineClaims: SKIPS a "**Planned files:**" table row (header announcement)', () => {
    const text = '**Planned files:**\n| File | LOC |\n|------|-----|\n| drawio-routing.ts | 499 |';
    const claims = extractFileLineClaims(text);
    expect(claims.find(c => c.filePath.includes('drawio-routing'))).toBeUndefined();
  });

  it('crossCheckAndAnnotate: plan item silent WHILE an asserted-missing file still warns', () => {
    const text = [
      'I will create file drawio-routing.ts (499 lines) for the router.',
      'Reviewed missing-real.ts (10 lines) — it has a bug.',
    ].join('\n');
    const result = crossCheckAndAnnotate(tmpDir, text);
    const warningBlock = result.split('**Disk Cross-Check Warnings:**')[1] || '';
    expect(warningBlock).not.toContain('drawio-routing.ts'); // plan item: NO warning
    expect(warningBlock).toContain('[UNVERIFIED: file not found on disk]'); // asserted-missing: warned
    expect(warningBlock).toContain('missing-real.ts');
  });
});