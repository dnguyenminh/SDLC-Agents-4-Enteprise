/**
 * CHAT-LOOP-CONT — the bounded stream-loop auto-continuation loop for the
 * session turn path (runStreamLoopTurn). Contract (user decision): on a
 * detected loop the degenerate run is ABORTED and a fresh continuation
 * message re-prompts the SAME session — the turn continues, never a silent
 * mid-sentence stop ("ngừng ngang").
 */
import { describe, it, expect, vi } from 'vitest';
import { runStreamLoopTurn, type LoopPromptTurnFn } from '../session-turn-stream-loop.js';
import type { StreamHandler } from '../../../mcp/stream-handler.js';
import { getOrCreateEvidenceStore, clearEvidenceStore } from '../../session-host/session-evidence-store.js';

interface RecordedEvent {
  op: 'token' | 'thinking' | 'complete';
  content?: string;
  streamId: string;
}

/** Records emitToken/emitThinking/emitComplete without a real StreamHandler. */
function fakeStreamHandler(): StreamHandler & { events: RecordedEvent[] } {
  const events: RecordedEvent[] = [];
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
  } as never;
}

/** A degenerate 64-char fragment — trips the monitor's default threshold. */
const FRAG64 = 'peer-runtime-fragment-that-is-exactly-64-chars-long'.padEnd(64, 'x');

