import { describe, it, expect } from 'vitest';
import {
  AssistantRepetitionMonitor,
  detectShortCycle,
  findShortCycleUnit,
} from '../assistant-repetition-monitor.js';

describe('AssistantRepetitionMonitor (v1.53.7 stream breaker)', () => {
  it('trips on the UAT 17/10 degeneration (file-name pair repeated hundreds of times)', () => {
    const monitor = new AssistantRepetitionMonitor();
    const pair =
      'extension/src/panels/plan-canvas/PlanCanvasPanel.test.ts, extension/src/panels/plan-canvas/plan-canvas-renderer.test.ts, ';
    let tripped = false;
    let pushes = 0;
    // The real run emitted ~500 repetitions (~71 KB); the breaker must trip
    // within the first few KB, not after minutes of generation.
    for (let i = 0; i < 600 && !tripped; i++) {
      tripped = monitor.push(pair);
      pushes++;
    }
    expect(tripped).toBe(true);
    expect(pushes * pair.length).toBeLessThan(5_000);
  });

  it('does not trip on varied legitimate content (file lists, prose)', () => {
    const monitor = new AssistantRepetitionMonitor();
    const lines = Array.from(
      { length: 400 },
      (_, i) => `extension/src/modules/module-${i}/handler-${i}.ts — exports ${i} helpers\n`
    );
    for (const line of lines) expect(monitor.push(line)).toBe(false);
  });

  it('handles repetition split across chunk boundaries', () => {
    const monitor = new AssistantRepetitionMonitor({ unitChars: 32, minRepeats: 8 });
    const text = 'abcdefghijklmnopqrstuvwxyz012345'.repeat(50);
    let tripped = false;
    for (let i = 0; i < text.length && !tripped; i += 7) {
      tripped = monitor.push(text.slice(i, i + 7));
    }
    expect(tripped).toBe(true);
  });

  it('keeps only the tail window in memory (bounded cost)', () => {
    const monitor = new AssistantRepetitionMonitor({ windowChars: 1200 });
    for (let i = 0; i < 50; i++) monitor.push('x'.repeat(100) + i);
    expect(monitor.windowLength).toBeLessThanOrEqual(1200);
  });

  it('ignores empty deltas and stays quiet below the minimum size', () => {
    const monitor = new AssistantRepetitionMonitor();
    expect(monitor.push('')).toBe(false);
    expect(monitor.push('short')).toBe(false);
  });

  it('does not trip on a moderately long border run (non-overlapping counting)', () => {
    const monitor = new AssistantRepetitionMonitor();
    // A ~200-char box-drawing border on ONE line is legit output: 200/64 ≈ 3
    // probe hits — far below the 20-repeat threshold.
    expect(monitor.push('─'.repeat(200))).toBe(false);
    expect(monitor.push('\nnext paragraph with real content\n')).toBe(false);
  });
});

