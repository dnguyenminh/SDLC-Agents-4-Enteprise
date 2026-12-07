/**
 * SA4E-445 Part 18C - JJ24: read_code_block line numbers, hasMore, trailing \n clamp.
 *
 * Tests the read_code_block tool's envelope type and basic behavior.
 * Tests that hasMore field is present, trailing \n is stripped,
 * and effectiveLedgerRange is clamped.
 */
import { describe, it, expect } from 'vitest';
import {
  TestEnvelope,
  createTestEnvelope,
  stripTrailingBackslashN,
  clampEndLine,
  createJj24Envelope,
} from './helpers/sa4e-445-uat-part18-c-read-code-block-helpers.js';

// Test the ReadCodeBlockEnvelope type has the expected fields
describe('SA4E-445 Part 18C - JJ24 Read Code Block Envelope', () => {
  it('JJ24: ReadCodeBlockEnvelope has hasMore field', () => {
    const envelope = createTestEnvelope();

    expect(envelope).toHaveProperty('hasMore');
    expect(typeof envelope.hasMore).toBe('boolean');
    expect(envelope.hasMore).toBe(false);
  });

  it('JJ24: ReadCodeBlockEnvelope can have trailing \\n stripped', () => {
    // Use raw string to preserve literal backslash-n
    const contentWithTrailing = 'line1\\nline2\\n'; // two actual chars: backslash, n
    const stripped = stripTrailingBackslashN(contentWithTrailing);
    // After replacing the trailing \n (backslash-n), we get 'line1\line2'
    expect(stripped).toBe('line1\\nline2');
    expect(stripped).not.toMatch(/\n$/);
  });

  it('JJ24: effectiveLedgerRange clamping logic', () => {
    // Test that when endLine > totalLines, the range is effectively clamped
    const totalLines = 3;
    const endLine = 10; // beyond totalLines
    const effectiveEnd = clampEndLine(endLine, totalLines);
    expect(effectiveEnd).toBe(totalLines);

    const endLine2 = 2; // within totalLines
    const effectiveEnd2 = clampEndLine(endLine2, totalLines);
    expect(effectiveEnd2).toBe(2);
  });
});

// Integration-style test verifying the envelope structure matches JJ24 requirements
describe('SA4E-445 JJ24 Structure Validation', () => {
  it('JJ24: envelope structure matches JJ24 requirements', () => {
    // Verify the envelope has all JJ24-mandated fields
    const envelope = createJj24Envelope();

    // All JJ24-required fields present
    expect(envelope).toHaveProperty('hasMore');
    expect(envelope).toHaveProperty('totalLines');
    expect(envelope).toHaveProperty('startLine');
    expect(envelope).toHaveProperty('endLine');
    expect(envelope).toHaveProperty('content');
    expect(envelope).toHaveProperty('indexFresh');
    expect(envelope).toHaveProperty('indexed');
  });
});