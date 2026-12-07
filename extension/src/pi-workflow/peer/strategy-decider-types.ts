/**
 * SA4E-445 v2.2 — the strategy-decision shape shared by the decider, the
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
}
