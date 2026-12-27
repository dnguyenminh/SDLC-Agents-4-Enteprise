/**
 * SA4E-89 — Unit tests for the graph-fallback PURE FUNCTIONS.
 * Verifies: Pega pattern detection, node type inference, result conversion.
 * (executeGraphFallback execution tests live in graph-fallback-execute.test.ts;
 *  real-adapter project isolation lives in graph-fallback-scope.test.ts —
 *  split to respect the 200-line file budget, BR-18.)
 */

import { describe, it, expect } from 'vitest';
import {
  isPegaQuery,
  inferNodeType,
  graphNodeToResult,
} from '../dispatchers/graph-fallback.js';
import type { GraphNode } from '../../kb-graph/service/constants.js';

// --- isPegaQuery ---

describe('isPegaQuery', () => {
  it('matches Rule-Obj- prefix (case-insensitive)', () => {
    expect(isPegaQuery('Rule-Obj-Activity')).toBe(true);
    expect(isPegaQuery('rule-obj-flow')).toBe(true);
  });

  it('matches Work- prefix', () => {
    expect(isPegaQuery('Work-Claim')).toBe(true);
  });

  it('matches Data- prefix', () => {
    expect(isPegaQuery('Data-Customer')).toBe(true);
  });

  it('matches PascalCase pattern (Activity/Flow names)', () => {
    expect(isPegaQuery('ProcessClaim')).toBe(true);
    expect(isPegaQuery('ValidateAddress')).toBe(true);
  });

  it('matches pega keyword (case-insensitive)', () => {
    expect(isPegaQuery('pega rules')).toBe(true);
    expect(isPegaQuery('PEGA configuration')).toBe(true);
  });

  it('matches .pyX property pattern', () => {
    expect(isPegaQuery('.pyLabel')).toBe(true);
    expect(isPegaQuery('something.pyID')).toBe(true);
  });

  it('does NOT match generic queries', () => {
    expect(isPegaQuery('how to fix bug')).toBe(false);
    expect(isPegaQuery('npm install')).toBe(false);
    expect(isPegaQuery('typescript error')).toBe(false);
  });

  it('does NOT match lowercase-only single words', () => {
    expect(isPegaQuery('process')).toBe(false);
    expect(isPegaQuery('claim')).toBe(false);
  });
});

// --- inferNodeType ---

describe('inferNodeType', () => {
  it('returns RULE_OBJ_ACTIVITY for Activity rules', () => {
    expect(inferNodeType('Rule-Obj-Activity ValidateData')).toBe('RULE_OBJ_ACTIVITY');
  });

  it('returns RULE_OBJ_FLOW for Flow rules', () => {
    expect(inferNodeType('Rule-Obj-Flow ProcessClaim')).toBe('RULE_OBJ_FLOW');
  });

  it('returns RULE_OBJ_FLOWACTION for FlowAction rules (distinct from Flow)', () => {
    expect(inferNodeType('Rule-Obj-FlowAction SubmitForm')).toBe('RULE_OBJ_FLOWACTION');
  });

  it('returns RULE_DECLARE_DECISIONTABLE for Decision Table rules', () => {
    expect(inferNodeType('Rule-Declare-DecisionTable EligibilityCheck')).toBe('RULE_DECLARE_DECISIONTABLE');
  });

  it('returns CLASS for Work- classes', () => {
    expect(inferNodeType('Work-Claim')).toBe('CLASS');
  });

  it('returns CLASS for Data- classes', () => {
    expect(inferNodeType('Data-Customer')).toBe('CLASS');
  });

  it('returns RULE_OBJ_PROPERTY for .pyX patterns', () => {
    expect(inferNodeType('.pyLabel')).toBe('RULE_OBJ_PROPERTY');
  });

  it('returns undefined for ambiguous queries', () => {
    expect(inferNodeType('ProcessClaim')).toBeUndefined();
    expect(inferNodeType('pega configuration')).toBeUndefined();
  });
});

// --- graphNodeToResult ---

describe('graphNodeToResult', () => {
  const mockNode: GraphNode = {
    id: 'entry-123',
    label: 'ValidateAddress',
    type: 'FUNCTION',
    tier: 'SHARED',
    x: 0, y: 0, z: 0,
    level: 1,
    clusterId: null,
  };

  it('converts GraphNode to GraphFallbackResult format', () => {
    const result = graphNodeToResult(mockNode);
    expect(result.id).toBe('entry-123');
    expect(result.summary).toBe('ValidateAddress');
    expect(result.type).toBe('FUNCTION');
    expect(result.source).toBe('graph_fallback');
    expect(result.score).toBe(0.5);
    expect(result.tags).toContain('pega');
    expect(result.tags).toContain('function');
  });

  it('includes node type in content string', () => {
    const result = graphNodeToResult(mockNode);
    expect(result.content).toBe('[Graph Node] ValidateAddress (FUNCTION)');
  });

  it('produces valid ISO date string for created_at', () => {
    const result = graphNodeToResult(mockNode);
    expect(() => new Date(result.created_at)).not.toThrow();
    expect(new Date(result.created_at).toISOString()).toBe(result.created_at);
  });
});
