/**
 * SA4E-454 dot 8.5 — Muc 6 + Muc 7: the sanitizer does NOT kill a host-verified
 * finding inside its `### Lỗi` subsection, and the 4 UX fixes.
 *
 * LIVE EVIDENCE (`dfbfb54d`): `### 🔴 Lỗi #1` had `- **File:** extension/src/
 * ai-context-commands.ts:50-52` and the `- **Source:** [#658939] (… CONFIRMED)`
 * marker 5 lines below — `downgradeMarkerBlocks` only scanned FROM the marker
 * line down and killed the REAL F-01. A fabricated file / a missing citation
 * must still downgrade 100% (SA4E-450 untouched).
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { sanitizeVisibleReport } from '../session-host/turn-report-sanitize.js';

const SUBSECTION = [
  '## Kết luận',
  '',
  '### 🔴 Lỗi #1',
  '- **Điểm yếu:** `highlightError()` nhảy dòng khi buffer đuổi kịp cursor',
  '- **File:** extension/src/ai-context-commands.ts:50-52',
  '- **Nguyên nhân:** đoạn loop đọc `offset` trước khi clamp `end`',
  '- **Citations:** [#658939] (verify, QUOTE-MATCHED → CONFIRMED)',
  '- **Source:** [#658939] (verify, QUOTE-MATCHED → CONFIRMED)',
  '',
].join('\n');

const ROOT = path.join(os.tmpdir(), 'd85-sanitize-');

function withRealFile(): string {
  fs.mkdirSync(path.join(ROOT, 'extension/src'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'extension/src/ai-context-commands.ts'), 'const a = 1;\nconst b = 2;\n');
  return ROOT;
}

describe('SA4E-454 dot 8.5 Muc 6 — a host-verified `### Lỗi` subsection survives', () => {
  it('F-01 keeps CONFIRMED and gains the inline file:line anchor (gate count 0)', () => {
    const root = withRealFile();
    const out = sanitizeVisibleReport(SUBSECTION, root, 'tab-s');
    expect(out).toContain('CONFIRMED');
    expect(out).not.toContain('[UNVERIFIED');
    expect(out).not.toContain('SYSTEM-CHECK REMOVED');
    expect(out).toMatch(/ai-context-commands\.ts:50-52/);
  });

  it('SA4E-450 kept: a FABRICATED file (ghost path) inside the subsection downgrades 100%', () => {
    const root = withRealFile();
    const fabricated = SUBSECTION
      .replace('extension/src/ai-context-commands.ts:50-52', 'extension/src/ghost-module.ts:50-52')
      .replace('`highlightError()` nhảy dòng khi buffer đuổi kịp cursor', 'fabricated claim text');
    const out = sanitizeVisibleReport(fabricated, root, 'tab-s');
    expect(out).not.toContain('CONFIRMED');
  });

  it('SA4E-450 kept: a subsection WITHOUT any citation still downgrades', () => {
    const root = withRealFile();
    const noCite = '### 🔴 Lỗi #2\n- **Điểm yếu:** no citation at all\n- **[CONFIRMED] F-99** — the ghost defect\n';
    const out = sanitizeVisibleReport(noCite, root, 'tab-s');
    expect(out).not.toContain('CONFIRMED');
  });

  it('a plain-language DENIAL ("chưa đưa vào CONFIRMED") is never demoted to UNVERIFIED', () => {
    const root = withRealFile();
    const denial = '### Ghi chú\n- Finding F-99 chưa đưa vào CONFIRMED vì quote lệch 1 dòng.\n';
    const out = sanitizeVisibleReport(denial, root, 'tab-s');
    expect(out).not.toContain('[UNVERIFIED');
    expect(out).toContain('chưa đưa vào CONFIRMED');
  });
});