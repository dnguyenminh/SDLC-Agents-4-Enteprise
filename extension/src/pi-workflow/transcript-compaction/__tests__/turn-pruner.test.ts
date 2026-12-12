/**
 * SA4E-411 DEFECT-LIVE-04 — Stage 2 turn-pair pruning fallback tests.
 * Verifies hard history ceiling (tokensAfter <= historyBudget) across long
 * user/assistant prose turns, atomic toolCall/toolResult preservation, valid
 * OpenAI/llama-server role alternation, and session-eviction-hook wiring.
 */
import { describe, it, expect } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { evictToolResultsByScore } from '../evidence-compactor.js';
import { COMPACTED_TURNS_MARKER, pruneOldestTurnsToFit } from '../turn-pruner.js';
import { createSessionEvictionExtension } from '../../session-host/session-eviction-hook.js';
import { flattenContent } from '../messages.js';

const wireText = (tokens: number, prefix = ''): string => prefix + 'a'.repeat(Math.max(0, tokens * 3 - prefix.length));
const sysMsg = (c: string): Message => ({ role: 'system', content: c, timestamp: 0 }) as Message;
const userMsg = (c: string): Message => ({ role: 'user', content: c, timestamp: 0 }) as Message;
const asstText = (c: string): Message => ({ role: 'assistant', content: [{ type: 'text', text: c }], timestamp: 0 }) as Message;
const asstCall = (id: string, name: string, text?: string): Message => ({
  role: 'assistant',
  content: [...(text ? [{ type: 'text', text }] : []), { type: 'toolCall', id, name, arguments: {} }],
  timestamp: 0,
}) as Message;
const toolRes = (toolCallId: string, toolName: string, text: string): Message => ({
  role: 'toolResult', toolCallId, toolName, content: [{ type: 'text', text }], isError: false, timestamp: 0,
}) as Message;

function assertValidWireStructure(messages: ReadonlyArray<Message>): void {
  const toolCallIds = new Set<string>();
  let seenNonSystem = false;
  let prevRole = '';
  for (const m of messages) {
    const role = String((m as { role?: string }).role ?? '');
    if (role === 'system') {
      expect(seenNonSystem).toBe(false); // no mid-transcript system message
      continue;
    }
    seenNonSystem = true;
    if (role === 'user') expect(prevRole).not.toBe('user'); // no back-to-back user messages
    if (role === 'assistant') {
      const c = (m as { content?: unknown }).content;
      if (Array.isArray(c)) {
        for (const b of c) {
          const blk = b as { type?: string; id?: string };
          if (blk.type === 'toolCall' && blk.id) toolCallIds.add(blk.id);
        }
      }
    }
    if (role === 'toolResult') {
      const id = String((m as { toolCallId?: string }).toolCallId ?? '');
      expect(toolCallIds.has(id)).toBe(true); // zero orphaned toolResult
    }
    prevRole = role;
  }
}

