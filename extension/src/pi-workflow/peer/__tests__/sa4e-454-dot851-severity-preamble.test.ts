/**
 * SA4E-454 dot 8.5.1 — the FIDELITY GUARDS part 2 (Muc 2C + 3): the
 * severity-fidelity pass (anti-inflation, maxVerifiedRank) and the
 * meta-preamble cutter (the strict 3-condition English-opener rule).
 * (Part 1 — leaf prompt + closing directives + REFUTED pass — lives in
 * `sa4e-454-dot851-fidelity-guards.test.ts`.)
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { downgradeSeverityFidelity, claimedSeverityOf } from '../report-severity-fidelity.js';
import { stripMetaPreamble } from '../report-meta-preamble.js';
import { sanitizeReport } from '../report-sanitize.js';
import { appendVerifiedFinding } from '../verified-findings-store.js';
import type { VerifiedFindingRecord } from '../models/structured-finding.js';

/** Seed the verified-findings store of one session (the append API writes the disk file). */
function writeVerifiedFindings(sessionId: string, ws: string, records: VerifiedFindingRecord[]): void {
  for (const r of records) appendVerifiedFinding(sessionId, ws, r);
}

describe('SA4E-454 dot 8.5.1 Muc 2C — the severity-fidelity pass', () => {
  let ws: string;

  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'd851-sev-')); });
  afterEach(() => fs.rmSync(ws, { recursive: true, force: true }));

  const record = (over: Partial<VerifiedFindingRecord>): VerifiedFindingRecord => ({
    file_path: 'extension/src/ai-context-commands.ts', start_line: 50, end_line: 52,
    quoted_code: 'const offset = compute();', severity: 'LOW',
    symptom: 'highlight jumps lines', root_cause: 'offset read before clamp',
    id: 'F-01', workerTabId: 'w1', role: 'dev-agent', scope: 'extension/src', round: 1,
    verifiedAt: new Date().toISOString(), ...over,
  } as never as VerifiedFindingRecord);

  const block = (severityLine: string): string => [
    '### 🔴 Lỗi #1', '- **File:** `extension/src/ai-context-commands.ts:50-52`', severityLine,
    '- **Source:** [#658939] (verify, QUOTE-MATCHED → CONFIRMED)', '',
  ].join('\n');

  it('verified LOW reported as HIGH gains [SYSTEM-CHECK: verified severity is LOW, not HIGH]', () => {
    writeVerifiedFindings('tab-s', ws, [record({ severity: 'LOW' })]);
    const lines = block('- **Severity:** 🔴 HIGH — crash runtime').split('\n');
    const out = [...lines];
    expect(downgradeSeverityFidelity(lines, out, ws, 'tab-s')).toBeGreaterThanOrEqual(1);
    expect(out.join('\n')).toContain('[SYSTEM-CHECK: verified severity is LOW, not HIGH]');
  });

  it('honest LOW report / verified-HIGH-MEDIUM-report get 0 labels (no false demotion)', () => {
    writeVerifiedFindings('tab-s', ws, [record({ severity: 'LOW' })]);
    const lines = block('- **Severity:** LOW').split('\n');
    expect(downgradeSeverityFidelity(lines, [...lines], ws, 'tab-s')).toBe(0);
    writeVerifiedFindings('tab-s2', ws, [record({ severity: 'HIGH' })]);
    const med = block('- **Severity:** MEDIUM').split('\n');
    expect(downgradeSeverityFidelity(med, [...med], ws, 'tab-s2')).toBe(0);
  });

  it('a file with LOW + HIGH records reported as HIGH gets 0 labels (maxVerifiedRank)', () => {
    writeVerifiedFindings('tab-s', ws, [
      record({ severity: 'LOW', start_line: 50, end_line: 52 }),
      record({ severity: 'HIGH', start_line: 80, end_line: 85, id: 'F-02' }),
    ]);
    const lines = block('- **Severity:** HIGH').split('\n');
    expect(downgradeSeverityFidelity(lines, [...lines], ws, 'tab-s')).toBe(0);
  });

  it('idempotent: the labelled line is never labelled twice', () => {
    writeVerifiedFindings('tab-s', ws, [record({ severity: 'LOW' })]);
    const lines = block('- **Severity:** 🔴 HIGH — crash runtime').split('\n');
    const out = [...lines];
    downgradeSeverityFidelity(lines, out, ws, 'tab-s');
    const once = out.join('\n');
    expect(downgradeSeverityFidelity(once.split('\n'), [...once.split('\n')], ws, 'tab-s')).toBe(0);
  });

  it('claimedSeverityOf: the 🔴 / Severity: prefixes both resolve', () => {
    expect(claimedSeverityOf('- **Severity:** 🔴 HIGH — crash')?.rank).toBe(3);
    expect(claimedSeverityOf('- Severity: MEDIUM')?.rank).toBe(2);
    expect(claimedSeverityOf('- no severity here')).toBeUndefined();
  });
});

describe('SA4E-454 dot 8.5.1 Muc 3 — the meta-preamble cutter', () => {
  it('the dfbfb54d opening is cut to the report heading (byte-exact tail)', () => {
    const report = 'I have enough verified data now. Let me compose the final consolidated report in Vietnamese.\n\n---\n\n# 📋 BÁO CÁO TỔNG HỢP\n\n## ✅ Kết luận\n- nội dung thật\n';
    const out = stripMetaPreamble(report);
    expect(out.startsWith('# 📋 BÁO CÁO TỔNG HỢP')).toBe(true);
    expect(out).not.toContain('I have enough');
    expect(out).toContain('## ✅ Kết luận');
  });

  it('REAL content preambles / no heading / non-matching opener stay byte-exact', () => {
    const withCitation = 'Kết quả xác minh tại extension/src/core.ts:10 bên dưới.\n\n# 📋 BÁO CÁO\n- nội dung\n';
    expect(stripMetaPreamble(withCitation)).toBe(withCitation);
    const noHeading = 'I have enough verified data now. Let me compose.\n- chi tiết\n';
    expect(stripMetaPreamble(noHeading)).toBe(noHeading);
    const realPreamble = 'Tôi đã xác minh 3 lỗi thật. Dưới đây là báo cáo.\n\n# 📋 BÁO CÁO\n- nội dung\n';
    expect(stripMetaPreamble(realPreamble)).toBe(realPreamble);
    const longPreamble = `${'Một câu mở đầu rất dài với nhiều dữ liệu thật. '.repeat(6)}\n\n# 📋 BÁO CÁO\n- x\n`;
    expect(stripMetaPreamble(longPreamble)).toBe(longPreamble);
  });

  it('sanitizeReport cuts the preamble end-to-end', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'd851-root-'));
    const report = 'I have enough verified data now. Let me compose the final consolidated report in Vietnamese.\n\n---\n\n# 📋 BÁO CÁO\n- nội dung\n';
    expect(sanitizeReport(report, root, 'tab-x').text.startsWith('# 📋 BÁO CÁO')).toBe(true);
    fs.rmSync(root, { recursive: true, force: true });
  });
});