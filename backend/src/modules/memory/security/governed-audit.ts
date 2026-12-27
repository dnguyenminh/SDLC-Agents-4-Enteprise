/**
 * The call-site helper of the governed audit (B-22, TDD §7.3).
 *
 * It resolves the actor of the operation (`explicit → session → system`) and
 * writes EXACTLY ONE `memory_audit` row that carries the attribution.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { ActorResolver, type Actor } from './ActorResolver.js';
import {
  GovernedAuditWriter,
  type GovernedAuditEvent,
} from './GovernedAuditWriter.js';

export interface GovernedAuditContext {
  args?: Record<string, unknown>;
  sessionUserId?: string | null;
  sessionId?: string | null;
}

/** The actor of an operation — the sentinel branch is still attributed. */
export function resolveAuditActor(context: GovernedAuditContext): Actor {
  const resolver = new ActorResolver();
  const explicit = typeof context.args?.actor === 'string' ? context.args.actor : null;
  return resolver.resolve(explicit, { userId: context.sessionUserId ?? null });
}

/** Write the ONE audit row of a governed operation. */
export async function writeGovernedAudit(
  db: DatabaseAdapter,
  event: Omit<GovernedAuditEvent, 'actor'> & { actor: Actor },
): Promise<void> {
  await new GovernedAuditWriter(db).write(event);
}
