/**
 * SA4E-445 v2.6 — worker findings → KB (type WORKER_FINDING) + session index,
 * and LLM-selected recall. The parent's prompt only ever sees the index.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ingestWorkerFindings, formatFindingsIndex, workerFindingSource } from '../worker-findings-kb.js';
import { recallWorkerFindings } from '../worker-findings-recall.js';
import { setWorkerFindingsKb } from '../worker-findings-kb-port.js';
import { readWorkerFindingsIndex } from '../../session-host/worker-findings-index.js';

const META = { sessionId: 'tab-x', role: 'dev-agent', scope: 'dev-agent → backend/src', round: 1, verifier: false };

/** Fake KB: mem_ingest → sequential ids; mem_get → stored content. */
function fakeKb(failIngest = false) {
  const store = new Map<number, string>();
  let next = 10;
  const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === 'mem_ingest') {
      if (failIngest) throw new Error('backend down');
      store.set(++next, String(args.content));
      return `Knowledge entry created: id=${next}, type=WORKER_FINDING`;
    }
    if (name === 'mem_get') return `#${args.id} [WORKER_FINDING]\n${store.get(Number(args.id)) ?? ''}`;
    return '';
  });
  return { callTool, store };
}

describe('SA4E-445 v2.6 worker findings KB', () => {
  let ws: string;
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-kb-')); });
  afterEach(() => { setWorkerFindingsKb(undefined); fs.rmSync(ws, { recursive: true, force: true }); });

  it('ingests as WORKER_FINDING with a session-scoped source and indexes the KB id', async () => {
    const kb = fakeKb();
    setWorkerFindingsKb(kb);
    const entry = await ingestWorkerFindings(META, ws, 'core.ts:121 — fire-and-forget init');
    expect(entry).toMatchObject({ kbId: 11, role: 'dev-agent', round: 1, verifier: false });
    expect(kb.callTool).toHaveBeenCalledWith('mem_ingest', expect.objectContaining({
      type: 'WORKER_FINDING', scope: 'PROJECT',
      source: 'worker-findings/tab-x/r1/dev-agent/dev-agent-backend-src',
      tags: 'worker-findings,dev-agent,round-1,reviewer',
    }));
    expect(readWorkerFindingsIndex('tab-x', ws).map((e) => e.kbId)).toEqual([11]);
  });

  it('separates verifier verdicts by source prefix', () => {
    expect(workerFindingSource({ ...META, round: 2, verifier: true })).toBe('worker-verdicts/tab-x/r2/dev-agent/dev-agent-backend-src');
  });

  it('records a KB failure as an explicit gap (kbId null + error), never silently', async () => {
    setWorkerFindingsKb(fakeKb(true));
    const entry = await ingestWorkerFindings(META, ws, 'some finding');
    expect(entry).toMatchObject({ kbId: null, error: 'backend down' });
    expect(formatFindingsIndex([entry!])).toContain('NOT STORED (backend down)');
  });

  it('stores nothing for empty findings', async () => {
    setWorkerFindingsKb(fakeKb());
    expect(await ingestWorkerFindings(META, ws, '   ')).toBeNull();
    expect(readWorkerFindingsIndex('tab-x', ws)).toEqual([]);
  });

  it('formats the index as pointers only (no findings text)', () => {
    const line = formatFindingsIndex([{ kbId: 7, role: 'qa-agent', scope: 'qa → e2e', round: 2, verifier: true, chars: 99, createdAt: 'x' }]);
    expect(line).toBe('- #7 — qa → e2e — round 2 verdicts, 99 chars');
  });

  it('recall: LLM selects the relevant parts per entry and labels irrelevant ones', async () => {
    const kb = fakeKb();
    setWorkerFindingsKb(kb);
    // Y5: the LLM selector runs ONLY when a body exceeds the cap — pad both
    // bodies past the per-entry cap so the selection path is exercised.
    await ingestWorkerFindings(META, ws, `core.ts:121 \u2014 fire-and-forget init\n${'x'.repeat(500)}`);
    await ingestWorkerFindings({ ...META, scope: 'qa \u2192 e2e' }, ws, `all e2e tests fine\n${'y'.repeat(500)}`);
    const llm = { chat: vi.fn(async (msgs: Array<{ content: string }>) => (msgs[1]!.content.includes('core.ts') ? 'core.ts:121 \u2014 unawaited init' : 'NO RELEVANT FINDINGS')) };
    const r = await recallWorkerFindings({ sessionId: 'tab-x', workspaceRoot: ws, query: 'DB bugs', maxChars: 1000 }, llm);
    expect(r.usedIds).toEqual([11]);
    expect(r.text).toContain('[#11 dev-agent \u2192 backend/src r1]');
    expect(r.text).toContain('core.ts:121 \u2014 unawaited init');
    // v2.7: an irrelevant entry says so AND what it holds (the coordinator must not re-ask it).
    expect(r.text).toContain('[#12 qa \u2192 e2e r1] NO RELEVANT FINDINGS for this question. Entry begins: all e2e tests fine');
    expect(r.selectedByLlm).toBe(true);
  });

  it('recall: falls back to plain excerpts (flagged) when the LLM fails, and caps output', async () => {
    setWorkerFindingsKb(fakeKb());
    await ingestWorkerFindings(META, ws, 'x'.repeat(5000));
    const llm = { chat: vi.fn(async () => { throw new Error('llm down'); }) };
    const r = await recallWorkerFindings({ sessionId: 'tab-x', workspaceRoot: ws, query: 'q', maxChars: 300 }, llm);
    expect(r.selectedByLlm).toBe(false);
    expect(r.text.length).toBeLessThanOrEqual(300);
  });

  it('recall: honors the id subset and reports not-stored rows as gaps', async () => {
    const kb = fakeKb();
    setWorkerFindingsKb(kb);
    await ingestWorkerFindings(META, ws, 'finding A');
    await ingestWorkerFindings({ ...META, scope: 'other' }, ws, 'finding B');
    const r = await recallWorkerFindings({ sessionId: 'tab-x', workspaceRoot: ws, query: 'q', maxChars: 500, ids: [12] });
    expect(r.usedIds).toEqual([12]);
    expect(r.text).toContain('finding B');
    expect(r.text).not.toContain('finding A');
    setWorkerFindingsKb(fakeKb(true));
    await ingestWorkerFindings({ ...META, scope: 'broken' }, ws, 'finding C');
    setWorkerFindingsKb(kb);
    const all = await recallWorkerFindings({ sessionId: 'tab-x', workspaceRoot: ws, query: 'q', maxChars: 500 });
    expect(all.gaps.some((g) => g.includes('broken r1: not stored'))).toBe(true);
  });

  it('recall: reports ids that are not in the session index', async () => {
    setWorkerFindingsKb(fakeKb());
    await ingestWorkerFindings(META, ws, 'finding A');
    const r = await recallWorkerFindings({ sessionId: 'tab-x', workspaceRoot: ws, query: 'q', maxChars: 500, ids: [999] });
    expect(r.text).toContain("ids not in this session's findings index: #999 (valid: #11)");
  });

  it('recall: reports an empty session honestly', async () => {
    setWorkerFindingsKb(fakeKb());
    const r = await recallWorkerFindings({ sessionId: 'tab-none', workspaceRoot: ws, query: 'q', maxChars: 500 });
    expect(r.text).toBe('No stored worker findings for this session.');
  });
});
