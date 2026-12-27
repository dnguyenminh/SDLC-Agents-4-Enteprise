/**
 * F-3 — a payload that is not valid JSON is DEAD-LETTERED, not retried.
 *
 * SA4E-467 batch 5 (TA review of batch 4, finding F-3). `decideDeadLetter`
 * classifies the RAW error text (`e.startsWith('invalid_json')`) ⇒ a bare
 * `JSON.parse` message ("Unexpected token …") was classified as `unknown` ⇒
 * `ACTIONS.unknown = retry_with_backoff` ⇒ the task ended as `FAILED` +
 * `retry_count + 1` instead of a dead-letter ⇒ the task was NOT in the 468
 * taxonomy (ST-4).
 *
 * The fix is on the 467 side: the parse error is prefixed with `invalid_json: `
 * BEFORE the classification ⇒ the 468 module stays untouched (hotspot H-3).
 */
import { describe, it, expect } from 'vitest';
import { decideDeadLetter } from '../../task-queue/dead-letter.js';
import { processBatch } from '../../../../../scripts/kb-vector-store/lib/drain/drain-tasks.mjs';
import {
  MODEL,
  candidate,
  fakeDb,
  logger,
  report,
  taskWrites,
} from './drain-test-helpers.js';

const BROKEN_PAYLOAD = '{"text": "unterminated';

describe('SA4E-467 F-3 — the `invalid_json` class of the 468 taxonomy', () => {
  it('classifies the prefixed message as `invalid_json` + `dead_letter`', () => {
    const decision = decideDeadLetter(`invalid_json: ${BROKEN_PAYLOAD}`);
    expect(decision.errorClass).toBe('invalid_json');
    expect(decision.action).toBe('dead_letter');
    expect(decision.terminal).toBe(true);
  });

  it('the BARE parse message is NOT classified (the prefix is what counts)', () => {
    const decision = decideDeadLetter('Unexpected token \'u\', "{"text" is not valid JSON');
    expect(decision.errorClass).toBe('unknown');
    expect(decision.action).toBe('retry_with_backoff');
  });

  it('a broken payload ⇒ `markDeadLettered` IS called (never a FAILED retry)', async () => {
    const { runner, conn, recorded } = fakeDb();
    const rep = report();
    await processBatch(conn, runner, async () => new Array(384).fill(0.1),
      [candidate({ payload: BROKEN_PAYLOAD })], rep, { concurrency: 1, logger, model: MODEL });
    expect(rep.deadLettered).toBe(1);
    expect(rep.failed).toBe(0);
    expect(rep.completed).toBe(0);
    const dead = recorded.find((r) => r.sql.includes('dead_lettered_at'));
    expect(dead).toBeDefined();
    expect(dead!.params).toContain('invalid_json');
    expect(dead!.sql).toContain('dead_lettered_at');
  });

  it('the dead-letter write NEVER carries the retry counter', async () => {
    const { runner, conn, recorded } = fakeDb();
    const rep = report();
    await processBatch(conn, runner, async () => new Array(384).fill(0.1),
      [candidate({ payload: BROKEN_PAYLOAD })], rep, { concurrency: 1, logger, model: MODEL });
    expect(taskWrites(recorded).some((r) => r.sql.includes('retry_count = retry_count + 1'))).toBe(false);
  });

  it('the report carries the prefixed reason (the original message is kept)', async () => {
    const { runner, conn } = fakeDb();
    const rep = report();
    await processBatch(conn, runner, async () => new Array(384).fill(0.1),
      [candidate({ payload: BROKEN_PAYLOAD })], rep, { concurrency: 1, logger, model: MODEL });
    const error = rep.errors[0] as { error: string };
    expect(error.error.startsWith('invalid_json: ')).toBe(true);
    expect(error.error.length).toBeGreaterThan('invalid_json: '.length);
  });

  it('a NON-JSON error keeps its original text (no prefix)', async () => {
    const { runner, conn } = fakeDb();
    const rep = report();
    await processBatch(conn, runner, async () => { throw new Error('fetch failed'); },
      [candidate()], rep, { concurrency: 1, logger, model: MODEL });
    const error = rep.errors[0] as { error: string };
    expect(error.error).toBe('fetch failed');
    expect(rep.failed).toBe(1);
    expect(rep.deadLettered).toBe(0);
  });
});
