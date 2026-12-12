/**
 * SA4E-445 — auto-spawned worker work loop.
 *
 * A sub-agent must behave like a NORMAL agent: keep using tools until the
 * task is actually done, THEN report back to the parent — not stop after a
 * single tool call. Small (16K) workers stop early for distinct reasons, and
 * dispatch answers each with a targeted continuation:
 *
 *  - intent-only stop (0 tools)          → execute-now continuation
 *  - findings with 0 tools               → verify-findings continuation
 *  - 1–2 tools then a normal stop        → more-evidence continuation
 *  - batch checkpoint (TOOL budget)      → fresh-batch continuation
 *  - token headroom                      → HARD STOP → synthesis
 *  - hard stops (abort / circuit-breaker) → NO continuation
 *  - round cap while still tripped        → final synthesis
 *
 * A normal (non-worker) peer turn is never continued.
 */
import { describe, it, expect, vi } from 'vitest';
import { makeHarness, metaFor, TAB_A, TAB_B, flushTurn } from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnTabTool } from '../tab-tools.js';

const EXECUTE_MARK = 'You have not used any tools yet';
const VERIFY_MARK = 'without using any tools';
const SYNTH_MARK = 'Write your FINAL report now';

const tools = (n: number) => new Array(n).fill({ name: 'read' });

describe('SA4E-445 worker work loop - basic scenarios', () => {
  it('continues an auto-spawned worker that stopped at intent (0 tool calls)', async () => {
    const promptTurn = vi.fn(async (text: string) => {
      if (text.includes(EXECUTE_MARK)) {
        return { text: 'Found: src/a.ts:10 null deref', toolCalls: tools(3) };
      }
      return { text: "I'll start by exploring the workspace.", toolCalls: [] };
    });
    const h = makeHarness({ promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('c-intent', {
      role: 'dev-agent', task: 'review the project', headless: true,
    })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(body.result.reply).toContain('Found: src/a.ts:10');
    expect(promptTurn).toHaveBeenCalledTimes(2);
  });

  it('does NOT continue a worker that already did enough work (>= MIN calls)', async () => {
    const promptTurn = vi.fn(async () => ({
      text: 'Done: 3 findings at a.ts:1, b.ts:2, c.ts:3',
      toolCalls: tools(3),
    }));
    const h = makeHarness({ promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('c-tools', {
      role: 'qa-agent', task: 'review', headless: true,
    })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(body.result.reply).toContain('3 findings');
    expect(promptTurn).toHaveBeenCalledTimes(1);
  });

  it('does NOT continue a normal (non-worker) peer turn that returns text only', async () => {
    const promptTurn = vi.fn(async () => ({ text: 'Sure, here is the answer.', toolCalls: [] }));
    const h = makeHarness({ promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));

    await h.bus.send(TAB_A, TAB_B, 'what is your role?', 'blocking', 'agent');
    await flushTurn(6);

    expect(promptTurn).toHaveBeenCalledTimes(1);
  });

  it('forces verification when worker reports findings WITHOUT tool call', async () => {
    const promptTurn = vi.fn(async (text: string) => {
      if (text.includes(VERIFY_MARK)) {
        return { text: 'Verified: src/a.ts:10 null deref (confirmed)', toolCalls: tools(3) };
      }
      return { text: 'Findings: a.ts:10 null deref; b.ts:5 missing await', toolCalls: [] };
    });
    const h = makeHarness({ promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('c-verify', {
      role: 'qa-agent', task: 'review', headless: true,
    })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(promptTurn).toHaveBeenCalledTimes(2);
    expect(body.result.reply).toContain('UNVERIFIED (system-check failed: src/a.ts)');
  });
});