/**
 * SA4E-454 dot 8.7.2 — the THREE P2 polish guards before the Go-Live RC 1.56.0
 * (session `1ce0fbc2` passed 0 P0 / 0 P1; only these 3 quality nits remained):
 * (1) a Doer + Verifier finding the SAME defect dedup to ONE canonical record,
 * (2) a clean `FINDINGS: 0` scope that read real files is NOT demoted to GAP by
 * an incidental file mention in its explanation, (3) the compact-coordinator
 * window falls back to the model catalog when the probe has not run yet.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  appendVerifiedFinding, readVerifiedFindings, verifiedFindingsCount, matchesWorkerTab,
} from '../peer/verified-findings-store';
import { acceptedFindings } from '../peer/worker-thinking-cap';
import { entryError } from '../peer/worker-findings-kb-index-entry';
import { resolvePromptParts } from '../session-host/create-host-context';
import { buildSmallTierCoordinatorPrompt } from '../peer/small-tier-coordinator-prompt';
import type { VerifiedFindingRecord } from '../peer/models/structured-finding';

const workspaces: string[] = [];
beforeEach(() => { /* per-test workspace */ });
afterEach(() => { for (const w of workspaces.splice(0)) fs.rmSync(w, { recursive: true, force: true }); });
const tmpWs = (): string => { const w = fs.mkdtempSync(path.join(os.tmpdir(), 'd872-')); workspaces.push(w); return w; };

const record = (over: Partial<VerifiedFindingRecord>): VerifiedFindingRecord => ({
  file_path: 'ext/ai-context-commands.ts', start_line: 79, end_line: 81, quoted_code: 'const x = 1;',
  severity: 'HIGH', symptom: 'the highlight jumps lines on every keystroke', root_cause: 'offset read before clamp',
  id: 'F-01', workerTabId: 'doer-tab', role: 'dev-agent', scope: 'ext', round: 1,
  verifiedAt: '2026-12-17T00:00:00.000Z', ...over,
} as VerifiedFindingRecord);

describe('Muc 1 — Doer + Verifier of the SAME defect dedup to ONE canonical record', () => {
  it('Verifier R2 (80-80) merges into Doer R1 (79-81): 1 record, round 2, confirmedByTabIds', () => {
    const ws = tmpWs(); const sid = 'coord';
    appendVerifiedFinding(sid, ws, record({ id: 'F-01', workerTabId: 'doer-tab', round: 1 }));
    const merged = appendVerifiedFinding(sid, ws, record({
      id: 'F-02', workerTabId: 'verifier-tab', start_line: 80, end_line: 80, round: 2, verifiedAt: '2026-12-17T01:00:00.000Z',
    }));
    const all = readVerifiedFindings(sid, ws);
    expect(all).toHaveLength(1);
    expect(all[0].id).toBe('F-01'); // the canonical id — no phantom F-02
    expect(all[0].round).toBe(2);
    expect(all[0].confirmedByTabIds).toEqual(['verifier-tab']);
    expect(merged?.id).toBe('F-01'); // the Verifier receives the canonical record
    expect(verifiedFindingsCount(sid, ws, 'doer-tab')).toBe(1);
    expect(verifiedFindingsCount(sid, ws, 'verifier-tab')).toBe(1);
  });

  it('acceptedFindings shows F-01 to the Doer AND the Verifier, not to a 3rd worker (EE2)', () => {
    const ws = tmpWs(); const sid = 'coord';
    appendVerifiedFinding(sid, ws, record({ id: 'F-01', workerTabId: 'doer-tab' }));
    appendVerifiedFinding(sid, ws, record({ id: 'F-02', workerTabId: 'verifier-tab', start_line: 80, end_line: 80, round: 2 }));
    expect(acceptedFindings(sid, ws, 'doer-tab').map((f) => f.id)).toEqual(['F-01']);
    expect(acceptedFindings(sid, ws, 'verifier-tab').map((f) => f.id)).toEqual(['F-01']);
    expect(acceptedFindings(sid, ws, 'other-tab')).toHaveLength(0); // EE2 isolation
    expect(matchesWorkerTab(readVerifiedFindings(sid, ws)[0]!, 'verifier-tab')).toBe(true);
  });

  it('same worker twice ⇒ dedup (undefined); two FAR-AWAY defects stay separate (F-01, F-02)', () => {
    const ws = tmpWs(); const sid = 'coord';
    appendVerifiedFinding(sid, ws, record({ id: 'F-01', workerTabId: 'doer-tab' }));
    expect(appendVerifiedFinding(sid, ws, record({ id: 'F-01', workerTabId: 'doer-tab' }))).toBeUndefined();
    appendVerifiedFinding(sid, ws, record({ id: 'F-02', workerTabId: 'doer-tab', start_line: 10, end_line: 12 }));
    expect(readVerifiedFindings(sid, ws).map((f) => f.id)).toEqual(['F-01', 'F-02']); // line 10 vs 79 — distinct
  });
});

describe('Muc 2 — a clean FINDINGS: 0 scope is NOT demoted to GAP by an incidental mention', () => {
  it('declared 0 + read ≥1 file + incidental config/index.ts ⇒ undefined (not GAP)', () => {
    const read = [{ file: 'backend/src/index.ts', found: true }];
    expect(entryError('index.ts is safe; config/index.ts:120 unrelated', 0, read, ['config/index.ts'])).toBeUndefined();
  });

  it('regression: declared 1 + unread citation ⇒ GAP; declared 0 + nothing read ⇒ 0-read GAP', () => {
    const read = [{ file: 'backend/src/index.ts', found: true }];
    expect(entryError('t', 1, read, ['config/index.ts']))
      .toBe('GAP — cited files not in ledger: config/index.ts');
    expect(entryError('t', 0, [{ file: 'backend/src/index.ts', found: false }], []))
      .toBe('GAP — no files read this session');
  });
});

describe('Muc 3 — the compact-coordinator window falls back to the model catalog', () => {
  it('nCtxDetected undefined but model.contextWindow 17664/32768 ⇒ slim prompt; 128000 ⇒ full', async () => {
    const slim17 = await resolvePromptParts({ workspaceRoot: '/ws', role: undefined, isPeerWorker: false } as never, { contextWindow: 17664 });
    expect(slim17.workspacePrompt).toBe(buildSmallTierCoordinatorPrompt('/ws', undefined));
    expect(slim17.tierPersona).toBeUndefined();
    const slim32 = await resolvePromptParts({ workspaceRoot: '/ws', role: undefined, isPeerWorker: false } as never, { contextWindow: 32768 });
    expect(slim32.workspacePrompt).toBe(buildSmallTierCoordinatorPrompt('/ws', undefined));
    const big = await resolvePromptParts({ workspaceRoot: '/ws', role: undefined, isPeerWorker: false } as never, { contextWindow: 128000 });
    expect(big.workspacePrompt).not.toBe(buildSmallTierCoordinatorPrompt('/ws', undefined));
  });
});
