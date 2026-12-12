/**
 * SA4E-445 — auto-spawned worker work loop continuation tests (final scenarios).
 * Tests 9-12: batch brake, headroom brake, circuit-breaker with intent, length stop.
 */
import { describe, it, expect, vi } from 'vitest';
import { makeHarness, metaFor, TAB_A } from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnTabTool } from '../tab-tools.js';
import {
  FORCED_MARK,
  createBatchBrakePrompt,
  createHeadroomBrakePrompt,
  createCircuitBreakerIntentPrompt,
  createLengthStopPrompt,
} from './helpers/sa4e-445-uat-part18-worker-helpers.js';

describe('SA4E-445 worker work loop - final scenarios', () => {
  it('opt-in batch brakes: synthesizes once after MAX_CHECKPOINT_CONTINUES while still tripped', async () => {
    const promptTurn = createBatchBrakePrompt();
    const h = makeHarness({ promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('c-cap', {
      role: 'dev-agent', task: 'review', headless: true,
    })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(promptTurn).toHaveBeenCalledTimes(5);
    expect(body.result.reply).toContain('FINAL:');
  });

  it('opt-in headroom brake: ONE report-only turn, NO checkpoint continuation', async () => {
    const promptTurn = createHeadroomBrakePrompt();
    const h = makeHarness({ promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('c-headroom2', {
      role: 'qa-agent', task: 'review', headless: true,
    })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(promptTurn).toHaveBeenCalledTimes(2);
    // SA4E-445 KK6: the headroom trip SKIPS the intermediate synthesis turn —
    // the worker goes STRAIGHT to the ONE report-only turn (`lockAllTools`).
    expect(promptTurn.mock.calls[1]![0] as string).toContain(FORCED_MARK);
    expect(promptTurn.mock.calls[1]![1]).toMatchObject({ synthesisMode: true, lockAllTools: true });
    expect(body.result.reply).toContain('FINAL REPORT');
  });

  it('synthesizes a report after a circuit-breaker stop with intent-only text', async () => {
    const promptTurn = createCircuitBreakerIntentPrompt();
    const h = makeHarness({ promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('c-cb-intent', {
      role: 'qa-agent', task: 'review', headless: true,
    })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(promptTurn).toHaveBeenCalledTimes(2);
    expect(body.result.reply).toContain('FINAL REPORT');
  });

  it('synthesizes with the ACTUAL tool trace when the output was cut (stop=length)', async () => {
    const promptTurn = createLengthStopPrompt();
    const h = makeHarness({ promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('c-len', {
      role: 'dev-agent', task: 'review', headless: true,
    })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(promptTurn).toHaveBeenCalledTimes(2);
    // SA4E-445 KK6: the cut worker (stop=length) runs the ONE report-only turn.
    expect(promptTurn.mock.calls[1]![0] as string).toContain(FORCED_MARK);
    const synthPrompt = promptTurn.mock.calls[1][0] as string;
    expect(synthPrompt).toContain('MISSING paths that FAILED ENOENT');
    expect(synthPrompt).toContain('- read(backend/src/rag/async-queue.ts)');
    expect(synthPrompt).toContain('- read(backend/src/rag/semantic-cache.ts)');
    expect(body.result.reply).toContain('FINAL REPORT');
  });
});