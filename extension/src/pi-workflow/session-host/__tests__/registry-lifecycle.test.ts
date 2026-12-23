/**
 * Session-host registry lifecycle:
 * - H3: a host created AFTER the 60 s ensure timeout is disposed (no orphan).
 * - H4: abortSessionHost never throws for ""/"default".
 * - H5: evictAllSessionHosts drops EVERY tab of the workspace (provider change).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
const { createHost } = vi.hoisted(() => ({ createHost: vi.fn() }));
vi.mock('../create-host.js', () => ({ createHost }));
import {
  abortSessionHost, clearSessionHostCache, ensureSessionHost, evictAllSessionHosts, getSessionHost,
} from '../registry.js';

/** A host stub whose dispose/abort calls are observable. */
function hostStub() {
  return { dispose: vi.fn(), abort: vi.fn(async () => undefined) } as never as { dispose: ReturnType<typeof vi.fn> };
}

describe('session-host registry lifecycle', () => {
  beforeEach(() => { clearSessionHostCache(); createHost.mockReset(); });
  afterEach(() => { vi.useRealTimers(); });

  it('H3: a host that finishes after the ensure timeout is disposed', async () => {
    vi.useFakeTimers();
    const late = hostStub();
    let resolveHost!: (h: unknown) => void;
    createHost.mockReturnValue(new Promise((r) => { resolveHost = r; }));
    const job = ensureSessionHost({ workspaceRoot: '/ws', tabId: 'tab-1' } as never);
    const settled = job.catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(60_001);
    expect(await settled).toContain('PI_SESSION_TIMEOUT');
    resolveHost(late);
    await vi.advanceTimersByTimeAsync(0);
    expect(late.dispose).toHaveBeenCalledTimes(1);
  });

  it('H3: a host created in time is NOT disposed', async () => {
    const ok = hostStub();
    createHost.mockResolvedValue(ok);
    await ensureSessionHost({ workspaceRoot: '/ws', tabId: 'tab-1' } as never);
    expect(ok.dispose).not.toHaveBeenCalled();
  });

  it('H4: abortSessionHost resolves false for "" and "default" (never throws)', async () => {
    await expect(abortSessionHost('/ws', '')).resolves.toBe(false);
    await expect(abortSessionHost('/ws', 'default')).resolves.toBe(false);
  });

  it('H5: evictAllSessionHosts drops every tab of the workspace only', async () => {
    createHost.mockImplementation(async () => hostStub());
    await ensureSessionHost({ workspaceRoot: '/ws', tabId: 'tab-1' } as never);
    await ensureSessionHost({ workspaceRoot: '/ws', tabId: 'tab-2' } as never);
    await ensureSessionHost({ workspaceRoot: '/other', tabId: 'tab-3' } as never);
    expect(evictAllSessionHosts('/ws')).toBe(2);
    expect(await getSessionHost('/ws', 'tab-1')).toBeUndefined();
    expect(await getSessionHost('/ws', 'tab-2')).toBeUndefined();
    expect(await getSessionHost('/other', 'tab-3')).toBeDefined();
  });
});
