/**
 * SA4E-451 — the DEFECT-DENIAL heuristic — the ONE rule that decides whether a
 * `[CORRECTED]` line leaves a SURVIVING claim.
 *
 * WHY A DEDICATED SUITE: this rule fails SILENTLY. A false positive DELETES a
 * real finding (it vanishes from the `[VERIFIED FINDINGS]` block, from the host
 * appendix and from the scorecard c3 — nobody is told); a false negative keeps
 * the bug class alive. It is therefore measured on its OWN flip table, in BOTH
 * languages.
 *
 * THE CONTRACT:
 *   - a CLAIM line (a MISSING MECHANISM, an affirmation of a real defect)
 *     SURVIVES ⇒ the finding stays mandatory (the scope stays VERIFIED);
 *   - a DENIAL line leaves NOTHING ⇒ the verifier confirmed nothing (the scope
 *     is REFUTED and the row declares 0 surviving findings).
 *
 * THE MEASUREMENT IS END-TO-END: every case is a FULL verifier body (a
 * REFUTED finding + the verdict line under test) pushed through the shared
 * verdict rule — never a direct call of the private regex.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { analyzeVerdict } from '../peer/finding-verify-verdict.js';
import { scopeStatus } from '../peer/worker-findings-status.js';
import { buildVerifiedFindingsBlock } from '../peer/verified-findings-block.js';
import { newIndexEntry } from '../peer/worker-findings-kb-index-entry.js';
import { R16_BODY_656668, R16_BODY_656677 } from './helpers/sa4e-451-r16-fixtures.js';
import {
  bodyOf, bodyWith, CLAIM_LINES, CLOSED_CLAIMS, CLOSED_DENIALS,
  DENIAL_LINES, VI_DENIAL_LINES,
} from './helpers/sa4e-451-denial-cases.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';

/** Write a local copy of a body and return its path. */
function writeBody(text: string): string {
  const dir = path.join(os.tmpdir(), 'opencode');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `sa4e-451-denial-${Math.random().toString(36).slice(2)}.md`);
  fs.writeFileSync(file, text, 'utf8');
  return file;
}

/** One index row of a worker. */
function row(over: Partial<WorkerFindingIndexEntry> & { scope: string }): WorkerFindingIndexEntry {
  return {
    kbId: 1, role: 'dev-agent', round: 1, verifier: false,
    chars: 120, createdAt: '2026-12-05', ...over,
  };
}

/** The scope status of ONE verifier body (the 6-state contract). */
function statusOf(body: string): string {
  const local = writeBody(body);
  const review = row({ scope: 'backend/src/x.ts', kbId: 11, declaredCount: 1, verifiedCount: 1 });
  const verifier = row({
    scope: 'backend/src/x.ts (verify)', round: 2, verifier: true,
    kbId: 12, declaredCount: 2, localPath: local,
  });
  return scopeStatus(verifier, [review, verifier]);
}

/** The mandatory index entry of ONE verifier body (the host-owned row). */
function mandatoryEntry(body: string): WorkerFindingIndexEntry {
  const entry = newIndexEntry(
    { sessionId: 't', role: 'dev-agent', scope: 'dev-agent → x (verify)', round: 2, verifier: true },
    body, 2, { banner: false, verifiedCount: 0 }, { verified: true, checks: [] }, null, null,
  );
  return { ...entry, kbId: 656700 };
}

/** The verdict lines of a body that carry the CORRECTED token. */
function correctedLines(body: string): string[] {
  return body.split(/\r?\n/).filter((l) => /\bCORRECTED\b/.test(l));
}

describe('AC-451-8 — a MISSING MECHANISM leaves a SURVIVING claim', () => {
  it('AC-451-8: the flip table — every CLAIM line survives', () => {
    for (const line of CLAIM_LINES) {
      const v = analyzeVerdict(bodyWith(line));
      expect(v.surviving, line).toBe(1);
      expect(v.refutedScope, line).toBe(false);
    }
  });

  it('AC-451-8: "no error handling at line 42" ⇒ VERIFIED + MANDATORY', () => {
    const body = bodyWith('no error handling at line 42');
    const v = analyzeVerdict(body);
    expect(v.surviving).toBe(1);
    expect(v.refutedScope).toBe(false);
    expect(statusOf(body)).toBe('VERIFIED');
    const entry = mandatoryEntry(body);
    expect(entry.declaredCount).toBe(2);
    expect(buildVerifiedFindingsBlock([entry])).toContain('#656700');
  });

  it('AC-451-8: a denial phrase does NOT swallow a missing mechanism (the F1 class)', () => {
    const body = bodyWith('the code is correct, but there is no error handling at line 42');
    const v = analyzeVerdict(body);
    expect(v.surviving).toBe(1);
    expect(v.refutedScope).toBe(false);
  });
});

describe('AC-451-9 — the affirmation VETOES a denial', () => {
  it('AC-451-9: the flip table — every DENIAL line leaves NOTHING', () => {
    for (const line of DENIAL_LINES) {
      const v = analyzeVerdict(bodyWith(line));
      expect(v.surviving, line).toBe(0);
      expect(v.refutedScope, line).toBe(true);
    }
  });

  it('AC-451-9: "no issue with the lock, but the real defect is …" survives (the veto)', () => {
    const body = bodyWith('no issue with the lock, but the real defect is the missing memory barrier.');
    const v = analyzeVerdict(body);
    expect(v.surviving).toBe(1);
    expect(v.refutedScope).toBe(false);
  });
});

describe('AC-451-10 — the CLOSED + BILINGUAL vocabulary', () => {
  it('AC-451-10: the CLOSED claims keep their classification', () => {
    for (const line of CLOSED_CLAIMS) {
      expect(analyzeVerdict(bodyWith(line)).surviving, line).toBe(1);
    }
  });

  it('AC-451-10: the CLOSED denials keep their classification', () => {
    for (const line of CLOSED_DENIALS) {
      const v = analyzeVerdict(bodyWith(line));
      expect(v.surviving, line).toBe(0);
      expect(v.refutedScope, line).toBe(true);
    }
  });

  it('AC-451-10: the VIETNAMESE denials leave NOTHING (the bilingual vocabulary)', () => {
    for (const line of VI_DENIAL_LINES) {
      const v = analyzeVerdict(bodyWith(line));
      expect(v.surviving, line).toBe(0);
      expect(v.refutedScope, line).toBe(true);
    }
  });

  it('AC-451-10: "no longer crashes" stays a CLAIM (the defect is CONFIRMED)', () => {
    const v = analyzeVerdict(bodyWith('no longer crashes'));
    expect(v.surviving).toBe(1);
    expect(v.refutedScope).toBe(false);
  });

  it('AC-451-10: the 2 real r16 CORRECTED lines keep their DENIAL conclusion', () => {
    const lines = correctedLines(R16_BODY_656668);
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      const v = analyzeVerdict(bodyOf(line));
      expect(v.surviving, line).toBe(0);
      expect(v.corrected, line).toBe(0);
    }
  });

  it('AC-451-10: the 2 real #656677 CORRECTED lines keep their CLAIM conclusion', () => {
    const lines = correctedLines(R16_BODY_656677);
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      const v = analyzeVerdict(bodyOf(line));
      expect(v.surviving, line).toBe(1);
      expect(v.corrected, line).toBe(1);
    }
  });
});
