/**
 * SA4E-445 — an EXAMPLE token must not be verified as a required symbol.
 *
 * The worker quoted `pxVal` — a sample identifier that exists NOWHERE in the
 * repo — to illustrate its finding. The host verification treated it as a
 * citation and rejected the REAL duplicate data-flow bug around it.
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { extractCitations, verifyFinding } from '../finding-verify.js';

/** Repo root — the fixture files live under backend/. */
const REPO = path.resolve(__dirname, '../../../../..');

/** The REAL worker text (tab fe2d5302, abridged — the `pxVal` sentence is verbatim). */
const REPLAY_1 =
  '1. Duplicate data-flow entry: `backend/src/modules/pega/semantic/analyzer-declare.ts:21-27` — the loop pushes one entry per input and then pushes an aggregate entry with the same transform/output.\n\n' +
  '   - analyzer-declare.ts:22 — extractPropertyRefs only matches dotted refs (/\\.\\w+/); bare identifiers (e.g. `pxVal` without a dot) are never captured as inputs, so such declarations drop ALL data-flow entries. Verified by reading analyzer-utils.ts:14.';

/** The REAL worker text (tab 6afedd59, abridged) — the sample payload is verbatim. */
const REPLAY_2 =
  '1. Duplicate data-flow entry: `backend/src/modules/pega/semantic/analyzer-declare.ts:21-27` — the aggregate entry pushed at line 26 duplicates the per-input entries.\n\n' +
  "   Sample payload: {expression:'a.pxVal + b.pxVal', pyTargetProperty:'x'} — the worker used the bare `a.pxVal` reference to illustrate it.";

/** A REAL symbol attributed to the WRONG file — must stay UNVERIFIED. */
const MISATTRIBUTED = '`backend/src/modules/orchestration/McpConfigService.ts` defines `getJwtSecret`';

/** The two Critical findings the security worker invented (ISSUE.md, round 1). */
const HALLUCINATED =
  '1. Bypassable admin auth: `backend/src/server/index.ts:192-196` → `getAdminToken()` checks nothing. ' +
  '2. Missing CSRF protection: `backend/src/server/index.ts:50-70` `createApp()` builds an open endpoint.';

/** A finding whose file + symbol both exist for real in this repo. */
const GENUINE =
  'URL allow-list: `backend/src/server/routes/database.ts` calls `validateExternalHostResolved` before connecting.';

/** A finding whose file + symbol + line all exist for real in this repo. */
const GENUINE_LINE = '`backend/src/admin/db/jwt.ts:64` defines `getJwtSecret`';

/**
 * SA4E-445 vá 4 (mục 3) — a DESCRIPTION of the behaviour must not swallow the
 * citation of the NEXT line: the word `input` is not an example-intro unless
 * it sits right next to the sample data.
 */
const DESCRIPTION_THEN_CITATION =
  'Handles user input.\n- `getJwtSecret` in McpConfigService.ts:10';

describe('finding-citations — example tokens are not required symbols', () => {
  it('REPLAY 1 — an `e.g.` sample identifier does not reject the real finding', () => {
    const v = verifyFinding(REPLAY_1, REPO);
    expect(v.verified).toBe(true);
    expect(v.checks.find((c) => c.ref === 'pxVal')).toBeUndefined();
  });

  it('REPLAY 2 — a token inside a sample payload literal does not reject the real finding', () => {
    const v = verifyFinding(REPLAY_2, REPO);
    expect(v.verified).toBe(true);
    expect(v.checks.find((c) => c.ref === 'a.pxVal')).toBeUndefined();
  });

  it('UNIT — the example sentence yields no symbol, the real assertion does', () => {
    const example = extractCitations('Bare identifiers (e.g. `pxVal` without a dot) are never captured as inputs.');
    expect(example.symbols).not.toContain('pxVal');
    const assertion = extractCitations(GENUINE);
    expect(assertion.symbols).toContain('validateExternalHostResolved');
  });

  it('UNIT — a sample payload literal is not a symbol citation either', () => {
    const c = extractCitations("payload {expression:'a.pxVal + b.pxVal', pyTargetProperty:'x'} with `a.pxVal`");
    expect(c.symbols).not.toContain('a.pxVal');
  });

  it('NEGATIVE — a description line does NOT swallow the citation of the NEXT line', () => {
    const c = extractCitations(DESCRIPTION_THEN_CITATION);
    expect(c.symbols).toContain('getJwtSecret');
    const v = verifyFinding(DESCRIPTION_THEN_CITATION, REPO);
    expect(v.verified).toBe(false);
    expect(v.checks.find((c) => c.ref === 'getJwtSecret')).toBeDefined();
  });
});

describe('finding-citations — real symbols keep the strict check', () => {
  it('NEGATIVE — a REAL symbol attributed to the WRONG file stays UNVERIFIED', () => {
    const v = verifyFinding(MISATTRIBUTED, REPO);
    expect(v.verified).toBe(false);
    expect(v.checks.find((c) => c.ref === 'getJwtSecret')?.found).toBe(false);
  });

  it('NEGATIVE — the hallucinated getAdminToken / createApp stay UNVERIFIED', () => {
    const v = verifyFinding(HALLUCINATED, REPO);
    expect(v.verified).toBe(false);
    expect(v.checks.find((c) => c.ref === 'getAdminToken')?.found).toBe(false);
    expect(v.checks.find((c) => c.ref === 'createApp')?.found).toBe(false);
  });

  it('POSITIVE — validateExternalHostResolved in its real file stays VERIFIED', () => {
    expect(verifyFinding(GENUINE, REPO).verified).toBe(true);
  });

  it('POSITIVE — getJwtSecret at its real file:line stays VERIFIED', () => {
    expect(verifyFinding(GENUINE_LINE, REPO).verified).toBe(true);
  });
});
