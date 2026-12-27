/**
 * SA4E-454 v2.2 — the strategy-decision shape shared by the decider, the
 * prompt builder and the reply parser.
 */
export interface StrategyDecision {
  /** 'direct' = model does it itself; 'delegate' = spawn workers on `scopes`. */
  strategy: 'direct' | 'delegate';
  /** One-line reason (surfaced in the working-status label + debug log). */
  reason: string;
  /** Workspace-relative code scopes (required when strategy === 'delegate'). */
  scopes: string[];
  /**
   * Delegation mode when strategy === 'delegate':
   *   'blocking' — main WAITS for workers (coordination-only, for team reviews)
   *   'async'    — main works its own scope in PARALLEL with workers (P3.5)
   * Ignored when strategy === 'direct'.
   */
  mode: 'blocking' | 'async';
  /**
   * Agent roles to spawn (required when strategy === 'delegate'). The LLM picks
   * from the 9 real personas (ba/ta/sa/dev/qa/security/devops/ui/sm-agent);
   * unknown roles are dropped and fall back to dev-agent. Ignored when direct.
   */
  roles: string[];
  /** SA4E-454: confidence in the decision — high = no debate, low = needs debate. */
  confidence?: 'high' | 'low';
  /** SA4E-454: optional distilled lesson for KB. */
  lesson?: {
    situation: string;
    wrongApproach: string;
    betterApproach: string;
    evidence: string;
    confidence: 'high' | 'medium' | 'low';
  };
  /** SA4E-454 Part 1: access mode — 'read-only' for analysis/review, 'write' for edits. Default 'write' for backward compatibility. */
  accessMode?: 'read-only' | 'write';
}
