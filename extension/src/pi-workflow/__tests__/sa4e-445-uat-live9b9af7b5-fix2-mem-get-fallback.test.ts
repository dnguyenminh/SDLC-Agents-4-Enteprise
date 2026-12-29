/**
 * SA4E-445 live `9b9af7b5` (P0) — REPLAY of the KB OUTAGE during recall.
 *
 * THE MEASURED DEFECT: at 13:54Z the backend KB answered
 * `TypeError: fetch failed` ⇒ `loadBody` THREW for every entry ⇒ the recall
 * returned `NO RELEVANT FINDINGS` + `recall failed` for all 12 turns (the
 * coordinator burned its budget and panicked a helper worker) — while the 13
 * report `.md` files sat intact on disk at `e.localPath`.
 *
 * THE FIX: `mem_get` is wrapped in a try/catch — a THROW (or an unusable
 * body) falls back to the LOCAL COPY, which is cached too (the failing KB is
 * not called again). Only when BOTH fail is the entry a gap.
 */
import { describe, expect, it, vi, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { recallWorkerFindings } from '../peer/worker-findings-recall.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';

/** The session of the live run. */
const SESSION = 'tab-live';
/** The KB id of the lost entry of the live run. */
const KB_ID = 653498;

/** The report body the live worker wrote (the local copy on disk). */
const REPORT = [
  'FINDING F-01: `src/real.ts:1` — `realGuard()` misses the null check.',
  'FINDING F-02: `src/real.ts:2` — `realGuard()` returns 0 for an empty list.',
].join('\n');

/** A KB whose mem_get is DOWN (the live 13:54Z outage). */
function brokenKb() {
  return {
    callTool: vi.fn(async (name: string) => {
      if (name === 'mem_get') throw new TypeError('fetch failed');
      return '';
    }),
  };
}

/** Write the index row + the local copy of the lost entry. */
function seedEntry(ws: string): string {
  const dir = path.join(ws, '.code-intel', 'sessions', SESSION, 'findings');
  fs.mkdirSync(dir, { recursive: true });
  const localPath = path.join(dir, 'findings-r1-653498.md');
  fs.writeFileSync(localPath, REPORT, 'utf8');
  fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'src', 'real.ts'), 'export function realGuard(): number {\n  return 1;\n}\n', 'utf8');
  const index = path.join(ws, '.code-intel', 'sessions', SESSION, 'worker-findings-index.json');
  fs.writeFileSync(index, JSON.stringify({
    entries: [{
      kbId: KB_ID, role: 'dev-agent', scope: 'dev-agent → backend', round: 1,
      verifier: false, chars: REPORT.length, createdAt: '2026-12-05T13:00:00.000Z',
      localPath, verifiedCount: 2, taskKbId: null,
    }],
  }), 'utf8');
  return localPath;
}

/** A fresh workspace with the lost entry seeded. */
function seedWorkspace(): string {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-kb-outage-'));
  seedEntry(ws);
  return ws;
}

describe('bug 2 — a KB outage never loses a report', () => {
  afterEach(() => { setWorkerFindingsKb(undefined); });

  it('the recall returns the LOCAL COPY when mem_get throws', async () => {
    const ws = seedWorkspace();
    setWorkerFindingsKb(brokenKb());
    const r = await recallWorkerFindings({ sessionId: SESSION, workspaceRoot: ws, query: 'null check', maxChars: 4000 });
    expect(r.text).toContain('realGuard()');
    expect(r.text).not.toContain('RECALL ERROR');
    expect(r.text).not.toContain('NO RELEVANT FINDINGS');
    fs.rmSync(ws, { recursive: true, force: true });
  });

  it('the fallback entry is CACHED — the dead KB is not called again', async () => {
    const ws = seedWorkspace();
    const kb = brokenKb();
    setWorkerFindingsKb(kb);
    const req = { sessionId: SESSION, workspaceRoot: ws, query: 'null check', maxChars: 4000 };
    await recallWorkerFindings(req);
    const first = kb.callTool.mock.calls.length;
    await recallWorkerFindings(req);
    expect(kb.callTool.mock.calls.length).toBe(first);
    fs.rmSync(ws, { recursive: true, force: true });
  });

  it('the recall still reports the SYSTEM verdict of the local body', async () => {
    const ws = seedWorkspace();
    setWorkerFindingsKb(brokenKb());
    const r = await recallWorkerFindings({ sessionId: SESSION, workspaceRoot: ws, query: 'null check', maxChars: 4000 });
    expect(r.verified[KB_ID]).toBe(true);
    expect(r.usedIds).toEqual([KB_ID]);
    fs.rmSync(ws, { recursive: true, force: true });
  });
});
