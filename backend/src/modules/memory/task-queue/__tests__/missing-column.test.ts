/**
 * SA4E-468 G6 — only a MISSING column is tolerated by the fail-soft dead-letter paths;
 * any other database error is rethrown.
 */
import { describe, it, expect } from 'vitest';
import { isMissingColumnError } from '../missing-column.js';
import { handleTaskError } from '../task-lifecycle.js';
import { DeadLetterMarkerMissingError } from '../dead-letter.js';
import type { PendingTask } from '../models.js';
import type { PendingTaskRepository } from '../PendingTaskRepository.js';

describe('SA4E-468 isMissingColumnError', () => {
  it('UT-MC-01: recognises the missing-column errors of both engines + the typed marker error', () => {
    expect(isMissingColumnError(Object.assign(new Error('x'), { code: '42703' }))).toBe(true);
    expect(isMissingColumnError(new Error('SQLITE_ERROR: no such column: dead_lettered_at'))).toBe(true);
    expect(isMissingColumnError(new Error('table pending_tasks has no column named error_class'))).toBe(true);
    expect(isMissingColumnError(new Error('column "error_class" of relation "pending_tasks" does not exist'))).toBe(true);
    expect(isMissingColumnError(new DeadLetterMarkerMissingError('marker missing'))).toBe(true);
  });

  it('UT-MC-02: any other error is NOT a missing column', () => {
    expect(isMissingColumnError(new Error('connection terminated'))).toBe(false);
    expect(isMissingColumnError(Object.assign(new Error('deadlock'), { code: '40P01' }))).toBe(false);
    expect(isMissingColumnError(undefined)).toBe(false);
  });
});

describe('SA4E-468 handleTaskError dead-letter failure handling', () => {
  const task = { id: 7, retry_count: 0, max_retries: 3 } as PendingTask;
  const repoWith = (error: Error): PendingTaskRepository => ({
    markFailed: async () => undefined,
    markTaskDeadLettered: async () => { throw error; },
  }) as unknown as PendingTaskRepository;

  it('UT-MC-03: a missing marker column keeps the row FAILED and does not throw', async () => {
    await expect(handleTaskError(repoWith(new DeadLetterMarkerMissingError('missing')), task,
      new Error('invalid_json: bad'))).resolves.toBeUndefined();
  });

  it('UT-MC-04: another database error is rethrown (never swallowed)', async () => {
    await expect(handleTaskError(repoWith(new Error('connection terminated')), task,
      new Error('invalid_json: bad'))).rejects.toThrow('connection terminated');
  });
});
