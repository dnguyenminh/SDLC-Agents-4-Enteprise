/**
 * SA4E-445 — tests for context-recall (ingest + chunk + recall helpers).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  chunkTranscript,
  ingestContextHistory,
  recallContextHistory,
} from '../context-recall.js';
import { setWorkerFindingsKb } from '../../../pi-workflow/peer/worker-findings-kb-port.js';
import {
  readContextHistoryIndex,
  writeContextHistoryIndex,
  contextHistoryKbIds,
} from '../../../pi-workflow/session-host/context-history-index.js';

/** Stub KB port that records calls and returns canned ids/text. */
function makeStubKb(ingestIds: number[], bodies: Map<number, string>) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  let nextId = 0;
  const stub = {
    calls,
    callTool: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      if (name === 'mem_ingest') {
        const id = ingestIds[nextId++] ?? 999;
        return JSON.stringify({ content: [{ type: 'text', text: `Knowledge entry created: id=${id}, source=x` }] });
      }
      if (name === 'mem_get') {
        const id = Number(args.id);
        return JSON.stringify({ content: [{ type: 'text', text: bodies.get(id) ?? '' }] });
      }
      return '';
    },
  };
  return stub;
}

describe('context-recall', () => {
  let wsRoot: string;
  beforeEach(() => { wsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-recall-ws-')); });
  afterEach(() => { fs.rmSync(wsRoot, { recursive: true, force: true }); setWorkerFindingsKb(undefined); });

  it('chunkTranscript splits messages into chunks of `max`', () => {
    const msgs = Array.from({ length: 20 }, (_, i) => ({ role: 'user', content: `msg ${i}` }));
    const chunks = chunkTranscript(msgs, 8);
    expect(chunks.length).toBe(3); // 8 + 8 + 4
    expect(chunks[0].messageCount).toBe(8);
    expect(chunks[1].messageCount).toBe(8);
    expect(chunks[2].messageCount).toBe(4);
    expect(chunks[0].text).toContain('[user] msg 0');
    expect(chunks[0].text).toContain('[user] msg 7');
    expect(chunks[0].text).not.toContain('msg 8');
  });

  it('chunkTranscript skips empty chunks', () => {
    const chunks = chunkTranscript([{ role: 'user', content: '' }]);
    expect(chunks.length).toBe(0);
  });

  it('ingestContextHistory ingests each chunk and returns kbIds', async () => {
    const kb = makeStubKb([101, 102], new Map());
    setWorkerFindingsKb(kb);
    const chunks = chunkTranscript(
      Array.from({ length: 16 }, (_, i) => ({ role: 'assistant', content: `finding ${i}` })),
      8,
    );
    const results = await ingestContextHistory('sess-1', chunks);
    expect(results.length).toBe(2);
    expect(results[0].kbId).toBe(101);
    expect(results[1].kbId).toBe(102);
    expect(kb.calls[0].name).toBe('mem_ingest');
    expect(kb.calls[0].args.source).toContain('context-history/sess-1/chunk-0');
    expect(kb.calls[0].args.type).toBe('WORKER_FINDING');
  });

  it('ingestContextHistory records a gap when the KB call fails', async () => {
    const kb = {
      callTool: async () => { throw new Error('KB offline'); },
    } as any;
    setWorkerFindingsKb(kb);
    const chunks = chunkTranscript([{ role: 'user', content: 'x' }]);
    const results = await ingestContextHistory('sess-1', chunks);
    expect(results[0].kbId).toBeNull();
    expect(results[0].error).toContain('KB offline');
  });

  it('recallContextHistory returns plain excerpts when no LLM is wired', async () => {
    const kb = makeStubKb([], new Map([[201, 'finding A at file:10'], [202, 'finding B at file:20']]));
    setWorkerFindingsKb(kb);
    const { text, usedIds, gaps } = await recallContextHistory('s', 'findings?', [201, 202]);
    expect(usedIds).toEqual([201, 202]);
    expect(gaps).toEqual([]);
    expect(text).toContain('finding A');
    expect(text).toContain('finding B');
    expect(text).toContain('[chunk 1]');
  });

  it('recallContextHistory reports gaps for null ids', async () => {
    const kb = makeStubKb([], new Map([[301, 'body']]));
    setWorkerFindingsKb(kb);
    const { usedIds, gaps } = await recallContextHistory('s', 'q', [null, 301]);
    expect(usedIds).toEqual([301]);
    expect(gaps.length).toBe(1);
    expect(gaps[0]).toContain('chunk 1: not stored');
  });

  it('context-history index round-trips through the filesystem', () => {
    const entries = [
      { kbId: 1, chunkIndex: 0, messageCount: 8, chars: 400, createdAt: 'now' },
      { kbId: null, chunkIndex: 1, messageCount: 4, chars: 200, createdAt: 'now', error: 'KB offline' },
    ];
    writeContextHistoryIndex('sess-x', wsRoot, entries);
    const read = readContextHistoryIndex('sess-x', wsRoot);
    expect(read.length).toBe(2);
    expect(read[0].kbId).toBe(1);
    expect(read[1].kbId).toBeNull();
    expect(read[1].error).toBe('KB offline');
    expect(contextHistoryKbIds('sess-x', wsRoot)).toEqual([1]);
  });

  it('readContextHistoryIndex returns [] when no workspace root', () => {
    expect(readContextHistoryIndex('sess', '')).toEqual([]);
  });
});
