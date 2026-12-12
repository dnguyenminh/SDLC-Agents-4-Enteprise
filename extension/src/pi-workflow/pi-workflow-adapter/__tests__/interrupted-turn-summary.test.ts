/**
 * Unit tests for InterruptedTurnSummary.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  hasSubstantiveTurnWork,
  buildInterruptedSummaryNoticeText,
  emitInterruptedSummaryNotice,
  buildInterruptedSummaryPrompt,
  buildInterruptedFallbackMarkdown,
  attemptInterruptedTurnSummary,
  maybeRecoverInterruptedTurn,
} from '../interrupted-turn-summary.js';
import {
  getOrCreateEvidenceStore,
  clearEvidenceStore,
} from '../../session-host/session-evidence-store.js';
import type { StreamHandler } from '../../../mcp/stream-handler.js';
import type { LoopPromptTurnFn, StreamLoopTurnInput } from '../session-turn-types.js';

function fakeStreamHandler() {
  const events: Array<{ op: string; content?: string; streamId: string }> = [];
  return {
    events,
    emitToken: ((_nodeId: string, content: string, streamId: string) => {
      events.push({ op: 'token', content, streamId });
    }) as never,
    emitThinking: ((_nodeId: string, content: string, streamId: string) => {
      events.push({ op: 'thinking', content, streamId });
    }) as never,
    emitComplete: ((_nodeId: string, _duration: number, streamId: string) => {
      events.push({ op: 'complete', streamId });
    }) as never,
  } as unknown as StreamHandler & { events: Array<{ op: string; content?: string; streamId: string }> };
}

describe('interrupted-turn-summary', () => {
  it('detects substantive turn work correctly', () => {
    expect(hasSubstantiveTurnWork(1, 0)).toBe(true);
    expect(hasSubstantiveTurnWork(0, 1)).toBe(true);
    expect(hasSubstantiveTurnWork(0, 0)).toBe(false);

    const sessionId = 'test-session-substantive';
    clearEvidenceStore(sessionId);
    expect(hasSubstantiveTurnWork(0, 0, sessionId)).toBe(false);

    const store = getOrCreateEvidenceStore(sessionId);
    store.addEvidence({ category: 'compiler_error', title: 'Err', description: 'desc' });
    expect(hasSubstantiveTurnWork(0, 0, sessionId)).toBe(true);
    clearEvidenceStore(sessionId);
  });

  it('builds clear notice and emits notice event', () => {
    const text = buildInterruptedSummaryNoticeText();
    expect(text).toContain('tóm tắt lại kết quả chẩn đoán');

    const handler = fakeStreamHandler();
    emitInterruptedSummaryNotice(handler, 'pi');
    expect(handler.events.some((e) => e.op === 'token' && e.content?.includes('tóm tắt'))).toBe(true);
  });

  it('builds summary prompt based on evidence store or tool count', () => {
    const emptyPrompt = buildInterruptedSummaryPrompt(undefined, undefined, 5);
    expect(emptyPrompt).toContain('[SYSTEM NOTE: INTERRUPTED TURN AUTO-SUMMARY RETRY]');
    // SA4E-445 P1: no step-count premise the export may not support.
    expect(emptyPrompt).not.toContain('bước kiểm tra');
    expect(emptyPrompt).toContain('đạt giới hạn an toàn');
    expect(emptyPrompt).toContain('TUYỆT ĐỐI KHÔNG gọi thêm công cụ');

    const sessionId = 'test-session-prompt';
    clearEvidenceStore(sessionId);
    const store = getOrCreateEvidenceStore(sessionId);
    store.addEvidence({ category: 'test_failure', title: 'FailTest', description: 'Timed out' });

    const evidencePrompt = buildInterruptedSummaryPrompt(sessionId, undefined, 10);
    expect(evidencePrompt).toContain('[SYSTEM NOTE: FINAL SYNTHESIS REVIEW]');
    expect(evidencePrompt).toContain('FailTest');
    clearEvidenceStore(sessionId);
  });

  it('builds fallback markdown if model returns empty output', () => {
    const md = buildInterruptedFallbackMarkdown(2, 8);
    expect(md).toContain('Báo cáo tổng kết quá trình thực thi');
    expect(md).toContain('**Số công cụ đã thực thi:** 8');
    // SA4E-445: only REAL findings are counted — tool-activity / tool-failure
    // records are tooling noise, not findings.
    expect(md).toContain('**Số phát hiện thực sự ghi nhận:** 0');
  });

  it('attemptInterruptedTurnSummary streams model response when available', async () => {
    const handler = fakeStreamHandler();
    const promptTurn: LoopPromptTurnFn = vi.fn(async (_text, onToken) => {
      onToken?.('Synthesized summary report of findings');
      return { text: 'Synthesized summary report of findings' };
    });

    const input: StreamLoopTurnInput<{ text: string }> = {
      promptTurn,
      streamHandler: handler,
      initialPrompt: 'q',
      firstStreamId: 's-1',
      maxContinues: 1,
      timeoutMs: 0,
      onToolEvent: () => undefined,
      abortActiveSession: () => undefined,
    };

    const res = await attemptInterruptedTurnSummary(input, {
      nodeId: 'pi',
      streamId: 's-1',
      turnStart: Date.now(),
      totalToolCalls: 3,
    });

    expect(res.sawToken).toBe(true);
    expect(res.res.text).toBe('Synthesized summary report of findings');
    expect(handler.events.some((e) => e.op === 'token' && e.content === 'Synthesized summary report of findings')).toBe(true);
  });

  it('attemptInterruptedTurnSummary falls back to markdown summary on empty text', async () => {
    const handler = fakeStreamHandler();
    const promptTurn: LoopPromptTurnFn = vi.fn(async () => {
      return { text: '' };
    });

    const input: StreamLoopTurnInput<{ text: string }> = {
      promptTurn,
      streamHandler: handler,
      initialPrompt: 'q',
      firstStreamId: 's-1',
      maxContinues: 1,
      timeoutMs: 0,
      onToolEvent: () => undefined,
      abortActiveSession: () => undefined,
    };

    const res = await attemptInterruptedTurnSummary(input, {
      nodeId: 'pi',
      streamId: 's-1',
      turnStart: Date.now(),
      totalToolCalls: 4,
    });

    expect(res.sawToken).toBe(true);
    expect(res.res.text).toContain('Báo cáo tổng kết quá trình thực thi');
    expect(res.res.text).toContain('**Số công cụ đã thực thi:** 4');
  });

  it('maybeRecoverInterruptedTurn recovers empty turn after tool activity', async () => {
    const handler = fakeStreamHandler();
    const promptTurn: LoopPromptTurnFn = vi.fn(async (_text, onToken) => {
      onToken?.('Auto-recovered diagnostic summary');
      return { text: 'Auto-recovered diagnostic summary' };
    });

    const input: StreamLoopTurnInput<{ text: string }> = {
      promptTurn,
      streamHandler: handler,
      initialPrompt: 'q',
      firstStreamId: 's-1',
      maxContinues: 1,
      timeoutMs: 0,
      onToolEvent: () => undefined,
      abortActiveSession: () => undefined,
    };

    const outcome = await maybeRecoverInterruptedTurn(input, {
      nodeId: 'pi',
      streamId: 's-1',
      turnStart: Date.now(),
      totalToolCalls: 5,
      batchIndex: 0,
      lastSawToken: false,
      lastRes: { text: '' },
      lastThinkingChars: 200,
      continuationPrompts: [],
      loopKinds: ['thinking'],
    });

    expect(outcome).not.toBeNull();
    expect(outcome?.res?.text).toBe('Auto-recovered diagnostic summary');
    expect(outcome?.sawToken).toBe(true);
  });

  /**
   * SA4E-445 S2 — a guard trip that happens AFTER prose was streamed used to
   * look like a finished answer (`lastSawToken && text`), so recovery was
   * skipped and the turn ended silently. The structured trip marker must win.
   */
  it('recovers a tripped turn even when prose was streamed before the abort', async () => {
    const handler = fakeStreamHandler();
    const promptTurn: LoopPromptTurnFn = vi.fn(async (_text, onToken) => {
      onToken?.('Recovered final report');
      return { text: 'Recovered final report' };
    });

    const input: StreamLoopTurnInput<{ text: string }> = {
      promptTurn,
      streamHandler: handler,
      initialPrompt: 'q',
      firstStreamId: 's-1',
      maxContinues: 0,
      timeoutMs: 0,
      onToolEvent: () => undefined,
      abortActiveSession: () => undefined,
    };

    const outcome = await maybeRecoverInterruptedTurn(input, {
      nodeId: 'pi',
      streamId: 's-1',
      turnStart: Date.now(),
      totalToolCalls: 3,
      batchIndex: 1,
      lastSawToken: true,
      lastRes: {
        text: 'Phân tích dở dang…\n\n⚠️ TOKEN_HEADROOM_REACHED: Token usage has reached 70% of usable context budget.',
        stopReason: 'batch-budget-reached',
        tripped: true,
        tripReason: 'TOKEN_HEADROOM_REACHED',
      },
      lastThinkingChars: 0,
      continuationPrompts: [],
      loopKinds: [],
    });

    expect(promptTurn).toHaveBeenCalledTimes(1);
    expect(outcome).not.toBeNull();
    expect(outcome?.res?.text).toBe('Recovered final report');
    expect(handler.events.some((e) => e.op === 'token' && e.content?.includes('tóm tắt lại'))).toBe(true);
  });

  it('does not recover a clean streamed answer (no trip marker)', async () => {
    const handler = fakeStreamHandler();
    const promptTurn: LoopPromptTurnFn = vi.fn(async () => ({ text: 'unexpected' }));

    const input: StreamLoopTurnInput<{ text: string }> = {
      promptTurn,
      streamHandler: handler,
      initialPrompt: 'q',
      firstStreamId: 's-1',
      maxContinues: 0,
      timeoutMs: 0,
      onToolEvent: () => undefined,
      abortActiveSession: () => undefined,
    };

    const outcome = await maybeRecoverInterruptedTurn(input, {
      nodeId: 'pi',
      streamId: 's-1',
      turnStart: Date.now(),
      totalToolCalls: 3,
      batchIndex: 0,
      lastSawToken: true,
      lastRes: { text: 'A complete answer with all findings.' },
      lastThinkingChars: 0,
      continuationPrompts: [],
      loopKinds: [],
    });

    expect(outcome).toBeNull();
    expect(promptTurn).not.toHaveBeenCalled();
  });
});
