/**
 * SA4E-445 Bug #5 — SYSTEM-level verify-by-reference + round-mismatch detection.
 *
 * The regression fixtures are the REAL hallucination from the UAT export: a
 * security finding citing `getAdminToken()` / `backend/src/server/index.ts`
 * (exists NOWHERE in this repo) must be unverified, while the genuine
 * `validateExternalHostResolved` / `backend/src/server/routes/database.ts`
 * must stay verified.
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { extractCitations, refsOf, verifyFinding, formatCheck } from '../finding-verify.js';
import { detectRoundConflicts, type RoundCitation } from '../finding-round-conflict.js';
import { WORKER_FINDINGS_VERIFY_DIRECTIVE } from '../findings-directive.js';

/** Repo root — the real fixture files live under backend/. */
const REPO = path.resolve(__dirname, '../../../../..');

/** The two Critical findings the security worker invented (ISSUE.md, round 1). */
const HALLUCINATED =
  '1. Bypassable admin auth: `backend/src/server/index.ts:192-196` → `getAdminToken()` checks nothing. ' +
  '2. Missing CSRF protection: `backend/src/server/index.ts:50-70` `createApp()` builds an open endpoint.';

/** A finding whose file + symbol both exist for real in this repo. */
const GENUINE =
  'URL allow-list: `backend/src/server/routes/database.ts` calls `validateExternalHostResolved` before connecting.';

describe('finding-verify — real-fixture regression (Bug #5)', () => {
  it('marks the hallucinated getAdminToken / backend/src/server/index.ts finding UNVERIFIED', () => {
    const v = verifyFinding(HALLUCINATED, REPO);
    expect(v.verified).toBe(false);
    expect(v.checks.find((c) => c.ref === 'backend/src/server/index.ts')?.found).toBe(false);
    expect(v.checks.find((c) => c.ref === 'getAdminToken')?.found).toBe(false);
    expect(v.checks.find((c) => c.ref === 'createApp')?.found).toBe(false);
    expect(formatCheck(v)).toContain('[SYSTEM-CHECK UNVERIFIED — not found: backend/src/server/index.ts');
  });

  it('keeps the genuine validateExternalHostResolved / database.ts finding VERIFIED', () => {
    const v = verifyFinding(GENUINE, REPO);
    expect(v.verified).toBe(true);
    expect(formatCheck(v)).toBe('[SYSTEM-CHECK VERIFIED — cited file/symbol exists in the workspace]');
  });

  it('is never verified when the finding cites nothing to check', () => {
    const v = verifyFinding('The worker only wrote prose: nothing to grep.', REPO);
    expect(v.verified).toBe(false);
    expect(v.checks).toEqual([]);
    expect(formatCheck(v)).toBe('[SYSTEM-CHECK UNVERIFIED — no file:symbol citation to check]');
  });

  it('extracts file:line citations (line dropped), backticked symbols and bare function declarations', () => {
    const c = extractCitations('See `a/b.ts:10-12` and `helperFn()`; function declaredHere(x) {}');
    expect(c.files).toEqual(['a/b.ts']);
    expect(c.symbols).toEqual(expect.arrayContaining(['helperFn', 'declaredHere']));
    expect(refsOf('See `a/b.ts:10-12` and `helperFn()`')).toEqual(['a/b.ts', 'helperFn']);
  });

  // SA4E-445 hardening: a REAL symbol attributed to the WRONG file must FAIL
  // (the symbol check is part of the verdict; prose tokens are filtered out).
  it('rejects a REAL symbol attributed to the WRONG file (misattribution)', () => {
    // getJwtSecret lives in admin/db/jwt.ts — NOT in McpConfigService.ts
    const v = verifyFinding('`backend/src/modules/orchestration/McpConfigService.ts` defines `getJwtSecret`', REPO);
    expect(v.verified).toBe(false);
    expect(v.checks.find((c) => c.ref === 'getJwtSecret')?.found).toBe(false);
  });

  it('accepts the symbol in the correct cited file (with a valid line)', () => {
    const v = verifyFinding('`backend/src/admin/db/jwt.ts:64` defines `getJwtSecret`', REPO);
    expect(v.verified).toBe(true);
  });
});

describe('finding-round-conflict — mismatched rounds must be reported (Bug #5)', () => {
  const r1: RoundCitation = {
    scope: 'security-agent → backend/src', role: 'security-agent', round: 1,
    refs: ['backend/src/server/middleware/jwt-auth.ts', 'getAdminToken'],
  };
  const r2: RoundCitation = {
    scope: 'security-agent → backend/src (verify)', role: 'security-agent', round: 2,
    refs: ['extension/src/pi-workflow/peer/tools.ts', 'validateExternalHostResolved'],
  };

  it('reports a CONFLICT when two rounds of one scope share NO citation', () => {
    const out = detectRoundConflicts([r1, r2]);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('ROUND CONFLICT');
    expect(out[0]).toContain('security-agent → backend/src');
    expect(out[0]).toContain('NO common file/symbol');
    expect(out[0]).toContain('do NOT treat one round as superseding the other');
  });

  it('stays silent when the rounds overlap (same file, different root depth)', () => {
    expect(detectRoundConflicts([r1, { ...r2, refs: ['server/middleware/jwt-auth.ts'] }])).toEqual([]);
    expect(detectRoundConflicts([r1, { ...r1, round: 2, scope: `${r1.scope} (verify)` }])).toEqual([]);
  });

  it('ignores different scopes/roles and rounds with nothing to compare', () => {
    expect(detectRoundConflicts([r1, { ...r2, scope: 'qa-agent → e2e', role: 'qa-agent' }])).toEqual([]);
    expect(detectRoundConflicts([r1, { ...r2, refs: [] }])).toEqual([]);
    expect(detectRoundConflicts([r1])).toEqual([]);
  });

  it('keeps same-basename files in different directories distinct (real mismatch still caught)', () => {
    const a: RoundCitation = { scope: 's', role: 'r', round: 1, refs: ['backend/a/config.ts'] };
    const b: RoundCitation = { scope: 's', role: 'r', round: 2, refs: ['extension/a/config.ts'] };
    expect(detectRoundConflicts([a, b])).toHaveLength(1);
  });
});

describe('findings-directive — system gate on [CONFIRMED] (Bug #5)', () => {
  it('keeps the pre-existing gap/irrelevance wording (asserted elsewhere)', () => {
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('NO RELEVANT FINDINGS');
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('UNVERIFIED / GAP');
  });

  it('forbids [CONFIRMED] for a system-unverified finding and demands the downgrade label', () => {
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('[SYSTEM-CHECK VERIFIED]');
    // SA4E-445 X7: a missing file is a FALSE worker claim — REFUTE/DROP.
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('REFUTE and DROP');
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('MISSING file');
  });

  it('turns zero-overlap rounds into a CONFLICT, never a "supersede"', () => {
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('ROUND CONFLICT');
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('CONFLICT for human investigation');
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('superseded');
  });
});
