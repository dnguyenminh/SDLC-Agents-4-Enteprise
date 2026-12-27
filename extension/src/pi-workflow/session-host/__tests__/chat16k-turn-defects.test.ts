/**
 * DEFECT-CHAT16K-05 / 06 / 07 — Unit tests:
 *  - CHAT16K-05: small context suppresses 6KB auto-skill body + turn-executor
 *    never splits `<context>` away from the user question into an orphan chunk.
 *  - CHAT16K-06: `stopReason === 'error'` / `errorMessage` throws SessionPromptError
 *    immediately (no junk synthesis), adapter emits chat:error, programmatic-chat
 *    returns `ok: false, errors: [...]`; `stopReason === 'aborted'` stays non-fatal.
 *  - CHAT16K-07: `contextUsage.maxTokens` syncs to `16384` as soon as
 *    `detectContextWindowEarly()` completes (before/during Turn 1).
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveContextBudget } from '../../../pi-agent/context-budget-resolver.js';
import { DEFAULT_AUTO_CHUNK_CONFIG } from '../../../pi-agent/context-budget-auto-split.js';
import { autoResolveSkillContext } from '../../../chat-panel/message-handler/skill-context.js';
import { createSessionPromptTurn } from '../turn-executor.js';
import { prepareTurnPrompt } from '../prompt-context-split.js';
import { isSessionPromptError, SessionPromptError } from '../prompt-error.js';
import { runProgrammaticChatPrompt } from '../../../chat-panel/chat-panel-provider/programmatic-chat.js';
import { ContextUsageTracker } from '../../../chat-panel/context-usage-tracker.js';
import { CountedFlags } from '../../../chat-panel/chat-panel-provider/counted-flags.js';
import { detectInitialContextWindow, syncDetectedContextWindow, type ContextUsageDeps } from '../../../chat-panel/chat-panel-provider/context-usage.js';
import { PiWorkflowAdapter } from '../../pi-workflow-adapter.js';
import type { ChatExtToWebviewMessage } from '../../../chat-panel/message-protocol.js';

const tmpDirs: string[] = [];
afterEach(async () => {
  for (const d of tmpDirs.splice(0)) await fs.rm(d, { recursive: true, force: true });
});

describe('DEFECT-CHAT16K-05 — Small-Context Auto-Skill Guard & <context> Separation', () => {
  it('skips >400-char auto-injected skill markdown on <=32K context, allows on 64K+', async () => {
    const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'chat16k-skill-'));
    tmpDirs.push(ws);
    const skillDir = path.join(ws, '.code-intel', 'skills', 'hono-patterns');
    await fs.mkdir(skillDir, { recursive: true });
    const heavySkill = [
      '---',
      'name: hono-patterns',
      'description: "Hono HTTP routes and middleware patterns"',
      '---',
      '# Hono Patterns\n' + 'Route handler pattern details.\n'.repeat(220),
    ].join('\n');
    await fs.writeFile(path.join(skillDir, 'SKILL.md'), heavySkill, 'utf8');

    expect(autoResolveSkillContext(ws, 'List all Hono HTTP routes', { contextWindow: 16384 })).toEqual([]);
    expect(autoResolveSkillContext(ws, 'List all Hono HTTP routes', { contextWindow: 32768 })).toEqual([]);
    const large = autoResolveSkillContext(ws, 'List all Hono HTTP routes', { contextWindow: 65536 });
    expect(large).toHaveLength(1);
    expect(large[0].label).toBe('hono-patterns');
  });

  it('never chunks an oversized <context> wrapper separately from a short user question', async () => {
    const hugeContext = `<context>\n<skill name="hono-patterns">\n${'Hono route example paragraph.\n\n'.repeat(240)}</skill>\n</context>\n\nList the HTTP routes in backend/src.`;
    const prepared = prepareTurnPrompt(hugeContext, 'small', DEFAULT_AUTO_CHUNK_CONFIG);
    expect(prepared.shouldChunk).toBe(false);
    expect(prepared.effectiveText).toContain('List the HTTP routes in backend/src.');

    const calls: string[] = [];
    const session = {
      subscribe: () => () => {},
      prompt: async (t: string) => { calls.push(t); },
    };
    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const promptTurn = createSessionPromptTurn(session, 'small', budget16k, () => undefined);
    await promptTurn(hugeContext);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('List the HTTP routes in backend/src.');
  });
});

describe('DEFECT-CHAT16K-06 — Surface stopReason === "error" / errorMessage (Never Swallow)', () => {
  it('throws SessionPromptError on stopReason=error, aborts chunked turn without Synthesize, and reports ok:false', async () => {
    const calls: string[] = [];
    const listeners: Array<(e: unknown) => void> = [];
    const session = {
      subscribe: (fn: (e: unknown) => void) => { listeners.push(fn); return () => {}; },
      prompt: async (t: string) => {
        calls.push(t);
        for (const fn of listeners) {
          fn({
            type: 'message_end',
            message: { role: 'assistant', stopReason: 'error', errorMessage: '400 exceed_context_size_error (17674 > 16384)' },
          });
        }
      },
    };
    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const promptTurn = createSessionPromptTurn(session, 'small', budget16k, () => undefined);
    const largePrompt = Array.from({ length: 120 }, (_, i) => `Paragraph ${i} content body.`).join('\n\n');

    await expect(promptTurn(largePrompt)).rejects.toThrow(SessionPromptError);
    await expect(promptTurn(largePrompt)).rejects.toThrow(/exceed_context_size_error/);
    expect(calls.some((c) => c.startsWith('Synthesize the following parts'))).toBe(false);

    // Programmatic runner collects chat:error into ok: false, errors: [...]
    const errListeners = new Set<(m: ChatExtToWebviewMessage) => void>();
    const err = new SessionPromptError('400 exceed_context_size_error (17674 > 16384)');
    expect(isSessionPromptError(err)).toBe(true);
    const summary = await runProgrammaticChatPrompt('check routes', {
      onEngineMessage: (l) => { errListeners.add(l); return { dispose: () => errListeners.delete(l) }; },
      resolveTabId: () => 'tab-1',
      routeMessage: () => {
        for (const l of errListeners) {
          l({ type: 'chat:error', code: err.code, message: err.message, retryable: true, originTabId: 'tab-1' } as ChatExtToWebviewMessage);
          l({ type: 'chat:streamComplete', streamId: 's1', nodeId: 'pi', finalContent: '', metadata: {}, originTabId: 'tab-1' } as ChatExtToWebviewMessage);
        }
      },
    });
    expect(summary.ok).toBe(false);
    expect(summary.errors[0]).toContain('exceed_context_size_error');
  });

  it('does NOT throw when stopReason === "aborted" (preserves stream-loop continuation)', async () => {
    const listeners: Array<(e: unknown) => void> = [];
    const session = {
      subscribe: (fn: (e: unknown) => void) => { listeners.push(fn); return () => {}; },
      prompt: async () => {
        for (const fn of listeners) {
          fn({ type: 'message_end', message: { role: 'assistant', stopReason: 'aborted', errorMessage: 'Request was aborted' } });
        }
      },
    };
    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const promptTurn = createSessionPromptTurn(session, 'small', budget16k, () => undefined);
    await expect(promptTurn('hello')).resolves.toMatchObject({ text: '' });
  });
});

describe('DEFECT-CHAT16K-07 — Sync detectedContextWindow (16384) into ContextUsageTracker on Turn 1', () => {
  it('detectInitialContextWindow triggers detectContextWindowEarly() and sets maxTokens=16384 immediately', async () => {
    let detected: number | undefined;
    const fakeEngine = {
      getModelContextWindow: () => undefined,
      getDetectedContextWindow: () => detected,
      detectContextWindowEarly: vi.fn(async () => { detected = 16384; }),
    } as unknown as PiWorkflowAdapter;
    const tracker = new ContextUsageTracker();
    expect(tracker.getUsagePayload('tab-1').maxTokens).toBe(128000);

    const deps: ContextUsageDeps = {
      getOrCreateEngine: () => fakeEngine,
      peekEngine: () => fakeEngine,
      getTabId: () => 'tab-1',
      getTracker: () => tracker,
      getFlags: () => new CountedFlags(),
      getCompactor: () => ({} as never),
      sendToWebview: vi.fn(),
      getModelId: () => 'test-model',
    };
    await detectInitialContextWindow(deps);
    expect(fakeEngine.detectContextWindowEarly).toHaveBeenCalledTimes(1);
    expect(tracker.getUsagePayload('tab-1').maxTokens).toBe(16384);
  });

  it('AdapterCore.detectContextWindowEarly notifies callback and syncs ContextUsageTracker to 16384 on Turn 1', async () => {
    const tracker = new ContextUsageTracker();
    const sent: ChatExtToWebviewMessage[] = [];
    let adapterRef: PiWorkflowAdapter | null = null;
    const deps: ContextUsageDeps = {
      getOrCreateEngine: () => adapterRef!,
      peekEngine: () => adapterRef,
      getTabId: () => 'CHAT',
      getTracker: () => tracker,
      getFlags: () => new CountedFlags(),
      getCompactor: () => ({} as never),
      sendToWebview: (m) => sent.push(m),
      getModelId: () => 'test-model',
    };
    const adapter = new PiWorkflowAdapter({
      mcpManager: { isRunning: () => false, port: null } as never,
      workspaceRoot: '/ws',
      onEvent: () => {},
      llmProvider: {
        detectContextWindow: async () => 16384,
        getContextWindow: () => 16384,
      } as never,
      onContextWindowDetected: (w) => { syncDetectedContextWindow(deps, w); },
    });
    adapterRef = adapter;

    await adapter.detectContextWindowEarly();
    expect(adapter.getDetectedContextWindow()).toBe(16384);
    expect(tracker.getUsagePayload('CHAT').maxTokens).toBe(16384);
    expect(sent.some((m) => m.type === 'tab:contextUpdate' && (m as { payload?: { maxTokens?: number } }).payload?.maxTokens === 16384)).toBe(true);
    adapter.dispose();
  });
});
