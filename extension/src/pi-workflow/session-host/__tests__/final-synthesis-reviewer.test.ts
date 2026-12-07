/**
 * Unit tests for FinalSynthesisReviewer.
 */
import { describe, it, expect } from 'vitest';
import {
  formatEvidenceList,
  buildFinalSynthesisPrompt,
  buildFinalSynthesisNoticeText,
  selectReportableEvidence,
} from '../final-synthesis-reviewer.js';
import type { EvidenceRecord } from '../session-evidence-store.js';

describe('FinalSynthesisReviewer', () => {
  it('formats empty evidence list cleanly', () => {
    const formatted = formatEvidenceList([]);
    expect(formatted).toBe('Không có lỗi hoặc bằng chứng vi phạm nào được ghi nhận.');
  });

  it('formats populated evidence records with locations and snippets', () => {
    const records: EvidenceRecord[] = [
      {
        id: 'ev-1',
        category: 'compiler_error',
        title: 'TS2304 Cannot find name',
        description: 'Missing type declaration',
        filePath: 'src/app.ts',
        lineNumber: 10,
        snippet: 'const x: MissingType = 123;',
        timestamp: Date.now(),
      },
      {
        id: 'ev-2',
        category: 'architectural_violation',
        title: 'Bypassing repository',
        description: 'Direct SQL query in controller',
        filePath: 'src/controllers/order.ts',
        lineNumber: 55,
        timestamp: Date.now(),
      },
    ];

    const formatted = formatEvidenceList(records);
    expect(formatted).toContain('1. **[COMPILER_ERROR]** TS2304 Cannot find name tại `src/app.ts:10`');
    expect(formatted).toContain('const x: MissingType = 123;');
    expect(formatted).toContain('2. **[ARCHITECTURAL_VIOLATION]** Bypassing repository tại `src/controllers/order.ts:55`');
  });

  it('builds final synthesis prompt matching specification', () => {
    const records: EvidenceRecord[] = [
      {
        id: 'ev-1',
        category: 'test_failure',
        title: 'login timeout',
        description: 'Auth endpoint timed out after 5000ms',
        filePath: 'tests/auth.test.ts',
        timestamp: Date.now(),
      },
    ];

    const prompt = buildFinalSynthesisPrompt(records);
    expect(prompt).toContain('[SYSTEM NOTE: FINAL SYNTHESIS REVIEW]');
    expect(prompt).toContain('Dưới đây là toàn bộ 1 bằng chứng/lỗi cụ thể đã được ghi nhận trong kho bằng chứng phiên (Evidence Store):');
    expect(prompt).toContain('login timeout');
    // SA4E-445 S3: hard stop — the synthesis turn must not keep calling tools.
    expect(prompt).toContain('HARD STOP: KHÔNG được gọi thêm bất kỳ tool nào.');
    expect(prompt).toContain('viết ngay Báo cáo Tổng hợp Cuối cùng');
  });

  it('provides visible synthesis notice text', () => {
    expect(buildFinalSynthesisNoticeText()).toBe('_(📋 Synthesizing final report from accumulated evidence…)_');
  });

  // SA4E-445: tooling noise must NOT be presented as findings (runtime 08:48).
  it('selectReportableEvidence drops tool-activity metadata and Tool failure records', () => {
    const records: EvidenceRecord[] = [
      { id: '1', sessionId: 's', category: 'tool_activity', title: 'Batch Tool Activity Digest', description: 'Tools: read×3', timestamp: 0 },
      { id: '2', sessionId: 's', category: 'bug', title: 'Tool failure: read_code_block', description: 'Error invoking read_code_block', timestamp: 0 },
      { id: '3', sessionId: 's', category: 'compiler_error', title: 'TS2304 Cannot find name', description: 'x', timestamp: 0 },
    ];
    const reportable = selectReportableEvidence(records);
    expect(reportable).toHaveLength(1);
    expect(reportable[0].title).toContain('TS2304');
  });
});
