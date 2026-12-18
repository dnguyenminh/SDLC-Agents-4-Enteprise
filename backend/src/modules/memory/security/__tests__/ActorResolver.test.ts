/**
 * SA4E-460 B-22 — the actor attribution (TDD §7.3).
 *
 * `explicit → session → system/sentinel`. The sentinel branch is still
 * attributed — a truthful row, never a dropped audit.
 */
import { describe, it, expect } from 'vitest';
import { ActorResolver, SENTINEL_ACTOR } from '../ActorResolver.js';

const resolver = new ActorResolver();

describe('SA4E-460 B-22 — ActorResolver', () => {
  it('UT-AR-01: an explicit actor wins', () => {
    const actor = resolver.resolve('alice', { userId: 'bob' });
    expect(actor.actor).toBe('alice');
    expect(actor.actorSource).toBe('explicit');
  });

  it('UT-AR-02: the session is the second branch', () => {
    const actor = resolver.resolve(null, { userId: 'bob' });
    expect(actor.actor).toBe('bob');
    expect(actor.actorSource).toBe('session');
  });

  it('UT-AR-03: the session branch also accepts an explicit session actor', () => {
    const actor = resolver.resolve(undefined, { actor: 'agent-7' });
    expect(actor.actor).toBe('agent-7');
    expect(actor.actorSource).toBe('session');
  });

  it('UT-AR-04: the sentinel branch is NOT NULL and is visible', () => {
    const actor = resolver.resolve(null, null);
    expect(actor.actor).toBe('system');
    expect(actor.actorSource).toBe('sentinel');
    expect(actor.actor).toBeTruthy();
  });

  it('UT-AR-05: a blank actor is NOT an actor — the sentinel answers', () => {
    const actor = resolver.resolve('   ', { userId: '  ' });
    expect(actor.actor).toBe(SENTINEL_ACTOR.actor);
    expect(actor.actorSource).toBe('sentinel');
  });
});
