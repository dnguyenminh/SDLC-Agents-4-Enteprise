/**
 * SA4E-445 vá 4 (P1) — REPLAY of the OVERFLOW HEADROOM of a 2nd `mem_search`.
 *
 * THE MEASURED DEFECT: the compaction decision compared the CHAT (the
 * transcript WITHOUT the mem payloads) with the threshold of the tier.
 *
 *   safe = 5.500 · chat = 1.500 · mem #1 = 3.500 · mem #2 = 3.500
 *   #1 → 1.500 + 3.500 = 5.000 ≤ 5.500 ⇒ the raw payload stays
 *   #2 → the chat was STILL 1.500 (the payload of #1 was invisible) ⇒ the raw
 *        payload stayed too ⇒ the context grew to 8.500 tokens on a
 *        5.500-token tier ⇒ `TOKEN_HEADROOM_REACHED` aborted the turn before
 *        the transcript compaction could run.
 *
 * THE FIX: the headroom is the WHOLE transcript (`transcriptTokensOfMessages`)
 * + the results accepted in THIS turn (`inTurnAddedTokens`).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createToolFeedbackExtension } from '../session-host/tool-feedback-extension.js';
import { clearTempKbStore } from '../session-host/temp-kb-compaction-store.js';

type H = (e: any) => any;

/** The safe threshold of the tier under test. */
const SAFE = 5500;
/** The tokens of the chat (the transcript without the mem payloads). */
const CHAT_TOKENS = 1500;
/** The tokens of ONE mem payload. */
const MEM_TOKENS = 3500;
/** The scope dir of the fake worker. */
const SCOPE = 'e2e/src/screenplay/interactions';

/** The chat message (1.500 tokens of prose). */
function chatMessage(): unknown {
  return { role: 'user', content: [{ type: 'text', text: 'x'.repeat(CHAT_TOKENS * 4) }] };
}

/** The mem payload as it sits in the transcript (3.500 tokens). */
function memMessage(): unknown {
  return {
    role: 'toolResult', toolName: 'mem_search',
    content: [{ type: 'text', text: 'y'.repeat(MEM_TOKENS * 4) }],
  };
}

/** The mem result event of a `mem_search` call. */
function memResult(): unknown {
  return {
    type: 'tool_result', toolName: 'mem_search', toolCallId: 'c-mem',
    input: { query: 'rules' }, isError: false,
    content: [{ type: 'text', text: 'y'.repeat(MEM_TOKENS * 4) }],
  };
}

describe('SA4E-445 vá 4 (P1) — the headroom of a 2nd mem_search in the same turn', () => {
  let root = '';
  let h: Record<string, H> = {};
  let sessionId = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-headroom-'));
    fs.mkdirSync(path.join(root, SCOPE), { recursive: true });
    sessionId = `sess-headroom-${Date.now()}-${Math.random()}`;
    const ext = createToolFeedbackExtension({
      workspaceRoot: root, assignedScope: SCOPE, sessionId, safeThresholdTokens: SAFE,
    });
    h = {};
    ext.factory({ on: (ev: string, fn: H) => { h[ev] = fn; return () => {}; } } as never);
    h.agent_start({});
  });

  afterEach(() => {
    clearTempKbStore(sessionId);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('CONSECUTIVE: the 2nd payload is compacted (the 1st is in the transcript)', () => {
    h.context({ messages: [chatMessage()] });
    expect(h.tool_result(memResult())).toBeUndefined();
    // The context event now carries the payload of #1 (it was kept 100%).
    h.context({ messages: [chatMessage(), memMessage()] });
    expect(h.tool_result(memResult())).toBeDefined();
  });

  it('PARALLEL: the 2nd payload is compacted (no context event in between)', () => {
    h.context({ messages: [chatMessage()] });
    expect(h.tool_result(memResult())).toBeUndefined();
    // NO context event: the headroom must count the result of #1 itself.
    expect(h.tool_result(memResult())).toBeDefined();
  });
});
