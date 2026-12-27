/**
 * SA4E-454 dot 8.5.1 — the FIDELITY GUARDS part 1 (Muc 1 + 2A + 2B):
 * the leaf prompt names submit_finding as REQUIRED; the closing directives
 * carry the severity/REFUTED/meta rules; the REFUTED-findings sanitizer pass.
 * (Part 2 — severity fidelity + meta preamble — lives in
 * `sa4e-454-dot851-severity-preamble.test.ts`; the repo size gate keeps every
 * test file ≤ 200 lines.)
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { LEAF_WORKER_PREAMBLE, buildLeafWorkerSystemPrompt } from '../leaf-worker-prompt.js';
import { VI_CLOSING_DIRECTIVE, EN_CLOSING_DIRECTIVE } from '../coordinator-language.js';
import { refutedKbIds, downgradeRefutedFindings, REFUTED_NOTE } from '../report-refuted-findings.js';
import { sanitizeReport } from '../report-sanitize.js';
import { appendWorkerFindingsIndex } from '../../session-host/worker-findings-index.js';
import type { WorkerFindingIndexEntry } from '../../session-host/worker-findings-types.js';

describe('SA4E-454 dot 8.5.1 Muc 1 — the leaf prompt names submit_finding as REQUIRED', () => {
  it('preamble + prompt carry the explicit submit_finding directive (no read-only misreading)', () => {
    expect(LEAF_WORKER_PREAMBLE).toContain('submit_finding');
    expect(LEAF_WORKER_PREAMBLE).toContain('NO edits');
    expect(LEAF_WORKER_PREAMBLE).toContain('LOW/MEDIUM');
    expect(buildLeafWorkerSystemPrompt('/ws', 'qa-agent')).toContain('submit_finding');
    expect(buildLeafWorkerSystemPrompt('/ws', 'qa-agent')).toContain('LOW/MEDIUM');
  });

  it('the pinned budgets hold: prompt <= 600 chars, preamble keeps FINAL report', () => {
    const prompt = buildLeafWorkerSystemPrompt('/ws', 'qa-agent');
    expect(prompt.length).toBeLessThanOrEqual(600);
    expect(LEAF_WORKER_PREAMBLE).toContain('FINAL report');
    expect(LEAF_WORKER_PREAMBLE).not.toContain('Your FIRST action MUST be a tool call');
  });

  it('the leaf static budget stays <= 8400 chars (preamble + prompt grew <= ~230)', () => {
    expect(LEAF_WORKER_PREAMBLE.length + buildLeafWorkerSystemPrompt('/ws', 'qa-agent').length + 266 + 54 + 4350)
      .toBeLessThanOrEqual(8400);
  });
});

describe('SA4E-454 dot 8.5.1 Muc 2A — the closing directives carry the fidelity rules', () => {
  it('VI + EN keep every asserted phrase AND add severity/REFUTED/meta rules on ONE line', () => {
    for (const d of [VI_CLOSING_DIRECTIVE, EN_CLOSING_DIRECTIVE]) {
      expect(d).not.toContain('\n');
      expect(d).toContain('NO FINDINGS');
      expect(d).toContain('GAPS');
      expect(d).toContain('GAP / UNVERIFIED / DEAD');
      expect(d).toContain('severity');
      expect(d).toContain('REFUTED');
    }
    expect(VI_CLOSING_DIRECTIVE).toContain('BẮT BUỘC');
    expect(VI_CLOSING_DIRECTIVE).toContain('TIẾNG VIỆT');
    expect(VI_CLOSING_DIRECTIVE).toContain('KHÔNG tự nâng');
    expect(EN_CLOSING_DIRECTIVE).toContain('NEVER inflate');
    expect(EN_CLOSING_DIRECTIVE).toContain('NEVER open with an English thinking/meta sentence');
  });
});

describe('SA4E-454 dot 8.5.1 Muc 2B — the REFUTED-findings pass', () => {
  let ws: string;
  const now = new Date().toISOString();

  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'd851-refuted-')); });
  afterEach(() => fs.rmSync(ws, { recursive: true, force: true }));

  const row = (over: Partial<WorkerFindingIndexEntry>): WorkerFindingIndexEntry => ({
    sessionId: 'tab-f', role: 'dev-agent', scope: 'backend/src/modules', round: 1,
    kbId: 658913, chars: 40, declaredCount: 2, workerTabId: 'w1',
    verifier: false, createdAt: now, verified: false, ...over,
  } as never as WorkerFindingIndexEntry);

  function seedRefutedFamily(): void {
    appendWorkerFindingsIndex('tab-f', ws, row({}) as never as WorkerFindingIndexEntry);
    appendWorkerFindingsIndex('tab-f', ws, row({
      role: 'qa-agent', scope: 'backend/src/modules (verify)', round: 2, kbId: 658935,
      workerTabId: 'v1', verifier: true, declaredCount: 0, verified: true, verifiedCount: 0,
    } as never as WorkerFindingIndexEntry));
  }

  it('refutedKbIds collects BOTH rounds of the refuted family', () => {
    seedRefutedFamily();
    const ids = refutedKbIds('tab-f', ws)!;
    expect(ids.has(658913)).toBe(true);
    expect(ids.has(658935)).toBe(true);
  });

  it('the confirmed-defects section citing #658913 is labelled + downgraded (ModuleFactory replay)', () => {
    seedRefutedFamily();
    const report = '## ✅ 3 lỗi đã xác thực\n- **F-02** `ModuleFactory.ts:61` — [#658913] [#658935] the parroted claim\n';
    const lines = report.split('\n');
    const out = [...lines];
    expect(downgradeRefutedFindings(lines, out, ws, 'tab-f')).toBeGreaterThanOrEqual(1);
    expect(out.join('\n')).toContain(REFUTED_NOTE);
  });

  it('the SAME ids inside the Refuted section are NOT labelled (0 false positive)', () => {
    seedRefutedFamily();
    const report = '## ❌ Refuted / bị bác\n- `ModuleFactory.ts:61` — [#658913] [#658935] refuted by the verifier\n';
    const lines = report.split('\n');
    const out = [...lines];
    expect(downgradeRefutedFindings(lines, out, ws, 'tab-f')).toBe(0);
    expect(out.join('\n')).not.toContain(REFUTED_NOTE);
  });

  it('idempotent: sanitizeReport twice yields the identical text', () => {
    seedRefutedFamily();
    const report = '## ✅ Confirmed\n- [#658913] the parroted claim — CONFIRMED\n';
    const once = sanitizeReport(report, ws, 'tab-f').text;
    const twice = sanitizeReport(once, ws, 'tab-f').text;
    expect(twice).toBe(once);
  });
});