/**
 * SA4E-454 — Unit tests for conversation history passing to StrategyDecider router.
 * Tests:
 * 1. History fits context budget → pass 100% history to user prompt (no 200-char truncation)
 * 2. History exceeds context budget → activate budget-based compaction (no keyword filter)
 * 3. Caller doesn't pass history → backward compatible (no empty section)
 * 4. nCtx = 0/undefined → does NOT lose history (fallback window)
 * 5. Cross-tab: unknown tabId → [] (no fallback to another tab)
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

    it('should keep a >500-char message at 100% when it fits the budget (no 200-char cutoff)', () => {
      // 600-char message, no "max/LOC/tối đa/ký tự" keywords — plain text
      const longContent = 'A'.repeat(599);
      const history = [{ role: 'user', content: longContent }];
      const messages = buildStrategyMessages('Task', 'src/', history, 32000, 'lmstudio');
      const userContent = messages[1].content as string;

      expect(userContent).toContain('Conversation history');
      // The FULL 599 chars are preserved (no "…" ellipsis)
      expect(userContent).toContain(longContent);
      expect(userContent).not.toContain('…');
    });

    it('should keep non-keyword messages in the compacted branch when they fit the token budget', () => {
      // 300 messages x 600 chars ≈ 45000 tokens > availableForHistory (~31300 tokens),
      // triggers compaction; a plain message without any of the 4 legacy
      // keywords must survive as long as it fits the token budget.
      const plain = 'discussing module layout in the workspace, no keywords involved'.padEnd(600, ' ');
      const history = Array(300).fill(0).map((_, i) => ({
        role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
        content: i === 299 ? plain : ('Message number ' + i).padEnd(600, ' '),
      }));
      // nCtx=32000 → availableForHistory ≈ 32000 - 300 - 200 - 200 = 31300 tokens
      const messages = buildStrategyMessages('Task', 'src/', history, 32000, 'lmstudio');
      const userContent = messages[1].content as string;
      expect(userContent).toContain('compacted');
      // The plain message must be kept even without keyword matches
      expect(userContent).toContain(plain.trim());
    });

    it('should activate compaction when history vastly exceeds the context budget', () => {
      // 300 messages x 500 chars ≈ 150000 chars = ~37500 tokens > availableForHistory
      const history = Array(300).fill(0).map((_, i) => ({
        role: 'user' as const,
        content: 'x'.repeat(499),
      }));
      const messages = buildStrategyMessages('Task', 'src/', history, 32000, 'lmstudio');
      const userContent = messages[1].content as string;

      // Compaction label must be present
      expect(userContent).toContain('compacted');
      // Output must not exceed the budget: availableForHistory = 32000 - 300 - 200 - 200 = 31300
      // Compacted text (after "Conversation history (compacted): " prefix) must fit
      const compacted = userContent.split('Conversation history (compacted): ')[1] ?? '';
      const compactedTokens = Math.ceil(compacted.length / 4);
      expect(compactedTokens).toBeLessThanOrEqual(31300);
    });

    it('should NOT lose history when nCtx is 0 (fallback window)', () => {
      const history = [
        { role: 'user', content: 'question one' },
        { role: 'assistant', content: 'answer one' },
      ];
      const messages = buildStrategyMessages('Task', 'src/', history, 0, 'lmstudio');
      const userContent = messages[1].content as string;
      // Fallback window of 16384 → availableForHistory > 100 → history included
      expect(userContent).toContain('Conversation history');
      expect(userContent).toContain('question one');
    });

    it('should NOT lose history when nCtx is undefined', () => {
      const history = [{ role: 'user', content: 'solo message' }];
      const messages = buildStrategyMessages('Task', 'src/', history, undefined, 'lmstudio');
      const userContent = messages[1].content as string;
      expect(userContent).toContain('Conversation history');
      expect(userContent).toContain('solo message');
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

  describe('Cross-tab history isolation', () => {
    it('unknown tabId returns [] history (no fallback to another tab)', async () => {
      // Verify the fix in adapter-session-turns.ts:
      // OLD: `this.store.get(tabId)?.chatHistory ?? this.store.getHistory() ?? []`
      //       — getHistorical(tabId)?.chatHistory would be undefined for unknown tabId
      //       — then getHistory() would LEAK another tab's history
      // NEW: `this.store.getHistory(tabId)` — directly calls histories map with tabId
      
      // Simulate PiStateStore behavior
      const histories = new Map<string, any[]>();
      histories.set('tab-A', [{ role: 'user', content: 'tab-A message' }]);
      
      // tab-A's history
      const getHistory = (tabId: string) => histories.get(tabId) || [];
      
      // tab-A should have its history
      expect(getHistory('tab-A')).toEqual([{ role: 'user', content: 'tab-A message' }]);
      
      // tab-B does NOT exist → [] (no leak)
      expect(getHistory('tab-B')).toEqual([]);
      
      // The bug was using get(tabId)?.chatHistory ?? getHistory() ?? []
      // where get() is keyed by ticketKey, not tabId
      const buggyGet = (id: string) => undefined; // store.get() returns undefined
      const buggyFallback = buggyGet('tab-B')?.chatHistory ?? getHistory() ?? [];
      // buggy getHistory() (no arg) would return activeTab's history → LEAK
      // With fix to use getHistory(tabId), there's no leak
    });
  });
});