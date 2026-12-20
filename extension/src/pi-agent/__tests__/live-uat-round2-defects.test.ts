/**
 * SA4E-411 Live UAT Round 2 — Root-cause regression tests:
 *  - DEFECT-LIVE-05 (SA4E-420): 5 CORE_ENGINE_TOOLS live schemas omit auto-pinned
 *    `session_id` / `index_snapshot_id` from `required` and `properties` when
 *    `getEnginePin` is supplied (non-mutating), while preserving auto-inject &
 *    SNAPSHOT_MISMATCH guard; unpinned callers keep original schemas verbatim.
 *  - DEFECT-LIVE-06 (SA4E-421): Active trailing parallel tool batch (`index > lastAssistantIdx`)
 *    is 100% protected from eviction before the LLM reads it, while older turns
 *    (`ageTurns >= 1`) are evicted to `[evicted tool_call_id=...]`.
 */
import { describe, it, expect, vi } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { buildMcpBridgeAgentToolsLive } from '../extensions/mcp-bridge-extension.js';
import { CORE_ENGINE_TOOLS } from '../tool-loadout.js';
import type { McpBridge } from '../../mcp/mcp-bridge';
import type { EngineSessionPin } from '../engine-session-client.js';
import { evictToolResultsByScore } from '../../pi-workflow/transcript-compaction/evidence-compactor.js';
import { flattenContent } from '../../pi-workflow/transcript-compaction/messages.js';

type LiveTools = Awaited<ReturnType<typeof buildMcpBridgeAgentToolsLive>>;
type ToolSchema = { required?: string[]; properties?: Record<string, unknown> };

const PIN: EngineSessionPin = {
  sessionId: 'sess-r2',
  repositoryId: 'repo-r2',
  commitId: 'c-r2',
  indexSnapshotId: 'snap-r2',
  runId: 'run-r2',
};

/** Schema factory for the 5 Core Engine tools: auto-pin fields pre-seeded in required & properties. */
function coreDef(name: string, extraProps: Record<string, unknown>, extraReq: string[]) {
  return {
    name,
    description: `${name} tool`,
    inputSchema: {
      type: 'object',
      properties: { session_id: { type: 'string' }, index_snapshot_id: { type: 'string' }, ...extraProps },
      required: ['session_id', 'index_snapshot_id', ...extraReq],
    },
  };
}

function makeCoreLiveDefs() {
  return [
    coreDef('search_symbols', { query: { type: 'string' } }, ['query']),
    coreDef('get_file_skeleton', { file_path: { type: 'string' } }, ['file_path']),
    coreDef('read_code_block', { file_path: { type: 'string' }, start_line: { type: 'number' } }, ['file_path']),
    coreDef('query_call_graph', { symbol_id: { type: 'string' } }, ['symbol_id']),
    coreDef('get_repo_map', { token_budget: { type: 'number' } }, []),
    {
      name: 'mem_search',
      description: 'search memory',
      inputSchema: {
        type: 'object',
        properties: { query: { type: 'string' }, session_id: { type: 'string' } },
        required: ['query'],
      },
    },
  ];
}

/** Live tools built with auto-pin enabled; also asserts the source defs were not mutated. */
async function buildPinnedTools() {
  const defs = makeCoreLiveDefs();
  const origSnapshot = JSON.stringify(defs);
  const callTool = vi.fn().mockResolvedValue({ hits: ['ok'] });
  const bridge = { listTools: vi.fn().mockResolvedValue(defs), callTool } as unknown as McpBridge;
  const tools = await buildMcpBridgeAgentToolsLive(bridge, { getEnginePin: () => PIN });
  expect(JSON.stringify(defs)).toBe(origSnapshot); // original inputSchema untouched
  return { tools, callTool };
}

/** Every Core Engine tool has session_id/index_snapshot_id stripped from required & properties. */
function expectPinFieldsStripped(tools: LiveTools): void {
  for (const coreName of CORE_ENGINE_TOOLS) {
    const tool = tools.find((t) => t.name === coreName)!;
    expect(tool).toBeDefined();
    const schema = tool.parameters as ToolSchema;
    expect(schema.required ?? []).not.toContain('session_id');
    expect(schema.required ?? []).not.toContain('index_snapshot_id');
    expect(schema.properties).not.toHaveProperty('session_id');
    expect(schema.properties).not.toHaveProperty('index_snapshot_id');
  }
}

describe('DEFECT-LIVE-05 — Strip auto-pinned session_id/index_snapshot_id from 5 Core Engine Tool schemas', () => {
  it('removes session_id and index_snapshot_id from required & properties when getEnginePin is supplied without mutating originals', async () => {
    const { tools, callTool } = await buildPinnedTools();
    expectPinFieldsStripped(tools);

    // Core schema reduces to its own required fields; non-core tool keeps its schema untouched
    const search = tools.find((t) => t.name === 'search_symbols')!;
    expect((search.parameters as ToolSchema).required).toEqual(['query']);
    const mem = tools.find((t) => t.name === 'mem_search')!;
    expect((mem.parameters as ToolSchema).properties).toHaveProperty('session_id');

    // Execution auto-injects the pin AND enforces the SNAPSHOT_MISMATCH drift guard
    const okRes = await search.execute('tc-ok', { query: 'auth' } as never);
    expect(callTool).toHaveBeenCalledWith('search_symbols', { query: 'auth', session_id: PIN.sessionId, index_snapshot_id: PIN.indexSnapshotId });
    expect(okRes.details).toMatchObject({ success: true });
    const driftRes = await search.execute('tc-drift', { query: 'auth', index_snapshot_id: 'snap-WRONG' } as never);
    expect(driftRes.details).toMatchObject({ error: 'SNAPSHOT_MISMATCH', expected: PIN.indexSnapshotId, actual: 'snap-WRONG' });
  });

  it('preserves original required/properties verbatim when getEnginePin is absent', async () => {
    const defs = makeCoreLiveDefs();
    const bridge = { listTools: vi.fn().mockResolvedValue(defs), callTool: vi.fn() } as unknown as McpBridge;
    const tools = await buildMcpBridgeAgentToolsLive(bridge);
    for (const coreName of CORE_ENGINE_TOOLS) {
      const tool = tools.find((t) => t.name === coreName)!;
      const schema = tool.parameters as ToolSchema;
      expect(schema.required).toEqual(expect.arrayContaining(['session_id', 'index_snapshot_id']));
      expect(schema.properties).toHaveProperty('session_id');
      expect(schema.properties).toHaveProperty('index_snapshot_id');
    }
  });
});

