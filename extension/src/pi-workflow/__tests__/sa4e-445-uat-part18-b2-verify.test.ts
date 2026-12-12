/**
 * SA4E-445 Lane B2 — mutation-critical tests for JJ4/JJ11/JJ12/JJ28/P2.
 * Each `it` ≤ 20 lines. File ≤ 200 lines.
 */
import { describe, it, expect, vi } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { sectionsOf } from '../peer/worker-compaction-block-sections.js';
import { createToolLock } from '../session-host/session-tool-lock.js';
import { createThinkingAccumulator } from '../peer/worker-thinking-fallback.js';
import { pruneOldestTurnsToFit } from '../transcript-compaction/turn-pruner.js';
import { describeCoverage } from '../peer/worker-read-coverage.js';

describe('SA4E-445 JJ4 — hydrated taskText: Objective has no TASK POINTER', () => {
  it('objectiveOf picks scope-style line over [CLAIM-CHECK TASK POINTER]', () => {
    const sections = sectionsOf({
      task: '[CLAIM-CHECK TASK POINTER] taskKb=#652298 chars=4600\nYOUR NARROW SCOPE: src/a.ts\nROLE LENS: sa-agent',
      role: 'sa-agent', sessionId: 's1', workspaceRoot: '/ws',
      resultText: '', toolCalls: 0,
    });
    const objective = sections.find((s) => s.title === 'Objective');
    expect(objective?.lines[0]).toMatch(/^YOUR NARROW SCOPE:/);
    expect(objective?.lines[0]).not.toContain('CLAIM-CHECK TASK POINTER');
  });
});

describe('SA4E-445 JJ11 — forced turn locks ALL tools', () => {
  it('lockAllTools=true ⇒ setActiveToolsByName([]) — submit_finding removed', () => {
    const calls: string[][] = [];
    const session = { setActiveToolsByName: (n: string[]) => { calls.push(n); } };
    const lock = createToolLock(session, ['read_code_block', 'submit_finding', 'mem_search']);
    lock(true, true); // forced turn
    expect(calls[calls.length - 1]).toEqual([]);
    lock(false); // unlock
    expect(calls[calls.length - 1]).toEqual(['read_code_block', 'submit_finding', 'mem_search']);
  });

  it('lockAllTools=false (Synth 1) ⇒ keeps submit_finding', () => {
    const calls: string[][] = [];
    const session = { setActiveToolsByName: (n: string[]) => { calls.push(n); } };
    const lock = createToolLock(session, ['read_code_block', 'submit_finding']);
    lock(true); // Synth 1 — lockAllTools defaults to false
    expect(calls[calls.length - 1]).toEqual(['submit_finding']);
  });
});

describe('SA4E-445 JJ12 — resetTurn separates thinking blocks', () => {
  it('resetTurn clears buffer but NOT state.lastThinking', () => {
    const state: { lastThinking?: string } = { lastThinking: 'Z'.repeat(20000) };
    const acc = createThinkingAccumulator(state, () => undefined);
    acc.onThinking('short truncated'.repeat(100));
    acc.resetTurn();
    expect(state.lastThinking).toBe('Z'.repeat(20000));
  });

  it('short thinking does not overwrite longer lastThinking', () => {
    const state: { lastThinking?: string } = { lastThinking: 'x'.repeat(10000) };
    const acc = createThinkingAccumulator(state, () => undefined);
    acc.onThinking('y'.repeat(2400));
    expect(state.lastThinking).toBe('x'.repeat(10000));
  });
});

describe('SA4E-445 JJ28 — pruner keeps digest messages', () => {
  const digestMsg = (text: string): Message => ({
    role: 'user', content: text, timestamp: 0,
  }) as Message;

  it('pruneOldestTurnsToFit does not drop MIDDLE user message with [TEMP-KB COMPACTED CONTEXT]', () => {
    const big = (n: number) => 'a'.repeat(n);
    const messages: Message[] = [
      { role: 'system', content: 'sys', timestamp: 0 } as Message,
      { role: 'user', content: big(3000), timestamp: 0 } as Message,
      { role: 'assistant', content: [{ type: 'text', text: big(8000) }], timestamp: 0 } as Message,
      digestMsg('[TEMP-KB COMPACTED CONTEXT] verified fact here'), // own turn (user only)
      { role: 'user', content: big(2000), timestamp: 0 } as Message,  // droppable turn
      { role: 'assistant', content: [{ type: 'text', text: big(8000) }], timestamp: 0 } as Message,
      { role: 'user', content: 'latest question', timestamp: 0 } as Message,
      { role: 'assistant', content: [{ type: 'text', text: 'latest answer' }], timestamp: 0 } as Message,
    ];
    const res = pruneOldestTurnsToFit(messages, 1200);
    const joined = res.messages.map((m) => JSON.stringify(m)).join('\n');
    expect(joined).toContain('TEMP-KB COMPACTED CONTEXT');
    expect(res.tokensAfter).toBeLessThanOrEqual(1200);
  });
});

describe('SA4E-445 P2 — totalLines === 0 ⇒ missing: unknown', () => {
  it('describeCoverage returns missing: unknown when file size is 0', () => {
    const out = describeCoverage('empty.ts', [], 0);
    expect(out).toContain('missing: unknown');
    expect(out).not.toContain('missing: none');
  });

  it('describeCoverage returns missing: none when file size > 0 and fully covered', () => {
    const out = describeCoverage('full.ts', [{ start: 1, end: 10 }], 10);
    expect(out).toContain('missing: none');
  });
});
