/**
 * SA4E-445 Bug #4 — abort requests are TRACKED, never swallowed:
 * `void … catch {}` used to turn a rejected abort into an unhandled rejection
 * nobody could see.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { requestSessionAbort } from '../session-abort.js';
import { logger } from '../../../logger.js';

const flush = async (): Promise<void> => { await new Promise((r) => setTimeout(r, 0)); };

describe('requestSessionAbort', () => {
  afterEach(() => vi.restoreAllMocks());

  it('calls abort once and logs a rejected abort (no unhandled rejection)', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const session = { abort: vi.fn(() => Promise.reject(Object.assign(new Error('path c:/x.ts'), { name: 'AbortError' }))) };

    expect(() => requestSessionAbort(session)).not.toThrow();
    await flush();

    expect(session.abort).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('session abort rejected', { name: 'AbortError' });
    // The error TEXT (which may quote a path) never reaches the log.
    expect(JSON.stringify(warn.mock.calls)).not.toContain('c:/x.ts');
  });

  it('logs a synchronous throw from abort() instead of propagating it', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const session = { abort: () => { throw new Error('session dead'); } };

    expect(() => requestSessionAbort(session)).not.toThrow();
    expect(warn).toHaveBeenCalledWith('session abort threw', { name: 'Error' });
  });

  it('is a no-op for a session without abort() (never throws)', () => {
    expect(() => requestSessionAbort({})).not.toThrow();
    expect(() => requestSessionAbort(undefined)).not.toThrow();
  });
});
