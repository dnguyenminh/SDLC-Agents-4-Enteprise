/**
 * FinalSynthesisReviewer — Anti-hallucination final synthesis turn.
 * Formats accumulative evidence from SessionEvidenceStore and prepares
 * the final synthesis prompt instructing the model to produce a 100% truthful report.
 */
import type { EvidenceRecord } from './session-evidence-store.js';
import { taskAnchorLine } from '../stream-loop-continuation.js';
import { buildTempKbSynthesisContext } from './temp-kb-validator.js';

/**
 * SA4E-445 — evidence that is a REAL finding, not tooling noise.
 *
 * `tool_activity` records are metadata (tool counts / files touched) and
 * `Tool failure: X` records are tool-call errors (sandbox denials, symlink
 * escapes, line-range limits). Neither is a code finding, and dumping them as
 * "phát hiện & bằng chứng" makes the final report misleading — the exact
 * symptom of the 08:48 runtime export.
 */
export function selectReportableEvidence(records: readonly EvidenceRecord[]): EvidenceRecord[] {
  return records.filter(
    (r) => r.category !== 'tool_activity' && !/^Tool failure:/i.test(r.title)
  );
}

export function formatEvidenceList(records: readonly EvidenceRecord[]): string {
  if (records.length === 0) {
    return 'Không có lỗi hoặc bằng chứng vi phạm nào được ghi nhận.';
  }
  return records
    .map((rec, idx) => {
      const loc = rec.filePath
        ? ` tại \`${rec.filePath}${rec.lineNumber ? `:${rec.lineNumber}` : ''}\``
        : '';
      const snippet = rec.snippet
        ? `\n   \`\`\`\n   ${rec.snippet.trim().slice(0, 300)}\n   \`\`\``
        : '';
      return `${idx + 1}. **[${rec.category.toUpperCase()}]** ${rec.title}${loc}: ${rec.description}${snippet}`;
    })
    .join('\n');
}

export function buildFinalSynthesisPrompt(
  evidenceList: readonly EvidenceRecord[],
  originalTask?: string,
  sessionId?: string,
  workspaceRoot?: string,
): string {
  const reportable = selectReportableEvidence(evidenceList);
  const formatted = formatEvidenceList(reportable);
  const anchor = taskAnchorLine(originalTask);
  const tempKbDigest = buildTempKbSynthesisContext(sessionId, workspaceRoot);
  return [
    ...(anchor ? [anchor, ''] : []),
    '[SYSTEM NOTE: FINAL SYNTHESIS REVIEW]',
    `Dưới đây là toàn bộ ${reportable.length} bằng chứng/lỗi cụ thể đã được ghi nhận trong kho bằng chứng phiên (Evidence Store):`,
    '"""',
    formatted,
    '"""',
    ...(tempKbDigest ? ['', tempKbDigest, ''] : []),
    'HARD STOP: KHÔNG được gọi thêm bất kỳ tool nào. Đối chiếu (Cross-Validate) bằng chứng ở Main Context với dữ liệu trong Temp KB ở trên, viết ngay Báo cáo Tổng hợp Cuối cùng — trung thực, đầy đủ 100%, không bỏ sót và không bịa đặt.',
    'Nếu bằng chứng còn ít, hãy nói rõ "chưa ghi nhận lỗi" thay vì tiếp tục khám phá.',
  ].join('\n');
}

export function buildFinalSynthesisNoticeText(): string {
  return '_(📋 Synthesizing final report from accumulated evidence…)_';
}
