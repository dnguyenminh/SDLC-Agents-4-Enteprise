/**
 * SA4E-355 Task 7 (UC-07) — escalation ladder via the REAL session host.
 * Moderate over-budget fits after compression (no over-escalation); dense
 * over-budget fires all three steps in fixed order with re-measure logs.
 * STC-110 (success stops the ladder), STC-205 (fixed order), STC-306 (minimal ladder).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const { mocks } = vi.hoisted(() => ({
  mocks: {
    contextFiles: [] as Array<{ path: string; content: string }>,
    createSession: vi.fn(async () => ({
      session: { subscribe: () => () => undefined, prompt: async () => undefined, dispose: () => undefined },
    })),
  },
}));

vi.mock('@earendil-works/pi-coding-agent', () => ({
  getAgentDir: () => '/tmp/pi-gov-escalation',
  ModelRuntime: {
    create: async () => ({
      setRuntimeApiKey: async () => undefined,
      registerProvider: () => undefined,
      getModel: (_p: string, m: string) => ({ id: m, contextWindow: 16384 }),
      getModels: () => [],
    }),
  },
  SettingsManager: { create: () => ({}) },
  SessionManager: { create: () => ({ getSessionFile: () => undefined }) },
  DefaultResourceLoader: class {},
  createAgentSession: (...a: unknown[]) => mocks.createSession(...a),
  loadProjectContextFiles: () => mocks.contextFiles,
}));

vi.mock('../../pi-workflow/pi-extension-runtime.js', () => ({
  getPiExtensionEntries: vi.fn(() => []),
  getPiExtensionAgentTools: vi.fn(async () => ({ tools: [], loaded: [], skipped: [] })),
}));

vi.mock('../../logger', () => ({
  logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { logger } from '../../logger';
import { ensureSessionHost, clearSessionHostCache } from '../../pi-workflow/pi-agent-session-host.js';

// STC: STC-110 — compression alone suffices → ALLOW, steps 2-3 never fired
// STC: STC-205 — dense fixture → compress → drop-steering → min-loadout, in order
// STC: STC-306 — ladder is minimal: re-measure logged after EACH fired step only

let id = 0;

/**
 * Static context fixture for STC-110/306 — the ladder must start OVER budget
 * but ONE compression step brings it back under (steps 2-3 must never fire).
 *
 * Three conditions must hold at nCtx 16385 (staticBudget 9118), where
 * C = workspacePrompt + SDK base + tool schemas ≈ 2,965 tokens and
 * W = workspacePrompt ≈ 985 tokens:
 *   1. RAW files + W ≤ staticBudget — the provisional `shouldCompress` flag
 *      stays FALSE, so the gate measures the RAW assembly and the ladder
 *      actually starts.
 *   2. runtime(RAW files) + W + base > staticBudget — the ladder starts.
 *   3. COMPRESSED files + C ≤ staticBudget — compression alone suffices.
 *
 * Sizing (measured against the real compressor + gate at nCtx 16385):
 *   - `prose` SURVIVES compression ≈ 1,838 tokens → the part that must FIT
 *     after step 1 (margin ≈ 4,300 tokens).
 *   - `strippable` ("Tip:" boilerplate) is REMOVED by compressPrompt ≈ 5,040
 *     tokens → the part that pushes the RAW measurement OVER the budget.
 *     Boilerplate LINES are used instead of one big HTML comment on purpose:
 *     repetitive comments tokenize ~2× denser than English lines, so the same
 *     raw size would need to be larger to cross the runtime threshold.
 *   - RAW total ≈ 6,878 tokens → ≈ 1,250 tokens of headroom before the
 *     provisional flag flips (i.e. before the persona / tool schemas may grow
 *     by ~5,000 characters).
 *
 * The previous fixture (500 prose lines + one HTML comment) had only 248
 * tokens of headroom on condition 1 and 28 tokens on condition 3 — adding
 * ~115 tokens to DEV.md (SA4E-445 v2.11) was enough to fire step 2 and break
 * STC-110. The new sizing keeps the same test intent but tolerates persona
 * growth of ~1,250 tokens.
 */
function compressibleStatic(): void {
  const prose = 'Governance prose line that survives compression.\n'.repeat(150);
  const strippable = 'Tip: boilerplate line to strip\n'.repeat(650);
  mocks.contextFiles.length = 0;
  mocks.contextFiles.push({ path: '/ws/guide.md', content: `${prose}\n${strippable}` });
}

/** Ordered escalation step codes from the PI_GATE_ESCALATION info logs. */
function escalationSteps(): string[] {
  return (logger.info as ReturnType<typeof vi.fn>).mock.calls
    .filter((c) => c[0] === 'PI_GATE_ESCALATION')
    .map((c) => (c[1] as { step: string }).step);
}

describe('Escalation ladder integration (SA4E-355 Task 7)', () => {
  beforeEach(() => {
    clearSessionHostCache();
    vi.clearAllMocks();
  });

  it('STC-110/306: compression suffices → ALLOW, later steps never fired', async () => {
    compressibleStatic();
    const host = await ensureSessionHost({
      tabId: 'tab-1', workspaceRoot: `C:/ws/gov-esc-ok-${++id}`, providerId: 'p',
      configuredModelId: 'qwen', role: 'DEV', phase: 'implementation', nCtxDetected: 16385,
    });
    expect(escalationSteps()).toEqual(['compress']);
    expect(mocks.createSession).toHaveBeenCalledTimes(1);
    host.dispose();
  });

  it('STC-205: dense over-budget fires all three steps in fixed order', async () => {
    mocks.contextFiles.length = 0;
    mocks.contextFiles.push({ path: '/ws/dense.md', content: 'z'.repeat(60000) });
    await expect(
      ensureSessionHost({
        tabId: 'tab-1', workspaceRoot: `C:/ws/gov-esc-full-${++id}`, providerId: 'p',
        configuredModelId: 'qwen', nCtxDetected: 16384,
      })
    ).rejects.toThrow(/^PI_CONTEXT_BUDGET_EXCEEDED/);
    expect(escalationSteps()).toEqual(['compress', 'drop-steering', 'min-loadout']);
  });
});
