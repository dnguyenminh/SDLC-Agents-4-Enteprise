/**
 * SA4E-411 DEV-FIX-2 — SA4E-421 reproduction tests (TA-REVIEW-B §3):
 * evidence→toolCallId mapping, role scoping, index-based eviction with shared
 * tool_call_id, Goal sentence rule, evidence exemption in the end-to-end path.
 */
import { describe, it, expect } from 'vitest';
import { batchEvict, historyMessageFromToolResult, type HistoryMessage } from '../eviction.js';
import { parseScratchpad, referencedEvidenceIds, validateScratchpad } from '../scratchpad.js';

const SP = (goal: string, facts = 'src/a.ts:1 -> evidence:ev-1 matters') =>
  `<scratchpad>\n* Goal: ${goal}\n* DeadEnds: none\n* Facts: ${facts}\n* Plan: read it\n</scratchpad>`;

describe('421 evidence → toolCallId exemption', () => {
  it('a tool result exempts itself only through its evidenceIds, not through a raw toolCallId match', () => {
    const exempt = referencedEvidenceIds(SP('fix the loop'));
    const viaMapping = historyMessageFromToolResult('call-A', { dsl: 'x'.repeat(4000), evidenceIds: ['ev-1'] }, 9);
    // toolCallId equals the evidence id but carries no evidenceIds → must NOT be exempt
    const fakeMatch: HistoryMessage = { toolCallId: 'ev-1', role: 'tool', content: 'x'.repeat(4000), ageTurns: 9 };
    const r = batchEvict([viaMapping, fakeMatch], { tokenBudget: 1000, exemptEvidenceIds: exempt });
    expect(r.exemptedToolCallIds).toEqual(['call-A']);
    expect(r.evictedToolCallIds).toEqual(['ev-1']);
    expect(r.messages[0].evicted).toBeUndefined();
  });
});

describe('421 role scope and index-based eviction', () => {
  const big = 'x'.repeat(4000);
  it('never tombstones user/assistant messages even when they are the largest', () => {
    const msgs: HistoryMessage[] = [
      { toolCallId: 'u1', role: 'user', content: big, ageTurns: 9 },
      { toolCallId: 'a1', role: 'assistant', content: big, ageTurns: 9 },
      { toolCallId: 't1', role: 'tool', content: 'y'.repeat(400), ageTurns: 1 },
    ];
    const r = batchEvict(msgs, { tokenBudget: 1000 });
    expect(r.messages[0].evicted).toBeUndefined();
    expect(r.messages[1].evicted).toBeUndefined();
    expect(r.messages[0].content).toBe(big);
  });

  it('with the assistant call and the tool result sharing a tool_call_id, the TOOL result is tombstoned', () => {
    const msgs: HistoryMessage[] = [
      { toolCallId: 'tc-1', role: 'assistant', content: 'calling tool', ageTurns: 9 },
      { toolCallId: 'tc-1', role: 'tool', content: big, ageTurns: 9 },
    ];
    const r = batchEvict(msgs, { tokenBudget: 500 });
    expect(r.messages[0].evicted).toBeUndefined();
    expect(r.messages[0].content).toBe('calling tool');
    expect(r.messages[1].evicted).toBe(true);
    expect(r.messages[1].toolCallId).toBe('tc-1');
  });

  it('two tool results with the same tool_call_id are each evicted at their own index', () => {
    const msgs: HistoryMessage[] = [
      { toolCallId: 'dup', role: 'tool', content: big, ageTurns: 9 },
      { toolCallId: 'dup', role: 'tool', content: big, ageTurns: 8 },
    ];
    const r = batchEvict(msgs, { tokenBudget: 600 });
    expect(r.messages.filter((m) => m.evicted).length).toBe(2);
  });
});

describe('421 Goal single-sentence rule', () => {
  it.each(['Fix bug in foo.ts', 'Upgrade to v1.2', 'Fix foo.ts and bar.service.ts.'])('accepts %s', (goal) => {
    expect(validateScratchpad(SP(goal)).valid).toBe(true);
    expect(parseScratchpad(SP(goal)).goal).toBe(goal);
  });
  it('still rejects two real sentences', () => {
    expect(validateScratchpad(SP('Fix the bug. Then deploy it')).valid).toBe(false);
    expect(validateScratchpad(SP('Fix it! Now')).valid).toBe(false);
  });
});
