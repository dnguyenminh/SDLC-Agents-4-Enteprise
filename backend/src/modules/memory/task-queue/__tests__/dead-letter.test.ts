/**
 * SA4E-468 — the pure dead-letter decision (TDD §4.1-§4.3).
 *
 * Traces: TDD §4.1-§4.3 (terminal ⇒ dead-letter now vs transient ⇒ retry with
 * backoff) + the `duplicate_live` class of the R7 resolution (SA4E-468 R7).
 *
 * The write contract (`markDeadLettered`) is asserted in
 * `dead-letter-write.test.ts` — the two suites share the fixture.
 */
import { describe, it, expect } from 'vitest';
import { decideDeadLetter } from '../dead-letter.js';

describe('decideDeadLetter — the pure terminal / transient decision (TDD §4.1-§4.3)', () => {
  it('treats symbol_not_found as terminal ⇒ dead_letter', () => {
    expect(decideDeadLetter('symbol_not_found: 999')).toMatchObject({
      errorClass: 'symbol_not_found', action: 'dead_letter', terminal: true,
    });
  });

  it('treats network as transient ⇒ retry_with_backoff (never a dead-letter)', () => {
    expect(decideDeadLetter('fetch failed')).toMatchObject({
      errorClass: 'network', action: 'retry_with_backoff', terminal: false,
    });
  });

  it('treats a provider 5xx as transient ⇒ retry_with_backoff', () => {
    expect(decideDeadLetter('OpenAI error: 503 upstream unavailable')).toMatchObject({
      errorClass: 'provider_5xx', action: 'retry_with_backoff', terminal: false,
    });
  });

  it('treats a timeout as transient ⇒ retry_with_backoff', () => {
    expect(decideDeadLetter('timeout')).toMatchObject({
      errorClass: 'timeout', action: 'retry_with_backoff', terminal: false,
    });
  });

  it('treats the operator errors (auth / budget) as terminal ⇒ dead_letter', () => {
    expect(decideDeadLetter('llm_auth: 401 unauthorized').terminal).toBe(true);
    expect(decideDeadLetter('budget_error: max_reduce_rounds').terminal).toBe(true);
  });

  it('treats a duplicate-live resolution as terminal ⇒ dead_letter (SA4E-468 R7)', () => {
    expect(decideDeadLetter('duplicate_live: resolved by R7 — the row with the smaller id was kept'))
      .toMatchObject({ errorClass: 'duplicate_live', action: 'dead_letter', terminal: true });
  });

  it('treats a context overflow as recoverable_after_fix ⇒ requeue_after_fix', () => {
    expect(decideDeadLetter('OpenAI error: 400 maximum context length')).toMatchObject({
      errorClass: 'context_overflow', action: 'requeue_after_fix', terminal: false,
    });
  });

  it('classifies an unrecognised error as unknown ⇒ retry_with_backoff', () => {
    expect(decideDeadLetter('something nobody has seen before')).toMatchObject({
      errorClass: 'unknown', action: 'retry_with_backoff', terminal: false,
    });
  });

  it('treats a null / empty error as unknown and never as terminal', () => {
    expect(decideDeadLetter(null)).toMatchObject({ errorClass: 'unknown', terminal: false });
    expect(decideDeadLetter(undefined)).toMatchObject({ errorClass: 'unknown', terminal: false });
    expect(decideDeadLetter('')).toMatchObject({ errorClass: 'unknown', terminal: false });
  });

  it('is pure — the same input always yields the same verdict', () => {
    expect(decideDeadLetter('symbol_not_found: 999')).toEqual(decideDeadLetter('symbol_not_found: 999'));
  });
});
