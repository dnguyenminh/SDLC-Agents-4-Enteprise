/**
 * SA4E-445 PHẦN 18 (`Q1` + `Q2`) — the discriminating tests of the verdict fixes.
 *
 * Every test here FAILS on the pre-fix code — that is the point: they pin the
 * BEHAVIOUR, not the implementation.
 *   `Q1` — a guard TRIP banner is NEVER a verified finding: the verifier now
 *          uses the canonical `TRIP_MARKERS` registry (all 7 reasons, matched
 *          ANYWHERE in the text), not a hard-coded 3-reason subset.
 *   `Q2` — the report verdict vocabulary matches the prompt: `Verified:` is a
 *          recognised claim marker (downgraded when fabricated), while
 *          `Unverified:` / `0 verified` stay OUT of the claim set.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { verifyFinding } from '../peer/finding-verify.js';
import { hasVerdictMarker } from '../peer/report-verdict-marker.js';
import { sanitizeReport } from '../peer/report-sanitize.js';
import { TRIP_MARKERS } from '../peer/failure-category.js';
import { ingestWorkerFindings } from '../peer/worker-findings-kb-ingest.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import { scopeStatus } from '../peer/worker-findings-status.js';
import type { WorkerFindingMeta } from '../session-host/worker-findings-types.js';

/** A fake KB — `mem_ingest` returns a sequential id like the backend. */
const makeKb = () => {
  let next = 900;
  return { callTool: vi.fn(async (name: string) => (name === 'mem_ingest' ? `Knowledge entry created: id=${++next}` : 'ok')) };
};

let ws = '';
beforeEach(() => {
  ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-p18-'));
  setWorkerFindingsKb(makeKb() as never);
});
afterEach(() => {
  try { fs.rmSync(ws, { recursive: true, force: true }); } catch { /* best effort */ }
});

describe('SA4E-445 PHẦN 18 (`Q1`) — a trip banner is NEVER verified', () => {
  it('every canonical trip marker ⇒ verified=false + reason=unstructured-fallback', () => {
    expect(TRIP_MARKERS.length).toBe(7);
    for (const marker of TRIP_MARKERS) {
      const v = verifyFinding(`⚠️ ${marker}: the worker tripped`, ws);
      expect(v.verified, marker).toBe(false);
      expect(v.reason, marker).toBe('unstructured-fallback');
    }
  });

  it('a marker NOT at line start still trips (whole-text search)', () => {
    const v = verifyFinding('Progress note, then REPETITIVE_TOOL_LOOP appeared mid-sentence.', ws);
    expect(v.verified).toBe(false);
    expect(v.reason).toBe('unstructured-fallback');
  });

  it('the unstructured thinking fallback is still rejected', () => {
    const v = verifyFinding('[UNSTRUCTURED THINKING FALLBACK] raw text', ws);
    expect(v.verified).toBe(false);
    expect(v.reason).toBe('unstructured-fallback');
  });

  it('a REAL report with a matching citation stays verified (no regression)', () => {
    fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'src', 'foo.ts'), 'export function doThing() {\n  return 42;\n}\n');
    const v = verifyFinding('`doThing` in src/foo.ts returns 42.', ws);
    expect(v.verified).toBe(true);
  });

  it('the ingest row carries an error for a trip banner (it counts NO finding)', async () => {
    const meta: WorkerFindingMeta = {
      sessionId: 'tab-banner', role: 'qa-agent', scope: 'qa-agent → e2e/src', round: 1,
      verifier: false, verifiedCount: 3,
    };
    const banner = 'Đã dừng. ⚠️ REPETITIVE_TOOL_FAILURE: the same tool keeps failing — stop retrying it.';
    const entry = await ingestWorkerFindings(meta, ws, banner);
    expect(entry).not.toBeNull();
    expect(entry!.error).toContain('unstructured');
    // The banner is NOT a finding: it counts 0 findings and declares none.
    expect(entry!.verifiedCount).toBe(0);
    expect(entry!.declaredCount).toBeUndefined();
    // The canonical status model turns the error into a GAP (not a defect).
    expect(scopeStatus(entry!, [entry!])).toBe('GAP');
  });

  it('a REAL report is still stored WITHOUT an error (no regression)', async () => {
    const meta: WorkerFindingMeta = {
      sessionId: 'tab-real', role: 'qa-agent', scope: 'qa-agent → e2e/src', round: 1, verifier: false,
    };
    fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'src', 'foo.ts'), 'export function doThing() {\n  return 42;\n}\n');
    const entry = await ingestWorkerFindings(meta, ws, '`doThing` in src/foo.ts returns 42.\nFINDINGS: 1');
    expect(entry).not.toBeNull();
    expect(entry!.error).toBeUndefined();
    expect(entry!.declaredCount).toBe(1);
  });
});

describe('SA4E-445 PHẦN 18 (`Q2`) — the verdict vocabulary matches the prompt', () => {
  it('hasVerdictMarker recognises `Verified:` but never `Unverified:`', () => {
    expect(hasVerdictMarker('Verified: **x.ts:1-2** — broken')).toBe(true);
    expect(hasVerdictMarker('Unverified: **x.ts:1-2** — broken')).toBe(false);
  });

  it('the zero / negated `verified` forms stay OUT of the claim set', () => {
    expect(hasVerdictMarker('FINDINGS: 0 verified defects in e2e/src/screenplay/questions.')).toBe(false);
    expect(hasVerdictMarker('No verified findings in the reviewed scope.')).toBe(false);
    expect(hasVerdictMarker('Verified: **x.ts:1-2** — the claim is unverified')).toBe(false);
    expect(hasVerdictMarker('Verified bugs: 0')).toBe(false);
  });

  it('sanitizeReport downgrades a fabricated `Verified:` report (≥2 blocks)', () => {
    const report = 'Verified: **ghost/a.ts:1-2** — the parser drops a token\n'
      + 'Verified: **ghost/b.ts:3-4** — the retry cap is off by one';
    const res = sanitizeReport(report, ws);
    expect(res.downgraded).toBeGreaterThanOrEqual(2);
    // The `Verified` word is REPLACED by the downgrade tag (not merely detected).
    expect(res.text).toContain('UNVERIFIED (system-check failed:');
    expect(res.text).not.toMatch(/^Verified:/m);
  });

  it('sanitizeReport leaves an honest "0 verified defects" report untouched', () => {
    const res = sanitizeReport('FINDINGS: 0 verified defects in e2e/src/screenplay/questions.', ws);
    expect(res.downgraded).toBe(0);
  });
});