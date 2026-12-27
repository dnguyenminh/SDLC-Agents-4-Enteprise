/**
 * SA4E-454 — the WIRING of the continuous window-scaling policy.
 *
 * The policy (`session-host/window-scaling-policy.ts`) is the single source of
 * truth; these tests prove that the production call-sites really READ it
 * (the scope split, the thinking cap, the chat-eviction cap, the loadout
 * profile) and that the ≤16384 tier keeps its EXACT old behaviour.
 */
import { describe, it, expect } from 'vitest';
import { splitOversizedScopes } from '../peer/delegation-scopes-split.js';
import { workerBudgetLimits } from '../peer/worker-budget.js';
import { resolveMaxThinkingChars, isThinkingBudgetExceeded } from '../pi-workflow-adapter/thinking-budget-cap.js';
import { chatEvictionBudgetTokens, WORKER_16K_CHAT_BUDGET_CAP } from '../session-host/session-eviction-budget.js';
import { buildSessionLoadout, sessionToolLoadoutProfile } from '../session-host/loadout.js';
import { workerMaxFilesForWindow } from '../session-host/window-scaling-policy.js';
import { makeWorkspace, makeSourceFiles } from './helpers/sa4e-445-z-fixtures.js';

/** A context budget of the given window (the shape the host resolves). */
function budgetOf(nCtx: number): never {
  return { nCtx, staticBudget: 8192, historyBudget: 16384, outputReserve: 4096, safetyBuffer: 4096 } as never;
}

describe('SA4E-454 wiring — the scope split scales with the window', () => {
  it('a 32-file scope splits at 16K (> 30 files) but NOT at 32K (≤ 35 files)', () => {
    const root = makeWorkspace('sa4e-454-split-');
    makeSourceFiles(root, 'wide', 32);
    const at16k = splitOversizedScopes(root, ['wide'], 16384);
    const at32k = splitOversizedScopes(root, ['wide'], 32768);
    expect(at16k.length).toBeGreaterThan(1);
    expect(at16k).not.toContain('wide');
    expect(at32k).toEqual(['wide']);
  });

  it('a 40-file scope splits at 32K (> 35 files)', () => {
    const root = makeWorkspace('sa4e-454-split40-');
    makeSourceFiles(root, 'wide', 40);
    const at32k = splitOversizedScopes(root, ['wide'], 32768);
    expect(at32k.length).toBeGreaterThan(1);
    expect(at32k).not.toContain('wide');
  });
});

describe('SA4E-454 wiring — the thinking cap scales with the window', () => {
  it('the ceiling is 4000 / 8000 / 14000 / none', () => {
    expect(resolveMaxThinkingChars({ nCtx: 16384 })).toBe(4000);
    expect(resolveMaxThinkingChars({ nCtx: 32768 })).toBe(8000);
    expect(resolveMaxThinkingChars({ nCtx: 65536 })).toBe(14000);
    expect(resolveMaxThinkingChars({ nCtx: 131072 })).toBeUndefined();
  });

  it('the user override wins at EVERY tier', () => {
    expect(resolveMaxThinkingChars({ nCtx: 16384, thinkingCapChars: 1234 })).toBe(1234);
    expect(resolveMaxThinkingChars({ nCtx: 32768, thinkingCapChars: 1234 })).toBe(1234);
    expect(resolveMaxThinkingChars({ nCtx: 131072, thinkingCapChars: 1234 })).toBe(1234);
  });
});

describe('SA4E-454 wiring — the thinking cap reaches the stream loop', () => {
  it('the turn input carries the override (the loop reads it per token)', () => {
    const input = { nCtx: 131072, thinkingCapChars: 1234 } as never;
    expect(isThinkingBudgetExceeded(1233, input)).toBe(false);
    expect(isThinkingBudgetExceeded(1234, input)).toBe(true);
  });

  it('a 32K turn trips at 8000 chars (the scaled ceiling), an uncapped 128K turn does not', () => {
    const at32k = { nCtx: 32768 } as never;
    expect(isThinkingBudgetExceeded(7999, at32k)).toBe(false);
    expect(isThinkingBudgetExceeded(8000, at32k)).toBe(true);
    const at128k = { nCtx: 131072 } as never;
    expect(isThinkingBudgetExceeded(200_000, at128k)).toBe(false);
  });
});

describe('SA4E-454 wiring — the chat-eviction cap scales with the window', () => {
  it('the 16K tier keeps the old cap (and the 512 floor)', () => {
    expect(chatEvictionBudgetTokens({ historyBudgetTokens: 9500, nCtx: 16384 })).toBe(WORKER_16K_CHAT_BUDGET_CAP);
    expect(chatEvictionBudgetTokens({ historyBudgetTokens: 200, nCtx: 16384 })).toBe(512);
  });

  it('the 32K tier caps at floor(nCtx*0.52), the big tiers keep the budget', () => {
    expect(chatEvictionBudgetTokens({ historyBudgetTokens: 30000, nCtx: 32768 })).toBe(Math.floor(32768 * 0.52));
    expect(chatEvictionBudgetTokens({ historyBudgetTokens: 30000, nCtx: 65536 })).toBe(30000);
    expect(chatEvictionBudgetTokens({ historyBudgetTokens: 30000, nCtx: 131072 })).toBe(30000);
  });
});

describe('SA4E-454 wiring — the loadout profile scales with the window', () => {
  it('the profile is compact-5 / lean-12 / standard / full (default leanMediumMode=true)', () => {
    expect(sessionToolLoadoutProfile(16384)).toBe('compact-5');
    expect(sessionToolLoadoutProfile(32768)).toBe('lean-12');
    expect(sessionToolLoadoutProfile(65536)).toBe('lean-12');
    expect(sessionToolLoadoutProfile(131072)).toBe('full');
  });

  it('buildSessionLoadout returns the profile of the window', async () => {
    const at16k = await buildSessionLoadout(budgetOf(16384), { workspaceRoot: '/ws', providerId: 'p' });
    const at32k = await buildSessionLoadout(budgetOf(32768), { workspaceRoot: '/ws', providerId: 'p' });
    expect(at16k.loadoutProfile).toBe('compact-5');
    expect(at32k.loadoutProfile).toBe('lean-12');
  }, 15_000);
});

describe('SA4E-454 wiring — the worker file budget agrees with the policy', () => {
  it('workerMaxFilesForWindow = the effective worker budget (10 / 17 / 31 / 40)', () => {
    const saved = process.env.SDLC_WORKER_FILE_BUDGET;
    delete process.env.SDLC_WORKER_FILE_BUDGET;
    try {
      expect(workerBudgetLimits(16384).maxFiles).toBe(workerMaxFilesForWindow(16384));
      expect(workerBudgetLimits(32768).maxFiles).toBe(workerMaxFilesForWindow(32768));
      expect(workerBudgetLimits(65536).maxFiles).toBe(workerMaxFilesForWindow(65536));
      expect(workerBudgetLimits(131072).maxFiles).toBe(workerMaxFilesForWindow(131072));
    } finally {
      if (saved !== undefined) process.env.SDLC_WORKER_FILE_BUDGET = saved;
    }
  });
});
