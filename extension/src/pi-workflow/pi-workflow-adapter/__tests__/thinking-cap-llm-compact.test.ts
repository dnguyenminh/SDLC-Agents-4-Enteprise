import { describe, it, expect, vi } from 'vitest';
import { compactCappedThinkingWithLlm, llmCompactedThinkingLines } from '../thinking-cap-llm-compact.js';
import type { CompactionLlm } from '../../peer/worker-compaction-llm-types.js';

const longThinking = 'Step 1: checked PropertyDef.java:10 (390 lines). '.repeat(40); // ~2000 chars

describe('compactCappedThinkingWithLlm', () => {
  it('calls llm with disableThinking:true and returns compressed summary', async () => {
    const chat = vi.fn().mockResolvedValue('Verified: PropertyDef.java has 390 lines. Next: inspect ServiceDef.java.');
    const llm: CompactionLlm = { chat };
    const res = await compactCappedThinkingWithLlm(llm, longThinking, 'audit LOC');
    expect(res).toContain('PropertyDef.java has 390 lines');
    expect(chat).toHaveBeenCalledTimes(1);
    expect(chat.mock.calls[0]?.[1]?.disableThinking).toBe(true);
    expect(llmCompactedThinkingLines(res!).join('\n')).toContain('LLM-compacted summary');
  });

  it('rejects non-compressing output (ratio guard) and fails open', async () => {
    const llm: CompactionLlm = { chat: vi.fn().mockResolvedValue(longThinking) };
    expect(await compactCappedThinkingWithLlm(llm, longThinking)).toBeUndefined();
  });

  it('fails open on missing llm, short input, empty reply, or thrown error', async () => {
    expect(await compactCappedThinkingWithLlm(undefined, longThinking)).toBeUndefined();
    expect(await compactCappedThinkingWithLlm({ chat: vi.fn() }, 'too short')).toBeUndefined();
    expect(await compactCappedThinkingWithLlm({ chat: vi.fn().mockResolvedValue('   ') }, longThinking)).toBeUndefined();
    expect(await compactCappedThinkingWithLlm({ chat: vi.fn().mockRejectedValue(new Error('timeout')) }, longThinking)).toBeUndefined();
  });
});
