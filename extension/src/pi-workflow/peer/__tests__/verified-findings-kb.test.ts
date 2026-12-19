/**
 * B1 Phase 2 (SA4E-449) — verified findings ↔ KB bridge.
 * The mirror is fire-and-forget (a KB outage never breaks verification) and
 * the purge is scoped by type + session source prefix (sibling sessions safe).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  VERIFIED_FINDING_KB_TYPE,
  VERIFIED_FINDINGS_SOURCE,
  verifiedFindingKbSource,
  verifiedFindingIngestArgs,
  mirrorVerifiedFindingToKb,
  parseKbIds,
  purgeVerifiedFindingsFromKb,
} from '../verified-findings-kb.js';
import { setWorkerFindingsKb } from '../worker-findings-kb-port.js';
import type { VerifiedFindingRecord } from '../models/structured-finding.js';

const RECORD: VerifiedFindingRecord = {
  id: 'F-01',
  file_path: 'backend/src/admin/db/core.ts',
  start_line: 10,
  end_line: 12,
  quoted_code: 'const db = getDbAdapter();',
  severity: 'HIGH',
  symptom: 'Adapter race on concurrent writes to the shared pool',
  root_cause: 'Two adapters share one pool without a write lock',
  workerTabId: 'worker-1',
  role: 'dev-agent',
  scope: 'backend/src/admin',
  round: 2,
  verifiedAt: '2026-12-19T00:00:00.000Z',
};

const callTool = vi.fn(async () => 'ok');
const kb = () => ({ callTool });

afterEach(() => {
  setWorkerFindingsKb(undefined);
  callTool.mockClear();
  vi.clearAllMocks();
});

describe('B1 Phase 2 — verified findings KB source/args', () => {
  it('source is session-scoped and unique per finding id', () => {
    expect(verifiedFindingKbSource('ses-1', RECORD)).toBe('verified-findings/ses-1/F-01');
    expect(VERIFIED_FINDINGS_SOURCE).toBe('verified-findings');
    expect(VERIFIED_FINDING_KB_TYPE).toBe('VERIFIED_FINDING');
  });

  it('ingest args carry type, unique source, session tag and sessionId in summary', () => {
    const args = verifiedFindingIngestArgs('ses-1', RECORD);
    expect(args.type).toBe('VERIFIED_FINDING');
    expect(args.scope).toBe('PROJECT');
    expect(args.source).toBe('verified-findings/ses-1/F-01');
    expect(args.tags).toBe('verified-findings,ses-1,dev-agent,round-2');
    expect(String(args.summary)).toContain('session ses-1');
    expect(JSON.parse(String(args.content)).id).toBe('F-01');
  });
});

describe('B1 Phase 2 — mirrorVerifiedFindingToKb (fire-and-forget)', () => {
  it('mirrors via mem_ingest on the registered port', async () => {
    setWorkerFindingsKb(kb());
    mirrorVerifiedFindingToKb('ses-1', RECORD);
    await vi.waitFor(() => {
      expect(callTool).toHaveBeenCalledWith('mem_ingest', expect.objectContaining({
        type: 'VERIFIED_FINDING',
        source: 'verified-findings/ses-1/F-01',
      }));
    });
  });

  it('is a no-op without a registered port (fail-open)', () => {
    expect(() => mirrorVerifiedFindingToKb('ses-1', RECORD)).not.toThrow();
    expect(callTool).not.toHaveBeenCalled();
  });

  it('swallows KB failures (verification must never break)', async () => {
    setWorkerFindingsKb({ callTool: vi.fn(async () => { throw new Error('fetch failed'); }) });
    expect(() => mirrorVerifiedFindingToKb('ses-1', RECORD)).not.toThrow();
    await new Promise((r) => setTimeout(r, 10));
  });
});

describe('B1 Phase 2 — purgeVerifiedFindingsFromKb (session prefix cleanup)', () => {
  const SEARCH_RESULT = [
    'Found 2 results:',
    '  ID: 11 | Tier: WORKING | Scope: PROJECT | Source: verified-findings/ses-1/F-01',
    '  ID: 12 | Tier: WORKING | Scope: PROJECT | Source: verified-findings/ses-1/F-02',
  ].join('\n');

  it('lists by session source prefix and deletes every returned id', async () => {
    callTool.mockImplementation(async (name: string) => (name === 'mem_search' ? SEARCH_RESULT : 'ok'));
    setWorkerFindingsKb(kb());

    const deleted = await purgeVerifiedFindingsFromKb('ses-1');

    expect(callTool).toHaveBeenCalledWith('mem_search', expect.objectContaining({
      type: 'VERIFIED_FINDING',
      source_prefix: 'verified-findings/ses-1/',
    }));
    expect(callTool).toHaveBeenCalledWith('mem_delete', { id: 11 });
    expect(callTool).toHaveBeenCalledWith('mem_delete', { id: 12 });
    expect(deleted).toBe(2);
  });

  it('prefers the passed bridge over the registered port', async () => {
    callTool.mockImplementation(async (name: string) => (name === 'mem_search' ? SEARCH_RESULT : 'ok'));
    setWorkerFindingsKb(undefined);

    const deleted = await purgeVerifiedFindingsFromKb('ses-1', { callTool });

    expect(deleted).toBe(2);
  });

  it('returns 0 without any caller (no port, no bridge)', async () => {
    expect(await purgeVerifiedFindingsFromKb('ses-1')).toBe(0);
    expect(callTool).not.toHaveBeenCalled();
  });

  it('returns 0 when the KB list fails (best-effort, no throw)', async () => {
    callTool.mockImplementation(async () => { throw new Error('ECONNRESET'); });
    setWorkerFindingsKb(kb());
    expect(await purgeVerifiedFindingsFromKb('ses-1')).toBe(0);
  });
});

describe('B1 Phase 2 — parseKbIds', () => {
  it('extracts ids from a mem_search output and tolerates empty output', () => {
    expect(parseKbIds('  ID: 7 | Tier: WORKING\n  ID: 42 | Tier: EPISODIC')).toEqual([7, 42]);
    expect(parseKbIds('No knowledge found for "ses-1"')).toEqual([]);
  });
});
