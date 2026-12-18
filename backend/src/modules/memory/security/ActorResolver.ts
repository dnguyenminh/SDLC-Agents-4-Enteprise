/**
 * ActorResolver — the B-22 attribution contract (TDD §7.3).
 *
 * The resolution order is `explicit → session → system/sentinel`. The
 * sentinel branch STILL writes its audit row: a truthful attribution, never a
 * dropped audit. A body `actor` is attribution, never authority.
 */

export type ActorSource = 'explicit' | 'session' | 'sentinel';

export interface Actor {
  readonly actor: string;
  readonly actorSource: ActorSource;
}

/** The session context of the caller — either branch may carry the actor. */
export interface ActorSession {
  userId?: string | null;
  actor?: string | null;
}

/** The sentinel actor — the truthful attribution of a system operation. */
export const SENTINEL_ACTOR: Actor = { actor: 'system', actorSource: 'sentinel' };

export class ActorResolver {
  /** Resolve the actor of an operation. */
  resolve(explicit?: string | null, session?: ActorSession | null): Actor {
    const explicitActor = normalize(explicit);
    if (explicitActor) return { actor: explicitActor, actorSource: 'explicit' };
    const sessionActor = normalize(session?.actor ?? session?.userId);
    if (sessionActor) return { actor: sessionActor, actorSource: 'session' };
    return { actor: SENTINEL_ACTOR.actor, actorSource: SENTINEL_ACTOR.actorSource };
  }
}

/** An empty / blank actor is NOT an actor. */
function normalize(value?: string | null): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed.length > 0 ? trimmed : null;
}
