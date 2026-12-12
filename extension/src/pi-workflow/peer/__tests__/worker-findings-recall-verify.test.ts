/**
 * SA4E-445 Bug #5 — worker_findings_recall must carry the SYSTEM verification
 * verdict (`verified` per KB id) and surface round mismatches as ROUND CONFLICT,
 * so a coordinator can never label a hallucinated citation [CONFIRMED].
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ingestWorkerFindings } from '../worker-findings-kb.js';
import { recallWorkerFindings } from '../worker-findings-recall.js';
import { setWorkerFindingsKb } from '../worker-findings-kb-port.js';

const META = { sessionId: 'tab-x', role: 'dev-agent', scope: 'sec → backend', round: 1, verifier: false };

/** Fake KB: mem_ingest → sequential ids; mem_get → stored content. */
function fakeKb() {
  const store = new Map<number, string>();
  let next = 10;
  const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === 'mem_ingest') {
      store.set(++next, String(args.content));
      return `Knowledge entry created: id=${next}, type=WORKER_FINDING`;
    }
    if (name === 'mem_get') return `#${args.id} [WORKER_FINDING]\n${store.get(Number(args.id)) ?? ''}`;
    return '';
  });
  return { callTool, store };
}

const recall = (ws: string) => recallWorkerFindings({ sessionId: 'tab-x', workspaceRoot: ws, query: 'bugs', maxChars: 4000 });

describe('worker_findings_recall — system verification (Bug #5)', () => {
  let ws: string;
  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-verify-'));
    setWorkerFindingsKb(fakeKb());
  });
  afterEach(() => { setWorkerFindingsKb(undefined); fs.rmSync(ws, { recursive: true, force: true }); });

  it('returns verified:false + an UNVERIFIED marker for a citation missing from the workspace', async () => {
    await ingestWorkerFindings(META, ws, 'Critical: `backend/src/server/index.ts:192` bypass via `getAdminToken()`.');
    const r = await recall(ws);
    expect(r.verified[11]).toBe(false);
    expect(r.text).toContain('[SYSTEM-CHECK UNVERIFIED — not found: backend/src/server/index.ts');
    expect(r.usedIds).toEqual([11]);
  });

  it('returns verified:true + a VERIFIED marker when the cited file and symbol really exist', async () => {
    fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'src', 'real.ts'), 'export function realGuard(): number { return 1; }\n');
    await ingestWorkerFindings(META, ws, 'Hardened: `src/real.ts` defines `realGuard()`.');
    const r = await recall(ws);
    expect(r.verified[11]).toBe(true);
    expect(r.text).toContain('[SYSTEM-CHECK VERIFIED — cited file/symbol exists in the workspace]');
  });

  it('marks a finding with nothing to cite as unverified (never silently trusted)', async () => {
    await ingestWorkerFindings(META, ws, 'Worker wrote prose only, no file or symbol.');
    const r = await recall(ws);
    expect(r.verified[11]).toBe(false);
    expect(r.text).toContain('[SYSTEM-CHECK UNVERIFIED — no file:symbol citation to check]');
  });

  it('prepends a ROUND CONFLICT when two rounds of one scope share no citation', async () => {
    await ingestWorkerFindings(META, ws, 'Broken: `src/a.ts` — `alphaHelper()` never awaits.');
    await ingestWorkerFindings({ ...META, scope: 'sec → backend (verify)', round: 2, verifier: true },
      ws, 'Clean: `src/b.ts` — `betaHelper()` is fine.');
    const r = await recall(ws);
    expect(r.roundConflicts).toHaveLength(1);
    expect(r.roundConflicts[0]).toContain('ROUND CONFLICT');
    expect(r.text.indexOf('ROUND CONFLICT')).toBe(0);
    expect(r.text).toContain('do NOT treat one round as superseding the other');
    expect(r.verified).toEqual({ 11: false, 12: false });
  });

  it('reports no conflict when the verify round re-cites the same file', async () => {
    await ingestWorkerFindings(META, ws, 'Broken: `src/a.ts` — `alphaHelper()` never awaits.');
    await ingestWorkerFindings({ ...META, scope: 'sec → backend (verify)', round: 2, verifier: true },
      ws, 'Still broken: `src/a.ts` — `alphaHelper()` still never awaits.');
    const r = await recall(ws);
    expect(r.roundConflicts).toEqual([]);
    expect(r.text).not.toContain('ROUND CONFLICT');
  });

  it('exposes empty verification state when nothing is stored', async () => {
    const r = await recallWorkerFindings({ sessionId: 'tab-none', workspaceRoot: ws, query: 'q', maxChars: 500 });
    expect(r.verified).toEqual({});
    expect(r.roundConflicts).toEqual([]);
    expect(r.text).toBe('No stored worker findings for this session.');
  });
});
