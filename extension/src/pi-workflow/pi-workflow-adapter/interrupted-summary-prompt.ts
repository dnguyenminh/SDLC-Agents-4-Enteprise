/**
 * SA4E-445 — the PROMPTS + the fallback markdown of the interrupted-turn
 * recovery.
 *
 * (Split out of interrupted-turn-summary.ts — one concern per file.)
 *
 * SA4E-445 P1: the prompt must NOT state step counts or actions the export
 * may not contain — an inflated number seeded the model to invent
 * "24 bước tsc/test".
 */
import { getOrCreateEvidenceStore, type EvidenceRecord } from '../session-host/session-evidence-store.js';
import { buildFinalSynthesisPrompt, formatEvidenceList, selectReportableEvidence } from '../session-host/final-synthesis-reviewer.js';
import { taskAnchorLine } from '../stream-loop-continuation.js';

export function buildInterruptedSummaryNoticeText(): string {
  return '_(📋 Lượt thực thi đạt giới hạn suy nghĩ/vòng lặp. Đang tự động tóm tắt lại kết quả chẩn đoán và báo cáo…)_';
}

/** The summary prompt of an interrupted turn (the evidence OR the fallback plan). */
export function buildInterruptedSummaryPrompt(
  sessionId?: string,
  workspaceRoot?: string,
  // SA4E-445 P1: kept for call-site compatibility — the count is deliberately
  // NOT stated in the prompt (an inflated number seeded invented step claims).
  _totalToolCalls = 0,
  originalTask?: string
): string {
  const store = sessionId ? getOrCreateEvidenceStore(sessionId, workspaceRoot) : undefined;
  const records = store ? store.getEvidence() : [];
  if (selectReportableEvidence(records).length > 0) {
    return buildFinalSynthesisPrompt(records, originalTask);
  }
  const anchor = taskAnchorLine(originalTask);
  const lines = [
    '[SYSTEM NOTE: INTERRUPTED TURN AUTO-SUMMARY RETRY]',
    // SA4E-445 P1 (§13): the prompt must NOT state step counts/actions the
    // export may not contain — an inflated number seeded the model to invent
    // "24 bước tsc/test". Describe only what is certain: the turn hit its cap.
    'Lượt làm việc vừa đạt giới hạn an toàn (thinking/loop cap) sau khi đã dùng công cụ kiểm tra.',
    'TUYỆT ĐỐI KHÔNG gọi thêm công cụ nào nữa và KHÔNG tiếp tục suy nghĩ nội tâm miên man.',
    'Dựa trên toàn bộ kết quả công cụ và phân tích đã có trong ngữ cảnh phiên làm việc, hãy xuất bản ngay Báo Cáo Tóm Tắt (Summary Report) hoàn chỉnh:',
    '1. Các công việc và lệnh chẩn đoán đã hoàn thành.',
    '2. Các phát hiện chính (lỗi, cảnh báo hoặc xác nhận trạng thái bình thường).',
    '3. Đánh giá tổng kết và các khuyến nghị tiếp theo.',
  ];
  return (anchor ? [anchor, '', ...lines] : lines).join('\n');
}

/** The deterministic markdown of an interrupted turn (no model call needed). */
export function buildInterruptedFallbackMarkdown(
  evidenceCount: number,
  toolCallsCount: number,
  evidenceRecords: readonly EvidenceRecord[] = []
): string {
  // SA4E-445: show REAL findings only — tool-activity metadata and tool-failure
  // records are tooling noise, not review findings.
  const reportable = selectReportableEvidence(evidenceRecords);
  const formattedFindings = reportable.length > 0
    ? `\n#### 🔍 Danh sách phát hiện & bằng chứng ghi nhận:\n\n${formatEvidenceList(reportable)}\n`
    : '';
  return [
    '### 📋 Báo cáo tổng kết quá trình thực thi (Execution Summary Report)',
    '',
    'Quá trình thực thi đã hoàn thành các bước kiểm tra qua công cụ trong phiên làm việc.',
    'Do đạt trần an toàn ngữ cảnh (Token Headroom / Tool Budget / Thinking Cap), lượt làm việc đã dừng lại để bảo toàn token và tổng kết toàn bộ kết quả.',
    '',
    `- **Số công cụ đã thực thi:** ${toolCallsCount}`,
    `- **Số phát hiện thực sự ghi nhận:** ${reportable.length}`,
    '- **Trạng thái:** Toàn bộ dữ liệu chi tiết của từng công cụ đã được bảo toàn trong lịch sử phiên.',
    formattedFindings,
    '💡 *Gợi ý: Bạn có thể xem kết quả chi tiết của từng công cụ ở các khối bên trên, hoặc gửi câu hỏi cụ thể để tiếp tục phân tích.*',
  ].filter(Boolean).join('\n');
}
