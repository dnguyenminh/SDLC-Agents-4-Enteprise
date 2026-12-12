/**
 * SA4E-445 A2 — the SETTLE window of a cut worker.
 *
 * The watchdog aborts the worker host, so the turn promise settles shortly
 * after the cut. The grace lets the worker hand over the report it collected
 * before the cut instead of losing every finding (the A2 fix).
 */

/** How long a CUT worker may take to deliver its partial report. */
export const CUT_SETTLE_GRACE_MS = 1500;

/**
 * Wait for the cut turn to deliver its report.
 *
 * @param p the cut turn promise
 * @param err the cut error (thrown when nothing arrives in time)
 * @returns the report the worker delivered inside the grace window
 */
export async function settleAfterCut<T>(p: Promise<T>, err: Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const grace = new Promise<{ ok: false }>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false }), CUT_SETTLE_GRACE_MS);
    if (timer.unref) timer.unref();
  });
  try {
    const settled = await Promise.race([
      p.then((v) => ({ ok: true as const, v }), () => ({ ok: false as const })),
      grace,
    ]);
    if (settled.ok) return settled.v;
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
