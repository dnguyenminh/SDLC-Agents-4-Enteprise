/**
 * SA4E-454 — the dynamic threshold rules of the short-cycle detector, split
 * out of assistant-repetition-monitor.test.ts for the ≤200-line file gate.
 */
import { describe, it, expect } from 'vitest';
import {
  AssistantRepetitionMonitor,
  detectShortCycle,
  findShortCycleUnit,
} from '../assistant-repetition-monitor.js';

describe('Dynamic threshold for word units (L >= 3) vs short punctuation (L <= 2)', () => {
  it('detects word loops (L >= 3) like STATUS at exactly 5 repetitions', () => {
    const tail4 = 'and check ' + 'STATUS '.repeat(4);
    const tail5 = 'and check ' + 'STATUS '.repeat(5);
    expect(detectShortCycle(tail4)).toBe(false);
    expect(detectShortCycle(tail5)).toBe(true);
    expect(findShortCycleUnit(tail5)).toBe('STATUS ');
  });

  it('detects check and file: word units at 5 repetitions', () => {
    expect(detectShortCycle('prefix ' + 'check '.repeat(5))).toBe(true);
    expect(findShortCycleUnit('prefix ' + 'check '.repeat(5))).toBe('check ');
    expect(detectShortCycle('prefix ' + 'file: '.repeat(5))).toBe(true);
    expect(findShortCycleUnit('prefix ' + 'file: '.repeat(5))).toBe('file: ');
  });

  it('keeps minRepeats=15 for short punctuation units (L <= 2) to prevent false positives', () => {
    expect(detectShortCycle('prefix ' + '.\n'.repeat(5))).toBe(false);
    expect(detectShortCycle('prefix ' + '.\n'.repeat(14))).toBe(false);
    expect(detectShortCycle('prefix ' + '.\n'.repeat(15))).toBe(true);
    expect(findShortCycleUnit('prefix ' + '.\n'.repeat(14))).toBeNull();
    expect(findShortCycleUnit('prefix ' + '.\n'.repeat(15))).toBe('.\n');

    expect(detectShortCycle('prefix ' + '. '.repeat(5))).toBe(false);
    expect(detectShortCycle('prefix ' + '. '.repeat(14))).toBe(false);
    expect(detectShortCycle('prefix ' + '. '.repeat(15))).toBe(true);
  });

  it('trips AssistantRepetitionMonitor.push() immediately at 5th word repeat', () => {
    const monitor = new AssistantRepetitionMonitor();
    monitor.push('and check ');
    expect(monitor.push('STATUS ')).toBe(false);
    expect(monitor.push('STATUS ')).toBe(false);
    expect(monitor.push('STATUS ')).toBe(false);
    expect(monitor.push('STATUS ')).toBe(false);
    expect(monitor.push('STATUS ')).toBe(true);
  });

  it('uniqueTail recovers the coherent prefix before the word loop', () => {
    const monitor = new AssistantRepetitionMonitor();
    monitor.push('and check ');
    for (let i = 0; i < 5; i++) monitor.push('STATUS ');
    expect(monitor.uniqueTail(500)).toBe('and check ');
  });
});
