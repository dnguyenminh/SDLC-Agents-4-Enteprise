/**
 * SA4E-445 fix #4b — a worker result must never vanish silently.
 *
 * UAT 2026-11-26: a worker whose reply carried no structured finding (pure
 * narration) produced NO index row at all — the scope disappeared and the
 * coordinator had nothing to recall or to report.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ingestWorkerFindings, formatFindingsIndex, GAP_NO_STRUCTURED_FINDING } from '../worker-findings-kb.js';
import { setWorkerFindingsKb } from '../worker-findings-kb-port.js';
import { readWorkerFindingsIndex } from '../../session-host/worker-findings-index.js';

const META = { sessionId: 'tab-gap', role: 'security-agent', scope: 'security-agent → backend/src', round: 1, verifier: false };

/** Fake KB — mem_ingest returns a sequential id like the backend. */
function fakeKb() {
  let next = 20;
  return {
    callTool: vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name !== 'mem_ingest') return '';
      return `Knowledge entry created: id=${++next}, type=WORKER_FINDING`;
    }),
  };
}

describe('SA4E-445 fix #4b — the GAP row', () => {
  let ws: string;
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-gap-')); });
  afterEach(() => { setWorkerFindingsKb(undefined); fs.rmSync(ws, { recursive: true, force: true }); });

  it('keeps a narration-only result as an explicit GAP row (never silent)', async () => {
    setWorkerFindingsKb(fakeKb());
    const entry = await ingestWorkerFindings(META, ws, 'Tôi sẽ bắt đầu phân tích vùng backend/src.');
    expect(entry).not.toBeNull();
    expect(entry!.error).toBe(GAP_NO_STRUCTURED_FINDING);
    const rows = readWorkerFindingsIndex(META.sessionId, ws);
    expect(rows).toHaveLength(1);
    expect(formatFindingsIndex(rows)).toContain('GAP');
  });

  it('stores a real finding WITHOUT a gap flag', async () => {
    setWorkerFindingsKb(fakeKb());
    const entry = await ingestWorkerFindings(META, ws, 'backend/src/admin/routes/user.router.ts:10 — unbounded page size');
    expect(entry!.kbId).not.toBeNull();
    expect(entry!.error).toBeUndefined();
    expect(formatFindingsIndex([entry!])).not.toContain('GAP');
  });

  it('reports a KB failure as before (the row is never dropped)', async () => {
    setWorkerFindingsKb({ callTool: vi.fn(async () => { throw new Error('backend down'); }) });
    const entry = await ingestWorkerFindings(META, ws, 'backend/src/x.ts:10 — a real finding');
    expect(entry).toMatchObject({ kbId: null, error: 'backend down' });
    expect(readWorkerFindingsIndex(META.sessionId, ws)).toHaveLength(1);
  });
});
