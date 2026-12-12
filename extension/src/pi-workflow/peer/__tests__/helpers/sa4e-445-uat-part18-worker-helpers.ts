/** SA4E-445 Part 18C - Worker continuation test helpers. */

import { vi } from 'vitest';

const SYNTH_MARK = 'Write your FINAL report now';
/**
 * SA4E-445 KK6 — the FORCED report-only prompt (the ONE turn of a worker that
 * was already CUT during the exploration: the intermediate synthesis turn is
 * skipped).
 */
const FORCED_MARK = 'STOP internal monologue NOW';

/** True for the intermediate synthesis prompt OR the forced report-only prompt. */
const isReportPrompt = (text: string) => text.includes(SYNTH_MARK) || text.includes(FORCED_MARK);

/** Helper: create tool calls array. */
export const tools = (n: number) => new Array(n).fill({ name: 'read' });

/** Helper: create promptTurn mock for batch brake scenario. */
export function createBatchBrakePrompt(): ReturnType<typeof vi.fn> {
  return vi.fn(async (text: string) => {
    if (isReportPrompt(text)) {
      return { text: 'FINAL: a.ts:10 null deref', toolCalls: [] };
    }
    return { text: "Still exploring…", toolCalls: tools(1), stopReason: 'batch-budget-reached' };
  });
}

/** Helper: create promptTurn mock for headroom brake scenario. */
export function createHeadroomBrakePrompt(): ReturnType<typeof vi.fn> {
  return vi.fn(async (text: string) => {
    if (isReportPrompt(text)) {
      return { text: 'FINAL REPORT: a.ts:1 issue; b.ts:2 issue', toolCalls: [] };
    }
    return { text: "Reading files…", toolCalls: tools(2), stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED' };
  });
}

/** Helper: create promptTurn mock for circuit-breaker with intent scenario. */
export function createCircuitBreakerIntentPrompt(): ReturnType<typeof vi.fn> {
  return vi.fn(async (text: string) => {
    if (isReportPrompt(text)) {
      return { text: 'FINAL REPORT: findings from what I checked', toolCalls: [] };
    }
    return {
      text: 'Let me locate the files by writing search results to disk.',
      toolCalls: [{ name: 'grep' }],
      stopReason: 'circuit-breaker',
      tripped: true,
      tripReason: 'CIRCUIT_BREAKER',
    };
  });
}

/** Helper: create promptTurn mock for length stop scenario. */
export function createLengthStopPrompt(): ReturnType<typeof vi.fn> {
  return vi.fn(async (text: string) => {
    if (isReportPrompt(text)) {
      return { text: 'FINAL REPORT: a.ts:10 null deref', toolCalls: [] };
    }
    return {
      text: 'I have checked the queue and cache files, now writing up…',
      toolCalls: [
        { name: 'read', arguments: { path: 'backend/src/rag/async-queue.ts' } },
        { name: 'read', arguments: { path: 'backend/src/rag/semantic-cache.ts' } },
      ],
      stopReason: 'length',
    };
  });
}

export { FORCED_MARK, SYNTH_MARK };