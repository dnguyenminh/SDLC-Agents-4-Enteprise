/**
 * SA4E-454 — Unit tests for mid-turn context-pressure escalation and
 * main-session `accessMode: 'read-only'` tool gating.
 */
import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { LlmProvider } from '../../../mcp/llm-provider';
import { reconcileWithTempKb } from '../../pi-workflow-adapter/adapter-session-turn-result.js';
import { clearTempKbStore, getOrCreateTempKbStore } from '../../session-host/temp-kb-compaction-store.js';
import {
  createCompactionEscalationHook,
  createContextPressureState,
  maybeEscalateForContextPressure,
  noteTurnCompaction,
  noteTurnToolCall,
  shouldEscalateForContextPressure,
} from '../context-pressure-escalation.js';
import { forwardCompactionEvents } from '../../session-host/turn-pump-compaction.js';
import {
  coordinatorGateToolCallOutcome,
  createCoordinatorGateState,
  filterToolsForAccessMode,
} from '../../session-host/coordinator-tool-gate.js';

function makeProvider(reply: string | Error): LlmProvider {
  return {
    type: 'lmstudio',
    isAvailable: vi.fn().mockResolvedValue(true),
    dispose: vi.fn(),
    getContextWindow: vi.fn().mockReturnValue(32768),
    detectContextWindow: vi.fn().mockResolvedValue(32768),
    chat: reply instanceof Error
      ? vi.fn().mockRejectedValue(reply)
      : vi.fn().mockResolvedValue(reply),
    chatStream: vi.fn() as never,
  };
}

describe('context-pressure-escalation', () => {
  it('does NOT escalate after 1 compaction', async () => {
    const state = createContextPressureState();
    noteTurnCompaction(state);
    expect(shouldEscalateForContextPressure(state)).toBe(false);
    const provider = makeProvider('{"strategy":"direct","reason":"ok","scopes":[],"mode":"blocking","roles":[]}');
    const res = await maybeEscalateForContextPressure(state, provider, 'task', 'src/');
    expect(res.escalated).toBe(false);
    expect(provider.chat).not.toHaveBeenCalled();
  });

  it('escalates ONCE at >=2 compactions and never repeats on 3rd compaction', async () => {
    const state = createContextPressureState();
    noteTurnCompaction(state);
    noteTurnCompaction(state);
    noteTurnToolCall(state, 18);
    const provider = makeProvider(JSON.stringify({
      strategy: 'delegate',
      reason: 'offload heavy scan',
      scopes: ['extension/src'],
      mode: 'blocking',
      roles: ['dev-agent'],
    }));

    const first = await maybeEscalateForContextPressure(state, provider, 'audit repo', 'extension/src');
    expect(first.escalated).toBe(true);
    expect(first.decision?.strategy).toBe('delegate');
    expect(first.decision?.roles).toEqual(['dev-agent']);
    expect(provider.chat).toHaveBeenCalledTimes(1);

    noteTurnCompaction(state);
    const second = await maybeEscalateForContextPressure(state, provider, 'audit repo', 'extension/src');
    expect(second.escalated).toBe(false);
    expect(provider.chat).toHaveBeenCalledTimes(1);
  });

  it('fails open when provider throws (does not break the active turn)', async () => {
    const state = createContextPressureState();
    noteTurnCompaction(state);
    noteTurnCompaction(state);
    const provider = makeProvider(new Error('provider offline'));
    const res = await maybeEscalateForContextPressure(state, provider, 'task', 'src/');
    expect(res.escalated).toBe(true);
    expect(res.decision?.strategy ?? 'direct').toBe('direct');
  });

  it('invokes live SDK compaction_end hook and fires escalation ONCE at >=2 compactions', async () => {
    const onRecommended = vi.fn();
    const provider = makeProvider(JSON.stringify({
      strategy: 'delegate',
      reason: 'context heavy',
      scopes: ['extension/src'],
      mode: 'blocking',
      roles: ['dev-agent'],
    }));
    const { onCompactionEnd } = createCompactionEscalationHook({
      provider,
      task: 'audit repo',
      workspaceShape: 'extension/src',
      onRecommendedDelegate: onRecommended,
    });
    const pumpCtx = { session: {}, onCompactionEnd } as never;
    forwardCompactionEvents({ type: 'compaction_end', aborted: false, result: { summary: 's1', tokensBefore: 24000, estimatedTokensAfter: 12000 } }, pumpCtx, {});
    expect(provider.chat).not.toHaveBeenCalled();
    forwardCompactionEvents({ type: 'compaction_end', aborted: false, result: { summary: 's2', tokensBefore: 24000, estimatedTokensAfter: 12000 } }, pumpCtx, {});
    await vi.waitFor(() => expect(onRecommended).toHaveBeenCalledTimes(1));
    forwardCompactionEvents({ type: 'compaction_end', aborted: false, result: { summary: 's3', tokensBefore: 24000, estimatedTokensAfter: 12000 } }, pumpCtx, {});
    expect(provider.chat).toHaveBeenCalledTimes(1);
  });
});

describe('main-session accessMode read-only enforcement', () => {
  it('strips write and edit from allowlist when accessMode === read-only', () => {
    const base = ['read', 'write', 'edit', 'grep', 'find', 'ls', 'sandbox_exec'];
    expect(filterToolsForAccessMode(base, 'read-only')).toEqual(['read', 'grep', 'find', 'ls', 'sandbox_exec']);
    expect(filterToolsForAccessMode(base, 'write')).toEqual(base);
  });

  it('blocks write/edit tool_call outcomes when CoordinatorGateState.readOnly is true', () => {
    const state = createCoordinatorGateState(['read', 'write', 'edit', 'grep']);
    state.readOnly = true;
    expect(coordinatorGateToolCallOutcome(state, 'write')?.block).toBe(true);
    expect(coordinatorGateToolCallOutcome(state, 'edit')?.block).toBe(true);
    expect(coordinatorGateToolCallOutcome(state, 'read')).toBeUndefined();
    expect(coordinatorGateToolCallOutcome(state, 'grep')).toBeUndefined();
  });
});

describe('reconcileWithTempKb (main session turn)', () => {
  it('appends Temp-KB cross-validation block when offloaded facts were omitted from draft reply', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reconcile-tkb-'));
    const tabId = 'tab-reconcile-test';
    try {
      const store = getOrCreateTempKbStore(tabId, tmp);
      store.offload({
        sessionId: tabId,
        workspaceRoot: tmp,
        sourceKey: 'tool:loc-check',
        kind: 'tool_result',
        turnIndex: 1,
        toolName: 'sandbox_exec',
        rawContent: 'extension/src/services/ProviderConfigService.ts: 522',
        digest: 'ProviderConfigService.ts is 522 lines',
        fileLineRefs: ['extension/src/services/ProviderConfigService.ts:522'],
        verifiedFacts: ['ProviderConfigService.ts measured at exactly 522 lines'],
        deadEnds: [],
        mirrorToBackendKb: false,
      });
      const out = reconcileWithTempKb({ workspaceRoot: tmp } as never, tabId, 'Summary without specific rows.');
      expect(out).toContain('TEMP-KB CROSS-VALIDATION');
      expect(out).toContain('ProviderConfigService.ts measured at exactly 522 lines');
    } finally {
      clearTempKbStore(tabId);
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
