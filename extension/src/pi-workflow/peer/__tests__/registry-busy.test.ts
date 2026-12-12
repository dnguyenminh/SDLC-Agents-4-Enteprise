/**
 * Group C — ref-counted busy state of PeerRegistry (design-c §3.1, §16 registry-busy).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PeerRegistry } from '../registry.js';
import type { PeerRegistryRegistration } from '../types.js';

const meta = (o: Partial<PeerRegistryRegistration> = {}): PeerRegistryRegistration => ({
  workspaceRoot: '/ws', providerId: 'p', configuredModelId: 'm', activeAgentId: 'a', agentName: 'A',
  role: 'coder', capabilities: [], model: 'm', status: 'idle', ...o,
});

describe('PeerRegistry busy tokens', () => {
  let reg: PeerRegistry;
  beforeEach(() => { reg = new PeerRegistry(); reg.register('t1', meta()); });
  afterEach(() => vi.useRealTimers());

  it('stays busy until every reason is released', () => {
    const r1 = reg.acquireBusy('t1', 'user-turn');
    const r2 = reg.acquireBusy('t1', 'peer-turn');
    r1();
    expect(reg.getEntry('t1')?.status).toBe('busy');
    r2();
    expect(reg.getEntry('t1')?.status).toBe('idle');
  });

  it('release is idempotent and safe after deregister', () => {
    const r = reg.acquireBusy('t1', 'peer-turn');
    r(); r();
    expect(reg.getEntry('t1')?.status).toBe('idle');
    const r2 = reg.acquireBusy('t1', 'peer-turn');
    reg.deregister('t1');
    expect(() => r2()).not.toThrow();
  });

  it('re-register never downgrades a busy entry', () => {
    reg.acquireBusy('t1', 'user-turn');
    expect(reg.register('t1', meta({ agentName: 'B' })).status).toBe('busy');
  });

  it('setStatus(idle) does not cancel a counted token', () => {
    reg.acquireBusy('t1', 'peer-turn');
    reg.setStatus('t1', 'idle');
    expect(reg.getEntry('t1')?.status).toBe('busy');
  });

  it('legacy busy via register survives token acquire/release; token-less idle register clears it', () => {
    reg.register('t1', meta({ status: 'busy' }));
    const r = reg.acquireBusy('t1', 'peer-turn');
    r();
    expect(reg.getEntry('t1')?.status).toBe('busy');
    reg.register('t1', meta({ status: 'idle' }));
    expect(reg.getEntry('t1')?.status).toBe('idle');
  });

  it('a live token is never cleared by register({status:idle})', () => {
    reg.acquireBusy('t1', 'peer-turn');
    reg.register('t1', meta({ status: 'idle' }));
    expect(reg.getEntry('t1')?.status).toBe('busy');
  });

  it('stamps busySince on every idle-to-busy transition and clears it on idle', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const r = reg.acquireBusy('t1', 'peer-turn');
    vi.setSystemTime(new Date('2026-01-01T00:00:05Z'));
    expect(reg.peekState('t1')?.busyForMs).toBe(5000);
    r();
    expect(reg.peekState('t1')).toMatchObject({ status: 'idle', busyForMs: 0 });
    expect(reg.getEntry('t1')?.busySince).toBeUndefined();
  });

  it('legacy busy also gets busySince', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    reg.register('t1', meta({ status: 'busy' }));
    vi.setSystemTime(new Date('2026-01-01T00:00:02Z'));
    expect(reg.peekState('t1')?.busyForMs).toBe(2000);
  });

  it('tokens on an unknown id apply at register; a tombstoned id is a no-op', () => {
    const release = reg.acquireBusy('later', 'user-turn');
    expect(reg.register('later', meta()).status).toBe('busy');
    release();
    expect(reg.getEntry('later')?.status).toBe('idle');
    reg.markClosed('gone');
    reg.acquireBusy('gone', 'user-turn');
    expect(reg.register('gone', meta()).status).toBe('idle');
    expect(reg.has('gone')).toBe(false);
  });

  it('deregister clears tokens, legacy mark and busySince', () => {
    reg.acquireBusy('t1', 'user-turn');
    reg.deregister('t1');
    reg.revive('t1');
    expect(reg.register('t1', meta()).status).toBe('idle');
  });

  it('closed tab: detached copy, nothing stored, no event; onRegistered fires once for a new id', () => {
    const onRegistered = vi.fn();
    reg.onRegistered = onRegistered;
    reg.register('t2', meta());
    reg.register('t2', meta());
    expect(onRegistered).toHaveBeenCalledTimes(1);
    reg.markClosed('t3');
    const copy = reg.register('t3', meta());
    expect(copy.tabId).toBe('t3');
    expect(reg.has('t3')).toBe(false);
    expect(onRegistered).toHaveBeenCalledTimes(1);
  });

  it('returned entries do not alias internal state', () => {
    const copy = reg.register('t1', meta());
    copy.agentName = 'mutated';
    expect(reg.getEntry('t1')?.agentName).toBe('A');
  });

  it('peekIdentity returns primitives and the parent id', () => {
    reg.register('child', meta({ spawnedByPeer: true, readOnly: true, parentTabId: 't1' }));
    expect(reg.peekIdentity('child')).toMatchObject({ spawnedByPeer: true, readOnly: true, parentTabId: 't1', role: 'coder' });
    expect(reg.peekIdentity('missing')).toBeUndefined();
  });

  it('parentTabId survives a re-register that omits it', () => {
    reg.register('child', meta({ parentTabId: 't1' }));
    reg.register('child', meta());
    expect(reg.peekIdentity('child')?.parentTabId).toBe('t1');
  });
});

describe('registry.ts size guard (named fallback: extract registry-busy.ts)', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../registry.ts'), 'utf8').split(/\r?\n/);

  it('file is at most 200 lines', () => {
    expect(src.length, 'registry.ts too long: extract the busy-token bookkeeping into registry-busy.ts').toBeLessThanOrEqual(200);
  });

  it('every method body is at most 20 lines', () => {
    const offenders: string[] = [];
    let start = -1;
    src.forEach((line, i) => {
      if (/^ {2}(?:private |readonly )?[a-zA-Z]+\(.*\{\s*$/.test(line) && !/^ {2}(if|for|while)\b/.test(line)) start = i;
      if (start >= 0 && /^ {2}\}\s*$/.test(line)) {
        if (i - start - 1 > 20) offenders.push(`${src[start].trim()} (${i - start - 1} lines)`);
        start = -1;
      }
    });
    expect(offenders).toEqual([]);
  });
});
