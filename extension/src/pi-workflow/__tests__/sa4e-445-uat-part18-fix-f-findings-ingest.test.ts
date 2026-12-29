/**
 * SA4E-445 LANE F — K2 + JJ26 + Q3 + K1 AC#2 (blueprint UAT-FOLLOWUP-FIX-BLUEPRINT).
 * K2: code fences stripped ONLY from raw-thinking/incomplete synthesis; recall of a
 *     raw-thinking entry returns a short notice, never the monologue.
 * JJ26: deterministic verifyFinding (<250ms, SA4E-445 KK11) result is appended to the
 *     stored KB text and a failed disk check sets the index error.
 * Q3: storeWorkerFindings loads the WORKER's own evidence ledger (key = workerTabId,
 *     via verifiedReadFilesWithRanges) and downgrades/labels citations of unread files.
 * K1 AC#2: an [INCOMPLETE SYNTHESIS report gets error 'GAP — synthesis truncated
 *     after reading N files' (N from the FILES READ line) ⇒ scopeStatus GAP.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ingestWorkerFindings } from '../peer/worker-findings-kb-ingest.js';
import { storeWorkerFindings } from '../peer/worker-findings-store.js';
import { recallWorkerFindings } from '../peer/worker-findings-recall.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import { verifyFinding } from '../peer/finding-verify.js';
import { synthesisTruncatedError } from '../peer/worker-findings-kb-index-entry.js';
import { workerLedgerEntries } from '../peer/worker-findings-ledger-entries.js';
import { scopeStatus } from '../peer/worker-findings-status.js';
import { UNSTRUCTURED_THINKING_HEADER } from '../peer/worker-thinking-fallback.js';
import type { WorkerFindingMeta } from '../session-host/worker-findings-types.js';

const META: WorkerFindingMeta = {
  sessionId: 'tab-f', role: 'dev-agent', scope: 'dev → src', round: 1, verifier: false, verifiedCount: 0,
};
const NOTICE = '[UNSTRUCTURED THINKING FALLBACK — not a finding; do NOT cite]';
const RAW_THINKING = `${UNSTRUCTURED_THINKING_HEADER}\nworker monologue about deps\n\`\`\`ts\nexport const NegotiatorDeps = { a: 1 };\n\`\`\`\nmore monologue`;

/** Fake KB: mem_ingest stores content + returns a sequential id (no real network). */
function fakeKb(fail = false) {
  const store = new Map<number, string>();
  let next = 100;
  const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === 'mem_ingest') {
      if (fail) throw new Error('backend down');
      store.set(++next, String(args.content));
      return `Knowledge entry created: id=${next}, type=WORKER_FINDING`;
    }
    if (name === 'mem_get') return `#${args.id} [WORKER_FINDING]\n${store.get(Number(args.id)) ?? ''}`;
    return '';
  });
  return { callTool, store };
}

/** Write a schema-valid evidence ledger for one worker tab (models/evidence-ledger.ts). */
function writeLedger(ws: string, workerTabId: string, files: Array<{ file: string; found: boolean }>): void {
  const dir = path.join(ws, '.code-intel', 'sessions', workerTabId);
  fs.mkdirSync(dir, { recursive: true });
  const entries = files.map((f, i) => ({
    id: `e${i}`, tool: 'read', kind: 'file-read', args: { path: f.file },
    file: f.file, lineStart: 1, lineEnd: 10, symbols: [], found: f.found, at: '2026-12-03T00:00:00.000Z',
  }));
  fs.writeFileSync(path.join(dir, 'evidence-ledger.json'), JSON.stringify({
    version: 1, sessionId: workerTabId, workspaceRoot: ws,
    updatedAt: '2026-12-03T00:00:00.000Z', entries, cursor: { findings: [], activeId: null },
  }));
}

let ws = '';
beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-f-')); });
// SA4E-445 KK11: the guard keeps a FAILED `beforeEach` from wiping
// `undefined` (the cleanup must never throw over the real failure).
afterEach(() => { setWorkerFindingsKb(undefined); if (ws) fs.rmSync(ws, { recursive: true, force: true }); });

const kbContent = (kb: ReturnType<typeof fakeKb>, id: number) => kb.store.get(id) ?? '';
const recall = (sessionId: string) => recallWorkerFindings({ sessionId, workspaceRoot: ws, query: 'bugs crash', maxChars: 2000 });

