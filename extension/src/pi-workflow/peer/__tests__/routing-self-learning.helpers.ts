/**
 * SA4E-454 — shared fixtures for the routing self-learning tests.
 * Mirrors the repo pattern of co-located test helpers (peer-parallel.helpers.ts):
 * the LLM fake, the in-memory fake KB and the canonical lesson fixtures live
 * here so the spec files stay focused on behaviour, not plumbing.
 */
import { vi } from 'vitest';
import type { LlmProvider } from '../../../mcp/llm-provider';
import type { RoutingLessonInput } from '../routing-kb-persist.js';

/** A delegate reply that explicitly reports low confidence (debate trigger). */
export const LOW_DELEGATE = JSON.stringify({
  strategy: 'delegate',
  reason: 'multi-area',
  scopes: ['backend/src'],
  mode: 'blocking',
  roles: ['dev-agent'],
  confidence: 'low',
});

/** A direct reply with the (new) default high confidence — must NOT debate. */
export const DIRECT_HIGH = JSON.stringify({
  strategy: 'direct',
  reason: 'ok',
  scopes: [],
  mode: 'blocking',
  roles: [],
});

/** A low-confidence initial decision used as the debate fallback/original. */
export const LOW_ORIGINAL = {
  strategy: 'delegate' as const,
  reason: 'r',
  scopes: ['backend/src'],
  mode: 'blocking' as const,
  roles: ['dev-agent'],
  confidence: 'low' as const,
};

/** LLM provider fake that replays `replies` per chat call (last one repeats). */
export function fakeProvider(replies: string[]): LlmProvider {
  let i = 0;
  return {
    type: 'fake',
    chat: vi.fn(async () => replies[Math.min(i++, replies.length - 1)]),
    chatStream: async function* () {},
    isAvailable: async () => true,
    dispose: vi.fn(),
    getContextWindow: () => 16384,
  };
}

/** One row of the in-memory fake KB. */
export interface FakeKbEntry {
  id: string;
  content: string;
}

/**
 * In-memory fake KB: `mem_search` returns every stored entry, `mem_ingest`
 * stores the content and mints `L<n>` ids. Every callTool invocation is
 * recorded in `calls` so tests can assert tool names and arguments.
 */
export function fakeKb(entries: FakeKbEntry[] = []) {
  const calls: { tool: string; args: Record<string, unknown> }[] = [];
  let nextId = entries.length + 1;
  const port = {
    callTool: vi.fn(async (name: string, args: Record<string, unknown>) => {
      calls.push({ tool: name, args });
      if (name === 'mem_search') return JSON.stringify(entries);
      if (name === 'mem_ingest') {
        const id = `L${nextId++}`;
        entries.push({ id, content: String(args.content) });
        return JSON.stringify({ id });
      }
      return '{}';
    }),
  };
  return { port, calls, entries };
}

/** The canonical routing lesson used across dedup / supersede / e2e tests. */
export const LESSON: RoutingLessonInput = {
  situation: 'build fails after npm install on windows',
  wrongApproach: 'run npm install as administrator',
  betterApproach: 'clear node_modules then reinstall with npm ci',
  evidence: 'UAT session 84d8ef4a',
  confidence: 'high',
};

/** The canonical KB storage format of a lesson (labelled lines). */
export function lessonText(l: RoutingLessonInput): string {
  return [
    `Situation: ${l.situation}`,
    `Wrong Approach: ${l.wrongApproach}`,
    `Better Approach: ${l.betterApproach}`,
    `Evidence: ${l.evidence}`,
    `Confidence: ${l.confidence}`,
  ].join('\n');
}
