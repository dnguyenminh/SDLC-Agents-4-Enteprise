/**
 * SA4E-454 dot 8.5 — Muc 4 + Muc 5: the coordinator window source + the
 * recall id filter + the REFUTED banner.
 *
 * LIVE EVIDENCE (`dfbfb54d`): the coordinator read `(tier unknown)` + a 4.000c
 * thinking cut (host had 32768, the probe/legacy read undefined); the recall
 * cited `#658910`/`#658913`/… inside `query` WITHOUT `ids` and returned ALL 11
 * entries (49.5K chars duplicated); the coordinator resurrected the REFUTED
 * `ModuleFactory.ts:61` claim because the recall carried no refutation label.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { targetEntries } from '../peer/worker-findings-recall-target.js';
import { recallWorkerFindings } from '../peer/worker-findings-recall.js';
import { ingestWorkerFindings } from '../peer/worker-findings-kb.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import { appendWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';

describe('SA4E-454 dot 8.5 Muc 5.1 — the query-cited #kbIds scope the recall', () => {
  let ws: string;
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'd85-recall-')); });
  afterEach(() => { setWorkerFindingsKb(undefined); fs.rmSync(ws, { recursive: true, force: true }); });

  const meta = (i: number) => ({ sessionId: 'tab-x', role: 'dev-agent', scope: `worker ${i}`, round: 1, verifier: false });

  it('query "… #658910 …" (no ids) recalls ONLY entry #658910 — not all 11', async () => {
    const store = new Map<number, string>();
    let next = 658909;
    setWorkerFindingsKb({
      callTool: vi.fn(async (name: string, args: Record<string, unknown>) => {
        if (name === 'mem_ingest') { store.set(++next, String(args.content)); return `Knowledge entry created: id=${next}`; }
        if (name === 'mem_get') return `#${args.id} [WORKER_FINDING]\n${store.get(Number(args.id)) ?? ''}`;
        return '';
      }),
    });
    for (let i = 0; i < 11; i++) await ingestWorkerFindings({ ...meta(i), scope: `worker ${i} → MODULE FACTORY` }, ws, `ENTRY-${i} MARKER finding ${i} body about factory`);
    const ids = [...store.keys()];
    const q = `Entry for #${ids[0]!} — what is the confirmed defect?`;
    const r = await recallWorkerFindings({ sessionId: 'tab-x', workspaceRoot: ws, query: q, maxChars: 32000 });
    expect(r.usedIds).toEqual([ids[0]!]);
    expect(r.text).toContain(`#${ids[0]!}`);
    expect(r.text).not.toContain(`#${ids[1]!}`);
    // prose numbers that match NOTHING keep the whole-index behaviour
    const r2 = await recallWorkerFindings({ sessionId: 'tab-x', workspaceRoot: ws, query: 'summarize findings #999999 and #888888', maxChars: 6000 });
    expect(r2.usedIds.length).toBe(11);
  });

  it('targetEntries: a query whose #ids match real rows scopes the rows (unit)', () => {
    appendWorkerFindingsIndex('tab-y', ws, {
      role: 'dev-agent', scope: 'a', round: 1, kbId: 658910, chars: 10, declaredCount: 1,
      workerTabId: 'w1', verifier: false, createdAt: new Date().toISOString(), verified: false,
    } as never as WorkerFindingIndexEntry);
    appendWorkerFindingsIndex('tab-y', ws, {
      role: 'dev-agent', scope: 'b', round: 1, kbId: 658913, chars: 10, declaredCount: 1,
      workerTabId: 'w2', verifier: false, createdAt: new Date().toISOString(), verified: false,
    } as never as WorkerFindingIndexEntry);
    const { rows } = targetEntries({ sessionId: 'tab-y', workspaceRoot: ws, query: 'entry #658913 detail', maxChars: 6000 });
    expect(rows.map((r) => r.kbId)).toEqual([658913]);
  });
});

describe('SA4E-454 dot 8.5 Muc 5.2 — the REFUTED banner on a Round-1 entry', () => {
  let ws: string;
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'd85-banner-')); });
  afterEach(() => { setWorkerFindingsKb(undefined); fs.rmSync(ws, { recursive: true, force: true }); });

  it('a Round-1 entry the verifier refuted carries [STATUS: REFUTED by verifier #…]', async () => {
    setWorkerFindingsKb({
      callTool: vi.fn(async (_name: string, args: Record<string, unknown>) => `#${args.id} [WORKER_FINDING]\nModuleFactory.ts:61 — the parroted claim`),
    });
    const now = new Date().toISOString();
    const doer = {
      sessionId: 'tab-r', role: 'dev-agent', scope: 'backend/src/modules', round: 1, verifier: false,
      kbId: 658913, chars: 40, declaredCount: 2, workerTabId: 'w1', localPath: undefined, error: undefined,
      createdAt: now, verified: false,
    };
    appendWorkerFindingsIndex('tab-r', ws, doer as never as WorkerFindingIndexEntry);
    appendWorkerFindingsIndex('tab-r', ws, {
      sessionId: 'tab-r', role: 'qa-agent', scope: 'backend/src/modules (verify)', round: 2, verifier: true,
      kbId: 658935, chars: 40, declaredCount: 0, workerTabId: 'v1',
      verified: true, verifiedCount: 0, error: undefined, createdAt: now,
    } as never as WorkerFindingIndexEntry);
    const r = await recallWorkerFindings({ sessionId: 'tab-r', workspaceRoot: ws, query: 'module factory', maxChars: 6000 });
    expect(r.text).toContain('[STATUS: REFUTED by verifier #658935 — DO NOT report as confirmed defect]');
  });
});