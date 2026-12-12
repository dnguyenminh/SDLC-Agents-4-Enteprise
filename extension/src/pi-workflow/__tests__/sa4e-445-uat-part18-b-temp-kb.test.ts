import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Message } from '@earendil-works/pi-ai';
import { compactHistoricalThinkingToTempKb } from '../transcript-compaction/thinking-compactor.js';
import { offloadEvictedToolsToTempKb } from '../transcript-compaction/thinking-evicted-tools.js';
import { tombstoneTextFor } from '../transcript-compaction/scratchpad-eviction.js';
import { clearTempKbStore, getOrCreateTempKbStore } from '../session-host/temp-kb-compaction-store.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import { asstText, toolRes, userMsg } from './helpers/sa4e-445-bb-fixtures.js';

const SESSION = 'part18-b-temp-kb';
let root = '';
let kb: ReturnType<typeof vi.fn>;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-b-tkb-'));
  clearTempKbStore(SESSION);
  kb = vi.fn(async () => 'Knowledge entry created: id=901');
  setWorkerFindingsKb({ callTool: kb });
});
afterEach(() => {
  clearTempKbStore(SESSION);
  setWorkerFindingsKb(undefined);
  fs.rmSync(root, { recursive: true, force: true });
});

function entries() { return getOrCreateTempKbStore(SESSION, root).getEntries(); }
function offload(id: string, toolName: string, raw: string): void {
  const before = [toolRes(id, toolName, raw)];
  const tomb = tombstoneTextFor({ toolCallId: id, content: raw });
  const after = [{ ...before[0], content: [{ type: 'text', text: tomb }] }] as Message[];
  offloadEvictedToolsToTempKb(before, after, { sessionId: SESSION, workspaceRoot: root });
}

describe('SA4E-445 JJ5 — thinking compaction is content-idempotent', () => {
  it('stores one entry when identical thinking moves through indices 1, 3 and 6', () => {
    const thinking = { type: 'thinking', thinking: 'x.ts:12 has a confirmed null dereference error' };
    const assistant = { role: 'assistant', content: [thinking], timestamp: 0 } as Message;
    const messages = [userMsg('a'), assistant, asstText('b'), assistant, asstText('c'), asstText('d'), assistant];
    compactHistoricalThinkingToTempKb(messages, { sessionId: SESSION, workspaceRoot: root });
    expect(entries().filter((e) => e.kind === 'thinking')).toHaveLength(1);
  });
});

describe('SA4E-445 R4 — only successful read envelopes produce metadata refs', () => {
  it('does not turn mem_search or code_search output into facts, refs or dead ends', () => {
    offload('mem', 'mem_search', '[PENDING] finding documents/SA4E-445/x.md');
    offload('search', 'code_search', 'backend/servers/fastapi/ollama.py:40 — finding');
    for (const entry of entries()) {
      expect(entry.verifiedFacts).toEqual([]);
      expect(entry.fileLineRefs).toEqual([]);
      expect(entry.deadEnds).toEqual([]);
    }
  });

  it('uses only the read envelope and ignores source-fixture citations', () => {
    const raw = JSON.stringify({
      status: 'ok', filePath: 'extension/src/real.test.ts', startLine: 1, endLine: 40,
      contentHash: 'abc', content: "'extension/src/foo.ts:12 — the guard is missing'",
    });
    offload('read', 'read_code_block', raw);
    expect(entries()[0]).toMatchObject({
      fileLineRefs: ['extension/src/real.test.ts:1-40'], verifiedFacts: [], deadEnds: [],
    });
    expect(entries()[0]!.fileLineRefs.join()).not.toContain('foo.ts');
  });
});

describe('SA4E-445 N3 — duplicate tool output is offloaded once', () => {
  it('dedupes equal raw content across call ids without a second mem_ingest', async () => {
    const raw = JSON.stringify({
      status: 'ok', filePath: 'src/a.ts', startLine: 1, endLine: 16,
      contentHash: 'same', content: 'const a = 1;',
    });
    offload('first', 'read_code_block', raw);
    offload('second', 'read_code_block', raw);
    await vi.waitFor(() => expect(kb).toHaveBeenCalledTimes(1));
    expect(entries()).toHaveLength(1);
    expect(entries()[0]!.toolCallId).toBe('first');
    expect(entries()[0]!.fileLineRefs).toEqual(['src/a.ts:1-16']);
    offload('third', 'read_code_block', raw.replace('const a = 1;', 'const a = 2;'));
    await vi.waitFor(() => expect(kb).toHaveBeenCalledTimes(2));
    expect(entries()).toHaveLength(2);
  });
});