describe('LANE F K2 — code fences stripped only from raw-thinking', () => {
  it('raw-thinking: KB content + local copy never contain the fabricated code; kbId kept; GAP error', async () => {
    const kb = fakeKb(); setWorkerFindingsKb(kb);
    const e = await ingestWorkerFindings(META, ws, RAW_THINKING);
    expect(e).not.toBeNull();
    expect(e!.kbId).not.toBeNull(); // kbId===null stays reserved for KB outage (X3)
    expect(e!.error).toMatch(/GAP/);
    expect(kbContent(kb, e!.kbId!)).not.toContain('export const NegotiatorDeps');
    expect(kbContent(kb, e!.kbId!)).toContain('[code block omitted — unverified thinking]');
    const local = fs.readFileSync(e!.localPath!, 'utf8');
    expect(local).not.toContain('export const NegotiatorDeps');
    expect(local).toContain(UNSTRUCTURED_THINKING_HEADER);
  });

  it('structured FINDINGS report keeps its code fence verbatim (AC#3, no regression)', async () => {
    const kb = fakeKb(); setWorkerFindingsKb(kb);
    const e = await ingestWorkerFindings(META, ws, 'FINDINGS: 1\n- bug at a.ts:1\n```ts\nconst x = 1;\n```');
    const content = kbContent(kb, e!.kbId!);
    expect(content).toContain('```');
    expect(content).toContain('const x = 1');
    expect(content).not.toContain('[code block omitted');
  });

  it('recall of a raw-thinking entry returns the short notice (KB path AND local-copy path)', async () => {
    const kb = fakeKb(); setWorkerFindingsKb(kb);
    await ingestWorkerFindings({ ...META, sessionId: 'tab-f-kb' }, ws, RAW_THINKING);
    const rKb = await recall('tab-f-kb');
    expect(rKb.text).toContain(NOTICE);
    expect(rKb.text).not.toContain('NegotiatorDeps');
    expect(rKb.text).not.toContain('monologue');
    setWorkerFindingsKb(fakeKb(true)); // KB outage ⇒ kbId null ⇒ local copy
    const e = await ingestWorkerFindings({ ...META, sessionId: 'tab-f-local' }, ws, RAW_THINKING);
    expect(e!.kbId).toBeNull();
    setWorkerFindingsKb(fakeKb());
    const rLocal = await recall('tab-f-local');
    expect(rLocal.text).toContain(NOTICE);
    expect(rLocal.text).not.toContain('NegotiatorDeps');
  });

  it('recall of a structured entry returns the full content (no regression)', async () => {
    const kb = fakeKb(); setWorkerFindingsKb(kb);
    await ingestWorkerFindings({ ...META, sessionId: 'tab-f-full' }, ws, 'FINDINGS: 1\n- Found: a.ts:1 — crash');
    const r = await recall('tab-f-full');
    expect(r.text).toContain('FINDINGS: 1');
    expect(r.text).toContain('a.ts:1 — crash');
    expect(r.text).not.toContain(NOTICE);
  });
});

describe('LANE F JJ26 — deterministic verify marker in KB + index error', () => {
  it('declared=1, verifiedCount=0, citation fails disk check <250ms ⇒ [SYSTEM-CHECK UNVERIFIED] + error', async () => {
    const kb = fakeKb(); setWorkerFindingsKb(kb);
    const report = 'FINDINGS: 1\n- Found: ghost/none.ts:10 — hallucinated';
    // SA4E-445 KK11: a monotonic clock + a sane 250ms budget for a disk-only check (the old
    // `<5ms` bound measured the Windows NTFS scheduler — 25-31ms observed — and flaked).
    const t0 = performance.now();
    const v = verifyFinding(report, ws);
    expect(performance.now() - t0).toBeLessThan(250);
    expect(v.verified).toBe(false);
    const e = await ingestWorkerFindings(META, ws, report);
    expect(kbContent(kb, e!.kbId!)).toContain('[SYSTEM-CHECK UNVERIFIED');
    expect(e!.error).toContain('unverified citation failed disk check');
    expect(e!.systemCheck).toContain('[SYSTEM-CHECK UNVERIFIED');
  });
});

