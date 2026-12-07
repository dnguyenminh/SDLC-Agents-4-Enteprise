/**
 * SA4E-445 Bug #4 — request a session abort and TRACK its outcome.
 *
 * The guards used to do `try { void session.abort?.(); } catch {}`: the call
 * was made but nobody observed whether generation actually stopped, and a
 * rejected abort promise became an unhandled rejection. `trip()` runs in the
 * event subscriber (synchronously), so it cannot await — but every rejection
 * or throw is now logged instead of swallowed, and no unhandled rejection
 * escapes. Late tokens are blocked separately (turn-pump post-trip gate +
 * thinking-forwarder dispose).
 * @param session - The AgentSession-like object owning the run to stop
 */
import { logger } from '../../logger.js';

export function requestSessionAbort(session: unknown): void {
  if (session === null || session === undefined) return; // nothing to stop
  try {
    const pending = (session as { abort?: () => Promise<void> | void }).abort?.();
    if (pending && typeof (pending as Promise<void>).catch === 'function') {
      void (pending as Promise<void>).catch((err: unknown) => {
        logger.warn('session abort rejected', { name: errName(err) });
      });
    }
  } catch (err) {
    logger.warn('session abort threw', { name: errName(err) });
  }
}

/** Name/type only — an abort error message may quote a filesystem path. */
function errName(err: unknown): string {
  return err instanceof Error ? err.name : typeof err;
}