describe('Short Cycle Detection (1-8 chars, e.g. .\\n\\n, .\\n, . , )\\n)', () => {
  it('detects short cycles repeating >= 15 times via detectShortCycle', () => {
    expect(detectShortCycle('prefix ' + '.\n\n'.repeat(15))).toBe(true);
    expect(detectShortCycle('prefix ' + '.\n'.repeat(15))).toBe(true);
    expect(detectShortCycle('prefix ' + '. '.repeat(15))).toBe(true);
    expect(detectShortCycle('prefix ' + ')\n'.repeat(15))).toBe(true);
    expect(detectShortCycle('abc' + 'foo\n'.repeat(15))).toBe(true);
    expect(detectShortCycle('prefix ' + '.\n\n'.repeat(10), 10)).toBe(true);
  });

  it('does NOT false-trip on pure newlines (10, 20, 30 newlines) or whitespace', () => {
    // 10, 20, or 30 consecutive newlines must NOT trip detectShortCycle
    expect(detectShortCycle('prefix ' + '\n'.repeat(10))).toBe(false);
    expect(detectShortCycle('prefix ' + '\n'.repeat(20))).toBe(false);
    expect(detectShortCycle('prefix ' + '\n'.repeat(30))).toBe(false);
    expect(detectShortCycle('prefix ' + '\n\n'.repeat(10))).toBe(false);
    expect(detectShortCycle('prefix ' + '\n\n'.repeat(20))).toBe(false);
    expect(detectShortCycle('prefix ' + '\n\n'.repeat(30))).toBe(false);
    expect(detectShortCycle('prefix ' + '\r\n'.repeat(30))).toBe(false);
    expect(detectShortCycle('prefix ' + '   \n'.repeat(20))).toBe(false);
    expect(findShortCycleUnit('prefix ' + '\n'.repeat(30))).toBeNull();
    expect(findShortCycleUnit('prefix ' + '\n\n'.repeat(30))).toBeNull();

    // AssistantRepetitionMonitor.push() must NOT trip on 10, 20, 30 newlines
    const monitor = new AssistantRepetitionMonitor();
    expect(monitor.push('Intro text before newlines\n')).toBe(false);
    expect(monitor.push('\n'.repeat(10))).toBe(false);
    expect(monitor.push('\n'.repeat(20))).toBe(false);
    expect(monitor.push('\n'.repeat(30))).toBe(false);
    expect(monitor.push('\n\n'.repeat(20))).toBe(false);
    expect(monitor.push('\r\n'.repeat(20))).toBe(false);
    expect(monitor.push('Subsequent normal text or tool call payload\n')).toBe(false);
  });

  it('correctly trips monitor on true degenerate loop repeating 20 times (e.g. .\\n\\n)', () => {
    const monitor = new AssistantRepetitionMonitor();
    monitor.push('Starting thought before model degenerated: ');
    let tripped = false;
    for (let i = 0; i < 20 && !tripped; i++) {
      tripped = monitor.push('.\n\n');
    }
    expect(tripped).toBe(true);
    expect(detectShortCycle('prefix ' + '.\n\n'.repeat(20))).toBe(true);
    expect(findShortCycleUnit('prefix ' + '.\n\n'.repeat(20))).toBe('.\n\n');
  });

  it('returns the detected unit string via findShortCycleUnit', () => {
    expect(findShortCycleUnit('hello ' + '.\n\n'.repeat(15))).toBe('.\n\n');
    expect(findShortCycleUnit('hello ' + ')\n'.repeat(15))).toBe(')\n');
    expect(findShortCycleUnit('normal prose without loops')).toBeNull();
  });

  it('does not false-trip on ASCII borders or code indentation', () => {
    expect(detectShortCycle('─'.repeat(200))).toBe(false);
    expect(detectShortCycle('--------------------')).toBe(false);
    expect(detectShortCycle('====================')).toBe(false);
    expect(detectShortCycle('            ')).toBe(false); // 12 spaces indentation
  });

  it('trips push() early on short cycle degeneration (< 100 chars total)', () => {
    const monitor = new AssistantRepetitionMonitor();
    monitor.push('Tôi sẽ tìm kiếm class CoreAgentTools\n');
    let tripped = false;
    for (let i = 0; i < 15 && !tripped; i++) {
      tripped = monitor.push('.\n\n');
    }
    expect(tripped).toBe(true);
    expect(monitor.windowLength).toBeLessThan(150);
  });

  it('uniqueTail strips the short cycle run and returns the coherent prefix', () => {
    const monitor = new AssistantRepetitionMonitor();
    const prefix = 'Tôi sẽ tìm kiếm class CoreAgentTools trong project hiện tại\n';
    monitor.push(prefix);
    for (let i = 0; i < 15; i++) {
      monitor.push('.\n\n');
    }
    expect(monitor.uniqueTail(500)).toBe(prefix);
  });
});

describe('AssistantRepetitionMonitor.uniqueTail (CHAT-LOOP-CONT anchor)', () => {
  const probe = 'peer-runtime-fragment-that-is-exactly-64-chars-long'.padEnd(64, 'x');

  it('returns the coherent text before a pure repetition loop', () => {
    const monitor = new AssistantRepetitionMonitor({ unitChars: 64, minRepeats: 8 });
    const prefix = 'analyzing the peer runtime Map lifecycle ';
    monitor.push(prefix);
    let tripped = false;
    for (let i = 0; i < 20 && !tripped; i++) tripped = monitor.push(probe);
    expect(tripped).toBe(true);
    expect(monitor.uniqueTail(500)).toBe(prefix);
  });

  it('keeps a benign EARLIER use of the same fragment (end-adjacency rule)', () => {
    const monitor = new AssistantRepetitionMonitor({ unitChars: 64, minRepeats: 8 });
    const benign = `the file ${probe} is small. `;
    const prefix = 'then the model degenerated: ';
    monitor.push(benign);
    monitor.push(prefix);
    let tripped = false;
    for (let i = 0; i < 20 && !tripped; i++) tripped = monitor.push(probe);
    expect(tripped).toBe(true);
    const tail = monitor.uniqueTail(500);
    expect(tail).toContain(benign);   // earlier benign mention survives
    expect(tail.endsWith(prefix)).toBe(true); // loop body cut off
  });

  it('clamps to maxChars from the end of the coherent part', () => {
    const monitor = new AssistantRepetitionMonitor({ unitChars: 16, minRepeats: 4 });
    const prefix = 'a'.repeat(1200);
    monitor.push(prefix);
    let tripped = false;
    for (let i = 0; i < 10 && !tripped; i++) tripped = monitor.push(probe.slice(0, 16));
    expect(tripped).toBe(true);
    expect(monitor.uniqueTail(100).length).toBe(100);
  });

  it('returns the raw buffer when no repetition happened', () => {
    const monitor = new AssistantRepetitionMonitor({ unitChars: 16, minRepeats: 4 });
    monitor.push('just normal text ');
    expect(monitor.uniqueTail(500)).toBe('just normal text ');
  });
});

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