describe('runStreamLoopTurn (session path — thinking loop auto-continuation)', () => {
  it('aborts, notices, and re-prompts the SAME session with the anchor — turn continues', async () => {
    const prompts: string[] = [];
    const aborts = vi.fn();
    const handler = fakeStreamHandler();
    const promptTurn: LoopPromptTurnFn = vi.fn(async (text, onToken?, _onTool?, onThinking?) => {
      prompts.push(text);
      if (prompts.length === 1) {
        // Attempt 1: coherent start, then the degeneration spiral.
        onThinking?.('analyzing the peer runtime Map lifecycle ');
        for (let i = 0; i < 20; i++) onThinking?.(FRAG64);
        return { text: '', toolCalls: [], sessionFile: '/s.jsonl' }; // aborted-run settle
      }
      // Attempt 2 (continuation): the model recovers and answers.
      onToken?.('final answer');
      return { text: 'final answer', toolCalls: [], sessionFile: '/s.jsonl' };
    });

    const outcome = await runStreamLoopTurn<{ text: string }>({
      promptTurn,
      streamHandler: handler,
      initialPrompt: 'user question',
      firstStreamId: 'sid-1',
      maxContinues: 1,
      timeoutMs: 0,
      onToolEvent: () => undefined,
      abortActiveSession: aborts,
    });

    expect(outcome.kind).toBe('done');
    if (outcome.kind !== 'done') return;
    // The turn CONTINUED: two prompts, second is the anchored continuation.
    expect(promptTurn).toHaveBeenCalledTimes(2);
    expect(prompts[1]).toContain('[SYSTEM NOTE]');
    expect(prompts[1]).toContain('analyzing the peer runtime Map lifecycle');
    expect(prompts[1]).toContain('Do NOT repeat');
    // The degenerate run was aborted exactly once.
    expect(aborts).toHaveBeenCalledTimes(1);
    // VISIBLE, never silent: a notice was streamed between the two attempts.
    const notice = handler.events.find((e) => e.op === 'token' && e.content?.includes('auto-continuing'));
    expect(notice).toBeDefined();
    // Final result flows back + a fresh stream identity closed the turn.
    expect(outcome.res?.text).toBe('final answer');
    expect(outcome.finalStreamId).not.toBe('sid-1');
    expect(outcome.continuationPrompts).toHaveLength(1);
    expect(outcome.loopKinds).toEqual(['thinking']);
    // The final answer streamed on the continuation stream. The FINAL
    // emitComplete is the CALLER's job (it owns the non-streaming fallback),
    // so the helper's last event is the answer token itself.
    const lastEvent = handler.events[handler.events.length - 1];
    expect(lastEvent.op).toBe('token');
    expect(lastEvent.content).toBe('final answer');
    expect(lastEvent.streamId).toBe(outcome.finalStreamId);
  });

  it('ends with a VISIBLE stop notice when the continuation budget is exhausted', async () => {
    const aborts = vi.fn();
    const handler = fakeStreamHandler();
    const promptTurn: LoopPromptTurnFn = vi.fn(async (_text, _onToken?, _onTool?, onThinking?) => {
      onThinking?.('coherent start ');
      for (let i = 0; i < 20; i++) onThinking?.(FRAG64);
      return { text: '', toolCalls: [], sessionFile: '/s.jsonl' };
    });

    const outcome = await runStreamLoopTurn<{ text: string }>({
      promptTurn,
      streamHandler: handler,
      initialPrompt: 'q',
      firstStreamId: 'sid-1',
      maxContinues: 0, // budget disabled → degeneration ends the turn VISIBLY
      timeoutMs: 0,
      onToolEvent: () => undefined,
      abortActiveSession: aborts,
    });

    expect(outcome.kind).toBe('done');
    expect(promptTurn).toHaveBeenCalledTimes(1); // no continuation attempted
    expect(aborts).toHaveBeenCalledTimes(1);
    const stop = handler.events.find((e) => e.op === 'token' && e.content?.includes('limit reached'));
    expect(stop).toBeDefined();
  });

  it('images ride ONLY the first attempt (continuations are text-only)', async () => {
    const optsSeen: unknown[] = [];
    const handler = fakeStreamHandler();
    const promptTurn: LoopPromptTurnFn = vi.fn(async (text, _a?, _b?, onThinking?, opts?) => {
      optsSeen.push(opts);
      if (optsSeen.length === 1) {
        onThinking?.('start ');
        for (let i = 0; i < 20; i++) onThinking?.(FRAG64);
        return { text: '' };
      }
      return { text: 'recovered' };
    });

    await runStreamLoopTurn({
      promptTurn,
      streamHandler: handler,
      initialPrompt: 'q',
      firstStreamId: 'sid-1',
      firstAttemptOpts: { images: [{ data: 'abc', mimeType: 'image/png' }] },
      maxContinues: 1,
      timeoutMs: 0,
      onToolEvent: () => undefined,
      abortActiveSession: () => undefined,
    });

    const first = optsSeen[0] as { images?: unknown[]; repetitiveGuard?: unknown };
    expect(first.images).toEqual([{ data: 'abc', mimeType: 'image/png' }]);
    // SA4E-445 S3: the per-turn guard is attached to every attempt.
    expect(first.repetitiveGuard).toBeDefined();
    const second = optsSeen[1] as { images?: unknown[]; repetitiveGuard?: unknown };
    expect(second.images).toBeUndefined();
    expect(second.repetitiveGuard).toBeDefined();
  });

  it('clean turns are untouched: single attempt, no notice, no abort', async () => {
    const aborts = vi.fn();
    const handler = fakeStreamHandler();
    const promptTurn: LoopPromptTurnFn = vi.fn(async (_text, onToken?) => {
      onToken?.('hello');
      return { text: 'hello', toolCalls: [], sessionFile: '/s.jsonl' };
    });

    const outcome = await runStreamLoopTurn<{ text: string }>({
      promptTurn,
      streamHandler: handler,
      initialPrompt: 'q',
      firstStreamId: 'sid-1',
      maxContinues: 1,
      timeoutMs: 0,
      onToolEvent: () => undefined,
      abortActiveSession: aborts,
    });

    expect(outcome.kind).toBe('done');
    if (outcome.kind !== 'done') return;
    expect(promptTurn).toHaveBeenCalledTimes(1);
    expect(aborts).not.toHaveBeenCalled();
    expect(outcome.finalStreamId).toBe('sid-1'); // same stream identity
    expect(outcome.sawToken).toBe(true);
    expect(handler.events.some((e) => e.content?.includes('loop'))).toBe(false);
  });

  it('per-attempt timeout resolves as timeout outcome (caller owns the UX)', async () => {
    const handler = fakeStreamHandler();
    const promptTurn: LoopPromptTurnFn = vi.fn(
      (_text, _a?, _b?, _c?, _d?) => new Promise<{ text: string }>(() => undefined) // never settles
    );

    const outcome = await runStreamLoopTurn<{ text: string }>({
      promptTurn,
      streamHandler: handler,
      initialPrompt: 'q',
      firstStreamId: 'sid-1',
      maxContinues: 1,
      timeoutMs: 25,
      onToolEvent: () => undefined,
      abortActiveSession: () => undefined,
    });

    expect(outcome.kind).toBe('timeout');
    if (outcome.kind !== 'timeout') return;
    expect(outcome.interruptedStreamId).toBe('sid-1');
  });

  it('automatically continues batches on TOOL_BUDGET_REACHED and concludes with Final Synthesis Review', async () => {
    const handler = fakeStreamHandler();
    const prompts: string[] = [];
    const sessionId = 'stream-loop-batch-sess';
    const { getOrCreateEvidenceStore, clearAllEvidenceStores } = await import('../../session-host/session-evidence-store.js');
    clearAllEvidenceStores();
    const store = getOrCreateEvidenceStore(sessionId);

    const promptTurn: LoopPromptTurnFn = vi.fn(async (text, onToken?) => {
      prompts.push(text);
      if (prompts.length === 1) {
        // Batch 1: finds a bug, hits tool budget
        store.addEvidence({
          category: 'compiler_error',
          title: 'Type error in backend',
          description: 'Type mismatch in request validator',
          filePath: 'backend/src/validator.ts',
        });
        return { text: 'Scanned backend', stopReason: 'batch-budget-reached' };
      }
      if (prompts.length === 2) {
        // Batch 2: scans frontend, completes batch exploration
        store.addEvidence({
          category: 'architectural_violation',
          title: 'Direct fetch bypass',
          description: 'Calling raw fetch instead of api client',
          filePath: 'frontend/src/api.ts',
        });
        return { text: 'Scanned frontend without errors' };
      }
      // Attempt 3: Final synthesis review
      onToken?.('Báo cáo Tổng hợp Cuối cùng: phát hiện 2 lỗi');
      return { text: 'Báo cáo Tổng hợp Cuối cùng: phát hiện 2 lỗi' };
    });

    const outcome = await runStreamLoopTurn<{ text: string }>({
      promptTurn,
      streamHandler: handler,
      initialPrompt: 'Review entire workspace',
      firstStreamId: 'sid-1',
      maxContinues: 1,
      timeoutMs: 0,
      onToolEvent: () => undefined,
      abortActiveSession: () => undefined,
      sessionId,
      maxBatchBudgetContinues: 3,
    });

    expect(outcome.kind).toBe('done');
    if (outcome.kind !== 'done') return;

    // 3 prompt attempts: initial batch, continuation batch, final synthesis review
    expect(promptTurn).toHaveBeenCalledTimes(3);
    expect(prompts[1]).toContain('[SYSTEM NOTE: BATCH CONTINUATION]');
    expect(prompts[1]).toContain('Type error in backend');
    expect(prompts[2]).toContain('[SYSTEM NOTE: FINAL SYNTHESIS REVIEW]');
    expect(prompts[2]).toContain('Type error in backend');
    expect(prompts[2]).toContain('Direct fetch bypass');

    // Notices emitted
    const batchNotice = handler.events.find((e) => e.content?.includes('Batch exploration checkpoint'));
    expect(batchNotice).toBeDefined();
    const synthNotice = handler.events.find((e) => e.content?.includes('Synthesizing final report'));
    expect(synthNotice).toBeDefined();

    expect(outcome.res?.text).toBe('Báo cáo Tổng hợp Cuối cùng: phát hiện 2 lỗi');
    expect(outcome.batchCount).toBe(1);
  });

  it('bounds batch continuations to configured max batches', async () => {
    const handler = fakeStreamHandler();
    const prompts: string[] = [];
    const sessionId = 'bounded-batch-sess';

    const promptTurn: LoopPromptTurnFn = vi.fn(async (text) => {
      prompts.push(text);
      if (prompts.length <= 2) {
        // Constantly hitting tool budget
        return { text: 'Batch progress', stopReason: 'batch-budget-reached' };
      }
      // Final synthesis
      return { text: 'Final bounded summary' };
    });

    const outcome = await runStreamLoopTurn<{ text: string }>({
      promptTurn,
      streamHandler: handler,
      initialPrompt: 'Scan huge repo',
      firstStreamId: 'sid-1',
      maxContinues: 1,
      timeoutMs: 0,
      onToolEvent: () => undefined,
      abortActiveSession: () => undefined,
      sessionId,
      maxBatchBudgetContinues: 2, // bounded to 2 batches
    });

    expect(outcome.kind).toBe('done');
    if (outcome.kind !== 'done') return;
    // Batch 1 (initial), Batch 2 (continuation 1), Batch 3 (continuation 2 reaches limit), Final Synthesis
    expect(promptTurn).toHaveBeenCalledTimes(4);
    expect(prompts[3]).toContain('[SYSTEM NOTE: FINAL SYNTHESIS REVIEW]');
    expect(outcome.res?.text).toBe('Final bounded summary');
  });

  describe('Small tier thinking token budget cap (<= 16K context)', () => {
    it('aborts runaway thinking (>4,000 chars) on small tier (16K) and re-prompts to call tools', async () => {
      const prompts: string[] = [];
      const aborts = vi.fn();
      const handler = fakeStreamHandler();
      const promptTurn: LoopPromptTurnFn = vi.fn(async (text, onToken?, _onTool?, onThinking?) => {
        prompts.push(text);
        if (prompts.length === 1) {
          onThinking?.('Initial thinking: need to inspect file ');
          // Emit 4,500 chars of non-repetitive reasoning (avoids repetition monitor tripping)
          for (let i = 0; i < 90; i++) {
            onThinking?.(`analyzing dependency graph block item index ${i} in detail. `);
          }
          return { text: '', toolCalls: [] };
        }
        onToken?.('Proceeding with code_search directly.');
        return { text: 'Proceeding with code_search directly.', toolCalls: [] };
      });

      const outcome = await runStreamLoopTurn<{ text: string }>({
        promptTurn,
        streamHandler: handler,
        initialPrompt: 'Find why test failed',
        firstStreamId: 'sid-small-1',
        maxContinues: 1,
        timeoutMs: 0,
        onToolEvent: () => undefined,
        abortActiveSession: aborts,
        nCtx: 16384, // Small Tier
      });

      expect(outcome.kind).toBe('done');
      expect(aborts).toHaveBeenCalledTimes(1);
      expect(promptTurn).toHaveBeenCalledTimes(2);
      expect(prompts[1]).toContain('exceeded the safe thinking token budget on small context window (<= 16K)');
      expect(prompts[1]).toContain('STOP prolonged internal monologue immediately');
      const notice = handler.events.find((e) => e.op === 'token' && e.content?.includes('Thinking token budget reached'));
      expect(notice).toBeDefined();
    });

    it('does NOT trip on large context (32K+) for 4,500 chars thinking', async () => {
      const aborts = vi.fn();
      const handler = fakeStreamHandler();
      const promptTurn: LoopPromptTurnFn = vi.fn(async (_text, onToken?, _onTool?, onThinking?) => {
        for (let i = 0; i < 90; i++) {
          onThinking?.(`analyzing dependency graph block item index ${i} in detail. `);
        }
        onToken?.('Done thinking.');
        return { text: 'Done thinking.' };
      });

      const outcome = await runStreamLoopTurn<{ text: string }>({
        promptTurn,
        streamHandler: handler,
        initialPrompt: 'Question',
        firstStreamId: 'sid-large-1',
        maxContinues: 1,
        timeoutMs: 0,
        onToolEvent: () => undefined,
        abortActiveSession: aborts,
        nCtx: 32768, // Large Tier (>16K)
      });

      expect(outcome.kind).toBe('done');
      expect(aborts).not.toHaveBeenCalled();
      expect(promptTurn).toHaveBeenCalledTimes(1);
    });

    it('emits stopped notice when thinking budget continues are exhausted', async () => {
      const aborts = vi.fn();
      const handler = fakeStreamHandler();
      const promptTurn: LoopPromptTurnFn = vi.fn(async (_text, _onToken?, _onTool?, onThinking?) => {
        for (let i = 0; i < 90; i++) {
          onThinking?.(`endless rambling block item number ${i} in internal monologue. `);
        }
        return { text: '' };
      });

      const outcome = await runStreamLoopTurn<{ text: string }>({
        promptTurn,
        streamHandler: handler,
        initialPrompt: 'Question',
        firstStreamId: 'sid-exhaust-1',
        maxContinues: 0, // no continues allowed
        timeoutMs: 0,
        onToolEvent: () => undefined,
        abortActiveSession: aborts,
        nCtx: 16384,
      });

      expect(outcome.kind).toBe('done');
      expect(aborts).toHaveBeenCalledTimes(1);
      const stoppedNotice = handler.events.find((e) => e.op === 'token' && e.content?.includes('Thinking token budget limit reached'));
      expect(stoppedNotice).toBeDefined();
    });

    it('resets thinking accumulation on tool calls, allowing multi-step sessions to run without aborting', async () => {
      const aborts = vi.fn();
      const handler = fakeStreamHandler();
      // Simulate 50 tool calls, each with 200 chars of thinking (10,000 chars total across all steps)
      // Since each step is <= 200 chars (< 4,000), it should NEVER abort!
      const promptTurn: LoopPromptTurnFn = vi.fn(async (_text, onToken?, onTool?, onThinking?) => {
        for (let step = 0; step < 50; step++) {
          onThinking?.('Thinking about step ' + step + ' '.repeat(170));
          onTool?.({ phase: 'end', id: 'tool-' + step, name: 'read' } as never);
        }
        onToken?.('Review finished successfully.');
        return { text: 'Review finished successfully.' };
      });

      const outcome = await runStreamLoopTurn<{ text: string }>({
        promptTurn,
        streamHandler: handler,
        initialPrompt: 'Review whole repo',
        firstStreamId: 'sid-multistep-1',
        maxContinues: 1,
        timeoutMs: 0,
        onToolEvent: () => undefined,
        abortActiveSession: aborts,
        nCtx: 16384,
      });

      expect(outcome.kind).toBe('done');
      expect(aborts).not.toHaveBeenCalled();
      expect(promptTurn).toHaveBeenCalledTimes(1);
      expect(outcome.res?.text).toBe('Review finished successfully.');
    });

    it('when interrupted mid-way after tool execution, auto-retries and delivers synthesized summary report', async () => {
      const aborts = vi.fn();
      const handler = fakeStreamHandler();
      let attempt = 0;

      const promptTurn: LoopPromptTurnFn = vi.fn(async (text, onToken?, onTool?, onThinking?) => {
        attempt++;
        if (attempt === 1) {
          // Attempt 1: calls tools, then thinking budget is exceeded
          onTool?.({ phase: 'end', id: 'tool-diag-1', name: 'check_git' } as never);
          onThinking?.('Thinking excessively '.repeat(200)); // > 4000 chars
          return { text: '' };
        }
        // Attempt 2 (Auto-retry synthesis prompt): produces the summary
        expect(text).toContain('[SYSTEM NOTE: INTERRUPTED TURN AUTO-SUMMARY RETRY]');
        onToken?.('Summary: All diagnostic checks passed.');
        return { text: 'Summary: All diagnostic checks passed.' };
      });

      const outcome = await runStreamLoopTurn<{ text: string }>({
        promptTurn,
        streamHandler: handler,
        initialPrompt: 'Run audit',
        firstStreamId: 'sid-audit-1',
        maxContinues: 0, // Budget exhausted immediately on trip
        timeoutMs: 0,
        onToolEvent: () => undefined,
        abortActiveSession: aborts,
        nCtx: 16384, // Small tier triggers thinking cap
      });

      expect(outcome.kind).toBe('done');
      expect(aborts).toHaveBeenCalledTimes(1);
      // Auto-retry synthesis was triggered:
      expect(promptTurn).toHaveBeenCalledTimes(2);
      expect(outcome.res?.text).toBe('Summary: All diagnostic checks passed.');
      expect(outcome.sawToken).toBe(true);
      // Notice of auto-summary was emitted:
      expect(handler.events.some((e) => e.op === 'token' && e.content?.includes('tóm tắt lại'))).toBe(true);
    });

    it('handles AbortError gracefully when TOKEN_HEADROOM_REACHED occurs and completes synthesis pass', async () => {
      const aborts = vi.fn();
      const handler = fakeStreamHandler();
      let attempt = 0;
      const sessionId = 'session-headroom-test';
      clearEvidenceStore(sessionId);
      const store = getOrCreateEvidenceStore(sessionId);
      store.addEvidence({
        category: 'architectural_violation',
        title: 'Batch Checkpoint: Token Headroom 70% Reached',
        description: 'TOKEN_HEADROOM_REACHED: Token usage has reached 70% of usable context budget.',
      });

      const promptTurn: LoopPromptTurnFn = vi.fn(async (text, onToken?, onTool?) => {
        attempt++;
        if (attempt === 1) {
          // Attempt 1: tool calls reach token headroom, triggering session.abort() which throws AbortError
          onTool?.({ phase: 'end', id: 'call-123', name: 'find' } as never);
          const err = new Error('This operation was aborted');
          err.name = 'AbortError';
          throw err;
        }
        // Attempt 2: Synthesis pass triggered automatically with evidence store
        expect(text).toContain('[SYSTEM NOTE: FINAL SYNTHESIS REVIEW]');
        onToken?.('Final Diagnosis: Identified 1 headroom checkpoint and confirmed system health.');
        return { text: 'Final Diagnosis: Identified 1 headroom checkpoint and confirmed system health.' };
      });

      const outcome = await runStreamLoopTurn<{ text: string }>({
        promptTurn,
        streamHandler: handler,
        initialPrompt: 'Inspect codebase',
        firstStreamId: 'sid-headroom-1',
        maxContinues: 0,
        timeoutMs: 0,
        onToolEvent: () => undefined,
        abortActiveSession: aborts,
        sessionId,
      });

      expect(outcome.kind).toBe('done');
      expect(promptTurn).toHaveBeenCalledTimes(2);
      expect(outcome.res?.text).toContain('Final Diagnosis:');
      expect(outcome.sawToken).toBe(true);
      expect(handler.events.some((e) => e.op === 'token' && e.content?.includes('Synthesizing final report'))).toBe(true);
      clearEvidenceStore(sessionId);
    });

    it('handles AbortError with context exhaustion fallback: generates markdown summary from SessionEvidenceStore when LLM cannot respond', async () => {
      const aborts = vi.fn();
      const handler = fakeStreamHandler();
      let attempt = 0;
      const sessionId = 'session-exhaustion-test';
      clearEvidenceStore(sessionId);
      const store = getOrCreateEvidenceStore(sessionId);
      store.addEvidence({
        category: 'compiler_error',
        title: 'TS2304: Cannot find name Foo',
        description: 'File /src/foo.ts:12:3',
        filePath: '/src/foo.ts',
        lineNumber: 12,
        snippet: 'const x = Foo.bar();',
      });

      const promptTurn: LoopPromptTurnFn = vi.fn(async (_text, _onToken, onTool) => {
        attempt++;
        if (attempt === 1) {
          onTool?.({ phase: 'end', id: 'call-compile', name: 'compile' } as never);
          const err = new Error('TOKEN_HEADROOM_REACHED: Token usage has reached 70% of usable context budget.');
          err.name = 'AbortError';
          throw err;
        }
        // Attempt 2: synthesis pass called, but LLM fails due to 400 exceed_context_size_error
        const err = new Error('400 exceed_context_size_error: Context window exceeded');
        throw err;
      });

      const outcome = await runStreamLoopTurn<{ text: string }>({
        promptTurn,
        streamHandler: handler,
        initialPrompt: 'Review build errors',
        firstStreamId: 'sid-exhaustion-1',
        maxContinues: 0,
        timeoutMs: 0,
        onToolEvent: () => undefined,
        abortActiveSession: aborts,
        sessionId,
      });

      expect(outcome.kind).toBe('done');
      // Should not throw and should deliver markdown fallback containing the recorded evidence
      expect(outcome.res?.text).toContain('### 📋 Báo cáo tổng kết quá trình thực thi');
      expect(outcome.res?.text).toContain('[COMPILER_ERROR]');
      expect(outcome.res?.text).toContain('TS2304: Cannot find name Foo');
      expect(outcome.res?.text).toContain('/src/foo.ts:12');
      expect(outcome.sawToken).toBe(true);
      clearEvidenceStore(sessionId);
    });
  });

  /**
   * SA4E-445 S2 — the defect: `handlePromptAbort` APPENDS the ⚠️ warning to
   * whatever prose the model already streamed. The old break condition
   * (`text.startsWith('⚠️')`) therefore classified a mid-answer trip as a
   * finished answer and returned `done` — no synthesis, no fallback, silence.
   */
  describe('SA4E-445 S2 — guard trip AFTER streamed prose must still recover', () => {
    it('recovers the Final Synthesis turn when the guard trips mid-answer (no silent done)', async () => {
      const handler = fakeStreamHandler();
      const prompts: string[] = [];
      const sessionId = 's2-trip-after-prose';
      clearEvidenceStore(sessionId);
      const store = getOrCreateEvidenceStore(sessionId);

      const promptTurn: LoopPromptTurnFn = vi.fn(async (text, onToken?) => {
        prompts.push(text);
        if (prompts.length === 1) {
          store.addEvidence({
            category: 'compiler_error',
            title: 'TS2304: Cannot find name Foo',
            description: 'Compilation failed in validator',
            filePath: 'backend/src/validator.ts',
          });
          return {
            text: 'Scanned batch 1',
            stopReason: 'batch-budget-reached',
            tripped: true,
            tripReason: 'TOOL_BUDGET_REACHED',
          };
        }
        if (prompts.length === 2) return { text: 'Scanned batch 2 — no new errors' };
        if (prompts.length === 3) {
          // The Final Synthesis turn streams REAL prose, THEN the headroom
          // guard aborts and the warning is appended to that prose.
          onToken?.('Báo cáo sơ bộ: đã quét xong backend và frontend…');
          return {
            text: 'Báo cáo sơ bộ: đã quét xong backend và frontend…\n\n⚠️ TOKEN_HEADROOM_REACHED: Token usage has reached 70% of usable context budget.',
            stopReason: 'batch-budget-reached',
            tripped: true,
            tripReason: 'TOKEN_HEADROOM_REACHED',
          };
        }
        // 4th prompt = interrupted-turn recovery (must exist).
        onToken?.('Báo cáo tổng hợp cuối cùng: 1 lỗi TypeScript TS2304.');
        return { text: 'Báo cáo tổng hợp cuối cùng: 1 lỗi TypeScript TS2304.' };
      });

      const outcome = await runStreamLoopTurn<{ text: string }>({
        promptTurn,
        streamHandler: handler,
        initialPrompt: 'Review entire workspace',
        firstStreamId: 'sid-s2-1',
        maxContinues: 0,
        timeoutMs: 0,
        onToolEvent: () => undefined,
        abortActiveSession: () => undefined,
        sessionId,
        maxBatchBudgetContinues: 3,
      });

      expect(outcome.kind).toBe('done');
      if (outcome.kind !== 'done') return;
      // Regression: the tripped synthesis turn MUST trigger the recovery prompt.
      expect(promptTurn).toHaveBeenCalledTimes(4);
      expect(prompts[3]).toContain('[SYSTEM NOTE: FINAL SYNTHESIS REVIEW]');
      expect(prompts[3]).toContain('TS2304');
      // The user sees the recovered report, never the dangling prose alone.
      expect(outcome.res?.text).toBe('Báo cáo tổng hợp cuối cùng: 1 lỗi TypeScript TS2304.');
      expect(outcome.res?.text).not.toContain('⚠️');
      // Visible recovery notice.
      expect(handler.events.some((e) => e.op === 'token' && e.content?.includes('tóm tắt lại'))).toBe(true);
      clearEvidenceStore(sessionId);
    });

    it('delivers the markdown fallback when the recovery prompt cannot answer', async () => {
      const handler = fakeStreamHandler();
      const prompts: string[] = [];
      const sessionId = 's2-trip-recovery-empty';
      clearEvidenceStore(sessionId);

      const promptTurn: LoopPromptTurnFn = vi.fn(async (text, onToken?, onTool?) => {
        prompts.push(text);
        if (prompts.length === 1) {
          onTool?.({ phase: 'end', id: 'call-1', name: 'compile' } as never);
          return {
            text: 'Partial scan',
            stopReason: 'batch-budget-reached',
            tripped: true,
            tripReason: 'TOOL_BUDGET_REACHED',
          };
        }
        if (prompts.length === 2) return { text: 'Batch 2 clean' };
        if (prompts.length === 3) {
          onToken?.('Phân tích dở dang…');
          return {
            text: 'Phân tích dở dang…\n\n⚠️ TOKEN_HEADROOM_REACHED: Token usage has reached 70% of usable context budget.',
            stopReason: 'batch-budget-reached',
            tripped: true,
            tripReason: 'TOKEN_HEADROOM_REACHED',
          };
        }
        return { text: '' }; // recovery prompt yields nothing
      });

      const outcome = await runStreamLoopTurn<{ text: string }>({
        promptTurn,
        streamHandler: handler,
        initialPrompt: 'Audit workspace',
        firstStreamId: 'sid-s2-2',
        maxContinues: 0,
        timeoutMs: 0,
        onToolEvent: () => undefined,
        abortActiveSession: () => undefined,
        sessionId,
        maxBatchBudgetContinues: 3,
      });

      expect(outcome.kind).toBe('done');
      if (outcome.kind !== 'done') return;
      expect(promptTurn).toHaveBeenCalledTimes(4);
      expect(prompts[3]).toContain('[SYSTEM NOTE: INTERRUPTED TURN AUTO-SUMMARY RETRY]');
      expect(outcome.res?.text).toContain('### 📋 Báo cáo tổng kết quá trình thực thi');
      expect(outcome.sawToken).toBe(true);
      clearEvidenceStore(sessionId);
    });
  });
});
