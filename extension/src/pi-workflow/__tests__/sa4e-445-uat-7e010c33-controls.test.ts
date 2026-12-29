/**
 * SA4E-445 UAT-7e010c33 — the CONTROLS of the fix (the fail-safe side).
 *   1. the 4-scope benchmark adds 0 chars (every requested scope is covered);
 *   2. the grounded anchor stays BYTE-EXACT when no unscanned-dirs.json exists;
 *   3. the sanitizer stays IDEMPOTENT on both live fixtures;
 *   4. the UNSCANNED DIRS line reaches BOTH delegation summaries;
 *   5. the runtime names (`node.js`) are NEVER a file citation.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { sanitizeReport } from '../peer/report-sanitize.js';
import { computeUnscannedDirs, formatUnscannedDirsLine } from '../peer/delegation-unscanned-dirs.js';
import { splitScopesBalanced } from '../peer/delegation-scopes-split.js';
import { findCodeRoots } from '../peer/delegation-scopes-roots.js';
import { resolveScopes } from '../peer/auto-delegate.js';
import { readUnscannedDirs, writeUnscannedDirs } from '../peer/delegation-unscanned-dirs-store.js';
import { buildBlockingSummary } from '../peer/delegation-blocking.js';
import { buildAsyncSummary } from '../peer/spawn-async-report.js';
import { compactSessionFindingsAnchor, realSessionDate } from '../session-host/session-findings-anchor.js';

const REPO = path.resolve(__dirname, '../../../..');
const FIXTURES = path.join(__dirname, 'fixtures');
const SESSION = 'sa4e-445-uat-7e010c33-controls';

/** The 4 scopes of the live final-s445 benchmark (all covered ⇒ 0 gaps). */
const BENCHMARK_SCOPES = [
  'backend/src/modules/pega/expression', 'backend/src/modules/pega/semantic',
  'e2e/src/screenplay/interactions', 'e2e/src/screenplay/tasks',
];

let workspace = '';

/** The delivered report of one fixture (the verbatim copy). */
function reportOf(fixture: string): string {
  const raw = JSON.parse(fs.readFileSync(path.join(FIXTURES, fixture), 'utf8')) as { report?: string };
  return raw.report ?? '';
}

/** Write the findings index of the fixture session (ONE valid KB id). */
function writeIndex(sessionId: string): void {
  const dir = path.join(workspace, '.code-intel', 'sessions', sessionId);
  fs.mkdirSync(dir, { recursive: true });
  const entries = [{ kbId: 12345, role: 'sa-agent', scope: 'backend/src', round: 1, verifier: false,
    chars: 10, createdAt: '2026-12-12T00:00:00.000Z', declaredCount: 1, verifiedCount: 0 }];
  fs.writeFileSync(path.join(dir, 'worker-findings-index.json'), JSON.stringify({ entries }), 'utf8');
}

