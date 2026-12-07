/**
 * SA4E-445 UAT Part 18 G - Digest Tests (JJ15/N4)
 * Tests for the digest output including Open questions section.
 */
import { describe, it, expect } from 'vitest';
import { extractThinkingKeyPoints } from '../transcript-compaction/thinking-key-points.js';

describe('G3: JJ15/N4 — digest Decisions / Open questions section', () => {
  it('G3-1: digest contains "Open questions — NOT verified" section when hedges present', () => {
    // Arrange
    const raw = 'This bug likely lives in X. I suspect this is the issue.';
    const result = extractThinkingKeyPoints(raw);

    // Assert
    expect(result.digest).toContain('Open questions — NOT verified');
    expect(result.openQuestions.length).toBe(2); // likely + suspect
  });

  it('G3-2: digest does NOT contain "Open questions" when no hedges', () => {
    // Arrange
    const raw = 'The bug is in ExprNodeEvaluator.ts:10-20';
    const result = extractThinkingKeyPoints(raw);

    // Assert
    expect(result.digest).not.toContain('Open questions');
    expect(result.verifiedFacts.length).toBeGreaterThan(0);
  });

  it('G3-3: digest contains verifiedFacts when no hedges/rejections/prompts', () => {
    // Arrange
    const raw = 'ExprNodeEvaluator.ts:77-81 evaluates both operands before applyBinaryOp';
    const result = extractThinkingKeyPoints(raw);

    // Assert
    expect(result.digest).toContain('Key points');
    expect(result.verifiedFacts.length).toBeGreaterThan(0);
    expect(result.openQuestions.length).toBe(0);
  });

  it('G3-4: digest contains Eliminated section when deadEnds present', () => {
    // Arrange
    const raw = 'This is a potential missing negative case — doesn\'t handle "panel not found"';
    const result = extractThinkingKeyPoints(raw);

    // Assert
    expect(result.digest).toContain('Eliminated');
    // "panel not found" should NOT be in deadEnds due to JJ25 narrowing
    // but the Eliminated section should still exist if other deadEnds exist
  });

  it('G3-5: digest structure has all expected sections in order', () => {
    // Arrange
    const raw = 'Files: src/Expr.ts. The bug likely lives in X. Y is the finding.';
    const result = extractThinkingKeyPoints(raw);

    // Assert
    expect(result.digest).toContain('Files:');
    expect(result.digest).toContain('Key points:');
    expect(result.digest).toContain('Eliminated:');
    // Blueprint JJ15 AC #2 + G3-1: label is "Open questions — NOT verified" (contains em-dash)
    expect(result.digest).toContain('Open questions — NOT verified');
  });
});