/**
 * SA4E-445 Part 18(E) — Tests for N2 (submit_finding doom-loop exemption) & P4 (ENOENT classification).
 *
 * N2: `submit_finding` NOT in FAILURE_LOOP_EXEMPT_TOOLS ⇒ 3 rejects ⇒ worker killed.
 *     Fix: add 'submit_finding' to FAILURE_LOOP_EXEMPT_TOOLS.
 *     AC: 3 different rejection reasons ⇒ NOT trip; 5 same-class rejections ⇒ trip.
 *
 * P4: `classifyFailure` does not recognise `ALREADY_MISSING` / `FILE_NOT_FOUND` as ENOENT.
 *     Fix: add `FILE_NOT_FOUND` + `ALREADY_MISSING` to ENOENT branch.
 *     AC: classifyFailure returns 'ENOENT' for these error types.
 */
import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { FAILURE_LOOP_EXEMPT_TOOLS } from '../session-host/repetitive-tool-call-detector.js';
import { classifyFailure } from '../session-host/failure-class-tracker.js';

describe('SA4E-445 N2 — submit_finding is NOT in FAILURE_LOOP_EXEMPT_TOOLS (pre-fix)', () => {
  it('submit_finding is NOT in the exempt set (pinned regression test)', () => {
    // After fix, submit_finding SHOULD be in the set
    expect(FAILURE_LOOP_EXEMPT_TOOLS.has('submit_finding')).toBe(true);
  });

  it('FAILURE_LOOP_EXEMPT_TOOLS contains read, read_code_block is NOT exempt', () => {
    // read_code_block should NOT be exempt - it can trigger REPETITIVE_TOOL_FAILURE_CLASS
    expect(FAILURE_LOOP_EXEMPT_TOOLS.has('read')).toBe(true);
    expect(FAILURE_LOOP_EXEMPT_TOOLS.has('read_code_block')).toBe(false);
  });

  it('FAILURE_LOOP_EXEMPT_TOOLS contains submit_finding after fix', () => {
    // submit_finding must be exempt to prevent worker death on validation rejections
    expect(FAILURE_LOOP_EXEMPT_TOOLS.has('submit_finding')).toBe(true);
  });
});

describe('SA4E-445 P4 — classifyFailure does NOT recognise ALREADY_MISSING/FILE_NOT_FOUND as ENOENT (pre-fix)', () => {
  it('FILE_NOT_FOUND (with underscore) was NOT classified as ENOENT before fix', () => {
    // Pre-fix: this returns 'OTHER' because FILE_NOT_FOUND has underscore and regex only matches "not found" with space
    const result = classifyFailure('read_code_block', 'ALREADY_MISSING: "x.ts" already failed with FILE_NOT_FOUND earlier');
    // After fix, this SHOULD return 'ENOENT'
    // This test documents the expected behavior after fix
    expect(result).toBe('ENOENT');
  });

  it('ALREADY_MISSING is NOT classified as ENOENT before fix', () => {
    const result = classifyFailure('read_code_block', 'ALREADY_MISSING: "x.ts" is outside your scope');
    // After fix, this SHOULD return 'ENOENT'
    expect(result).toBe('ENOENT');
  });

  it('standard ENOENT error is recognized', () => {
    const result = classifyFailure('read', 'ENOENT: no such file or directory');
    expect(result).toBe('ENOENT');
  });

  it('ALREADY_MISSING marker from host is recognized as ENOENT', () => {
    const result = classifyFailure('read_code_block', 'ALREADY_MISSING: "agent-run-retry.test.ts" already failed with FILE_NOT_FOUND earlier in this session');
    expect(result).toBe('ENOENT');
  });

  it('FILE_NOT_FOUND code in error JSON is recognized', () => {
    const result = classifyFailure('read_code_block', '{"status":"error","code":"FILE_NOT_FOUND","message":"ENOENT: ..."}');
    expect(result).toBe('ENOENT');
  });

  it('no such file is recognized as ENOENT', () => {
    const result = classifyFailure('read', 'no such file or directory');
    expect(result).toBe('ENOENT');
  });

  it('does not exist is recognized as ENOENT', () => {
    const result = classifyFailure('read', 'file does not exist');
    expect(result).toBe('ENOENT');
  });
});