beforeEach(() => { workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-uat-7e010c33-')); });

afterEach(() => { try { fs.rmSync(workspace, { recursive: true, force: true }); } catch { /* cleanup */ } });

describe('SA4E-445 UAT-7e010c33 — the 4-scope benchmark control', () => {
  it('every requested scope is covered ⇒ NO unscanned dir (0 extra chars)', () => {
    const dirs = computeUnscannedDirs(REPO, BENCHMARK_SCOPES, BENCHMARK_SCOPES);
    expect(dirs).toEqual([]);
    expect(formatUnscannedDirsLine(dirs)).toBe('');
  });

  it('a scope that NO worker covered IS reported (the real gap)', () => {
    const dirs = computeUnscannedDirs(REPO, ['backend/src'], ['backend/src/modules/pega/expression']);
    expect(dirs.length).toBeGreaterThan(0);
    expect(dirs).not.toContain('backend/src/modules/pega/expression');
    for (const dir of dirs) expect(path.isAbsolute(dir)).toBe(false);
  });

  it('the line is ONE line, ≤ 350 chars, and names only whole dirs', () => {
    const dirs = computeUnscannedDirs(REPO, ['backend/src'], ['backend/src/modules/pega/expression']);
    const line = formatUnscannedDirsLine(dirs);
    expect(line.split('\n')).toHaveLength(1);
    expect(line.length).toBeLessThanOrEqual(350);
    expect(line.startsWith('[UNSCANNED DIRS — REAL WORKSPACE ONLY] ')).toBe(true);
    expect(line.endsWith('(list ONLY dirs from this line as uncovered GAPs; NEVER invent service/file/migration names not listed here).')).toBe(true);
  });

  it('an over-long list keeps whole dirs only (never a half dir)', () => {
    const dirs = Array.from({ length: 40 }, (_, i) => `a-very-long-directory-name-that-does-not-fit-${i}`);
    const line = formatUnscannedDirsLine(dirs);
    expect(line.length).toBeLessThanOrEqual(350);
    expect(line).toContain(', …');
    for (const dir of dirs) if (line.includes(dir)) expect(line).toContain(`${dir},`);
  });

  it('the benchmark split (batch scopes) covers every requested scope (no false gap)', () => {
    const split = splitScopesBalanced(REPO, BENCHMARK_SCOPES, 8, 16384);
    const dirs = computeUnscannedDirs(REPO, BENCHMARK_SCOPES, split);
    expect(dirs).not.toContain('backend/src/modules/pega/semantic');
    expect(dirs).not.toContain('backend/src/modules/pega/expression');
    expect(dirs).not.toContain('e2e/src/screenplay/interactions');
    expect(dirs).not.toContain('e2e/src/screenplay/tasks');
  });

  it('the open workspace reports the REAL sub-dirs (never the whole root)', () => {
    const roots = findCodeRoots(REPO);
    const split = splitScopesBalanced(REPO, roots, 8, 16384);
    const dirs = computeUnscannedDirs(REPO, roots, split);
    expect(dirs).not.toContain('extension/src');
    expect(dirs).toContain('extension/src/pi-workflow');
    expect(dirs).toContain('extension/src/services');
  });
});

describe('SA4E-445 UAT-7e010c33 — the gap roots of the auto-delegation', () => {
  it('resolveScopes without explicit scopes still reports the REAL gaps', () => {
    const bus = { deps: { registry: { getEntry: () => ({ workspaceRoot: REPO, nCtxDetected: 16384 }) } } };
    const out = resolveScopes(bus as never, 'tab-1', ['dev-agent', 'qa-agent'], undefined, 16384);
    expect(out.unscannedDirs.length).toBeGreaterThan(0);
  });

  it('resolveScopes with explicit scopes measures the gaps against THOSE scopes', () => {
    const bus = { deps: { registry: { getEntry: () => ({ workspaceRoot: REPO, nCtxDetected: 16384 }) } } };
    const out = resolveScopes(bus as never, 'tab-3', ['dev-agent', 'qa-agent'], BENCHMARK_SCOPES, 16384);
    expect(out.unscannedDirs.length).toBeGreaterThan(0);
    for (const dir of out.unscannedDirs) {
      expect(BENCHMARK_SCOPES.some((s) => dir === s || dir.startsWith(`${s}/`))).toBe(true);
    }
  });
});

describe('SA4E-445 UAT-7e010c33 — the grounded anchor control (byte-exact)', () => {
  it('without unscanned-dirs.json the anchor is BYTE-EXACT as before', () => {
    writeIndex('anchor-control');
    const anchor = compactSessionFindingsAnchor('anchor-control', workspace);
    expect(anchor).toBe(`Session date: ${realSessionDate()}\nVALID KB IDS: #12345 (sa-agent → backend/src) UNVERIFIED`);
  });

  it('with unscanned-dirs.json the REAL gaps are appended AFTER the accepted findings', () => {
    writeIndex('anchor-with-dirs');
    writeUnscannedDirs(workspace, 'anchor-with-dirs', ['backend/src/database', 'backend/src/routes']);
    const anchor = compactSessionFindingsAnchor('anchor-with-dirs', workspace);
    expect(anchor).toContain('UNSCANNED DIRS (real): backend/src/database, backend/src/routes');
    expect(anchor.indexOf('UNSCANNED DIRS (real):')).toBeGreaterThan(anchor.indexOf('VALID KB IDS:'));
  });

  it('the session evidence is JSON with the dirs + the generatedAt stamp', () => {
    writeUnscannedDirs(workspace, 'anchor-json', ['backend/src/database']);
    const file = path.join(workspace, '.code-intel', 'sessions', 'anchor-json', 'unscanned-dirs.json');
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { dirs: string[]; generatedAt: string };
    expect(raw.dirs).toEqual(['backend/src/database']);
    expect(raw.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(readUnscannedDirs(workspace, 'anchor-json')).toEqual(['backend/src/database']);
  });

  it('an absent file yields NO dirs (the anchor never breaks)', () => {
    expect(readUnscannedDirs(workspace, 'never-written')).toEqual([]);
  });
});

describe('SA4E-445 UAT-7e010c33 — the idempotency control', () => {
  it('sanitizing the 7e010c33 fixture twice changes NOTHING the second time', () => {
    const once = sanitizeReport(reportOf('sa4e-445-uat-7e010c33.delivered-report.json'), REPO, SESSION).text;
    const twice = sanitizeReport(once, REPO, SESSION).text;
    expect(twice).toBe(once);
  });

  it('sanitizing the final-s445 fixture twice changes NOTHING the second time', () => {
    const once = sanitizeReport(reportOf('sa4e-445-uat-final-s445.delivered-report.json'), REPO, SESSION).text;
    const twice = sanitizeReport(once, REPO, SESSION).text;
    expect(twice).toBe(once);
  });
});

describe('SA4E-445 UAT-7e010c33 — the delegation summaries carry the REAL gaps', () => {
  it('the blocking summary carries the UNSCANNED DIRS line', () => {
    const summary = buildBlockingSummary('PLAN', [], [], '[HOST-VERIFIED STRUCTURED FINDINGS] table', 'tab-1', ['backend/src/database']);
    expect(summary).toContain('[UNSCANNED DIRS — REAL WORKSPACE ONLY] backend/src/database');
  });

  it('the blocking summary adds NOTHING when there is no gap', () => {
    const summary = buildBlockingSummary('PLAN', [], [], '[HOST-VERIFIED STRUCTURED FINDINGS] table', 'tab-1');
    expect(summary).not.toContain('UNSCANNED DIRS');
  });

  it('the async summary carries the UNSCANNED DIRS line', () => {
    const summary = buildAsyncSummary(1, 1, ['- a → b'], undefined, 'CLOSING', ['backend/src/database']);
    expect(summary).toContain('[UNSCANNED DIRS — REAL WORKSPACE ONLY] backend/src/database');
    expect(summary.endsWith('CLOSING')).toBe(true);
  });

  it('the async summary adds NOTHING when there is no gap', () => {
    const summary = buildAsyncSummary(1, 1, ['- a → b'], undefined, 'CLOSING');
    expect(summary).not.toContain('UNSCANNED DIRS');
    expect(summary.endsWith('CLOSING')).toBe(true);
  });
});

describe('SA4E-445 UAT-7e010c33 — the runtime names are NEVER a citation', () => {
  it('node.js and the other runtime names are NOT flagged', () => {
    const report = '- **GAP — runtime**: node.js, next.js, vue.js, react.js, express.js, nuxt.js, d3.js, three.js, chart.js: **UNVERIFIED**.';
    const out = sanitizeReport(report, REPO, SESSION).text;
    expect(out).not.toContain('file not found:');
  });
});
