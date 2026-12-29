/**
 * SA4E-445 — offload the FULL capped thinking to the Session Temp KB before
 * the thinking-budget continuation cuts it.
 *
 * Mandatory invariants:
 *  - 32K tier (8,000-char cap): the over-cap thinking is offloaded into
 *    `TempKbCompactionStore` (a `tkbId` comes back) and the continuation
 *    prompt carries the Key-Points Digest + the `[Full reasoning saved to
 *    Temp KB: <tkbId> …]` line + the `taskAnchorLine`;
 *  - FAIL-OPEN: a missing `sessionId` or a throwing store never crashes the
 *    turn — the legacy short-anchor prompt is produced instead.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { clearTempKbStore } from '../../session-host/temp-kb-compaction-store.js';
import {
  buildThinkingBudgetContinuationPrompt,
  handleLoopContinuation,
  isThinkingBudgetExceeded,
} from '../thinking-budget-cap.js';
import type { AssistantRepetitionMonitor } from '../../assistant-repetition-monitor.js';
import type { StreamHandler } from '../../../mcp/stream-handler.js';
import {
  offloadCappedThinkingToTempKb,
  type ThinkingCapKbContext,
} from '../thinking-cap-temp-kb.js';

let tmpDir: string;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thinking-cap-tkb-')); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

/** Thinking prose WITH real key points (file refs + confirmed facts + dead ends). */
function richThinking(chars: number): string {
  let out = '';
  let i = 0;
  while (out.length < chars) {
    out += `Step ${i}: read extension/src/pi-workflow/peer/worker-thinking-cap.ts:${i + 10} and confirmed the cap resets per step. `;
    if (i % 5 === 0) out += 'The grep path was ENOENT — ruled out the cache theory. ';
    i++;
  }
  return out.slice(0, chars);
}

const monitors = () => ({
  thinking: { uniqueTail: () => 'last coherent anchor' } as unknown as AssistantRepetitionMonitor,
  answer: { uniqueTail: () => '' } as unknown as AssistantRepetitionMonitor,
});

const fakeHandler = (): StreamHandler => ({
  emitToken: () => undefined, emitComplete: () => undefined,
} as unknown as StreamHandler);

describe('the 32K-tier cap (8,000 chars) is real', () => {
  it('isThinkingBudgetExceeded trips at exactly 8,000 chars on nCtx=32768', () => {
    expect(isThinkingBudgetExceeded(7999, { nCtx: 32768 })).toBe(false);
    expect(isThinkingBudgetExceeded(8000, { nCtx: 32768 })).toBe(true);
  });
});

describe('offload at the cap → full thinking lands in the Temp KB', () => {
  const kb = (over: Partial<ThinkingCapKbContext> = {}): ThinkingCapKbContext => ({
    sessionId: 'sess-cap-tkb', workspaceRoot: tmpDir, turnIndex: 2, fullThinking: richThinking(8000), ...over,
  });

  it('offloads the full text and returns a tkb id; the store file exists on disk', () => {
    const res = offloadCappedThinkingToTempKb(kb());
    expect(res.tkbId).toMatch(/^tkb-\d+$/);
    expect(res.keyPoints.fileLineRefs.length).toBeGreaterThan(0);
    const storeFile = path.join(tmpDir, '.code-intel', 'sessions', 'sess-cap-tkb', 'temp-kb-compaction.json');
    expect(fs.existsSync(storeFile)).toBe(true);
    const parsed = JSON.parse(fs.readFileSync(storeFile, 'utf8')) as { entries: Array<{ rawContent: string }> };
    // The FULL (tail-capped) thinking is stored — not just the 500-char anchor.
    expect(parsed.entries[0]!.rawContent.length).toBe(8000);
    clearTempKbStore('sess-cap-tkb');
  });

  it('the continuation prompt carries anchor + digest + tkb reference', () => {
    const prompt = handleLoopContinuation(
      'thinking', 'thinking_budget_exceeded', monitors(), fakeHandler(),
      'node-1', 0, 'stream-1', 'audit the worker thinking cap',
      undefined, 32768,
      kb(),
    );
    expect(prompt.promptText).toContain('[ORIGINAL USER REQUEST — stay on this task]'); // taskAnchorLine(originalTask)
    expect(prompt.promptText).toContain('audit the worker thinking cap');
    expect(prompt.promptText).toContain('Key files seen:');
    expect(prompt.promptText).toMatch(/\[Full reasoning saved to Temp KB: tkb-\d+ — retrieve via mem_search\/mem_get if needed\]/);
    clearTempKbStore('sess-cap-tkb');
  });
});

describe('FAIL-OPEN — the turn never crashes on a missing session or a broken store', () => {
  it('no sessionId → digest-only prompt (no tkb line), no throw', () => {
    const prompt = handleLoopContinuation(
      'thinking', 'thinking_budget_exceeded', monitors(), fakeHandler(),
      'node-1', 0, 'stream-1', 'task anchor survives',
      undefined, 32768,
      { fullThinking: richThinking(8000) }, // NO sessionId
    );
    expect(prompt.promptText).not.toContain('Full reasoning saved to Temp KB');
    expect(prompt.promptText).toContain('[ORIGINAL USER REQUEST — stay on this task]');
    expect(prompt.promptText).toContain('task anchor survives');
    expect(prompt.promptText).toContain('last coherent anchor');
  });

  it('a throwing store → fail-open digest-only prompt, no throw', async () => {
    vi.doMock('../../session-host/temp-kb-compaction-store.js', () => ({
      getOrCreateTempKbStore: () => { throw new Error('store exploded'); },
      hashCompactionKey: () => 'thinking:deadbeef',
    }));
    try {
      const mod = await import('../thinking-cap-temp-kb.js');
      const res = mod.offloadCappedThinkingToTempKb({
        sessionId: 'sess-broken', workspaceRoot: tmpDir, fullThinking: richThinking(8000),
      });
      expect(res.tkbId).toBeUndefined();
      expect(res.keyPoints.digest.length).toBeGreaterThan(0);
    } finally {
      vi.doUnmock('../../session-host/temp-kb-compaction-store.js');
      vi.resetModules();
    }
  });

  it('thin thinking without key points → nothing offloaded (no store pollution)', () => {
    const res = offloadCappedThinkingToTempKb({
      sessionId: 'sess-thin', workspaceRoot: tmpDir, fullThinking: 'hmm let me think... ok.',
    });
    expect(res.tkbId).toBeUndefined();
    const storeFile = path.join(tmpDir, '.code-intel', 'sessions', 'sess-thin', 'temp-kb-compaction.json');
    expect(fs.existsSync(storeFile)).toBe(false);
    clearTempKbStore('sess-thin');
  });
});

describe('the prompt builder accepts digest lines directly (no KB round-trip needed)', () => {
  it('appends the digest block between the anchor text and the stop lines', () => {
    const prompt = buildThinkingBudgetContinuationPrompt(
      'anchor text', 'the original task', undefined, 32768,
      ['Key files seen: a.ts', '[Full reasoning saved to Temp KB: tkb-7 — retrieve via mem_search/mem_get if needed]'],
    );
    expect(prompt).toContain('Key files seen: a.ts');
    expect(prompt.indexOf('tkb-7')).toBeGreaterThan(prompt.indexOf('anchor text'));
    expect(prompt).toContain('the original task');
  });

  it('omits the digest block entirely when no lines are given (byte-compatible legacy)', () => {
    const legacy = buildThinkingBudgetContinuationPrompt('anchor', undefined, undefined, 32768);
    expect(legacy).not.toContain('Temp KB');
  });
});
