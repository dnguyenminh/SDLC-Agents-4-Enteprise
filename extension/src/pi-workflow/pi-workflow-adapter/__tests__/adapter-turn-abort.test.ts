/**
 * SA4E-454 cancel-tab isolation — pressing ⏹ on an OLD subagent tab must not
 * abort the CURRENT chat tab's running turn (AdapterSessionTurns.cancel), and
 * the streamComplete banner must stay pinned to the cancelled tab. Registry
 * unit behavior + the adapter wiring (super.cancel still cancels the target).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createModels } from '@earendil-works/pi-ai';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { TurnAbortRegistry } from '../adapter-turn-abort';
import { PiWorkflowAdapter } from '../../pi-workflow-adapter.js';

vi.mock('vscode', () => ({
  workspace: { getConfiguration: vi.fn(() => ({ get: (_k: string, d: unknown) => d })) },
  window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) },
}));
vi.mock('../../session-host/registry.js', () => ({ abortSessionHost: vi.fn(async () => undefined) }));

describe('TurnAbortRegistry', () => {
  it('cancel from a DIFFERENT tab leaves the owning turn signal alive', () => {
    const reg = new TurnAbortRegistry();
    const turn = reg.begin('root-active');
    expect(reg.cancel('w-old')).toBe(false);
    expect(turn.signal.aborted).toBe(false);
  });

  it('cancel from the owning tab (or with no tabId) aborts and clears the scope', () => {
    const reg = new TurnAbortRegistry();
    const turn = reg.begin('root-active');
    expect(reg.cancel('root-active')).toBe(true);
    expect(turn.signal.aborted).toBe(true);
    const second = reg.begin('root-active');
    expect(reg.cancel()).toBe(true);
    expect(second.signal.aborted).toBe(true);
  });

  it('cancel aborts EVERY live scope of the tab (running + queued turn)', () => {
    const reg = new TurnAbortRegistry();
    const a = reg.begin('tab-a');
    const b = reg.begin('tab-a');
    expect(reg.cancel('tab-a')).toBe(true);
    expect(a.signal.aborted && b.signal.aborted).toBe(true);
  });
  it('cancelCurrentOnly aborts ONLY the active (oldest) scope and keeps queued scopes alive (OI-04)', () => {
    const reg = new TurnAbortRegistry();
    const first = reg.begin('tab-a');
    const second = reg.begin('tab-a');
    expect(reg.cancelCurrentOnly('tab-a')).toBe(true);
    expect(first.signal.aborted).toBe(true);
    expect(second.signal.aborted).toBe(false);
    expect(reg.cancelAll('tab-a')).toBe(true);
    expect(second.signal.aborted).toBe(true);
  });

  it('clearIf only clears the scope that still owns the controller', () => {
    const reg = new TurnAbortRegistry();
    const first = reg.begin('tab-a');
    const second = reg.begin('tab-b');
    reg.clearIf(first);
    expect(reg.value).toBe(second);
    expect(reg.cancel('tab-b')).toBe(true);
    expect(reg.value).toBeUndefined();
  });
});

/** Adapter probe: tags a turn, records engineLifecycle.finishTabRun (super.cancel proof). */
class ProbeAdapter extends PiWorkflowAdapter {
  finishCalls: Array<[string, string]> = [];

  constructor(opts: ConstructorParameters<typeof PiWorkflowAdapter>[0]) {
    super(opts);
    const tracker = this.engineLifecycle as unknown as {
      finishTabRun: (tab: string, status: string, reason: string) => void;
    };
    const original = tracker.finishTabRun.bind(tracker);
    tracker.finishTabRun = (tab, status, reason) => { this.finishCalls.push([tab, status]); original(tab, status, reason); };
  }

  beginTurn(tabId: string): AbortController { return this.turnAbort.begin(tabId); }
  get turnSignal(): AbortSignal | undefined { return this.turnAbort.signal; }
}

describe('AdapterSessionTurns.cancel — tab isolation', () => {
  let adapter: ProbeAdapter | undefined;

  beforeEach(() => {
    const models = createModels();
    models.setProvider(fauxProvider().provider);
    adapter = new ProbeAdapter({
      mcpManager: { status: 'running' } as never,
      workspaceRoot: 'C:/ws/cancel-tab',
      onEvent: vi.fn() as never,
      models,
    });
  });

  it('cancel("w-old") keeps the root tab turn alive but still cancels the w-old tab', () => {
    const turn = adapter!.beginTurn('root-active');
    adapter!.cancel('w-old');
    expect(turn.signal.aborted).toBe(false);
    expect(adapter!.finishCalls).toContainEqual(['w-old', 'CANCELLED']);
  });

  it('cancel("root-active") and cancel() abort the owning turn', () => {
    const turn = adapter!.beginTurn('root-active');
    adapter!.cancel('root-active');
    expect(turn.signal.aborted).toBe(true);
    const second = adapter!.beginTurn('root-active');
    adapter!.cancel();
    expect(second.signal.aborted).toBe(true);
  });

  it('exposes the live turn signal through the registry (ctx plumbing)', () => {
    const turn = adapter!.beginTurn('root-active');
    expect(adapter!.turnSignal).toBe(turn.signal);
    adapter!.cancel('root-active');
    expect(adapter!.turnSignal).toBeUndefined();
  });
});
