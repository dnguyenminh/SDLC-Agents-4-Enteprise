/**
 * SA4E-411 Wave 4 (Gap #4 / SA4E-421) — Scratchpad format, score-based
 * evidence-exempt eviction, intra-turn proactive gate, hint parity & telemetry.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { logger } from '../../../logger.js';
import { resolveContextBudget } from '../../../pi-agent/context-budget-resolver.js';
import { usableTokensOf } from '../../../pi-agent/models/ContextBudget.js';
import {
  assertScratchpadBeforeToolCall,
  batchEvict,
  evictionScore,
  parseScratchpad,
  referencedEvidenceIds,
  ScratchpadError,
  tombstoneText,
  type EvictionItem,
} from '../scratchpad-eviction.js';
import { evictToolResultsByScore } from '../evidence-compactor.js';
import { governIntraTurnRequest, measureIntraTurnRequest } from '../../intra-turn-budget-gate.js';
import {
  allEngineContextFiles,
  applyEngineContextFilesOverride,
  ENGINE_SCRATCHPAD_VIRTUAL_FILE,
  initEngineContext,
  SCRATCHPAD_PROMPT_HINT,
} from '../../session-host/engine-context.js';
import { createScratchpadGuard } from '../../session-host/turn-guards.js';
import { createSessionPromptTurn } from '../../session-host/turn-executor.js';

const VALID_SCRATCHPAD = [
  'Inspecting retry backoff next.',
  '<scratchpad>',
  '* Goal: Fix payment retry backoff bug',
  '* DeadEnds: src/money.ts:1-10 -> formatting only',
  '* Facts: src/pay.ts:45 -> misses backoff [evidence:ev-keep]; src/cfg.yml:3 -> retries=3 [chunk:ch-keep]',
  '* Plan: read_code_block(src/pay.ts, 45, 90) - inspect retry loop',
  '</scratchpad>',
].join('\n');

const sysMsg = (c: string): Message => ({ role: 'system', content: c, timestamp: 0 }) as Message;
const userMsg = (c: string): Message => ({ role: 'user', content: c, timestamp: 0 }) as Message;
const asstCall = (id: string, name: string, text?: string): Message => ({
  role: 'assistant',
  content: [...(text ? [{ type: 'text', text }] : []), { type: 'toolCall', id, name, arguments: {} }],
  timestamp: 0,
}) as Message;
const toolRes = (toolCallId: string, toolName: string, text: string): Message => ({
  role: 'toolResult', toolCallId, toolName, content: [{ type: 'text', text }], isError: false, timestamp: 0,
}) as Message;
const wireText = (tokens: number, prefix = ''): string => prefix + 'x'.repeat(Math.max(0, tokens * 3 - prefix.length));

describe('SA4E-421 — Scratchpad parser & evictionScore formula', () => {
  it('computes S_evict = age*200 + tokens - referenced*1000 and -Infinity for exempt/inUse', () => {
    const base: EvictionItem = { toolCallId: 't1', role: 'tool', content: 'a'.repeat(400), ageTurns: 3 };
    expect(evictionScore(base)).toBe(700); // 3*200 + 100
    expect(evictionScore({ ...base, referencedInLastThought: true })).toBe(-300); // 700 - 1000
    expect(evictionScore({ ...base, inUse: true })).toBe(Number.NEGATIVE_INFINITY);
    expect(evictionScore({ ...base, exempt: true })).toBe(Number.NEGATIVE_INFINITY);
    expect(evictionScore({ ...base, evicted: true })).toBe(Number.NEGATIVE_INFINITY);
    expect(evictionScore(base, true)).toBe(Number.NEGATIVE_INFINITY);
  });

  it('parses 4 sections, extracts evidence/chunk IDs, and validates tail before tool call', () => {
    const sp = parseScratchpad(VALID_SCRATCHPAD);
    expect(sp.goal).toBe('Fix payment retry backoff bug');
    expect(sp.facts).toHaveLength(2);
    expect(referencedEvidenceIds(sp)).toEqual(new Set(['ev-keep', 'ch-keep']));
    expect(() => assertScratchpadBeforeToolCall(VALID_SCRATCHPAD)).not.toThrow();
    expect(() => assertScratchpadBeforeToolCall('Calling tool without scratchpad')).toThrow(ScratchpadError);
    expect(() => assertScratchpadBeforeToolCall(`${VALID_SCRATCHPAD}\nextra trailing text`)).toThrow(ScratchpadError);
  });

  it('batchEvict triggers >75%, drains <=70%, preserves tool_call_id tombstone', () => {
    const items: EvictionItem[] = [
      { toolCallId: 'old', role: 'tool', content: 'x'.repeat(2400), ageTurns: 5 }, // 600 tok
      { toolCallId: 'mid', role: 'tool', content: 'x'.repeat(1200), ageTurns: 2 }, // 300 tok
    ];
    const r = batchEvict(items, 1000);
    expect(r.batchTriggered).toBe(true);
    expect(r.evictedToolCallIds).toEqual(['old']);
    expect(r.tokensAfter).toBeLessThanOrEqual(700);
    expect(r.messages[0]).toMatchObject({ toolCallId: 'old', evicted: true, content: tombstoneText('old') });
  });
});

describe('SA4E-421 — evictToolResultsByScore on pi-ai Message[]', () => {
  it('triggers at >75%, drains <=70%, keeps referenced evidence & newest read_code_block, tombstones stale in-place', () => {
    const messages: Message[] = [
      sysMsg('sys'),
      userMsg('fix retry bug'),
      asstCall('tc-stale', 'search_symbols'),
      toolRes('tc-stale', 'search_symbols', wireText(400, 'stale result ')),
      asstCall('tc-ev', 'search_symbols'),
      toolRes('tc-ev', 'search_symbols', wireText(160, '[evidence:ev-keep] ')),
      asstCall('tc-ch', 'get_file_skeleton'),
      toolRes('tc-ch', 'get_file_skeleton', wireText(160, '[chunk:ch-keep] ')),
      asstCall('tc-read', 'read_code_block', VALID_SCRATCHPAD),
      toolRes('tc-read', 'read_code_block', wireText(160, 'function retry() {} ')),
    ];
    const beforeSnapshot = JSON.stringify(messages);
    const res = evictToolResultsByScore(messages, 1000); // >750 tok triggers
    expect(JSON.stringify(messages)).toBe(beforeSnapshot); // immutable
    expect(res.evictedCount).toBe(1);
    expect(res.tokensAfter).toBeLessThanOrEqual(700);
    expect(res.preservedIds).toEqual(expect.arrayContaining(['tc-ev', 'tc-ch', 'tc-read']));

    const byId = (id: string) => res.messages.find((m) => (m as { toolCallId?: string }).toolCallId === id) as { content: Array<{ text: string }> };
    expect(byId('tc-stale').content[0].text).toBe('[evicted tool_call_id=tc-stale]');
    expect(byId('tc-ev').content[0].text).toContain('evidence:ev-keep');
    expect(byId('tc-ch').content[0].text).toContain('chunk:ch-keep');
    expect(byId('tc-read').content[0].text).toContain('function retry()');
  });
});

describe('SA4E-421 — governIntraTurnRequest proactive eviction + FIFO safety net', () => {
  it('proactively evicts at >75% historyBudget before hitting 100% usable', () => {
    const budget = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const usable = usableTokensOf(budget);
    const base = measureIntraTurnRequest({ messages: [sysMsg('sys'), userMsg('go')], modelId: 'qwen-text', nCtxDetected: 16384 });
    const historyBudget = usable - (base.systemTokens + base.toolSchemaTokens);
    const chunk = Math.floor(historyBudget * 0.30); // 3 results ≈ 90% (>75%, <100%)
    const messages: Message[] = [
      sysMsg('sys'), userMsg('go'),
      asstCall('tc-old', 'search_symbols'), toolRes('tc-old', 'search_symbols', wireText(chunk)),
      asstCall('tc-ref', 'search_symbols'), toolRes('tc-ref', 'search_symbols', wireText(chunk, '[evidence:ev-keep] ')),
      asstCall('tc-cur', 'read_code_block', VALID_SCRATCHPAD), toolRes('tc-cur', 'read_code_block', wireText(chunk)),
    ];
    const res = governIntraTurnRequest({ messages, modelId: 'qwen-text', nCtxDetected: 16384 });
    expect(res.compacted).toBe(true);
    expect(res.evictedCount).toBe(1);
    expect(res.totalTokens).toBeLessThanOrEqual(usable);
    const evicted = res.messages.find((m) => (m as { toolCallId?: string }).toolCallId === 'tc-old') as { content: Array<{ text: string }> };
    expect(evicted.content[0].text).toBe('[evicted tool_call_id=tc-old]');
    expect(res.preservedIds).toEqual(expect.arrayContaining(['tc-ref', 'tc-cur']));
  });

  it('falls back to FIFO compactTranscriptToFit when all tool results are exempt and still overflow usable', () => {
    const budget = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const usable = usableTokensOf(budget);
    const messages: Message[] = [
      sysMsg('sys'), userMsg('go'),
      asstCall('tc-ref', 'search_symbols'), toolRes('tc-ref', 'search_symbols', wireText(usable, '[evidence:ev-keep] ')),
      asstCall('tc-cur', 'read_code_block', VALID_SCRATCHPAD), toolRes('tc-cur', 'read_code_block', wireText(500)),
    ];
    const res = governIntraTurnRequest({ messages, modelId: 'qwen-text', nCtxDetected: 16384 });
    expect(res.compacted).toBe(true);
    expect(res.totalTokens).toBeLessThanOrEqual(usable);
  });
});

describe('SA4E-421 — Scratchpad prompt hint (INV-2) & PI_SCRATCHPAD_MISSING telemetry', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => undefined); });
  afterEach(() => { warnSpy.mockRestore(); });

  it('injects <=6-line <scratchpad> hint identically into gateFiles and agentsFilesOverride', async () => {
    expect(SCRATCHPAD_PROMPT_HINT.split('\n').length).toBeLessThanOrEqual(6);
    expect(() => parseScratchpad(SCRATCHPAD_PROMPT_HINT)).not.toThrow();
    const ctx = await initEngineContext(undefined, 12000, undefined, { includeScratchpadHint: true });
    const files = allEngineContextFiles(ctx);
    expect(files).toEqual([{ path: ENGINE_SCRATCHPAD_VIRTUAL_FILE, content: SCRATCHPAD_PROMPT_HINT }]);
    const injected = applyEngineContextFilesOverride(files, false)({ agentsFiles: [{ path: 'AGENTS.md', content: '# Base' }] });
    expect(injected.agentsFiles[1]).toEqual(files[0]);
  });

  it('logs PI_SCRATCHPAD_MISSING (non-blocking) when missing, stays silent when valid, and enforces strict mode', async () => {
    const guard = createScratchpadGuard();
    guard.observe({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'no scratchpad' } });
    guard.observe({ type: 'tool_execution_start', toolCallId: 't1', toolName: 'search_symbols' });
    expect(warnSpy).toHaveBeenCalledWith('PI_SCRATCHPAD_MISSING', expect.objectContaining({ toolName: 'search_symbols' }));

    warnSpy.mockClear();
    guard.observe({ type: 'message_start' });
    guard.observe({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: VALID_SCRATCHPAD } });
    guard.observe({ type: 'tool_execution_start', toolCallId: 't2', toolName: 'read_code_block' });
    expect(warnSpy).not.toHaveBeenCalled();

    const listeners: Array<(e: unknown) => void> = [];
    const session = {
      abort: vi.fn(async () => undefined),
      subscribe: (fn: (e: unknown) => void) => { listeners.push(fn); return () => {}; },
      prompt: async () => {
        for (const fn of listeners) {
          fn({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'missing block' } });
          fn({ type: 'tool_execution_start', toolCallId: 't3', toolName: 'read_code_block' });
        }
      },
    };
    const strictTurn = createSessionPromptTurn(session, 'small', resolveContextBudget({ modelId: 'qwen', nCtxDetected: 16384 }), () => undefined, undefined, true);
    await expect(strictTurn('run')).rejects.toThrow(ScratchpadError);
    expect(session.abort).toHaveBeenCalled();
  });
});
