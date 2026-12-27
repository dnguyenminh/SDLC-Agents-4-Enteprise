/**
 * H9: replacing the latest controller through the `value` setter must keep the
 * scope's tab tag — an untagged scope was aborted by a cancel from ANY tab.
 */
import { describe, it, expect } from 'vitest';
import { TurnAbortRegistry } from '../adapter-turn-abort.js';

describe('TurnAbortRegistry value setter', () => {
  it('keeps the tab tag, so a cancel from another tab does not abort it', () => {
    const reg = new TurnAbortRegistry();
    reg.begin('tab-A');
    const replacement = new AbortController();
    reg.value = replacement;
    expect(reg.cancel('tab-B')).toBe(false);
    expect(replacement.signal.aborted).toBe(false);
    expect(reg.cancel('tab-A')).toBe(true);
    expect(replacement.signal.aborted).toBe(true);
  });
  it('setting undefined drops the latest scope', () => {
    const reg = new TurnAbortRegistry();
    reg.begin('tab-A');
    reg.value = undefined;
    expect(reg.value).toBeUndefined();
  });
});
