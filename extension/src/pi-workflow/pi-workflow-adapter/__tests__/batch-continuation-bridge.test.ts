/**
 * Unit tests for BatchContinuationBridge.
 */
import { describe, it, expect } from 'vitest';
import {
  isBatchBudgetReachedResult,
  isTokenHeadroomReachedResult,
  emitBatchNotice,
  emitSynthesisNotice,
  prepareNextBatchPrompt,
  prepareFinalSynthesisPrompt,
} from '../batch-continuation-bridge.js';
import { getOrCreateEvidenceStore, clearAllEvidenceStores } from '../../session-host/session-evidence-store.js';

describe('BatchContinuationBridge', () => {
  it('detects batch-budget-reached from stopReason or text', () => {
    expect(isBatchBudgetReachedResult(null)).toBe(false);
    expect(isBatchBudgetReachedResult({})).toBe(false);
    expect(isBatchBudgetReachedResult({ stopReason: 'batch-budget-reached' })).toBe(true);
    expect(isBatchBudgetReachedResult({ text: 'Warning: TOOL_BUDGET_REACHED' })).toBe(true);
    expect(isBatchBudgetReachedResult({ text: 'Warning: TOKEN_HEADROOM_REACHED' })).toBe(true);
    expect(isBatchBudgetReachedResult({ stopReason: 'circuit-breaker' })).toBe(false);
  });

  /**
   * SA4E-445 S2 — the structured `tripReason` is authoritative. Text is only a
   * legacy fallback because the ⚠️ warning is appended AFTER streamed prose.
   */
  it('prefers structured tripReason over text heuristics', () => {
    expect(isBatchBudgetReachedResult({ tripReason: 'TOOL_BUDGET_REACHED' })).toBe(true);
    expect(isBatchBudgetReachedResult({ tripReason: 'TOKEN_HEADROOM_REACHED' })).toBe(true);
    // A doom-loop circuit breaker is NOT a batch boundary — recovery handles it.
    expect(isBatchBudgetReachedResult({ tripReason: 'CIRCUIT_BREAKER' })).toBe(false);
    expect(isTokenHeadroomReachedResult({ tripReason: 'TOKEN_HEADROOM_REACHED' })).toBe(true);
    expect(isTokenHeadroomReachedResult({ tripReason: 'TOOL_BUDGET_REACHED' })).toBe(false);
    expect(isTokenHeadroomReachedResult({ text: '⚠️ TOKEN_HEADROOM_REACHED: …' })).toBe(true);
    expect(isTokenHeadroomReachedResult({ text: 'prose without a trip marker' })).toBe(false);
    expect(isTokenHeadroomReachedResult(null)).toBe(false);
  });

  it('emits batch and synthesis notices into stream handler', () => {
    const events: Array<{ op: string; content?: string }> = [];
    const fakeHandler = {
      emitToken: (_nodeId: string, content: string) => { events.push({ op: 'token', content }); },
      emitComplete: () => { events.push({ op: 'complete' }); },
    } as any;

    emitBatchNotice(fakeHandler, 'pi');
    expect(events).toHaveLength(2);
    expect(events[0].content).toContain('Batch exploration checkpoint');

    emitSynthesisNotice(fakeHandler, 'pi');
    expect(events).toHaveLength(4);
    expect(events[2].content).toContain('Synthesizing final report');
  });

  it('prepares next batch prompt incorporating evidence from SessionEvidenceStore', () => {
    clearAllEvidenceStores();
    const sessionId = 'bridge-test-sess';
    const store = getOrCreateEvidenceStore(sessionId);
    store.addEvidence({
      category: 'bug',
      title: 'Memory leak in listener',
      description: 'EventListener not removed',
      filePath: 'src/view.ts',
      lineNumber: 100,
    });

    const nextBatch = prepareNextBatchPrompt(sessionId, undefined, 1, 5);
    expect(nextBatch.evidenceCount).toBe(1);
    expect(nextBatch.promptText).toContain('[SYSTEM NOTE: BATCH CONTINUATION] [Batch 2 of 5]');
    expect(nextBatch.promptText).toContain('Memory leak in listener');
    expect(nextBatch.promptText).toContain('src/view.ts:100');
    expect(nextBatch.promptText).toContain('continue scanning the REMAINING unscanned areas');
  });

  it('prepares final synthesis prompt with full evidence list', () => {
    const sessionId = 'bridge-synth-sess';
    const store = getOrCreateEvidenceStore(sessionId);
    store.addEvidence({
      category: 'compiler_error',
      title: 'Syntax error',
      description: 'Unexpected token',
      filePath: 'src/bad.ts',
    });

    const synth = prepareFinalSynthesisPrompt(sessionId, undefined);
    expect(synth.evidenceCount).toBe(1);
    expect(synth.promptText).toContain('[SYSTEM NOTE: FINAL SYNTHESIS REVIEW]');
    expect(synth.promptText).toContain('Dưới đây là toàn bộ 1 bằng chứng/lỗi cụ thể');
    expect(synth.promptText).toContain('Syntax error');
  });
});
