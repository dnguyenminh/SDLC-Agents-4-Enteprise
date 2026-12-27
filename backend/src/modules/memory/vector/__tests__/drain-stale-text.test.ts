/**
 * The stale-text GUARD of the drain — SA4E-467 unit tests (TDD §11.5.1a).
 *
 * D30 (v3.2) — the false green: the task payload carries the text of the day
 * the task was created. On the measured corpus 2 / 244 payloads no longer
 * match the entry's CURRENT text ⇒ embedding the payload would write a vector
 * of a text the entry no longer has, while the writer labels the row
 * `live_onnx` / `measured` ⇒ a FALSE GREEN.
 *
 * This file covers the PURE decision (ST-1 … ST-4); the lifecycle (ST-5)
 * lives in `drain-stale-text-lifecycle.test.ts`.
 */
import { describe, it, expect } from 'vitest';
import { contentHash } from '../provenance.js';
import {
  ENTRY_NOT_FOUND_CLASS,
  INVALID_PAYLOAD_CLASS,
  evaluateStaleText,
} from '../../../../../scripts/kb-vector-store/lib/drain/drain-guard.mjs';
import { candidate } from './drain-test-helpers.js';

describe('SA4E-467 ST-1 / ST-2 — the hashes decide WHAT is embedded', () => {
  it('equal hashes ⇒ the PAYLOAD text is embedded (the v3.0 behaviour)', () => {
    const guard = evaluateStaleText(candidate(), 'summary content');
    expect(guard.evaluated).toBe(true);
    expect(guard.deadLetterClass).toBeNull();
    expect(guard.stale).toBe(false);
    expect(guard.textToEmbed).toBe('summary content');
    expect(guard.payloadHash).toBe(contentHash('summary content'));
    expect(guard.currentHash).toBe(contentHash('summary content'));
  });

  it('different hashes ⇒ the CURRENT text is embedded (the false green is closed)', () => {
    const guard = evaluateStaleText(candidate(), 'the OLD text');
    expect(guard.stale).toBe(true);
    expect(guard.textToEmbed).toBe('summary content');
    expect(guard.textToEmbed).not.toBe('the OLD text');
    expect(guard.currentHash).toBe(contentHash('summary content'));
  });

  it('the CURRENT side is built with the CANONICAL recipe A (RA-1)', () => {
    const guard = evaluateStaleText(
      candidate({ entry_summary: 'S', entry_content: 'C' }),
      'x',
    );
    expect(guard.currentText).toBe('S C');
    expect(guard.textToEmbed).toBe('S C');
  });

  it('the stale detail carries the 8-hex hash prefixes and the lengths', () => {
    const guard = evaluateStaleText(candidate(), 'the OLD text');
    expect(guard.detail).toEqual({
      taskId: 1,
      entry_id: 42,
      payloadLen: 'the OLD text'.length,
      currentLen: 'summary content'.length,
      payloadHashPrefix: contentHash('the OLD text').slice(0, 8),
      currentHashPrefix: contentHash('summary content').slice(0, 8),
    });
    expect(guard.detail.payloadHashPrefix).toHaveLength(8);
  });

  it('a candidate WITHOUT the entry join ⇒ the guard is not evaluated (never a silent verdict)', () => {
    const guard = evaluateStaleText(candidate({ entry_exists: undefined }), 'text');
    expect(guard.evaluated).toBe(false);
    expect(guard.deadLetterClass).toBeNull();
    expect(guard.textToEmbed).toBe('text');
  });
});

describe('SA4E-467 ST-4 — the fallbacks use the 468 taxonomy (NO new class)', () => {
  it('a vanished entry ⇒ `entry_not_found` (the error text starts with the class)', () => {
    const guard = evaluateStaleText(candidate({ entry_exists: false }), 'text');
    expect(guard.deadLetterClass).toBe(ENTRY_NOT_FOUND_CLASS);
    expect(guard.reason?.startsWith('entry_not_found')).toBe(true);
  });

  it('an empty current text ⇒ `invalid_payload` (the test is `trim()`, not `length`)', () => {
    const guard = evaluateStaleText(
      candidate({ entry_summary: null, entry_content: null }),
      'text',
    );
    expect(guard.deadLetterClass).toBe(INVALID_PAYLOAD_CLASS);
    expect(guard.reason?.startsWith('invalid_payload')).toBe(true);
  });

  it('a whitespace-only current text is ALSO `invalid_payload`', () => {
    const guard = evaluateStaleText(
      candidate({ entry_summary: '   ', entry_content: '' }),
      'text',
    );
    expect(guard.deadLetterClass).toBe(INVALID_PAYLOAD_CLASS);
  });
});
