/**
 * Group C — user-turn busy token (design-c §3.3, §16 turn-busy).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PeerRegistry } from '../registry.js';
import { acquireUserTurnToken } from '../turn-busy.js';

const reg = (): PeerRegistry => {
  const r = new PeerRegistry();
  r.register('t', { workspaceRoot: '/', providerId: '', configuredModelId: '', activeAgentId: '', agentName: 'a', role: '', capabilities: [], model: '', status: 'idle' });
  return r;
};
const status = (r: PeerRegistry): string | undefined => r.peekState('t')?.status;
const flush = (): Promise<void> => new Promise((res) => setImmediate(res));

let r: PeerRegistry;
beforeEach(() => { r = reg(); });

describe('acquireUserTurnToken', () => {
  it('makes the tab busy at once (enqueue) and releases when the raced run resolves or rejects', async () => {
    const t1 = acquireUserTurnToken('t', r);
    expect(status(r)).toBe('busy');
    const run = Promise.resolve();
    t1.bindRun(Promise.race([run]), run);
    await flush();
    expect(status(r)).toBe('idle');
    const t2 = acquireUserTurnToken('t', r);
    const bad = Promise.reject(new Error('x'));
    t2.bindRun(bad.catch(() => undefined), bad.catch(() => undefined));
    await flush();
    expect(status(r)).toBe('idle');
  });

  it('a throw before bindRun is released by releaseIfUnbound; a bound token is not double released', async () => {
    const t = acquireUserTurnToken('t', r);
    t.releaseIfUnbound();
    expect(status(r)).toBe('idle');
    const other = r.acquireBusy('t', 'peer-turn');
    const t2 = acquireUserTurnToken('t', r);
    t2.bindRun(Promise.resolve(), Promise.resolve());
    t2.releaseIfUnbound();
    await flush();
    expect(status(r)).toBe('busy');
    other();
    expect(status(r)).toBe('idle');
  });

  it('a never-settling run plus cancel frees the tab, a late settle only logs and does not double release', async () => {
    const t = acquireUserTurnToken('t', r);
    let finish!: () => void;
    const run = new Promise<void>((res) => { finish = res; });
    let cancel!: (e: Error) => void;
    const cancelled = new Promise<void>((_, rej) => { cancel = rej; });
    cancelled.catch(() => undefined);
    const raced = Promise.race([run, cancelled]);
    raced.catch(() => undefined);
    t.bindRun(raced, run);
    expect(status(r)).toBe('busy');
    cancel(new Error('PI_TURN_CANCELLED'));
    await flush();
    expect(status(r)).toBe('idle');
    const hold = r.acquireBusy('t', 'peer-turn');
    finish();
    await flush();
    expect(status(r)).toBe('busy');
    hold();
  });

  it('is a no-op without a registry and without a runtime', () => {
    const t = acquireUserTurnToken('t', undefined);
    t.bindRun(Promise.resolve());
    expect(() => t.releaseIfUnbound()).not.toThrow();
  });

  it('a queued second message keeps the tab busy until its own token releases (one token per message)', async () => {
    const a = acquireUserTurnToken('t', r);
    const b = acquireUserTurnToken('t', r);
    a.bindRun(Promise.resolve(), Promise.resolve());
    await flush();
    expect(status(r)).toBe('busy');
    b.releaseIfUnbound();
    expect(status(r)).toBe('idle');
  });

  it('never touches the singleton runtime when a registry is injected', () => {
    const spy = vi.spyOn(r, 'acquireBusy');
    acquireUserTurnToken('t', r);
    expect(spy).toHaveBeenCalledWith('t', 'user-turn');
  });
});
