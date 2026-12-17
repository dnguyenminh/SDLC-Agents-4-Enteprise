/**
 * F-4 + F-5 — the PLAN prediction and the BU-1 ceiling warning of the drain.
 *
 * SA4E-467 batch 5 (TA review of batch 4).
 *
 *   - F-4: the PLAN mode used to publish `deadLettered: 0` + `errors: []` for
 *     a candidate whose payload is not valid JSON ⇒ the operator could NOT
 *     see how many tasks WOULD be dead-lettered before the APPLY run. The
 *     prediction lands in `deadLetterPredicted` + `deadLetterPredictedRows[]`
 *     — NEVER in `deadLettered` (the rows that were actually written).
 *   - F-5: a `scope=stale` run whose BU-1 ceiling (the `needs_reindex` rows
 *     measured at the start) is BELOW the declared budget published `limit: 0`
 *     next to `declaredLimit: 1000` with NO warning ⇒ the reason was outside
 *     the report contract. The ceiling itself is NOT changed (the no-op stays
 *     a no-op) — only the silence is closed.
 */
import { describe, it, expect } from 'vitest';
import {
  addStaleCeilingWarning,
  buildDrainReport,
  predictPayloadStale,
} from '../../../../../scripts/kb-vector-store/lib/drain/drain-report.mjs';

/** The PLAN report of a run (the skeleton of §11.2 D-7 + §11.5). */
function planReport(overrides: Record<string, unknown> = {}) {
  return buildDrainReport({
    mode: 'PLAN',
    scope: 'stale',
    declaredLimit: 1000,
    limitDeclared: true,
    model: 'test/model',
    engine: {},
    measuredAt: '2026-12-17T00:00:00.000Z',
    ...overrides,
  });
}

/** A candidate with the JOIN data of `selectCandidates`. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    entry_id: 42,
    payload: JSON.stringify({ text: 'summary content' }),
    entry_exists: true,
    entry_summary: 'summary',
    entry_content: 'content',
    ...overrides,
  };
}

describe('SA4E-467 F-4 — the PLAN prediction of the dead-lettered rows', () => {
  it('the report skeleton carries the prediction counters', () => {
    const report = planReport();
    expect(report.deadLetterPredicted).toBe(0);
    expect(report.deadLetterPredictedRows).toEqual([]);
    // the "already written" counter stays separate.
    expect(report.deadLettered).toBe(0);
  });

  it('a candidate with a broken JSON payload is COUNTED (never silently skipped)', () => {
    const report = planReport();
    predictPayloadStale([row({ payload: '{"text": "unterminated' })], report);
    expect(report.deadLetterPredicted).toBe(1);
    expect(report.deadLetterPredictedRows).toHaveLength(1);
    expect(report.deadLetterPredictedRows[0].errorClass).toBe('invalid_json');
    expect(report.deadLetterPredictedRows[0].reason).toContain('invalid_json: ');
  });

  it('a vanished entry and an empty current text are counted with their class', () => {
    const report = planReport();
    predictPayloadStale([
      row({ id: 1, entry_exists: false }),
      row({ id: 2, entry_summary: null, entry_content: null }),
    ], report);
    expect(report.deadLetterPredicted).toBe(2);
    const classes = report.deadLetterPredictedRows.map((r) => r.errorClass);
    expect(classes).toEqual(['entry_not_found', 'invalid_payload']);
  });

  it('the healthy + the stale candidate are NOT dead-letter predictions', () => {
    const report = planReport();
    predictPayloadStale([
      row({ id: 1 }),
      row({ id: 2, payload: JSON.stringify({ text: 'the OLD text' }) }),
    ], report);
    expect(report.deadLetterPredicted).toBe(0);
    expect(report.deadLetterPredictedRows).toEqual([]);
    expect(report.payloadStale).toBe(1);
  });

  it('the prediction is NEVER mixed with the "already written" counter', () => {
    const report = planReport();
    predictPayloadStale([row({ payload: 'not json at all' })], report);
    expect(report.deadLetterPredicted).toBe(1);
    expect(report.deadLettered).toBe(0);
    expect(report.failed).toBe(0);
  });
});

describe('SA4E-467 F-5 — the BU-1 ceiling below the declared budget', () => {
  it('the warning names the ceiling AND the declared budget', () => {
    const report = planReport();
    addStaleCeilingWarning(report, {
      scope: 'stale', effectiveLimit: 0, declaredLimit: 1000, staleRows: 0, logger: undefined,
    });
    expect(report.warnings).toHaveLength(1);
    const warning = report.warnings[0];
    expect(warning).toContain('BU-1');
    expect(warning).toContain('0');
    expect(warning).toContain('1000');
  });

  it('the effective limit of the run is named too', () => {
    const report = planReport();
    addStaleCeilingWarning(report, {
      scope: 'stale', effectiveLimit: 581, declaredLimit: 1000, staleRows: 581, logger: undefined,
    });
    expect(report.warnings[0]).toContain('581');
    expect(report.warnings[0]).toContain('1000');
  });

  it('no warning when the ceiling is NOT below the declared budget', () => {
    const report = planReport();
    addStaleCeilingWarning(report, {
      scope: 'stale', effectiveLimit: 1000, declaredLimit: 1000, staleRows: 5000, logger: undefined,
    });
    expect(report.warnings).toEqual([]);
  });

  it('no warning for the `all` scope (the ceiling does NOT apply there)', () => {
    const report = planReport({ scope: 'all' });
    addStaleCeilingWarning(report, {
      scope: 'all', effectiveLimit: 0, declaredLimit: 244, staleRows: 0, logger: undefined,
    });
    expect(report.warnings).toEqual([]);
  });

  it('the warning does NOT mix the dead-letter counters', () => {
    const report = planReport();
    addStaleCeilingWarning(report, {
      scope: 'stale', effectiveLimit: 0, declaredLimit: 1000, staleRows: 0, logger: undefined,
    });
    expect(report.warnings[0]).not.toContain('deadLetter');
    expect(report.deadLetterPredicted).toBe(0);
    expect(report.deadLettered).toBe(0);
  });
});
