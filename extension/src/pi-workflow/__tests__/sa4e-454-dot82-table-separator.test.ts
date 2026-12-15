/**
 * SA4E-454 dot 8.2 Muc 2 (P1, Dogfood #3 14:36:32): a healthy 11,459-char
 * coordinator report was killed exactly at a 5-column separator
 * `|---|---|---|---|---` because `|` / `:` were missing from BORDER_CHARS —
 * the unit `|---` (L=4 ≥ 3) repeated 5× tripped the minWordRepeats=5
 * short-cycle rule. Table separators are BORDER output, never a loop.
 */
import { describe, it, expect } from 'vitest';
import {
  AssistantRepetitionMonitor,
  detectShortCycle,
} from '../assistant-repetition-monitor.js';

const SEPS = [
  '|---|---|---|---|---|',                     // 5 cols
  '|---|---|---|---|---|---|',                  // 6 cols
  '|:---|---:|:---:|:---|---:|:---|---:|:---|', // 8 cols (aligned)
  '| --- | --- | --- | --- | --- |',            // 5 cols, spaced
];

describe('SA4E-454 dot 8.2 Muc 2 — Markdown table separators are NOT an answer loop', () => {
  it('streaming 5/6/8-column separator rows never trips push()', () => {
    for (const sep of SEPS) {
      const monitor = new AssistantRepetitionMonitor();
      expect(monitor.push('| Mã | Finding | Mức độ | File | Dòng |\n')).toBe(false);
      expect(monitor.push(sep + '\n')).toBe(false);
      expect(monitor.push(sep + '\n')).toBe(false);
      expect(monitor.push('| F-01 | HIGH | real finding | real.ts | 10 |\n')).toBe(false);
    }
  });

  it('replays the live 5-column report block end-to-end without tripping', () => {
    const monitor = new AssistantRepetitionMonitor();
    const block = [
      '## CHI TIẾT FINDINGS ĐÃ XÁC MINH',
      '',
      '| # | Finding | Mức độ | File | Dòng |',
      '|---|---|---|---|---|',
      '| F-01 | sanitize ghi đè heading thật | HIGH | report-sanitize.ts | 120-140 |',
      '| F-02 | recall gộp nhầm pool | MEDIUM | worker-findings-recall.ts | 88-96 |',
      '| F-03 | gauge worker tab bằng 0 | HIGH | peer-inbound-bridge.ts | 24-40 |',
      '| F-04 | xác thực quote trượt dòng | MEDIUM | finding-line-content.ts | 51-63 |',
      '',
      'Kết luận: 11.459 ký tự báo cáo hoàn toàn hợp lệ.',
    ].join('\n');
    expect(monitor.push(block)).toBe(false);
  });

  it('detectShortCycle ignores pure separator units built from | and :', () => {
    for (const sep of SEPS) {
      expect(detectShortCycle(sep)).toBe(false);
      expect(detectShortCycle('heading\n' + sep.repeat(6))).toBe(false);
    }
    expect(detectShortCycle('|:--|' + '|:--:'.repeat(8))).toBe(false);
  });

  it('anti-loosening: REAL word loops containing pipes STILL trip', () => {
    expect(detectShortCycle('prefix ' + 'foo|'.repeat(5))).toBe(true);
    expect(detectShortCycle('prefix ' + 'abc|'.repeat(5))).toBe(true);
    expect(detectShortCycle('prefix ' + '.\n\n'.repeat(15))).toBe(true);
    const monitor = new AssistantRepetitionMonitor();
    monitor.push('degeneration begins: ');
    let tripped = false;
    for (let i = 0; i < 6 && !tripped; i++) tripped = monitor.push('foo|');
    expect(tripped).toBe(true);
  });
});
