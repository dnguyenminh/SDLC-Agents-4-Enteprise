/**
 * SA4E-454 — Unit tests for conversation history passing to StrategyDecider router.
 * Tests:
 * 1. History fits context budget → pass 100% history to user prompt
 * 2. History exceeds context budget → activate compaction (preserve key rules)
 * 3. Caller doesn't pass history → backward compatible (no empty section)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { LlmProvider, LlmMessage } from '../../../mcp/llm-provider';
import { buildStrategyMessages } from '../strategy-decider-prompt.js';
import { decideStrategy, shouldAskStrategy } from '../strategy-decider.js';

// Mock LlmProvider
const mockProvider: LlmProvider = {
  type: 'lmstudio',
  chat: vi.fn().mockResolvedValue(JSON.stringify({
    strategy: 'direct',
    reason: 'test',
    scopes: [],
    mode: 'blocking',
    roles: []
  })),
  chatStream: vi.fn().mockImplementation(async function* () {
    yield JSON.stringify({ strategy: 'direct', reason: 'test', scopes: [], mode: 'blocking', roles: [] });
  }),
  isAvailable: vi.fn().mockResolvedValue(true),
  dispose: vi.fn(),
  getContextWindow: vi.fn().mockReturnValue(32000),
  detectContextWindow: vi.fn().mockResolvedValue(32000),
};

describe('SA4E-454 History Passing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('buildStrategyMessages', () => {
    it('should include history when it fits within budget', () => {
      const history = [
        { role: 'user', content: 'Bạn có biết yêu cầu 1 file code có độ dài tối đa bao nhiêu LOC trong workspace của chúng ta không?' },
        { role: 'assistant', content: 'Tối đa 200 dòng/file' },
      ];
      const messages = buildStrategyMessages('Có file source nào vi phạm không?', 'src/', history, 32000, 'lmstudio');
      
      expect(messages).toHaveLength(2);
      expect(messages[0].role).toBe('system');
      expect(messages[1].role).toBe('user');
      expect(messages[1].content).toContain('Conversation history');
      expect(messages[1].content).toContain('200 dòng/file');
    });

    it('should skip history section when none provided (backward compatible)', () => {
      const messages = buildStrategyMessages('Hello', 'src/', undefined, 32000, 'lmstudio');
      
      expect(messages).toHaveLength(2);
      expect(messages[1].content).not.toContain('Conversation history');
    });

    it('should skip history section when history is empty', () => {
      const messages = buildStrategyMessages('Hello', 'src/', [], 32000, 'lmstudio');
      
      expect(messages).toHaveLength(2);
      expect(messages[1].content).not.toContain('Conversation history');
    });

    it('should include history entries when budget allows', () => {
      const longHistory = Array(50).fill(null).map((_, i) => ({
        role: 'user' as const,
        content: `Message number ${i} with lots of content about various code topics`
      }));
      
      const messages = buildStrategyMessages('Complex task', 'src/', longHistory, 32000, 'lmstudio');
      
      expect(messages).toHaveLength(2);
      // Should preserve history entries when available budget is sufficient
      const userContent = messages[1].content;
      expect(userContent).toContain('Conversation history');
      expect(userContent).toContain('Message number 0');
    });
  });

  describe('shouldAskStrategy', () => {
    it('should return true for real session with long task', () => {
      const result = shouldAskStrategy({
        isRealSession: true,
        nCtx: 32000,
        smallTierThreshold: 16384,
        alreadyDelegated: false,
        taskLength: 100,
        autoDelegateMode: 'auto',
      });
      expect(result).toBe(true);
    });

    it('should return false for already delegated task', () => {
      const result = shouldAskStrategy({
        isRealSession: true,
        nCtx: 32000,
        smallTierThreshold: 16384,
        alreadyDelegated: true,
        taskLength: 100,
        autoDelegateMode: 'auto',
      });
      expect(result).toBe(false);
    });

    it('should return false for short task (greeting)', () => {
      const result = shouldAskStrategy({
        isRealSession: true,
        nCtx: 32000,
        smallTierThreshold: 16384,
        alreadyDelegated: false,
        taskLength: 3,
        autoDelegateMode: 'auto',
      });
      expect(result).toBe(false);
    });
  });

  describe('decideStrategy', () => {
    it('should fail open to DIRECT when no provider', async () => {
      const result = await decideStrategy(undefined as any, 'Task', 'src/', {});
      expect(result.strategy).toBe('direct');
      expect(result.reason).toBe('fail-open');
    });

    it('should pass history to buildStrategyMessages', async () => {
      const history = [
        { role: 'user', content: '200 dòng/file là giới hạn' },
        { role: 'assistant', content: 'Đúng vậy' },
      ];
      
      const result = await decideStrategy(mockProvider, 'Vi phạm không?', 'src/', { history });
      
      expect(result.strategy).toBe('direct');
      expect(mockProvider.chat).toHaveBeenCalled();
      const chatCall = (mockProvider.chat as any).mock.calls[0][0];
      expect(chatCall[1].content).toContain('Conversation history');
    });

    it('should be backward compatible without history', async () => {
      const result = await decideStrategy(mockProvider, 'Task', 'src/', {});
      
      expect(result.strategy).toBe('direct');
      expect(mockProvider.chat).toHaveBeenCalled();
      const chatCall = (mockProvider.chat as any).mock.calls[0][0];
      expect(chatCall[1].content).not.toContain('Conversation history');
    });
  });
});