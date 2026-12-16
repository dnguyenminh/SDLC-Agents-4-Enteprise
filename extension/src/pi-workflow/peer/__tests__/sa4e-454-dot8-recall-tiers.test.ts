/**
 * SA4E-454 dot 8 — Mục 2: `worker_findings_recall` scales maxChars with the
 * caller's nCtx and runs the selector LLM through a pool of 3 (never a 11–15
 * -call storm that times out at 20 s). SA4E-454 dot 8.4: the scaling is
 * PROPORTIONAL (`proportionalRecallChars`, [6K, 36K]) — the hardcoded tier
 * table assertions below were updated to the formula contract.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  MAX_RECALL_CHARS_ABSOLUTE,
  RecallArgsSchema,
  recallCharsTierFor,
} from '../worker-findings-tool-params.js';
import { proportionalRecallChars, usableFromNCtx } from '../../../pi-agent/proportional-budget.js';
import { recallWorkerFindings } from '../worker-findings-recall.js';
import { ingestWorkerFindings } from '../worker-findings-kb.js';
import { setWorkerFindingsKb } from '../worker-findings-kb-port.js';

const META = { sessionId: 'tab-x', role: 'dev-agent', scope: 'dev-agent → backend/src', round: 1, verifier: false };

/** Fake KB: mem_ingest → sequential ids; mem_get → stored content. */
function fakeKb() {
  const store = new Map<number, string>();
  let next = 10;
  const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === 'mem_ingest') { store.set(++next, String(args.content)); return `Knowledge entry created: id=${next}`; }
    if (name === 'mem_get') return `#${args.id} [WORKER_FINDING]\n${store.get(Number(args.id)) ?? ''}`;
    return '';
  });
  return { callTool };
}

/** Ingest `n` worker entries (body = marker + `pad` filler chars) into the index. */
async function fillEntries(ws: string, n: number, pad: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    const body = `ENTRY-${i}-MARKER entry ${i} body\n${'x'.repeat(pad)}`;
    await ingestWorkerFindings({ ...META, scope: `worker ${i}` }, ws, body);
  }
}

/** Selector LLM that tracks the max number of concurrent in-flight calls. */
function trackingLlm(maxActive: { v: number }) {
  let active = 0;
  const chat = vi.fn(async (msgs: Array<{ content: string }>) => {
    active++;
    maxActive.v = Math.max(maxActive.v, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return `SELECTED entry ${/entry (\d+) body/.exec(msgs[1]!.content)?.[1] ?? '?'}`;
  });
  return { chat };
}

describe('SA4E-454 dot 8 — recall tiers + bounded concurrency', () => {
  let ws: string;
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-d8-')); });
  afterEach(() => { setWorkerFindingsKb(undefined); fs.rmSync(ws, { recursive: true, force: true }); });

  // SA4E-454 dot 8.4: the tier table is REPLACED by the proportional SSOT
  // (`proportionalRecallChars(usable)` = 30% of usable × 3.5 chars, [6K, 36K]).
  // The old assertions pinned the hardcoded 16K/32K/>32K numbers (2000/6000,
  // 4000/12000, 16000/32000) — they are superseded by the formula contract.
  it('proportional tiers: 16K → ~13.7K, 32K → ~29.5K, 128K+ → 36K ceiling; monotone, no cliff', () => {
    const t16 = recallCharsTierFor(16384);
    expect(t16.maxChars).toBe(proportionalRecallChars(usableFromNCtx(16384)));
    expect(t16.maxChars).toBeGreaterThanOrEqual(6000);
    expect(t16.maxChars).toBeLessThanOrEqual(14000);
    expect(t16.defaultChars).toBe(Math.floor(t16.maxChars * 0.5));
    expect(recallCharsTierFor(undefined).maxChars).toBe(t16.maxChars); // unknown → 16K default
    const t32 = recallCharsTierFor(32768);
    expect(t32.maxChars).toBeGreaterThan(t16.maxChars);
    expect(t32.maxChars).toBeLessThanOrEqual(36000);
    const t128 = recallCharsTierFor(128000);
    expect(t128.maxChars).toBe(36000); // the soft ceiling
    expect(recallCharsTierFor(1000000).maxChars).toBe(36000);
    expect(MAX_RECALL_CHARS_ABSOLUTE).toBe(36000);
  });

  it('RecallArgsSchema accepts maxChars up to 36000 (clamped to the caller tier at runtime)', () => {
    expect(RecallArgsSchema.safeParse({ query: 'q', maxChars: 36000 }).success).toBe(true);
    expect(RecallArgsSchema.safeParse({ query: 'q', maxChars: 36001 }).success).toBe(false);
    expect(RecallArgsSchema.safeParse({ query: 'q' }).success).toBe(true); // optional now
  });

  it('128K tier: 15 entries (~30 KB) recall in ONE pass — no truncation at 6,000 chars', async () => {
    setWorkerFindingsKb(fakeKb());
    await fillEntries(ws, 15, 2000);
    const r = await recallWorkerFindings({ sessionId: 'tab-x', workspaceRoot: ws, query: 'all findings', maxChars: 32000 });
    expect(r.text.length).toBeGreaterThan(6000); // the old hard cap would cut here
    expect(r.text).toContain('ENTRY-0-MARKER');
    expect(r.text).toContain('ENTRY-14-MARKER'); // last entry not truncated away
  });

  it('bounded concurrency: 10 LLM selections never exceed 3 in flight, order preserved', async () => {
    setWorkerFindingsKb(fakeKb());
    await fillEntries(ws, 10, 500);
    const maxActive = { v: 0 };
    const llm = trackingLlm(maxActive);
    const r = await recallWorkerFindings(
      { sessionId: 'tab-x', workspaceRoot: ws, query: 'q', maxChars: 4000 }, llm as never,
    );
    expect(maxActive.v).toBeLessThanOrEqual(3);
    expect(maxActive.v).toBeGreaterThan(1); // really concurrent, pool > 1
    expect(llm.chat).toHaveBeenCalledTimes(10);
    expect(r.usedIds).toHaveLength(10);
    expect(r.usedIds).toEqual([...r.usedIds].sort((a, b) => a - b)); // index order kept
    expect(r.text).toContain('SELECTED entry 9');
  });
});
