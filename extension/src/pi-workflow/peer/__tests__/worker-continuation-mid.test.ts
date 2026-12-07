/**
 * SA4E-445 — auto-spawned worker work loop continuation tests (mid scenarios).
 * Tests 5-8: more-evidence, batch, headroom, circuit-breaker scenarios.
 */
import { describe, it, expect, vi } from 'vitest';
import { makeHarness, metaFor, TAB_A } from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnTabTool } from '../tab-tools.js';

const MORE_MARK = 'You stopped after very few tool calls';
const BATCH_MARK = 'A fresh tool batch is now available';
const HEADROOM_MARK = 'Old tool outputs were trimmed';
const SYNTH_MARK = 'Write your FINAL report now';
/** SA4E-445 KK6 — the FORCED report-only prompt (the cut worker's ONE turn). */
const FORCED_MARK = 'STOP internal monologue NOW';

const tools = (n: number) => new Array(n).fill({ name: 'read' });

describe('SA4E-445 worker work loop - mid scenarios', () => {
  it('asks for more evidence when the worker stopped after only 1-2 tool calls', async () => {
    const promptTurn = vi.fn(async (text: string) => {
      if (text.includes(MORE_MARK)) {
        return { text: 'Final: a.ts:10 null deref; b.ts:5 missing await; c.ts:7 off-by-one', toolCalls: tools(3) };
      }
      return { text: 'Partial: a.ts:10 looks suspicious', toolCalls: [{ name: 'read' }] };
    });
    const h = makeHarness({ promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('c-more', {
      role: 'dev-agent', task: 'review', headless: true,
    })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(promptTurn).toHaveBeenCalledTimes(2);
    expect(body.result.reply).toContain('off-by-one');
  });

  it('continues with a FRESH BATCH after a tool-budget checkpoint (not a stop)', async () => {
    const promptTurn = vi.fn(async (text: string) => {
      if (text.includes(BATCH_MARK)) {
        return { text: 'Findings: src/a.ts:10 null deref; src/b.ts:5 missing await', toolCalls: [] };
      }
      return { text: "Let me keep exploring…", toolCalls: tools(25), stopReason: 'batch-budget-reached' };
    });
    const h = makeHarness({ promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('c-batch', {
      role: 'dev-agent', task: 'review the project', headless: true,
    })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(promptTurn).toHaveBeenCalledTimes(2);
    expect(body.result.reply).toContain('src/a.ts:10');
  });

  it('does NOT continue after a TOKEN_HEADROOM trip — it writes the report', async () => {
    const promptTurn = vi.fn(async (text: string) => {
      if (text.includes(SYNTH_MARK) || text.includes(FORCED_MARK)) return { text: 'Final report: a.ts:1 issue', toolCalls: tools(3) };
      return { text: "Reading files…", toolCalls: tools(2), stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED' };
    });
    const h = makeHarness({ promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('c-headroom', { role: 'dev-agent', task: 'review', headless: true })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(promptTurn).toHaveBeenCalledTimes(2);
    // SA4E-445 KK6: the headroom trip SKIPS the intermediate synthesis turn.
    expect(promptTurn.mock.calls[1]![0] as string).toContain(FORCED_MARK);
    expect(promptTurn.mock.calls[1]![1]).toMatchObject({ synthesisMode: true, lockAllTools: true });
    expect(promptTurn.mock.calls[1]![0] as string).not.toContain(HEADROOM_MARK);
    expect(body.result.reply).toContain('Final report');
  });

  it('never continues after a hard stop (circuit-breaker / abort)', async () => {
    const promptTurn = vi.fn(async () => ({
      text: '⚠️ Turn stopped by Circuit Breaker',
      toolCalls: [{ name: 'read' }],
      stopReason: 'circuit-breaker',
      tripped: true,
      tripReason: 'CIRCUIT_BREAKER',
    }));
    const h = makeHarness({ promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    await tool.execute('c-cb', { role: 'dev-agent', task: 'review', headless: true });
    expect(promptTurn).toHaveBeenCalledTimes(1);
  });
});