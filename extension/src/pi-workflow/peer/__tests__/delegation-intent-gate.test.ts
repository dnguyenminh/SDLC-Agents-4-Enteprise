/**
 * SA4E-454 — the DETERMINISTIC intent pre-filter of the auto-delegation.
 *
 * The Harness v2 enables the auto-delegation at EVERY context window, so the
 * gate must fire ONLY on a task that carries a coordination / review / audit /
 * multi-scope intent. A plain Q&A goes straight to Direct Mode (0 ms).
 */
import { describe, it, expect } from 'vitest';
import { needsDelegationCheck } from '../delegation-intent-gate.js';

describe('SA4E-454 delegation-intent-gate — the Q&A stays Direct', () => {
  it('a pattern explanation is NOT a delegation intent', () => {
    expect(needsDelegationCheck('giải thích pattern Observer')).toBe(false);
    expect(needsDelegationCheck('Observer pattern hoạt động thế nào?')).toBe(false);
  });

  it('a greeting / a one-line question is NOT a delegation intent', () => {
    expect(needsDelegationCheck('chào bạn')).toBe(false);
    expect(needsDelegationCheck('hi')).toBe(false);
    expect(needsDelegationCheck('hỏi 1 câu về cache')).toBe(false);
  });

  it('an empty task is NOT a delegation intent', () => {
    expect(needsDelegationCheck('')).toBe(false);
    expect(needsDelegationCheck('   ')).toBe(false);
  });

  it('a BARE "review" (no multi-scope) is NOT a delegation intent', () => {
    expect(needsDelegationCheck('review')).toBe(false);
    expect(needsDelegationCheck('review code này')).toBe(false);
  });

  it('a single-scope question about a bug is NOT a delegation intent', () => {
    expect(needsDelegationCheck('code này có bug không?')).toBe(false);
    expect(needsDelegationCheck('audit là gì?')).toBe(false);
  });
});

describe('SA4E-454 delegation-intent-gate — the coordination / review intent', () => {
  it('a coordination request IS a delegation intent', () => {
    expect(needsDelegationCheck('phối hợp team review toàn bộ backend')).toBe(true);
    expect(needsDelegationCheck('chạy song song 3 worker')).toBe(true);
    expect(needsDelegationCheck('parallel review the modules')).toBe(true);
  });

  it('a wide review / audit IS a delegation intent', () => {
    expect(needsDelegationCheck('review toàn bộ backend')).toBe(true);
    expect(needsDelegationCheck('audit toàn hệ thống')).toBe(true);
    expect(needsDelegationCheck('quét toàn bộ codebase')).toBe(true);
    expect(needsDelegationCheck('kiểm tra toàn diện')).toBe(true);
  });

  it('a defect hunt across many units IS a delegation intent', () => {
    expect(needsDelegationCheck('tìm lỗi đa phạm vi')).toBe(true);
    expect(needsDelegationCheck('tìm bug trong repo')).toBe(true);
    expect(needsDelegationCheck('fix tất cả lỗi')).toBe(true);
    expect(needsDelegationCheck('đối chiếu kết quả build và test')).toBe(true);
  });

  it('a review of a NAMED unit IS a delegation intent', () => {
    expect(needsDelegationCheck('review module authentication')).toBe(true);
    expect(needsDelegationCheck('tìm lỗi trong backend/src')).toBe(true);
  });
});
