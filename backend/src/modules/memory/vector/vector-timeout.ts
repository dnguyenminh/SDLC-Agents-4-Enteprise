/**
 * The timeout guard of the vector read paths — SA4E-467 (TDD §7.4).
 *
 * A promise that exceeds its budget is rejected with a machine-readable
 * message (`<label>_timeout_after_<ms>ms`) so the caller can degrade.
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
