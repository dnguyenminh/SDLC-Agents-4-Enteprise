/**
 * SA4E-355 — shared fixtures for the legacy turn governance tests
 * (legacy-turn-governance.test.ts + legacy-turn-governance-history.test.ts).
 */
import type { LegacyTurnGovernanceInput } from '../legacy-turn-governance.js';

export const msg = (content: string, role = 'user') => ({ role, content });
/** A history message of exactly `tokens` tokens under the wire heuristic (chars/3). */
export const msgOfTokens = (tokens: number, role = 'user') => msg('x'.repeat(tokens * 3), role);

/** Qwen UAT budget: detected nCtx 65536 → usable 58245 (reserve 2048, margin 5243). */
export const QWEN_INPUT: Pick<LegacyTurnGovernanceInput, 'modelId' | 'nCtxDetected'> = {
  modelId: 'qwen',
  nCtxDetected: 65536,
};

export const baseInput = (over: Partial<LegacyTurnGovernanceInput>): LegacyTurnGovernanceInput => ({
  systemPrompt: '',
  history: [],
  chatInput: '',
  tools: [],
  modelId: 'qwen',
  nCtxDetected: undefined,
  ...over,
});
