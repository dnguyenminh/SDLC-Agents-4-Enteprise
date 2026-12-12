import { describe, expect, it } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { evictToolResultsByScore } from '../transcript-compaction/evidence-compactor.js';
import { batchEvict, isEvictedTombstone, type EvictionItem } from '../transcript-compaction/scratchpad-eviction.js';
import { flattenContent } from '../transcript-compaction/messages.js';
import { asstCall, toolRes, userMsg } from './helpers/sa4e-445-bb-fixtures.js';

const PATH = 'backend/src/modules/pega/expression/expressionNodes.ts';
const readEnvelope = JSON.stringify({
  status: 'ok', filePath: PATH, startLine: 1, endLine: 90,
  contentHash: 'abc123', content: 'x'.repeat(2000),
});

function compactorMessages(): Message[] {
  return [
    userMsg('compare two files'),
    asstCall('old', 'read_code_block'), toolRes('old', 'read_code_block', readEnvelope),
    asstCall('new', 'read_code_block'), toolRes('new', 'read_code_block', readEnvelope),
  ];
}

function directItem(): EvictionItem {
  return { toolCallId: 'direct', role: 'tool', content: readEnvelope, ageTurns: 2 };
}

describe('SA4E-445 JJ3 — eviction tombstones preserve successful-read semantics', () => {
  it('describes an evicted successful read as OK, not as an abort', () => {
    const out = evictToolResultsByScore(compactorMessages(), 600, {
      estimateTokens: (text) => Math.ceil(text.length / 4),
    });
    const old = out.messages.find((m) => (m as { toolCallId?: string }).toolCallId === 'old');
    const text = flattenContent((old as { content?: unknown }).content);
    expect(text.startsWith('[evicted tool_call_id=old')).toBe(true);
    expect(text).toContain(`OK: already read ${PATH}:1-90`);
    expect(text).toContain('NOT a read failure');
    expect(isEvictedTombstone(text, 'old')).toBe(true);
  });
});

describe('SA4E-445 R3 — every eviction path uses the OK tombstone', () => {
  it('batchEvict writes the same successful-read metadata', () => {
    const out = batchEvict([directItem()], 100);
    expect(out.evictedToolCallIds).toEqual(['direct']);
    expect(out.messages[0]!.content).toContain(`OK: already read ${PATH}:1-90`);
    expect(out.messages[0]!.content).toContain('NOT a read failure');
  });

  it('batchEvict marks other successful JSON tool output as OK', () => {
    const item = { ...directItem(), content: JSON.stringify({ status: 'ok', rows: ['x'.repeat(2000)] }) };
    const out = batchEvict([item], 100);
    expect(out.messages[0]!.content).toContain('OK: earlier tool output moved to TempKB');
    expect(out.messages[0]!.content).toContain('NOT an error');
  });
});
