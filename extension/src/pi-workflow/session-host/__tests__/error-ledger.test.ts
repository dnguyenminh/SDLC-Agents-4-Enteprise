/**
 * SA4E-411 (12-Factor P1-2) — the ErrorLedger (compact errors into context).
 * Folds per-(tool,class) failures, resolves on success, escalates after N.
 */
import { describe, it, expect } from 'vitest';
import { ErrorLedger } from '../error-ledger.js';
import { FailureClassTracker, ERROR_LEDGER_ESCALATE_LIMIT, ERROR_LEDGER_ESCALATE_MESSAGE } from '../failure-class-tracker.js';
import { ToolActivityDigest } from '../turn-tool-digest.js';

describe('ErrorLedger (P1-2)', () => {
  it('counts consecutive failures of one (tool, class) pair', () => {
    const l = new ErrorLedger();
    l.recordFailure('read', 'ENOENT', 'no such file: a.ts');
    l.recordFailure('read', 'ENOENT', 'no such file: b.ts');
    const active = l.active();
    expect(active).toHaveLength(1);
    expect(active[0].count).toBe(2);
    expect(active[0].message).toBe('no such file: b.ts'); // latest wins
  });

  it('keeps DIFFERENT classes of the same tool apart', () => {
    const l = new ErrorLedger();
    l.recordFailure('read', 'ENOENT', 'gone');
    l.recordFailure('read', 'PERMISSION', 'denied');
    expect(l.active()).toHaveLength(2);
  });

  it('resolve() marks every entry of that tool resolved (a later success heals)', () => {
    const l = new ErrorLedger();
    l.recordFailure('read', 'ENOENT', 'gone');
    l.recordFailure('grep', 'OTHER', 'boom');
    l.resolve('read');
    const active = l.active().map((e) => e.tool);
    expect(active).toEqual(['grep']);
  });

  it('a new failure after resolve re-activates the entry', () => {
    const l = new ErrorLedger();
    l.recordFailure('read', 'ENOENT', 'a');
    l.resolve('read');
    l.recordFailure('read', 'ENOENT', 'b');
    const active = l.active();
    expect(active).toHaveLength(1);
    expect(active[0].count).toBe(2); // count continues, resolved flag cleared
    expect(active[0].resolved).toBe(false);
  });

  it('isFullyResolved: healed tool true, open tool false, unknown tool false', () => {
    const l = new ErrorLedger();
    expect(l.isFullyResolved('read')).toBe(false); // never seen
    l.recordFailure('read', 'ENOENT', 'gone');
    expect(l.isFullyResolved('read')).toBe(false); // still open
    l.resolve('read');
    expect(l.isFullyResolved('read')).toBe(true);  // healed
    // One open entry of the same tool is enough to keep it "not resolved".
    l.recordFailure('grep', 'OTHER', 'boom');
    l.recordFailure('grep', 'TIMEOUT', 'slow');
    l.resolve('grep'); // both resolved
    expect(l.isFullyResolved('grep')).toBe(true);
  });

  it('P1-2: a healed failure leaves the digest snapshot as a recovered note', () => {
    const l = new ErrorLedger();
    const digest = new ToolActivityDigest(undefined, undefined, (tool) => l.isFullyResolved(tool));
    // The guard feeds the ledger on failures (repetitive-guard-doom), so mirror
    // that here — the digest only sees the events.
    l.recordFailure('read', 'ENOENT', 'ENOENT: no such file a.ts');
    l.recordFailure('grep', 'OTHER', 'boom');
    digest.observeEnd({ toolName: 'read', toolCallId: 'c1', isError: true, result: 'ENOENT: no such file a.ts' });
    digest.observeEnd({ toolName: 'grep', toolCallId: 'c2', isError: true, result: 'boom' });
    // `read` heals, `grep` does not.
    l.resolve('read');
    const snap = digest.snapshot();
    expect(snap.failures.map((f) => f.toolName)).toEqual(['grep']); // healed one dropped
    expect(snap.recovered).toEqual(['read']);
    expect(snap.entries.find((e) => e.toolName === 'read')?.errors).toBe(1); // counts kept
  });

  it('P1-2: an OPEN failure still reaches the synthesis context', () => {
    const l = new ErrorLedger();
    const digest = new ToolActivityDigest(undefined, undefined, (tool) => l.isFullyResolved(tool));
    digest.observeEnd({ toolName: 'read', toolCallId: 'c1', isError: true, result: 'ENOENT: nope' });
    l.recordFailure('read', 'ENOENT', 'nope'); // ledger still open
    const snap = digest.snapshot();
    expect(snap.failures.map((f) => f.toolName)).toEqual(['read']);
    expect(snap.recovered).toEqual([]);
  });

  it('shouldEscalate fires only at/after the limit on an ACTIVE entry', () => {
    const l = new ErrorLedger();
    l.recordFailure('read', 'ENOENT', 'x');
    expect(l.shouldEscalate(3)).toBe(false);
    l.recordFailure('read', 'ENOENT', 'x');
    expect(l.shouldEscalate(3)).toBe(false);
    l.recordFailure('read', 'ENOENT', 'x');
    expect(l.shouldEscalate(3)).toBe(true);
    // A resolved entry never escalates, even with a high count.
    l.resolve('read');
    expect(l.shouldEscalate(3)).toBe(false);
  });

  it('reset() drops everything', () => {
    const l = new ErrorLedger();
    l.recordFailure('read', 'ENOENT', 'x');
    l.reset();
    expect(l.active()).toEqual([]);
    expect(l.shouldEscalate(1)).toBe(false);
  });
});

describe('FailureClassTracker escalation wiring (P1-2)', () => {
  it('emits the escalate-to-human notification ONCE per episode via the sink', () => {
    const t = new FailureClassTracker();
    const seen: string[] = [];
    t.setEscalationHandler((m) => seen.push(m));
    for (let i = 0; i < ERROR_LEDGER_ESCALATE_LIMIT; i++) {
      t.observe('read', true, 'ENOENT: no such file');
    }
    expect(seen).toEqual([ERROR_LEDGER_ESCALATE_MESSAGE]);
    // Stays quiet within the same episode…
    t.observe('read', true, 'ENOENT: no such file');
    expect(seen).toHaveLength(1);
    // …and re-arms after the ledger cools down (success resolves the entry).
    t.observe('read', false, 'ok');
    for (let i = 0; i < ERROR_LEDGER_ESCALATE_LIMIT; i++) {
      t.observe('grep', true, 'OTHER failure');
    }
    expect(seen).toHaveLength(2);
  });

  it('a successful call resolves the ledger entry (the failure cools down)', () => {
    const t = new FailureClassTracker();
    t.observe('read', true, 'ENOENT: nope');
    t.observe('read', false, 'ok');
    expect(t.ledger.active()).toHaveLength(0);
  });

  it('still trips the same-class breaker independently of the ledger', () => {
    const t = new FailureClassTracker();
    let trip = false;
    for (let i = 0; i < 5; i++) {
      trip = t.observe('read', true, 'ENOENT: nope').trip;
    }
    expect(trip).toBe(true);
  });
});
