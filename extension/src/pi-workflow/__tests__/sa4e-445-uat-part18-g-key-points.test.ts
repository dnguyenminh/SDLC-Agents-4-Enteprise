/**
 * SA4E-445 UAT Part 18 G - Key Points Tests (JJ15/N4 / JJ25 / JJ13-vế1)
 * Tests for extractThinkingKeyPoints with hedge/rejection/prompt filtering
 * and narrowed DEAD_END_RE, comment detection in looksLikeCode.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { extractThinkingKeyPoints } from '../transcript-compaction/thinking-key-points.js';
import { looksLikeCode } from '../transcript-compaction/thinking-key-points-facts.js';

describe('G1: JJ15/N4 — Hedge/Prompt/Rejection filtering from verifiedFacts', () => {
  it('G1-1: HEDGE_RE excludes "likely/may/might" from verifiedFacts', () => {
    // Arrange
    const raw = 'The bug likely lives in ExprNodeEvaluator';
    const result = extractThinkingKeyPoints(raw);

    // Assert - hedge sentence should go to openQuestions, not verifiedFacts
    expect(result.verifiedFacts.length).toBe(0);
    expect(result.openQuestions.length).toBeGreaterThan(0);
    expect(result.openQuestions[0]).toContain('likely');
  });

  it('G1-2: HEDGE_RE excludes "potential(ly)" from verifiedFacts', () => {
    // Arrange
    const raw = 'There is a potential missing negative case';
    const result = extractThinkingKeyPoints(raw);

    // Assert
    expect(result.verifiedFacts.length).toBe(0);
    expect(result.openQuestions.length).toBeGreaterThan(0);
    expect(result.openQuestions[0]).toContain('potential');
  });

  it('G1-3: REJECTION_MARKER_RE excludes REJECTED: lines', () => {
    // Arrange
    const raw = 'REJECTED: invalid finding payload — quoted_code too long';
    const result = extractThinkingKeyPoints(raw);

    // Assert
    expect(result.verifiedFacts.length).toBe(0);
    // No openQuestions either since it's a rejection marker
  });

  it('G1-3b: PROMPT_SENTENCE_RE excludes "My role lens is qa-agent:"', () => {
    // Arrange
    const raw = 'My role lens is qa-agent: I should check X';
    const result = extractThinkingKeyPoints(raw);

    // Assert
    expect(result.verifiedFacts.length).toBe(0);
  });

  it('G1-4: Cited file:line WITHOUT hedge still goes to verifiedFacts', () => {
    // Arrange
    const raw = 'ExprNodeEvaluator.ts:77-81 evaluates both operands before applyBinaryOp';
    const result = extractThinkingKeyPoints(raw);

    // Assert - file:line with fact keyword should still be verified
    expect(result.verifiedFacts.length).toBeGreaterThan(0);
    expect(result.verifiedFacts[0]).toContain('ExprNodeEvaluator.ts:77-81');
  });

  it('G1-5: DEAD_END_RE narrowed — "not found" trunk removed', () => {
    // Arrange
    const raw = 'This is a potential missing negative case — doesn\'t handle "panel not found"';
    const result = extractThinkingKeyPoints(raw);

    // Assert - "panel not found" should NOT be in deadEnds because DEAD_END_RE narrowed
    const deadEndText = result.deadEnds.join('; ');
    expect(deadEndText).not.toContain('panel not found');
    expect(result.openQuestions.length).toBeGreaterThan(0); // hedge goes to openQuestions
  });

  it('G1-6: "ruled out: input is not injectable" STILL goes to deadEnds', () => {
    // Arrange
    const raw = 'ruled out: input is not injectable';
    const result = extractThinkingKeyPoints(raw);

    // Assert - this phrase should still be in deadEnds despite narrowing
    expect(result.deadEnds.length).toBeGreaterThan(0);
    expect(result.deadEnds[0]).toContain('injectable');
  });

  it('G1-7: "safe" trunk removed from DEAD_END_RE', () => {
    // Arrange
    const raw = 'safe default returned when panel not found';
    const result = extractThinkingKeyPoints(raw);

    // Assert - "safe" should NOT trigger deadEnds with narrowed regex
    const deadEndText = result.deadEnds.join('; ');
    expect(deadEndText).not.toContain('safe');
  });
});

describe('G2: JJ13 vế 1 — looksLikeCode detects comment lines', () => {
  it('G2-1: "// single-line comment" returns true', () => {
    // Arrange & Assert
    expect(looksLikeCode('// this is a comment')).toBe(true);
  });

  it('G2-2: "/* block comment */" returns true', () => {
    expect(looksLikeCode('/* block comment */')).toBe(true);
  });

  it('G2-3: "\\r\\n// escaped pattern" returns true', () => {
    expect(looksLikeCode('\r\n// \r\n/ SPIKE-1')).toBe(true);
  });

  it('G2-3b: Normal code without comments returns false', () => {
    expect(looksLikeCode('const x = 5;')).toBe(false);
  });

  it('G2-3c: "bug found" (no code structure) returns false', () => {
    expect(looksLikeCode('bug found in module')).toBe(false);
  });
});