describe('LANE F Q3 — report cross-checked against the worker evidence ledger', () => {
  it('claim citing an unread file is downgraded + named in error; cited READ file untouched', async () => {
    fs.writeFileSync(path.join(ws, 'a.ts'), 'line\n'.repeat(10));
    writeLedger(ws, 'worker-1', [{ file: 'a.ts', found: true }]);
    const kb = fakeKb(); setWorkerFindingsKb(kb);
    const report = 'FINDINGS: 1\n### Finding #1 — CONFIRMED\n- Evidence: a.ts:1 and b.ts:5\n- Verdict: CONFIRMED';
    const e = await storeWorkerFindings('tab-f6', ws, { round: 1 }, 'dev-agent', 'dev → src', report, 'worker-1');
    expect(e!.error).toContain('b.ts');
    expect(e!.error).toContain('not in ledger');
    const content = kbContent(kb, e!.kbId!);
    expect(content).toContain('[SYSTEM-CHECK: not read this session]');
    expect(content).toContain('UNVERIFIED (system-check failed');
    expect(content).toContain('a.ts:1');
    const e2 = await storeWorkerFindings('tab-f6', ws, { round: 1 }, 'dev-agent', 'dev → src 2',
      'FINDINGS: 1\n- Fixed: a.ts:2 — ok', 'worker-1');
    expect(e2!.error).toBeUndefined();
    expect(kbContent(kb, e2!.kbId!)).not.toContain('not read this session');
  });

  it('scope sentence citing an unread file gets the label inline; original text kept (JJ16/X4)', async () => {
    fs.writeFileSync(path.join(ws, 'a.ts'), 'line\n'.repeat(10));
    writeLedger(ws, 'worker-7', [{ file: 'a.ts', found: true }]);
    const kb = fakeKb(); setWorkerFindingsKb(kb);
    const report = 'FINDINGS: 0\nAfter reading a.ts:1 and b.ts:5, nothing found.';
    const e = await storeWorkerFindings('tab-f7', ws, { round: 1 }, 'dev-agent', 'dev → src', report, 'worker-7');
    const content = kbContent(kb, e!.kbId!);
    expect(content).toContain('[SYSTEM-CHECK: not read this session]');
    expect(content).toContain('After reading a.ts:1 and b.ts'); // original wording kept
    expect(content).toContain('nothing found');
    // dot 8.7.2 Muc 2: a CLEAN `FINDINGS: 0` scope is NOT demoted to a GAP by an incidental unread
    // citation (transparency = the `.md` label above); a DECLARED defect still GAPs (regression below).
    expect(e!.error ?? '').not.toContain('cited files not in ledger');
  });

  it('no ledger ⇒ fail-open null, no crash, no not-in-ledger error', async () => {
    expect(workerLedgerEntries('no-such-worker', ws)).toBeNull();
    const kb = fakeKb(); setWorkerFindingsKb(kb);
    const e = await storeWorkerFindings('tab-f8', ws, { round: 1 }, 'dev-agent', 's', 'FINDINGS: 1\n- b.ts:5 — x', 'no-such-worker');
    expect(e).not.toBeNull();
    expect(e!.kbId).not.toBeNull();
    expect(e!.error ?? '').not.toContain('not in ledger');
  });
});

describe('LANE F K1 AC#2 — INCOMPLETE SYNTHESIS ⇒ GAP error + scopeStatus GAP', () => {
  it('error = GAP — synthesis truncated after reading N files; scopeStatus = GAP', async () => {
    const kb = fakeKb(); setWorkerFindingsKb(kb);
    const report = '[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]\n'
      + 'FILES READ (verified on disk): a.ts (lines 1-58/58), b.ts (lines 1-42/42) (2 files)';
    const e = await ingestWorkerFindings(META, ws, report);
    expect(e!.error).toContain('GAP — synthesis truncated after reading 2 files');
    expect(scopeStatus(e!, [e!])).toBe('GAP');
    expect(synthesisTruncatedError('[INCOMPLETE SYNTHESIS — x]\nno files line'))
      .toBe('GAP — synthesis truncated after reading 0 files');
  });

  it('a normal FINDINGS report never gets the synthesis-truncated error (regression)', async () => {
    const kb = fakeKb(); setWorkerFindingsKb(kb);
    const e = await ingestWorkerFindings(META, ws, 'FINDINGS: 1\n- a.ts:1 — bug');
    expect(e!.error ?? '').not.toContain('synthesis truncated');
  });
});