const wireText = (tokens: number, prefix = ''): string => prefix + 'x'.repeat(Math.max(0, tokens * 3 - prefix.length));
const userMsg = (c: string): Message => ({ role: 'user', content: c, timestamp: 0 }) as Message;
const asstText = (c: string): Message => ({ role: 'assistant', content: [{ type: 'text', text: c }], timestamp: 0 }) as Message;
const asstCalls = (calls: Array<{ id: string; name: string }>): Message => ({
  role: 'assistant',
  content: calls.map((c) => ({ type: 'toolCall', id: c.id, name: c.name, arguments: {} })),
  timestamp: 0,
}) as Message;
const toolRes = (toolCallId: string, toolName: string, text: string): Message => ({
  role: 'toolResult', toolCallId, toolName, content: [{ type: 'text', text }], isError: false, timestamp: 0,
}) as Message;

/** Older turn with 2 large tool results, then an active trailing batch of 4 unread parallel toolResults (~1,800 tok). */
function buildParallelBatchMessages(): Message[] {
  return [
    userMsg('trace auth flow'),
    asstCalls([{ id: 'tc-old-1', name: 'search_symbols' }, { id: 'tc-old-2', name: 'grep' }]),
    toolRes('tc-old-1', 'search_symbols', wireText(450, 'OLD_SEARCH ')),
    toolRes('tc-old-2', 'grep', wireText(450, 'OLD_GREP ')),
    asstCalls([
      { id: 'tc-cur-search', name: 'search_symbols' },
      { id: 'tc-cur-skel', name: 'get_file_skeleton' },
      { id: 'tc-cur-read1', name: 'read_code_block' },
      { id: 'tc-cur-read2', name: 'read_code_block' },
    ]),
    toolRes('tc-cur-search', 'search_symbols', wireText(220, 'NEW_SEARCH ')),
    toolRes('tc-cur-skel', 'get_file_skeleton', wireText(220, 'NEW_SKEL ')),
    toolRes('tc-cur-read1', 'read_code_block', wireText(220, 'NEW_READ_1 ')),
    toolRes('tc-cur-read2', 'read_code_block', wireText(220, 'NEW_READ_2 ')),
  ];
}

/** Flattened text of the toolResult message with the given toolCallId. */
function resultText(messages: Message[], toolCallId: string): string {
  const found = messages.find((m) => (m as { toolCallId?: string }).toolCallId === toolCallId) as { content?: unknown } | undefined;
  return flattenContent(found?.content);
}

describe('DEFECT-LIVE-06 — Protect active trailing parallel tool batch from premature eviction', () => {
  it('protects all 4 unread parallel toolResults (search_symbols + get_file_skeleton + 2x read_code_block) while evicting older turns', () => {
    // total ~1,800 tok; budget 1,600 -> >75% triggers eviction
    const res = evictToolResultsByScore(buildParallelBatchMessages(), 1600);

    // Older turn results (ageTurns >= 1) ARE evicted
    expect(resultText(res.messages, 'tc-old-1')).toBe('[evicted tool_call_id=tc-old-1]');
    expect(resultText(res.messages, 'tc-old-2')).toBe('[evicted tool_call_id=tc-old-2]');

    // ALL 4 active trailing batch results remain 100% intact for the LLM to read!
    expect(resultText(res.messages, 'tc-cur-search')).toContain('NEW_SEARCH');
    expect(resultText(res.messages, 'tc-cur-skel')).toContain('NEW_SKEL');
    expect(resultText(res.messages, 'tc-cur-read1')).toContain('NEW_READ_1');
    expect(resultText(res.messages, 'tc-cur-read2')).toContain('NEW_READ_2');
    expect(res.tokensAfter).toBeLessThanOrEqual(1600);
  });

  it('does not evict an unread trailing search_symbols result, then evicts it once an assistant reply follows', () => {
    const unread: Message[] = [
      userMsg('find entry'),
      asstCalls([{ id: 'tc-1', name: 'search_symbols' }]),
      toolRes('tc-1', 'search_symbols', wireText(850, 'FRESH_HITS ')),
    ];
    const whileUnread = evictToolResultsByScore(unread, 1000);
    expect(whileUnread.evictedCount).toBe(0);
    expect(resultText(whileUnread.messages, 'tc-1')).toContain('FRESH_HITS');

    const afterReply: Message[] = [...unread, asstText('I read the hits and noted src/main.ts.')];
    const onceRead = evictToolResultsByScore(afterReply, 1000);
    expect(onceRead.evictedCount).toBe(1);
    expect(resultText(onceRead.messages, 'tc-1')).toBe('[evicted tool_call_id=tc-1]');
  });
});
