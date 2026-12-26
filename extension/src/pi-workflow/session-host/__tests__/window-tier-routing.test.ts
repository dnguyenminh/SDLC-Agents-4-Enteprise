/**
 * SA4E-445 Wave 2 — INVARIANT TEST for canonical context-window tier routing.
 *
 * Every scattered `16384 / 32768 / 65536 / 128000` comparison now routes
 * through `window-scaling-policy.ts` (or `model-router.ts`, which aliases the
 * canonical constant). A source scan asserts ZERO raw tier comparisons remain
 * in production code outside the policy itself — preventing drift.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONTEXT_TIER_16K, CONTEXT_TIER_32K, CONTEXT_TIER_64K, CONTEXT_TIER_128K,
  withinWindowTier, exceedsWindowTier,
} from '../window-scaling-policy.js';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../../pi-agent/model-router.js';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const POLICY_REL = path.join('pi-workflow', 'session-host', 'window-scaling-policy.ts');

/** Recursively collect production .ts files (tests excluded). */
function productionFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__' && entry.name !== 'node_modules') out.push(...productionFiles(full));
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) out.push(full);
  }
  return out;
}

describe('Wave 2 — canonical tier constants & predicates', () => {
  it('pins the four tier bounds and the model-router alias', () => {
    expect([CONTEXT_TIER_16K, CONTEXT_TIER_32K, CONTEXT_TIER_64K, CONTEXT_TIER_128K])
      .toEqual([16384, 32768, 65536, 128000]);
    expect(SMALL_CONTEXT_WINDOW_THRESHOLD).toBe(CONTEXT_TIER_16K);
  });

  it('withinWindowTier / exceedsWindowTier match raw JS comparisons including undefined', () => {
    for (const bound of [CONTEXT_TIER_16K, CONTEXT_TIER_32K, CONTEXT_TIER_64K, CONTEXT_TIER_128K]) {
      for (const n of [undefined, Number.NaN, 0, bound - 1, bound, bound + 1]) {
        expect(withinWindowTier(n, bound), `within(${n}, ${bound})`)
          .toBe(typeof n === 'number' && Number.isFinite(n) && n <= bound);
        expect(exceedsWindowTier(n, bound), `exceeds(${n}, ${bound})`)
          .toBe(typeof n === 'number' && Number.isFinite(n) && n > bound);
      }
    }
  });
});

describe('Wave 2 — source scan: ZERO raw tier comparisons outside the policy', () => {
  const RAW_TIER_COMPARISON = /\b(16384|32768|65536|128000)\b[^\n]*?\b(?:<=|>=|<|>)\b|\b(?:<=|>=|<|>)\b[^\n]*?\b(16384|32768|65536|128000)\b/;

  it('no production .ts file compares against a raw tier literal', () => {
    const violations: string[] = [];
    for (const full of productionFiles(SRC_ROOT)) {
      const rel = path.relative(SRC_ROOT, full).replace(/\\/g, '/');
      if (rel.endsWith(POLICY_REL.replace(/\\/g, '/'))) continue; // the single source of truth
      for (const [i, line] of fs.readFileSync(full, 'utf8').split('\n').entries()) {
        const trimmed = line.trim();
        if (trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed.startsWith('/*')) continue;
        if (RAW_TIER_COMPARISON.test(line)) violations.push(`${rel}:${i + 1}: ${trimmed}`);
      }
    }
    expect(violations, 'raw context-window tier comparisons').toEqual([]);
  });

  it('all routed consumers import the canonical tier module', () => {
    const consumers = [
      'pi-agent/model-router.ts',
      'pi-workflow/session-host/dynamic-tool-budget.ts',
      'pi-workflow/session-host/host-loader-extensions.ts',
      'pi-workflow/session-host/peer-approval.ts',
      'pi-workflow/peer/worker-budget.ts',
      'pi-workflow/peer/worker-work-loop-policy.ts',
      'pi-workflow/peer/worker-compaction-digest-sections.ts',
      'pi-workflow/peer/worker-compaction-trip.ts',
      'pi-workflow/peer/strategy-decider-prompt.ts',
      'pi-workflow/pi-workflow-adapter/adapter-session-turn-host.ts',
      'pi-workflow/transcript-compaction/evidence-compactor.ts',
      'chat-panel/chat-panel-provider/context-compaction.ts',
      'chat-panel/chat-panel-provider/context-usage-shared.ts',
    ];
    for (const rel of consumers) {
      const src = fs.readFileSync(path.join(SRC_ROOT, rel), 'utf8');
      expect(src, `${rel} imports window-scaling-policy`).toContain('window-scaling-policy');
    }
  });
});
