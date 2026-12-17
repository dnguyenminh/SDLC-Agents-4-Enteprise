/**
 * SA4E-454 dot 8.6 Muc 2 + 3 — the coordinator SURVIVES a parallel gate batch,
 * and the compaction settings subtract the REAL static prefix.
 *
 * THE LIVE KILL (coordinator `01a280f3`, 32K): 3 parallel `read_code_block`
 * calls were gate-blocked within 1 ms (294→295 ms) and `consecutiveFailures`
 * hit 3 ⇒ the circuit breaker killed the coordinator BEFORE it could read a
 * single block message, and the run fell to the fallback report.
 *
 * THE STATIC OVERLOAD (same live session): the static prefix measured 16.513
 * tokens (59% of usable) and `keepRecentTokens = 4.221` kept the stale 11.2K
 * `worker_findings_recall` result alive through 2 compactions (24.5K→23.4K).
 */
import { describe, it, expect } from 'vitest';
import { createRepetitiveToolCallGuard } from '../repetitive-tool-call-guard.js';
import {
  proportionalStaticFilesBudget,
  proportionalCompactionSettings,
  proportionalCompactionMaxOutputTokens,
  usableFromNCtx,
} from '../../../pi-agent/proportional-budget.js';

/** The REAL gate-denial text of the high-window coordinator gate. */
const GATE_DENIED = (tool: string) =>
  `Coordinator gate closed: '${tool}' is disabled during delegation/synthesis (nCtx>16K keeps tool schemas). `
  + 'Do NOT read files directly — call worker_findings_recall or write the final report from the findings already collected.';

const messageEnd = (turn: number) => ({
  type: 'message_end',
  message: { role: 'assistant', usage: { input: 20000, cacheRead: 0, output: 200 } },
  turn,
});
const deniedEnd = (id: number, tool: string) => ({
  type: 'tool_execution_end', toolCallId: `c-${id}`, toolName: tool, isError: false,
  args: { file_path: `f${id}.ts`, start_line: 1, end_line: 50 }, result: GATE_DENIED(tool),
});

/** The guard of one coordinator turn (the doom brakes active, no budget trip). */
function makeGuard() {
  return createRepetitiveToolCallGuard({}, {}, { usableTokens: 28146, initialTokens: 20200 });
}

describe('SA4E-454 dot 8.6 Muc 3 — 3 parallel gate-blocked calls in ONE turn count ONCE', () => {
  it('the 01a280f3 replay: turn 1 = 3 denials ⇒ 0 trip (one failure counted)', () => {
    const guard = makeGuard();
    guard.observe(messageEnd(1)); // the assistant turn that issued the batch
    guard.observe(deniedEnd(1, 'read_code_block'));
    guard.observe(deniedEnd(2, 'read_code_block'));
    guard.observe(deniedEnd(3, 'read_code_block'));
    expect(guard.isTripped()).toBe(false); // the LIVE kill — now a single event
  });

  it('retries across DIFFERENT turns still count: trip exactly at turn 3', () => {
    const guard = makeGuard();
    guard.observe(messageEnd(1));
    guard.observe(deniedEnd(1, 'read_code_block'));
    guard.observe(deniedEnd(2, 'read_code_block')); // parallel #2 — still turn 1
    expect(guard.isTripped()).toBe(false);

    guard.observe(messageEnd(2)); // a NEW assistant turn → the retry counts
    guard.observe(deniedEnd(3, 'read_code_block'));
    expect(guard.isTripped()).toBe(false); // 2 turns of failures — not yet

    guard.observe(messageEnd(3));
    guard.observe(deniedEnd(4, 'read_code_block'));
    expect(guard.isTripped()).toBe(true); // 3 assistant turns of retries → trip
  });

  it('a MIXED parallel batch (2 tools, 4 denials) counts one per tool per turn', () => {
    const guard = makeGuard();
    guard.observe(messageEnd(1));
    guard.observe(deniedEnd(1, 'read_code_block'));
    guard.observe(deniedEnd(2, 'read'));
    guard.observe(deniedEnd(3, 'read_code_block'));
    guard.observe(deniedEnd(4, 'read'));
    expect(guard.isTripped()).toBe(false);
  });
});

describe('SA4E-454 dot 8.6 Muc 2 — the proportional static-files budget', () => {
  it('32K (usable 28.146): base 3.000 + schema 5.000 ⇒ files <= ~3.8K (static <= 42%)', () => {
    const allowed = proportionalStaticFilesBudget(28146, 3000, 5000);
    expect(allowed).toBe(3821);
    expect(allowed + 3000 + 5000).toBeLessThanOrEqual(Math.floor(28146 * 0.42));
  });

  it('128K: the ceiling never cuts a healthy assembly (no over-trimming)', () => {
    const usable = usableFromNCtx(131072);
    const allowed = proportionalStaticFilesBudget(usable, 3000, 5000);
    expect(allowed).toBeGreaterThan(15_000); // AGENTS.md (~3.4K) + skeleton (12K) still fit
  });

  it('a degenerate base never yields a negative budget', () => {
    expect(proportionalStaticFilesBudget(1000, 5000, 5000)).toBe(0);
  });
});

describe('SA4E-454 dot 8.6 Muc 2 — compaction settings subtract the static prefix', () => {
  it('32K coordinator with static 11.500: keepRecent 4.221 → 2.496', () => {
    const s = proportionalCompactionSettings(32768, 28146, 11500);
    expect(s.dynamicBudget).toBe(16646);
    expect(s.keepRecentTokens).toBe(2496);
    // the 80% high-water reserve is UNCHANGED
    expect(s.reserveTokens).toBe(32768 - Math.floor(28146 * 0.80));
  });

  it('without a static estimate the legacy usable-based behaviour holds (BC)', () => {
    const s = proportionalCompactionSettings(32768, 28146);
    expect(s.keepRecentTokens).toBe(4221); // floor(28146 × 0.15), inside [800, 10K]
    expect(s.dynamicBudget).toBe(28146);
  });

  it('a tiny dynamic budget keeps the 4.000 floor', () => {
    expect(proportionalCompactionSettings(32768, 28146, 27000).dynamicBudget).toBe(4000);
  });

  it('the summary output derives from the DYNAMIC budget (bounded [800, 3.5K])', () => {
    expect(proportionalCompactionMaxOutputTokens(28146, 16646)).toBe(1331);
    expect(proportionalCompactionMaxOutputTokens(28146)).toBe(2251);
    expect(proportionalCompactionMaxOutputTokens(usableFromNCtx(131072))).toBe(3500);
    expect(proportionalCompactionMaxOutputTokens(usableFromNCtx(16384))).toBe(1045);
  });
});