describe('DEFECT-LIVE-04 — Stage 2 Turn-Pair Pruning Fallback', () => {
  it('prunes oldest user/assistant prose turns when Stage 1 alone leaves tokensAfter > historyBudget (5,994 > 3,922)', () => {
    const messages: Message[] = [
      sysMsg('system prompt'),
      userMsg(wireText(400, 'turn-1 user ')),
      asstText(wireText(800, 'turn-1 prose ')),
      userMsg(wireText(400, 'turn-2 user ')),
      asstText(wireText(800, 'turn-2 prose ')),
      userMsg(wireText(400, 'turn-3 user ')),
      asstText(wireText(800, 'turn-3 prose ')),
      userMsg(wireText(400, 'turn-4 user ')),
      asstText(wireText(800, 'turn-4 prose ')),
      userMsg(wireText(400, 'turn-5 latest user ')),
      asstText(wireText(800, 'turn-5 latest prose ')),
    ]; // ~6,000 non-system tokens > 3,922 historyBudget
    const snapshot = JSON.stringify(messages);
    const res = evictToolResultsByScore(messages, 3922);

    expect(JSON.stringify(messages)).toBe(snapshot); // immutable
    expect(res.evictedCount).toBe(0);
    expect(res.prunedCount).toBeGreaterThan(0);
    expect(res.tokensAfter).toBeLessThanOrEqual(3922);
    assertValidWireStructure(res.messages);

    const joined = res.messages.map((m) => flattenContent((m as { content?: unknown }).content)).join('\n');
    expect(joined).toContain(COMPACTED_TURNS_MARKER);
    expect(joined).toContain('turn-5 latest user');
    expect(joined).toContain('turn-5 latest prose');
    expect(joined).not.toContain('turn-1 prose');
  });

  it('drops assistant(toolCall)+toolResult atomically with zero orphaned toolResults', () => {
    const messages: Message[] = [
      userMsg('old turn 1'),
      asstCall('tc-old-1', 'search_symbols', wireText(600, 'thinking 1 ')),
      toolRes('tc-old-1', 'search_symbols', wireText(100, 'small result 1')),
      userMsg('old turn 2'),
      asstCall('tc-old-2', 'get_file_skeleton', wireText(600, 'thinking 2 ')),
      toolRes('tc-old-2', 'get_file_skeleton', wireText(100, 'small result 2')),
      userMsg('current turn'),
      asstText(wireText(400, 'current answer ')),
    ];
    const res = evictToolResultsByScore(messages, 1000);
    expect(res.tokensAfter).toBeLessThanOrEqual(1000);
    assertValidWireStructure(res.messages);
    expect(res.messages.some((m) => (m as { toolCallId?: string }).toolCallId === 'tc-old-1')).toBe(false);
    expect(res.messages.map((m) => flattenContent((m as { content?: unknown }).content)).join('\n')).toContain('current answer');
  });

  it('preserves latest <scratchpad> turn over unprotected older turns when budget allows', () => {
    const sp = '<scratchpad>\n* Goal: keep\n* DeadEnds: none\n* Facts: f\n* Plan: p\n</scratchpad>';
    const messages: Message[] = [
      userMsg(wireText(300, 'unprotected old 1 ')),
      asstText(wireText(500, 'old prose 1 ')),
      userMsg('scratchpad turn'),
      asstText(`${sp}\n${wireText(200, 'important ')}`),
      userMsg('latest question'),
      asstText(wireText(200, 'latest reply ')),
    ];
    const res = pruneOldestTurnsToFit(messages, 900);
    expect(res.tokensAfter).toBeLessThanOrEqual(900);
    assertValidWireStructure(res.messages);
    const joined = res.messages.map((m) => flattenContent((m as { content?: unknown }).content)).join('\n');
    expect(joined).toContain('<scratchpad>');
    expect(joined).not.toContain('old prose 1');
  });

  it('session-eviction-hook returns Stage 2 pruned messages even when evictedCount is 0', () => {
    const ext = createSessionEvictionExtension(1500);
    let handler: ((ev: { type: 'context'; messages: Message[] }) => { messages: Message[] } | undefined) | undefined;
    (typeof ext === 'function' ? ext : ext.factory)({
      on: (name: string, fn: unknown) => { if (name === 'context') handler = fn as typeof handler; },
    } as never);
    const messages: Message[] = [
      userMsg(wireText(400, 'u1 ')), asstText(wireText(600, 'a1 ')),
      userMsg(wireText(400, 'u2 ')), asstText(wireText(600, 'a2 ')),
      userMsg(wireText(300, 'u3 latest ')), asstText(wireText(300, 'a3 latest ')),
    ];
    const out = handler!({ type: 'context', messages });
    expect(out?.messages).toBeDefined();
    expect(out!.messages.length).toBeLessThan(messages.length);
    assertValidWireStructure(out!.messages);
  });

  it('is a complete no-op when Stage 1 already fits <= historyBudget', () => {
    const messages: Message[] = [
      userMsg('short question'),
      asstText('short answer'),
    ];
    const res = evictToolResultsByScore(messages, 2000);
    expect(res.evictedCount).toBe(0);
    expect(res.prunedCount).toBe(0);
    expect(res.messages).toEqual(messages);
  });
});
