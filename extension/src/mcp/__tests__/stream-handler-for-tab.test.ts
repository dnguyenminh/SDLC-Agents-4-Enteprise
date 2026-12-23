/**
 * Shared-origin bug: `setOriginTabId` was ONE mutable field, so a cancelled turn's late
 * events (or a queued turn started right after) streamed into the wrong tab.
 * `forTab` returns a per-turn view that owns its origin.
 */
import { describe, it, expect, vi } from 'vitest';
import { StreamHandler } from '../stream-handler';

const originsOf = (emit: ReturnType<typeof vi.fn>): Array<string | undefined> =>
  emit.mock.calls.map((c) => (c[0] as { originTabId?: string }).originTabId);

describe('StreamHandler.forTab — per-turn origin', () => {
  it('stamps each view with its own tab even when the root origin changes meanwhile', () => {
    const emit = vi.fn();
    const root = new StreamHandler(emit);
    const a = root.forTab('tab-A');
    const b = root.forTab('tab-B');
    root.setOriginTabId('tab-B'); // the "shared" field now points at B
    a.emitToken('pi', 'late token of A', 's-a'); // A's zombie turn still streaming
    b.emitToken('pi', 'token of B', 's-b');
    a.flush();
    expect(originsOf(emit)).toEqual(['tab-A', 'tab-B']);
  });

  it('a chunk buffered by one view is never re-stamped by a later view or setOriginTabId', () => {
    const emit = vi.fn();
    const root = new StreamHandler(emit);
    const a = root.forTab('tab-A');
    a.emitToken('pi', 'x', 's-a');
    root.setOriginTabId('tab-B');
    root.forTab('tab-B').emitComplete('pi', 1, 's-b');
    expect(originsOf(emit)).toEqual(['tab-A', 'tab-B']);
  });

  it('views share one buffer + ordering (flush on any view drains all)', () => {
    const emit = vi.fn();
    const root = new StreamHandler(emit);
    root.forTab('t1').emitToken('pi', 'one', 's1');
    root.forTab('t2').emitToken('pi', 'two', 's2');
    root.flush();
    expect(emit.mock.calls.map((c) => (c[0] as { content: string }).content)).toEqual(['one', 'two']);
  });
});
