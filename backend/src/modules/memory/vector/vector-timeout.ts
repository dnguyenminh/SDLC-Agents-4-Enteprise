/**
 * The timeout guard of the vector read paths — SA4E-467 (TDD §7.4).
 *
 * A promise that exceeds its budget is rejected with a machine-readable
 * message (`<label>_timeout_after_<ms>ms`) so the caller can degrade.
 *
 * F7 (TA review round 2) — the KNOWN LIMITATION is documented here: the
 * guard REJECTS the caller, but it does NOT cancel the server-side query.
 * The PostgreSQL statement keeps running until the server finishes it (or
 * until the connection is closed) ⇒ the timeout bounds the LATENCY observed
 * by the caller, NOT the server-side work. `pg_cancel_backend` is NOT issued
 * (it would need a second connection and a backend PID, and it would cancel
 * work that may still be useful) — this behaviour is ACCEPTED, not a defect.
 */

/** Reject a promise after `ms` — the ANN / exact-scan timeout guard. */
export async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label}_timeout_after_${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
