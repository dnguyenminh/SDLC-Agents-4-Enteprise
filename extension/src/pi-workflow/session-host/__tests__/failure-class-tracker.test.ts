/** A3: same-tool same-error-class failure tracker. */
import { describe, it, expect } from 'vitest';
import {
  classifyFailure, FailureClassTracker, SAME_CLASS_FAILURE_LIMIT, BLOCKED_LS_FIRST_LIMIT, resultToText,
} from '../failure-class-tracker.js';

const enoent = (p: string) => `ENOENT: no such file or directory, access '${p}'`;

describe('classifyFailure', () => {
  it('classifies common error texts', () => {
    expect(classifyFailure('read', enoent('/a'))).toBe('ENOENT');
    expect(classifyFailure('read', 'EACCES: permission denied')).toBe('PERMISSION');
    expect(classifyFailure('read', 'request timed out')).toBe('TIMEOUT');
    expect(classifyFailure('read', 'weird')).toBe('OTHER');
    expect(classifyFailure('read', '2 reads in /d failed with ENOENT. Run ls on /d first')).toBe('BLOCKED_LS_FIRST');
  });
  it('resultToText flattens content parts and strings', () => {
    expect(resultToText({ content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] })).toBe('a\nb');
    expect(resultToText('plain')).toBe('plain');
    expect(resultToText(undefined)).toBe('');
  });
});

describe('FailureClassTracker', () => {
  it('trips after the limit of same-class failures with different args', () => {
    const t = new FailureClassTracker();
    let v = { trip: false, count: 0 };
    for (let i = 0; i < SAME_CLASS_FAILURE_LIMIT; i++) v = t.observe('read', true, enoent(`/p${i}`));
    expect(v.trip).toBe(true);
  });
  it('a success of the same tool resets the streak', () => {
    const t = new FailureClassTracker();
    for (let i = 0; i < SAME_CLASS_FAILURE_LIMIT - 1; i++) t.observe('read', true, enoent('/p'));
    t.observe('read', false, 'ok');
    expect(t.observe('read', true, enoent('/p')).count).toBe(1);
  });
  it('a different class restarts the count', () => {
    const t = new FailureClassTracker();
    t.observe('read', true, enoent('/p'));
    t.observe('read', true, enoent('/q'));
    expect(t.observe('read', true, 'EACCES denied').count).toBe(1);
  });
  it('BLOCKED_LS_FIRST uses the lower limit', () => {
    const t = new FailureClassTracker();
    let v = { trip: false, count: 0 };
    for (let i = 0; i < BLOCKED_LS_FIRST_LIMIT; i++) v = t.observe('read', true, 'x failed with ENOENT. Run ls on /d first');
    expect(v.trip).toBe(true);
  });
});
