/**
 * SA4E-454 dot 8.5.2 — Muc 2 + 3 + 4: the severity-fidelity formats of the REAL
 * `dfbfb54d` block (bold `**Severity:**` + heading parenthetical + File BELOW
 * the heading), the scope-family verifier lookup, and the negation window.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { claimedSeverityOf, downgradeSeverityFidelity } from '../report-severity-fidelity.js';
import { refutedBanner } from '../recall-refuted-banner.js';
import { demoteUnanchoredVerdict } from '../report-verdict-anchor.js';
import { appendWorkerFindingsIndex } from '../../session-host/worker-findings-index.js';
import { appendVerifiedFinding } from '../verified-findings-store.js';
import type { WorkerFindingIndexEntry } from '../../session-host/worker-findings-types.js';
import type { VerifiedFindingRecord } from '../models/structured-finding.js';

/** The VERBATIM `dfbfb54d` block (no invented 🔴 on the Severity line). */
const DF_BFB54D_BLOCK = [
  '### 🔴 Lỗi #1 (HIGH — crash runtime)',
  '- **File:** `extension/src/ai-context-commands.ts:50-52`',
  '- **Severity:** HIGH',
  '- **Source:** [#658939] (verify, QUOTE-MATCHED → CONFIRMED)',
  '',
].join('\n');

describe('SA4E-454 dot 8.5.2 Muc 2 — the REAL dfbfb54d severity formats', () => {
  let ws: string;
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'd852-sev-')); });
  afterEach(() => fs.rmSync(ws, { recursive: true, force: true }));

  const seed = (severity: 'LOW' | 'HIGH'): void => {
    appendVerifiedFinding('tab-d', ws, {
      file_path: 'extension/src/ai-context-commands.ts', start_line: 50, end_line: 52,
      quoted_code: 'const offset = compute();', severity,
      symptom: 'highlight jumps lines', root_cause: 'offset read before clamp',
      id: 'F-01', workerTabId: 'w1', role: 'dev-agent', scope: 'extension/src', round: 1,
      verifiedAt: new Date().toISOString(),
    } as never as VerifiedFindingRecord);
  };

  it('claimedSeverityOf: bold **Severity:** HIGH + heading parenthetical both resolve', () => {
    expect(claimedSeverityOf('- **Severity:** HIGH')?.name).toBe('HIGH');
    expect(claimedSeverityOf('### 🔴 Lỗi #1 (HIGH — crash runtime)')?.name).toBe('HIGH');
    expect(claimedSeverityOf('- **Severity:** LOW')?.name).toBe('LOW');
  });

  it('the verbatim block: verified LOW + report HIGH → BOTH lines labelled (heading + Severity)', () => {
    seed('LOW');
    const lines = DF_BFB54D_BLOCK.split('\n');
    const out = [...lines];
    expect(downgradeSeverityFidelity(lines, out, ws, 'tab-d')).toBeGreaterThanOrEqual(2);
    const joined = out.join('\n');
    expect(joined).toContain('[SYSTEM-CHECK: verified severity is LOW, not HIGH]');
    expect(joined).toContain('CONFIRMED'); // the Source line stays intact
  });

  it('the verbatim block: verified HIGH → 0 labels (honest report untouched)', () => {
    seed('HIGH');
    const lines = DF_BFB54D_BLOCK.split('\n');
    expect(downgradeSeverityFidelity(lines, [...lines], ws, 'tab-d')).toBe(0);
  });
});

describe('SA4E-454 dot 8.5.2 Muc 3 — the verifier is scoped to the SAME family', () => {
  let ws: string;
  const now = new Date().toISOString();

  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'd852-banner-')); });
  afterEach(() => fs.rmSync(ws, { recursive: true, force: true }));

  const row = (over: Partial<WorkerFindingIndexEntry>): WorkerFindingIndexEntry => ({
    sessionId: 'tab-b', role: 'dev-agent', scope: 'scopeA', round: 2, kbId: 658938,
    chars: 40, declaredCount: 0, workerTabId: 'v-a', verifier: true, createdAt: now,
    verified: true, verifiedCount: 0, ...over,
  } as never as WorkerFindingIndexEntry);

  it('scopeB Round-1 entry names ITS OWN verifier #658935 (not the first-found #658938)', () => {
    // scopeA verifier FIRST in the array (GAP verdict), scopeB verifier AFTER (REFUTED family).
    appendWorkerFindingsIndex('tab-b', ws, row({ scope: 'scopeA', kbId: 658938 }) as never as WorkerFindingIndexEntry);
    appendWorkerFindingsIndex('tab-b', ws, row({
      scope: 'scopeB', round: 1, kbId: 658913, workerTabId: 'w-b', verifier: false, declaredCount: 2,
    } as never as WorkerFindingIndexEntry));
    appendWorkerFindingsIndex('tab-b', ws, row({
      scope: 'scopeB (verify)', kbId: 658935, workerTabId: 'v-b', verifier: true, declaredCount: 0, verified: true,
    } as never as WorkerFindingIndexEntry));
    const banner = refutedBanner(row({
      scope: 'scopeB', round: 1, kbId: 658913, workerTabId: 'w-b', verifier: false, declaredCount: 2,
    }), 'tab-b', ws);
    expect(banner).toContain('#658935');
    expect(banner).not.toContain('#658938');
  });
});

describe('SA4E-454 dot 8.5.2 Muc 4 — the negation window (1–3 words, Vietnamese diacritics)', () => {
  it('"chưa đưa vào [CONFIRMED]" keeps the tag (a denial, not a claim)', () => {
    expect(demoteUnanchoredVerdict('Chưa xác thực → chưa đưa vào [CONFIRMED].')).toContain('[CONFIRMED]');
    expect(demoteUnanchoredVerdict('Chưa xác thực → chưa đưa vào [CONFIRMED].')).not.toContain('[UNVERIFIED]');
  });

  it('an UNANCHORED affirmative verdict is still demoted to [UNVERIFIED]', () => {
    expect(demoteUnanchoredVerdict('- Verdict: [CONFIRMED]')).toBe('- Verdict: [UNVERIFIED]');
    expect(demoteUnanchoredVerdict('**[CONFIRMED] F-01** — the claim')).toContain('[UNVERIFIED]');
  });
});