/**
 * SA4E-445 Part 18(E) — Tests for JJ30 (duplicate role prefix in session-findings-anchor).
 *
 * JJ30: `compactSessionFindingsAnchor` duplicates the role prefix (`sa-agent → sa-agent →`)
 *       burning ~960/1200 chars ⇒ truncates `F-02` to `[LO` and drops `F-03..F-06`.
 *       Fix: (1) only prepend `${e.role} → ` when `!e.scope.startsWith(`${e.role} → `)`;
 *            (2) raise `MAX_GROUNDED_FINDINGS_CHARS` from `1200` → `2400`;
 *            (3) keep the whole `ACCEPTED FINDINGS` block first and cut on a `\n` boundary.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { compactSessionFindingsAnchor, MAX_GROUNDED_FINDINGS_CHARS } from '../session-host/session-findings-anchor.js';
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import { readVerifiedFindings } from '../peer/verified-findings-store.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import { buildSessionIndex, type WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';

/** A fake KB — `mem_ingest` returns a sequential id like the backend. */
const makeKb = () => {
  let next = 900;
  return { callTool: vi.fn(async (name: string) => (name === 'mem_ingest' ? `Knowledge entry created: id=${++next}` : 'ok')) };
};

let ws = '';
beforeEach(() => {
  ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-e-anchor-'));
  setWorkerFindingsKb(makeKb() as never);
  fs.mkdirSync(path.join(ws, '.code-intel', 'sessions', 'test-session'), { recursive: true });
});

afterEach(() => {
  try { fs.rmSync(ws, { recursive: true, force: true }); } catch { /* best effort */ }
});

/** Helper to create a mock index file */
function writeMockIndex(entries: WorkerFindingIndexEntry[]): void {
  const indexFile = path.join(ws, '.code-intel', 'sessions', 'test-session', 'worker-findings-index.json');
  fs.writeFileSync(indexFile, JSON.stringify({ entries }, null, 2), 'utf8');
}

/** Create a basic entry with given overrides. */
function makeEntry(overrides: Partial<WorkerFindingIndexEntry> = {}): WorkerFindingIndexEntry {
  return {
    kbId: 12345,
    role: 'sa-agent',
    scope: 'sa-agent → backend/src/modules/pega/expression',
    round: 1,
    verifier: false,
    sessionId: 'test-session',
    roleTitle: 'sa-agent',
    title: 'sa-agent → expression',
    task: 'review',
    declaredCount: 1,
    verifiedCount: 0,
    chars: 100,
    createdAt: '2026-12-02T00:00:00.000Z',
    ...overrides,
  };
}

describe('SA4E-445 JJ30 — duplicate role prefix in session-findings-anchor (pre-fix)', () => {
  it('MAX_GROUNDED_FINDINGS_CHARS was 1200 (pre-fix)', () => {
    // After fix, this SHOULD be 2400
    // This test documents the expected value after fix
    expect(MAX_GROUNDED_FINDINGS_CHARS).toBe(2400);
  });

  it('scope with existing role prefix should NOT duplicate it', () => {
    writeMockIndex([makeEntry({
      kbId: 12345,
      role: 'sa-agent',
      scope: 'sa-agent → backend/src/modules/pega/expression',
      title: 'sa-agent → expression',
    })]);

    const anchor = compactSessionFindingsAnchor('test-session', ws);
    
    expect(anchor).not.toMatch(/sa-agent → sa-agent →/);
    expect(anchor).toContain('sa-agent → backend/src/modules/pega/expression');
  });

  it('scope without role prefix should get it prepended', () => {
    writeMockIndex([makeEntry({
      kbId: 12346,
      role: 'qa-agent',
      scope: 'e2e/src/screenplay/questions',
      roleTitle: 'qa-agent',
      title: 'qa-agent → questions',
    })]);

    const anchor = compactSessionFindingsAnchor('test-session', ws);
    
    expect(anchor).toContain('qa-agent → e2e/src/screenplay/questions');
    expect(anchor).not.toContain('qa-agent → qa-agent → ');
  });

  it('anchor should NOT truncate in the middle of a finding ID like [LO', () => {
    const entries = Array.from({ length: 12 }, (_, i) => makeEntry({
      kbId: 10000 + i,
      scope: `sa-agent → file-${i}.ts`,
      title: `sa-agent → file-${i}`,
    }));
    writeMockIndex(entries);
    
    const anchor = compactSessionFindingsAnchor('test-session', ws);
    
    const entryCount = (anchor.match(/#\d+ \(/g) || []).length;
    expect(entryCount).toBeGreaterThan(8);
  });
});