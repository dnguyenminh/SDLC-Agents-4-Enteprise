import { describe, it, expect } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { pruneOldestTurnsToFit } from '../transcript-compaction/turn-pruner.js';

const big = (n: number) => 'a'.repeat(n);
const sysMsg = (c: string): Message => ({ role: 'system', content: c, timestamp: 0 }) as Message;
const userMsg = (c: string): Message => ({ role: 'user', content: c, timestamp: 0 }) as Message;
const asstText = (c: string): Message => ({ role: 'assistant', content: [{ type: 'text', text: c }], timestamp: 0 }) as Message;

function jj28Scenario(): Message[] {
  return [
    sysMsg('system prompt'),
    userMsg(big(20000)),
    asstText(big(20000)),
    userMsg('[TEMP-KB COMPACTED CONTEXT] verified fact here'),
    userMsg(big(20000)),
    asstText(big(20000)),
    userMsg('latest question'),
    asstText(big(30000)),
  ];
}

describe('SA4E-445 JJ28 — digest message survives Stage 2 pass-2 pruning', () => {
  it('keeps the [TEMP-KB COMPACTED CONTEXT] message even when pass 2 runs (budget 500)', () => {
    const res = pruneOldestTurnsToFit(jj28Scenario(), 500);
    const joined = res.messages.map((m) => JSON.stringify(m)).join('\n');
    expect(joined).toContain('[TEMP-KB COMPACTED CONTEXT]');
  });

  it('still drops non-digest turns to reduce tokens (prunedCount > 0)', () => {
    const res = pruneOldestTurnsToFit(jj28Scenario(), 500);
    expect(res.prunedCount).toBeGreaterThan(0);
  });

  it('keeps digest for budget 2000 and 1200 too', () => {
    for (const budget of [2000, 1200]) {
      const res = pruneOldestTurnsToFit(jj28Scenario(), budget);
      const joined = res.messages.map((m) => JSON.stringify(m)).join('\n');
      expect(joined).toContain('[TEMP-KB COMPACTED CONTEXT]');
    }
  });
});
