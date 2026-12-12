import { describe, expect, it } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { applySessionContextEviction, resolveEffectiveHistoryBudget } from '../session-host/session-eviction-hook.js';
import { evictToolResultsByScore } from '../transcript-compaction/evidence-compactor.js';
import { SMALL_BUDGET, asstCall, toolRes, userMsg } from './helpers/sa4e-445-bb-fixtures.js';
import { flattenContent } from '../transcript-compaction/messages.js';

function readPair(id: string, chars: number): Message[] {
  const raw = JSON.stringify({
    status: 'ok', filePath: `src/${id}.ts`, startLine: 1, endLine: 90,
    contentHash: `hash-${id}`, content: 'x'.repeat(chars),
  });
  return [asstCall(id, 'read_code_block'), toolRes(id, 'read_code_block', raw)];
}

function transcript(ids: string[], chars = 3600): Message[] {
  return [userMsg('worker brief '.padEnd(5500, 'x')), ...ids.flatMap((id) => readPair(id, chars))];
}

describe('SA4E-445 JJ1 — static-aware worker history budget', () => {
  it('reclaims unused static budget without crossing the usable window', () => {
    const effective = resolveEffectiveHistoryBudget(SMALL_BUDGET, true, 2200);
    expect(effective).toBeGreaterThanOrEqual(9500);
    expect(effective).toBeLessThanOrEqual(13073 - 2000);
    expect(resolveEffectiveHistoryBudget(SMALL_BUDGET, true)).toBe(3922);
  });

  it('keeps four consecutive large reads below the eviction threshold', () => {
    const budget = resolveEffectiveHistoryBudget(SMALL_BUDGET, true, 2200);
    const result = evictToolResultsByScore(transcript(['a', 'b', 'c', 'd']), budget);
    expect(result.evictedCount).toBe(0);
  });

  it('evicts oldest reads first while protecting at least three recent reads', () => {
    const budget = resolveEffectiveHistoryBudget(SMALL_BUDGET, true, 2200);
    const result = evictToolResultsByScore(transcript(['a', 'b', 'c', 'd', 'e', 'f']), budget);
    const surviving = result.messages.filter((m) => {
      if ((m as { role?: string }).role !== 'toolResult') return false;
      const text = flattenContent((m as { content?: unknown }).content);
      return text.includes('"status":"ok"');
    });
    expect(result.evictedCount).toBeGreaterThan(0);
    expect(surviving.length).toBeGreaterThanOrEqual(3);
  });
});

describe('SA4E-445 JJ10 — historical thinking compacts before eviction', () => {
  it('does not evict three small reads because of thinking that is about to be stripped', () => {
    const thinking: Message = {
      role: 'assistant', timestamp: 0,
      content: [{ type: 'thinking', thinking: 'analysis '.repeat(1900) }],
    } as Message;
    const messages = [userMsg('review three files'), thinking, ...['a', 'b', 'c'].flatMap((id) => readPair(id, 2200))];
    const out = applySessionContextEviction(messages, {
      historyBudgetTokens: 3922, retainThinkingDigest: false,
    });
    expect(out.thinkingStrippedCount).toBe(1);
    expect(out.result?.evictedCount ?? 0).toBe(0);
    expect(JSON.stringify(out.messages)).not.toContain('analysis analysis');
    expect(out.messages.filter((m) => flattenContent((m as { content?: unknown }).content).includes('"status":"ok"'))).toHaveLength(3);
  });
});
