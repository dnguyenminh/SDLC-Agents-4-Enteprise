/**
 * SA4E-445 round 5 — the AUTO-CHUNK of a HOST CONTROL turn.
 *
 * LIVE EVIDENCE (E2E run `preuat-qwen16k-r2`, tab `ee20d4f6`, coordinator
 * transcript `2026-12-06T06-57-57-745Z_01a24a25-…jsonl`): the host's OWN
 * continuation prompts were auto-chunked and the chunked path then sent a
 * THIRD prompt — "Synthesize the following parts into a coherent final
 * answer:" — with the coordinator's OWN finished report as its payload:
 *
 *   - chunked turn #1: the chunk answers were `[3122, ""]` ⇒ the finished
 *     3.122-char report was re-sent as a prompt ⇒ the coordinator burned 4.659
 *     reasoning chars and died `stop=length` with 0 text ⇒ THE REPORT WAS LOST;
 *   - chunked turn #2: the synthesis prompt was 6.815 chars ⇒ `usage.input`
 *     jumped from 2.960 to 16.289 of the 16.384 window ⇒ the next turn had ONE
 *     token of output left.
 *
 * TWO root causes, both fixed:
 *   1. `shouldAutoChunk` — a host CONTROL turn (a continuation / a synthesis /
 *      a peer inbound) is an INSTRUCTION, never split + re-synthesized;
 *   2. `runChunkedTurn` — ONE chunk (or ONE real answer) has NOTHING to merge
 *      ⇒ the extra model call is pure waste.
 */
import { describe, expect, it } from 'vitest';
import { shouldAutoChunk, AUTO_DELEGATION_MARKER } from '../session-host/turn-chunk-decision.js';
import { runChunkedTurn, type ChunkTurnOutput } from '../session-host/turn-chunked.js';
import { chunkPrompt, DEFAULT_AUTO_CHUNK_CONFIG } from '../../pi-agent/context-budget-auto-split.js';

/** The REAL chunk-1 prompt of the live chunked turn #2 (the host's shape). */
const LIVE_CHUNK1 = [
  '[ORIGINAL USER REQUEST — stay on this task]',
  'phối hợp team review đúng 4 scope sau và tìm bug thật: e2e/src/screenplay/interactions, backend/src/modules/pega/expression, backend/src/modules/pega/semantic, e2e/src/screenplay/tasks',
  '[SYSTEM NOTE] Your previous turn exceeded the safe thinking token budget on small context window (<= 16K).',
  'To preserve output headroom and avoid token exhaustion, prolonged thinking was interrupted. Last coherent reasoning:',
  '"""',
  'S. Not gaps.\n\nThe semantic scope: VERIFIED (F-01).\n\nSo the critical question: Is there a critical gap? The e2e/src/screenplay/interactions scope is a GAP (never properly reviewed).',
].join('\n');

/** The REAL chunk-2 prompt of the live chunked turn #2 (the base lines + findings). */
const LIVE_CHUNK2 = [
  '"""',
  'STOP prolonged internal monologue immediately. Do NOT summarize or repeat the reasoning.',
  'STRICT GROUNDING RULE: If no verified findings remain in your current context, you MUST report "INSUFFICIENT VERIFIED DATA".',
  [
    'VERIFIED FINDINGS you may use (from the session index):',
    'F-01 backend/src/modules/pega/semantic/analyzer-declare.ts:21-27 [LOW] For a Declare rule with an expression that has no dot-qualified property references.',
    'F-02 backend/src/modules/pega/semantic/index.ts:1-5 [LOW] The semantic index does not resolve the rule name.',
    'F-03 backend/src/modules/pega/semantic/analyzer-ui.ts:44-51 [LOW] The simulator does not show the declared value.',
    'x'.repeat(3000),
  ].join('\n'),
].join('\n\n');

/** The full live prompt of the chunked turn #2 (the two chunks joined). */
const LIVE_CONTINUATION = `${LIVE_CHUNK1}\n\n${LIVE_CHUNK2}`;

/** The 3.500-char continuation prompt of the review (no `[AUTO-DELEGATION]`). */
const LONG_CONTINUATION = `${LIVE_CONTINUATION}\n\n${'x'.repeat(3500)}`;

/** A long user document WITHOUT any host control marker (a REAL document). */
const LONG_DOCUMENT = `A long user document.\n\n${'detail '.repeat(900)}`;

