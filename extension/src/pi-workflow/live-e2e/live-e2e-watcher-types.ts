/**
 * SA4E-445 — the shared observation type of the Real-LLM E2E watcher.
 *
 * It lives in its own module so the watcher (which PRODUCES the observations)
 * and the phase calculator (which CONSUMES them) do not import each other.
 */

/** ONE observed fact of the run (the watcher remembers what it already logged). */
export interface Observation {
  at: number;
  kind: string;
  detail: string;
  meta?: Record<string, unknown>;
}
