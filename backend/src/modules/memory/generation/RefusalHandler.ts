/**
 * RefusalHandler — structured, honest refusal (SA4E-462, TDD §3.7, FR-05,
 * BR-W4-07). A refusal is a STRUCTURED response — never a silent empty answer
 * (TC-006/TC-308): the reason names what is missing and which refinement
 * sources were attempted, and the response carries the full loop evidence.
 */
import type { LoopAction, RefusalDetail, TerminationReason } from './types.js';

/** The refusal codes (TDD §3.7 — 200 responses, not errors). */
export function refusalCode(terminated: TerminationReason): RefusalDetail['code'] {
  if (terminated === 'token_budget') return 'TOKEN_BUDGET_EXCEEDED';
  if (terminated === 'all_actions_failed') return 'ALL_ROUNDS_FAILED';
  return 'NOT_ENOUGH_CONTEXT';
}

/** The user-facing Vietnamese message per code (TC-006). */
export function refusalMessage(code: RefusalDetail['code']): string {
  switch (code) {
    case 'TOKEN_BUDGET_EXCEEDED':
      return 'Không đủ dữ liệu — ngân sách ngữ cảnh đã cạn trước khi tìm đủ tài liệu.';
    case 'ALL_ROUNDS_FAILED':
      return 'Không đủ dữ liệu — các bước tìm kiếm bổ sung đều thất bại.';
    default:
      return 'Không đủ dữ liệu';
  }
}

/** Actionable suggestion derived from the missing-info signal (TC-308). */
export function refusalSuggestion(missingInfo: string, query: string): string {
  const focus = missingInfo && missingInfo !== 'verdict unavailable'
    ? missingInfo.slice(0, 80)
    : query.slice(0, 80);
  return `Thêm tài liệu về "${focus}" vào Knowledge Base.`;
}

export class RefusalHandler {
  /**
   * Build the full refusal response body: TDD §5.1 refusal_detail shape PLUS
   * the STC fields (answer, reason, attempted_actions, rounds_executed).
   */
  build(input: {
    terminated: TerminationReason;
    evaluatorScore: number;
    missingInfo: string;
    attemptedActions: readonly LoopAction[];
    roundsExecuted: number;
    loopLog: unknown[];
    loopTrace: unknown[];
    query: string;
  }): Record<string, unknown> {
    const code = refusalCode(input.terminated);
    const detail: RefusalDetail = {
      code,
      message: refusalMessage(code),
      evaluatorScore: input.evaluatorScore,
      suggestion: refusalSuggestion(input.missingInfo, input.query),
    };
    const reason = `${detail.message} Đã thử: ${this.describeSources(input.attemptedActions)}.` +
      (input.missingInfo ? ` Thiếu: ${input.missingInfo.slice(0, 120)}.` : '');
    return refusalBody(detail, reason, input);
  }
  /** Which refinement sources were attempted (human-readable, TC-006). */
  private describeSources(attempted: readonly LoopAction[]): string {
    if (attempted.length === 0) return 'không có nguồn bổ sung nào khả dụng';
    return attempted.join(', ');
  }
}
/** The structured refusal payload (success=false, no citations, the loop log + trace for the audit). */
function refusalBody(
  detail: RefusalDetail, reason: string,
  input: { attemptedActions: readonly LoopAction[]; roundsExecuted: number; loopLog: unknown[]; loopTrace: unknown[] },
): Record<string, unknown> {
  return {
    success: false,
    refusal: true,
    answer: 'Không đủ dữ liệu',
    refusal_detail: detail,
    reason,
    attempted_actions: input.attemptedActions,
    rounds_executed: input.roundsExecuted,
    citations: [],
    loop_log: input.loopLog,
    loopTrace: input.loopTrace,
  };
}