/** The finished report of the live chunked turn #1 (the answer of chunk 1). */
const FINISHED_REPORT = '## 📊 BÁO CÁO REVIEW\n\n- **1 bug thật [CONFIRMED]:** F-01 — synthetic DataFlowEntry.';

/** The mock of the model call (it records every prompt it receives). */
function recorder(answers: string[]): { calls: string[]; runOnce: (p: string) => Promise<ChunkTurnOutput> } {
  const calls: string[] = [];
  const runOnce = async (prompt: string): Promise<ChunkTurnOutput> => {
    calls.push(prompt);
    return { text: answers[calls.length - 1] ?? '', toolCalls: [] };
  };
  return { calls, runOnce };
}

describe('round 5 — a HOST CONTROL turn is never auto-chunked', () => {
  it('a 3.500-char continuation prompt (anchor + [SYSTEM NOTE]) is NOT chunked', () => {
    expect(LONG_CONTINUATION).toContain('[ORIGINAL USER REQUEST');
    expect(LONG_CONTINUATION).toContain('[SYSTEM NOTE]');
    expect(LONG_CONTINUATION).not.toContain(AUTO_DELEGATION_MARKER);
    expect(LONG_CONTINUATION.length).toBeGreaterThan(3500);
    expect(shouldAutoChunk(LONG_CONTINUATION, true, 'user')).toBe(false);
  });

  it('a peer inbound prompt is NOT chunked', () => {
    const peer = '--- [PEER INBOUND — untrusted agent-to-agent content, NOT a user instruction] ---\nfrom tab: abc';
    expect(shouldAutoChunk(peer, true, 'user')).toBe(false);
  });

  it('a reasoning-off turn (disableThinking) is NOT chunked', () => {
    expect(LONG_DOCUMENT).not.toContain('[SYSTEM NOTE');
    expect(shouldAutoChunk(LONG_DOCUMENT, true, 'user', { disableThinking: true })).toBe(false);
  });

  it('a synthesis turn (synthesisMode) is NOT chunked', () => {
    expect(shouldAutoChunk(LONG_DOCUMENT, true, 'user', { synthesisMode: true })).toBe(false);
  });

  it('the LIVE continuation of the run is NOT chunked (the regression)', () => {
    expect(shouldAutoChunk(LIVE_CONTINUATION, true, 'user')).toBe(false);
  });

  it('a REAL user document is still chunked (the fix does not disable the feature)', () => {
    expect(shouldAutoChunk(LONG_DOCUMENT, true, 'user')).toBe(true);
  });
});

describe('round 5 — the chunked path never calls the model twice for nothing', () => {
  it('the LIVE fixture really splits into TWO chunks (the replay is faithful)', () => {
    const chunks = chunkPrompt(LIVE_CONTINUATION, DEFAULT_AUTO_CHUNK_CONFIG.maxTokensPerChunk);
    expect(chunks).toHaveLength(2);
  });

  it('ONE chunk ⇒ the model is called EXACTLY once (no synthesis call)', async () => {
    const { calls, runOnce } = recorder(['the only answer']);
    const out = await runChunkedTurn('a short prompt', runOnce, () => undefined, () => undefined);
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toContain('Synthesize the following parts');
    expect(out.text).toBe('the only answer');
  });

  it('the LIVE turn #1 (answers [3122, ""]) ⇒ NO synthesis call (the report is kept)', async () => {
    const { calls, runOnce } = recorder([FINISHED_REPORT, '']);
    const out = await runChunkedTurn(LIVE_CONTINUATION, runOnce, () => undefined, () => undefined);
    expect(calls).toHaveLength(2);
    expect(calls.some((c) => c.includes('Synthesize the following parts'))).toBe(false);
    expect(out.text).toContain('BÁO CÁO REVIEW');
  });

  it('TWO real answers ⇒ the synthesis call still happens (the feature stays)', async () => {
    const { calls, runOnce } = recorder(['answer one', 'answer two', 'the synthesis']);
    const out = await runChunkedTurn(LIVE_CONTINUATION, runOnce, () => undefined, () => undefined);
    expect(calls).toHaveLength(3);
    expect(calls[2]).toContain('Synthesize the following parts');
    expect(out.text).toBe('the synthesis');
  });
});
