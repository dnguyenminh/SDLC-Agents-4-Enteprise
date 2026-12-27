import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BUDGET_POLICY,
  deriveBudgetSnapshot,
} from '../../../pi-agent/parametric-budget.js';
import {
  classifyIntent,
  filterLoadoutForIntent,
} from '../../../pi-agent/intent-loadout-router.js';
import {
  clearSessionTelemetry,
  getSessionTelemetry,
} from '../session-parametric-telemetry.js';
import { estimateResultTokens, estimateStringTokens } from '../dynamic-tool-budget.js';
import { formatKbBatchStatus, resolveStatusMaxChars } from '../kb-batch-status-format.js';
import {
  clearPrewarmedLessons,
  getPrewarmedLessons,
  resolveKbPrewarmMaxChars,
  startKbLessonPrewarm,
} from '../kb-lesson-prewarm.js';
import { retryEmptyWithDisableThinking } from '../turn-truncated-empty-recovery.js';
import { resolveMaxThinkingChars } from '../../pi-workflow-adapter/thinking-budget-cap.js';

describe('Batch #4–#5 parametric wiring & guards', () => {
  it('guards nCtx <= 0 => statusPayloadMaxChars === 0', () => {
    expect(deriveBudgetSnapshot({ nCtx: 0 }).statusPayloadMaxChars).toBe(0);
    expect(deriveBudgetSnapshot({ nCtx: -1024 }).statusPayloadMaxChars).toBe(0);
  });

  it('tracks live cEff and p95DeltaT via SessionParametricTelemetry', () => {
    const key = 'test-telemetry-session';
    clearSessionTelemetry(key);
    const t = getSessionTelemetry(key);
    t.observe({ promptChars: 3360, inputTokens: 1000, totalTokens: 1200 });
    t.observe({ promptChars: 4000, inputTokens: 1200, totalTokens: 1800 });
    t.observe({ promptChars: 4500, inputTokens: 1400, totalTokens: 2500 });
    expect(t.getSampleCount()).toBe(3);
    expect(t.getCEff()).toBeGreaterThan(3.0);
    expect(t.getP95DeltaT()).toBeGreaterThan(0);
    const snap = t.deriveSnapshot({ nCtx: 32_768, maxTokens: 2000, staticTokens: 10_000 });
    expect(snap.thinkingCapChars).toBe(Math.floor(t.getCEff() * (1 - DEFAULT_BUDGET_POLICY.emitReserveRatio) * 2000));
    clearSessionTelemetry(key);
  });

  it('derives thinking cap parametrically when runtime maxTokens & cEff are passed', () => {
    const cap = resolveMaxThinkingChars({ nCtx: 32_768, modelMaxTokens: 2000, cEff: 3.36, thinkingCapChars: 0 });
    expect(cap).toBe(Math.floor(3.36 * 0.6 * 2000)); // 4032 < legacy 8000
    expect(cap).toBeLessThan(5101); // would have stopped ASST#3 in 11-52-28-106Z
  });

  it('uses cEff (not hardcoded /4) in dynamic-tool-budget token estimators', () => {
    const text = 'x'.repeat(336);
    expect(estimateStringTokens(text)).toBe(Math.ceil(336 / DEFAULT_BUDGET_POLICY.initialCharsPerToken));
    expect(estimateResultTokens(text, 2.0)).toBe(168);
  });

  it('reads status formatting bounds from BudgetPolicy SSOT', () => {
    const maxChars = resolveStatusMaxChars({ nCtx: 32_768, policy: { statusMinChars: 512, statusPayloadRatio: 0.001 } });
    expect(maxChars).toBe(512);
    const out = formatKbBatchStatus(
      Array.from({ length: 6 }, (_, i) => ({
        id: `kb-${i}`, kind: 'kb-doc-index', status: 'running' as const, total: 10, cursor: i,
        succeeded: i, skipped: 0, failed: 0, errorCount: 0,
        createdAt: '2026-12-27T00:00:00Z', updatedAt: '2026-12-27T00:00:00Z',
      })),
      false,
      { nCtx: 32_768, policy: { statusMaxOverviewJobs: 2 } },
    );
    expect(out).toContain('- kb-0');
    expect(out).toContain('- kb-1');
    expect(out).not.toContain('- kb-2');
  });

  it('classifies VI/EN kb intents semantically (0 LLM call) and strips non-domain tools <=32K', () => {
    expect(classifyIntent('Hãy lập chỉ mục tài liệu vào KB giúp tôi')).toBe('kb');
    expect(classifyIntent('Check KB index status with kb_batch_index')).toBe('kb');
    expect(classifyIntent('Fix bug in auth service and write unit test')).toBe('code');

    const full = [
      'kb_batch_index', 'mem_search', 'mem_ingest_file', 'ls',
      'get_workspace_info', 'read_code_block', 'read_method', 'find', 'grep',
      'sandbox_exec', 'powershell', 'bash', 'peer_spawn_tab', 'peer_list',
    ];
    // Replay pattern 11-52-28-106Z: kb domain on 32K tier hides get_workspace_info & heavy tools
    const filtered32k = filterLoadoutForIntent(full, 'kb', 32_768);
    expect(filtered32k).toEqual(['kb_batch_index', 'mem_search', 'mem_ingest_file', 'ls']);
    expect(filtered32k).not.toContain('get_workspace_info');
    expect(filtered32k).not.toContain('peer_spawn_tab');
    // >32K keeps full loadout
    expect(filterLoadoutForIntent(full, 'kb', 65_536)).toEqual(full);
  });

  it('pre-warms LESSON_LEARNED KB cache asynchronously, bounds chars, and fails open', async () => {
    const key = 'prewarm-test';
    clearPrewarmedLessons(key);
    const maxChars = resolveKbPrewarmMaxChars({ nCtx: 32_768, maxTokens: 2000, cEff: 3.36 });
    expect(maxChars).toBeGreaterThan(0);

    await startKbLessonPrewarm(key, async () => 'L'.repeat(maxChars + 500), {
      nCtx: 32_768, maxTokens: 2000, cEff: 3.36,
    });
    const cached = getPrewarmedLessons(key);
    expect(cached.length).toBeLessThanOrEqual(maxChars + 1);

    // Fail-open on error
    const errKey = 'prewarm-err';
    await startKbLessonPrewarm(errKey, async () => { throw new Error('boom'); }, { nCtx: 32_768 });
    expect(getPrewarmedLessons(errKey)).toBe('');
    clearPrewarmedLessons(key);
    clearPrewarmedLessons(errKey);
  });

  it('retries empty truncated turn once with disableThinking and always restores thinking', async () => {
    const setThinkingLevel = vi.fn();
    const state = {
      session: { thinkingLevel: 'medium', setThinkingLevel },
      budget: { nCtx: 32_768 },
      tabId: 'tab-1',
    } as any;
    const recovered = await retryEmptyWithDisableThinking(
      state,
      { turnOrigin: 'user' },
      async () => ({ text: 'ok', toolCalls: [], sessionFile: undefined }),
    );
    expect(recovered?.text).toBe('ok');
    expect(setThinkingLevel).toHaveBeenNthCalledWith(1, 'off');
    expect(setThinkingLevel).toHaveBeenNthCalledWith(2, 'medium');

    // Peer turn skips retry
    setThinkingLevel.mockClear();
    const skipped = await retryEmptyWithDisableThinking(
      state,
      { turnOrigin: 'peer' },
      async () => ({ text: 'no', toolCalls: [], sessionFile: undefined }),
    );
    expect(skipped).toBeUndefined();
    expect(setThinkingLevel).not.toHaveBeenCalled();

    // Restore runs even if retry throws
    await expect(retryEmptyWithDisableThinking(
      state,
      { turnOrigin: 'user' },
      async () => { throw new Error('retry failed'); },
    )).rejects.toThrow('retry failed');
    expect(setThinkingLevel).toHaveBeenNthCalledWith(1, 'off');
    expect(setThinkingLevel).toHaveBeenNthCalledWith(2, 'medium');
  });
});
