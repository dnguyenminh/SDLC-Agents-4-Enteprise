/**
 * SA4E-445 Part 18(E), JJ30 lane 3 — preserve complete grounded anchor items.
 * The old hard slice can delete ACCEPTED FINDINGS or cut a finding at `[LO`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  compactSessionFindingsAnchor,
  MAX_GROUNDED_FINDINGS_CHARS,
  realSessionDate,
} from '../session-host/session-findings-anchor.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import type { VerifiedFindingRecord } from '../peer/models/structured-finding.js';

const SESSION_ID = 'jj30-lane-e';
let workspace = '';

function indexEntry(id: number, scope: string): WorkerFindingIndexEntry {
  return {
    kbId: id, role: 'sa-agent', scope, round: 1, verifier: false,
    chars: 100, createdAt: '2026-12-02T00:00:00.000Z', declaredCount: 1, verifiedCount: 0,
  };
}

function finding(id: number): VerifiedFindingRecord {
  const findingId = `F-${String(id).padStart(2, '0')}`;
  return {
    id: findingId, workerTabId: `worker-${id}`, role: 'sa-agent', scope: 'semantic', round: 1,
    file_path: `backend/src/modules/pega/semantic/analyzer-${id}.ts`, start_line: id, end_line: id + 2,
    quoted_code: `const finding${id} = true;`, severity: id === 2 ? 'LOW' : 'MEDIUM',
    symptom: `Accepted finding ${findingId} must remain complete without a truncated coordinator token.`,
    root_cause: 'The old anchor sliced through a complete finding.',
    verifiedAt: '2026-12-02T00:00:00.000Z',
  };
}

function writeStore(name: string, value: unknown): void {
  const directory = path.join(workspace, '.code-intel', 'sessions', SESSION_ID);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, name), JSON.stringify(value), 'utf8');
}

function writeUatFixture(): void {
  const entries = Array.from({ length: 12 }, (_, i) => indexEntry(
    652322 + i,
    `sa-agent → backend/src/modules/pega/${'very-long-scope-segment/'.repeat(3)}scope-${i}`,
  ));
  writeStore('worker-findings-index.json', { entries });
  writeStore('verified-findings.json', { findings: Array.from({ length: 6 }, (_, i) => finding(i + 1)) });
}

function expectCompleteIdItems(anchor: string): void {
  const line = anchor.split('\n').find((value) => value.startsWith('VALID KB IDS: '));
  if (!line) return;
  for (const item of line.slice('VALID KB IDS: '.length).split(' | ')) {
    expect(item).toMatch(/^#\d+ \(.+\) (NO FINDINGS|GAP|UNVERIFIED|QUOTE-MATCHED|VERIFIED|REFUTED)$/);
  }
}

beforeEach(() => {
  workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-jj30-lane-e-'));
});

afterEach(() => {
  fs.rmSync(workspace, { recursive: true, force: true });
});

describe('SA4E-445 JJ30 lane E — item-aware anchor trimming', () => {
  it('keeps zero duplicated role prefixes with 12 index rows and 6 findings', () => {
    writeUatFixture();
    const anchor = compactSessionFindingsAnchor(SESSION_ID, workspace);
    expect(anchor.match(/\b([\w-]+) → \1 →/g) ?? []).toHaveLength(0);
  });

  it('keeps all six accepted findings intact, including F-02 [LOW]', () => {
    writeUatFixture();
    const anchor = compactSessionFindingsAnchor(SESSION_ID, workspace);
    for (let id = 1; id <= 6; id += 1) {
      const findingId = `F-${String(id).padStart(2, '0')}`;
      expect(anchor).toContain(`${findingId} backend/`);
      expect(anchor).toContain(`Accepted finding ${findingId} must remain complete without a truncated coordinator token.`);
    }
    expect(anchor).not.toMatch(/\[LO(?:\s*\||$)/);
  });

  it('stays within the cap and retains complete findings at the extreme', () => {
    const entries = Array.from({ length: 48 }, (_, i) => indexEntry(640000 + i, `sa-agent → ${'x'.repeat(180)}-${i}`));
    writeStore('worker-findings-index.json', { entries });
    writeStore('verified-findings.json', { findings: Array.from({ length: 24 }, (_, i) => finding(i + 1)) });
    const anchor = compactSessionFindingsAnchor(SESSION_ID, workspace);
    expect(anchor.length).toBeLessThanOrEqual(MAX_GROUNDED_FINDINGS_CHARS);
    expect(anchor).toContain('ACCEPTED FINDINGS: F-01 ');
    expect(anchor).toContain('Accepted finding F-01 must remain complete without a truncated coordinator token.');
    expectCompleteIdItems(anchor);
  });

  it('preserves the legacy date + VALID KB IDS output without findings', () => {
    writeStore('worker-findings-index.json', { entries: [indexEntry(12345, 'sa-agent → backend/src')] });
    const anchor = compactSessionFindingsAnchor(SESSION_ID, workspace);
    expect(anchor).toBe(`Session date: ${realSessionDate()}\nVALID KB IDS: #12345 (sa-agent → backend/src) UNVERIFIED`);
    expect(anchor).not.toContain('ACCEPTED FINDINGS');
  });

  it('always retains the real session date when data exists', () => {
    writeStore('worker-findings-index.json', { entries: Array.from({ length: 48 }, (_, i) => indexEntry(650000 + i, `sa-agent → ${'y'.repeat(180)}`)) });
    writeStore('verified-findings.json', { findings: Array.from({ length: 24 }, (_, i) => finding(i + 1)) });
    const anchor = compactSessionFindingsAnchor(SESSION_ID, workspace);
    expect(anchor.startsWith(`Session date: ${realSessionDate()}\n`)).toBe(true);
  });
});
