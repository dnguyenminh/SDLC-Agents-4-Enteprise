/**
 * SA4E-454 m3 Bug #3 — an auto_retry_start caused by a TIMEOUT
 * (`Request timed out.`) must say so in the working status, not only HTTP
 * 429. UAT 2026-12-14 22:04:19: the zombie round-2 worker burned a 5-minute
 * request into exactly this error and the spinner said nothing about it.
 */
import { describe, it, expect, vi } from 'vitest';
import { forwardAutoRetryStatus } from '../session-host/turn-auto-retry.js';
import type { SessionTurnHooks } from '../session-host/turn-guards.js';

/** A hooks object capturing the onWorkingStatus sink. */
function hooksOf(): { hooks: SessionTurnHooks; onWorkingStatus: ReturnType<typeof vi.fn> } {
  const onWorkingStatus = vi.fn();
  return { hooks: { onWorkingStatus } as SessionTurnHooks, onWorkingStatus };
}

describe('SA4E-454 m3 Bug #3 — auto_retry_start for a timeout is labelled as a timeout', () => {
  it('labels `Request timed out.` as ⏳ Timeout — đang thử lại lần N/M sau Ss…', () => {
    const { hooks, onWorkingStatus } = hooksOf();
    forwardAutoRetryStatus(
      { type: 'auto_retry_start', attempt: 1, maxAttempts: 3, delayMs: 4000, errorMessage: 'Request timed out.' },
      hooks,
    );
    expect(onWorkingStatus).toHaveBeenCalledTimes(1);
    expect(onWorkingStatus).toHaveBeenCalledWith(true, '⏳ Timeout — đang thử lại lần 1/3 sau 4s…');
  });

  it('keeps the neutral Retry label for an HTTP 429', () => {
    const { hooks, onWorkingStatus } = hooksOf();
    forwardAutoRetryStatus(
      { type: 'auto_retry_start', attempt: 2, maxAttempts: 3, delayMs: 2000, errorMessage: 'HTTP 429 Too Many Requests' },
      hooks,
    );
    expect(onWorkingStatus).toHaveBeenCalledWith(true, 'Retry 2/3 — waiting 2s…');
  });

  it('fails open to the plain Retry label when errorMessage is absent', () => {
    const { hooks, onWorkingStatus } = hooksOf();
    forwardAutoRetryStatus({ type: 'auto_retry_start', attempt: 1, maxAttempts: 2, delayMs: 1000 }, hooks);
    expect(onWorkingStatus).toHaveBeenCalledWith(true, 'Retry 1/2 — waiting 1s…');
  });
});
