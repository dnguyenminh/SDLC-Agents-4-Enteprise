/**
 * SA4E-445 fix #2 — the report sanitizer must check the CLAIM, not only the
 * citation.
 *
 * Regression fixture: the REAL UAT report of tab 8cae5559 (2026-11-26). It
 * claimed a "SQL LIKE injection" at `backend/src/admin/routes/user.router.ts:10`
 * and quoted `LIKE '%search%'` — a string that exists in NO cited file. The
 * real query lives in `backend/src/admin/services/user.service.ts:12` and is
 * parameterized (`LIKE ?` + `params.push(...)`).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { sanitizeReport } from '../report-sanitize.js';
import { checkInjectionClaim } from '../injection-claim-check.js';

const REPO = path.resolve(__dirname, '../../../../..');

/** Temp workspace with a REAL vulnerable query (true positive fixture). */
let TMP_WS = '';
beforeAll(() => {
  TMP_WS = fs.mkdtempSync(path.join(os.tmpdir(), 'inj-claim-'));
  fs.writeFileSync(
    path.join(TMP_WS, 'vuln.ts'),
    [
      "export function findUser(name: string) {",
      "  return db.query(`SELECT * FROM users WHERE name = '${name}'`);",
      '}',
    ].join('\n'),
    'utf8',
  );
});
afterAll(() => { try { fs.rmSync(TMP_WS, { recursive: true, force: true }); } catch { /* cleanup */ } });

/** The REAL false-positive report of tab 8cae5559 (abridged, verbatim). */
const FALSE_POSITIVE_REPORT = [  '## Report',
  '',
  '**Confirmed finding (verified this session):**',
  '',
  '`backend/src/admin/routes/user.router.ts:10` — SQL LIKE injection — the GET `/` handler passes `req.query.search` directly into `svc.list` with no sanitization, and the UserService builds a SQL query with `LIKE \'%search%\'` — untrusted input reaches the query → injectable.',
  '',
  '**Confirmed as intended / not a bug:**',
  '',
  '- `backend/src/server/middleware/api-key-auth.ts:10-13` — API key auth: finding labeled "missing auth on public API" is a design decision, not a defect.',
  '- `backend/src/server/middleware/jwt-auth.ts:26` — DB errors fail closed (401) — correct.',
  '',
  '**Net:** exactly one confirmed, verified-by-reading SQL injection finding.',
].join('\n');

describe('SA4E-445 fix #2 — claim-level injection verification', () => {
  it('downgrades the REAL false-positive report (title-case marker + unsupported claim)', () => {
    const r = sanitizeReport(FALSE_POSITIVE_REPORT, REPO);
    expect(r.downgraded).toBeGreaterThan(0);
    expect(r.text).not.toContain('**Confirmed finding');
    expect(r.text).toContain('UNVERIFIED (system-check failed: injection claim cites no query-construction site');
  });

  it('keeps "Confirmed as intended / not a bug" untouched (it denies a defect)', () => {
    const r = sanitizeReport(FALSE_POSITIVE_REPORT, REPO);
    expect(r.text).toContain('**Confirmed as intended / not a bug:**');
  });

  it('reports an injection claim with no file:line evidence as unsupported', () => {
    const v = checkInjectionClaim('**Confirmed finding:** SQL injection in the user list query.', REPO);
    expect(v.claimed).toBe(true);
    expect(v.reason).toContain('no file:line evidence');
  });

  it('reports a claim that cites only non-query lines as unsupported', () => {
    const v = checkInjectionClaim(
      '**Confirmed finding:** `backend/src/admin/routes/user.router.ts:10` — SQL LIKE injection.',
      REPO,
    );
    expect(v.claimed).toBe(true);
    expect(v.reason).toContain('no query-construction site');
  });

  it('reports a claim that cites only parameterized queries as contradicted', () => {
    const v = checkInjectionClaim(
      '**Confirmed finding:** `backend/src/admin/services/user.service.ts:12` — SQL LIKE injection via filters.search.',
      REPO,
    );
    expect(v.claimed).toBe(true);
    expect(v.sites).toBeGreaterThan(0);
    expect(v.reason).toContain('only parameterized queries');
  });

  it('does not touch a block that makes no injection claim', () => {
    const v = checkInjectionClaim('**Confirmed finding:** `backend/src/server/routes/database.ts:1-5` — the pool leaks.', REPO);
    expect(v.claimed).toBe(false);
    expect(v.reason).toBeUndefined();
  });
});

describe('SA4E-445 fix #2A — the title-case verdict marker is checked at all', () => {
  it('KEEPS a true injection finding (the cited site is really injectable)', () => {
    // A real vulnerable site: the value is interpolated INTO the SQL string.
    const v = checkInjectionClaim('**Confirmed finding:** `vuln.ts:2` — SQL injection via name.', TMP_WS);
    expect(v.claimed).toBe(true);
    expect(v.reason).toBeUndefined();
    const r = sanitizeReport('**Confirmed finding:** `vuln.ts:2` — SQL injection via name.', TMP_WS);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('**Confirmed finding:**');
  });

  it('downgrades a title-case marker whose citation does not exist', () => {
    const r = sanitizeReport('**Confirmed finding:** see backend/src/ghost.ts:10-20', REPO);
    expect(r.downgraded).toBe(1);
    expect(r.text).toContain('UNVERIFIED');
    expect(r.text).not.toContain('Confirmed finding');
  });

  it('downgrades a title-case marker that cites nothing', () => {
    const r = sanitizeReport('**Confirmed issue:** the auth middleware is missing.', REPO);
    expect(r.downgraded).toBe(1);
    expect(r.text).toContain('no file:symbol citation');
  });

  it('keeps a title-case marker whose citation verifies', () => {
    const r = sanitizeReport('**Confirmed finding:** `backend/src/server/routes/database.ts:1-5` — the pool leaks.', REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('**Confirmed finding:**');
  });

  it('leaves a prose mention of CONFIRMED alone', () => {
    const t = 'Action on CONFIRMED #3 is required.';
    expect(sanitizeReport(t, REPO)).toEqual({ text: t, downgraded: 0 });
  });
});
