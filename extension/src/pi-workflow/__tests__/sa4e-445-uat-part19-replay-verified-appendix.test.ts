/**
 * SA4E-445 Vòng 2 (P0 mục 4b) — the HOST GUARD that appends the verified
 * findings the coordinator DROPPED.
 *
 * LIVE EVIDENCE (UAT `6b8fcb54` r1): the coordinator's report omitted the
 * verified entry `#653237` (`analyzer-declare.ts:24-27`) ⇒ `userMetScopes = 0/4`.
 *
 * The test uses a REAL workspace layout (`.pi/sessions/<tab>/…`) — the guard
 * reads the same files the host reads.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  HOST_APPENDED_VERIFIED_HEADING,
  appendMissingVerifiedFindings,
} from '../session-host/coordinator-verified-appendix.js';
import { visibleTextOf } from '../session-host/turn-visible-prompt.js';
import { readDeliveredReport } from '../session-host/delivered-report-store.js';

/** The findings body of ONE worker (the local copy on disk). */
const BODY = [
  'FINDING: the declared count is never checked',
  'backend/src/modules/pega/semantic/analyzer-declare.ts:24-27 — declaredCount is read but never compared',
  'FINDINGS: 1',
].join('\n');

/** One index row of a worker. */
function row(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kbId: 653237, role: 'dev-agent', scope: 'dev-agent → backend/src/modules/pega/semantic/analyzer-declare.ts',
    round: 1, verifier: false, chars: 128, createdAt: '2026-12-04T07:00:00.000Z',
    verified: true, declaredCount: 1, ...over,
  };
}

/** Write the index + the local copy of the findings of one session. */
function seed(root: string, tab: string, rows: Record<string, unknown>[], body = BODY): string {
  const dir = path.join(root, '.code-intel', 'sessions', tab);
  fs.mkdirSync(dir, { recursive: true });
  const localPath = path.join(dir, 'findings', 'analyzer-declare.md');
  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  fs.writeFileSync(localPath, body, 'utf8');
  const withPath = rows.map((r) => ({ localPath, ...r }));
  fs.writeFileSync(path.join(dir, 'worker-findings-index.json'), JSON.stringify({ entries: withPath }, null, 2), 'utf8');
  return localPath;
}

/** A collector double (the visible-text path reads `.text` / `.thinking`). */
function collector(text: string): { chunks: unknown[]; toolCalls: unknown[]; text: string; thinking: string } {
  return { chunks: [], toolCalls: [], text, thinking: '' };
}

describe('SA4E-445 Vòng 2 mục 4b — the host appendix of the dropped verified findings', () => {
  let root: string;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-appendix-')); });
  afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

  it('AC1: appends the verified finding the report DROPPED (heading + #id + file:line)', () => {
    seed(root, 'tab-1', [row()]);
    const out = appendMissingVerifiedFindings('Báo cáo: không có gì.', root, 'tab-1');
    expect(out).toContain(HOST_APPENDED_VERIFIED_HEADING);
    expect(out).toContain('#653237');
    expect(out).toContain('analyzer-declare.ts:24-27');
  });

  it('AC2: the report already carries the #id ⇒ the output is UNCHANGED', () => {
    seed(root, 'tab-2', [row()]);
    const input = 'Báo cáo: [#653237] đã kiểm tra.';
    expect(appendMissingVerifiedFindings(input, root, 'tab-2')).toBe(input);
  });

  it('AC3: the report already carries the main file name ⇒ NOTHING is appended', () => {
    seed(root, 'tab-3', [row()]);
    const input = 'Báo cáo: analyzer-declare.ts đã xem.';
    expect(appendMissingVerifiedFindings(input, root, 'tab-3')).toBe(input);
  });

  it('AC4: an unverified entry (verified:false) is NOT appended', () => {
    seed(root, 'tab-4a', [row({ verified: false })]);
    const input = 'Báo cáo.';
    expect(appendMissingVerifiedFindings(input, root, 'tab-4a')).toBe(input);
  });

  it('AC4: an entry with declaredCount:0 is NOT appended', () => {
    seed(root, 'tab-4b', [row({ declaredCount: 0 })]);
    const input = 'Báo cáo.';
    expect(appendMissingVerifiedFindings(input, root, 'tab-4b')).toBe(input);
  });

  it('AC5: an empty index ⇒ the output is UNCHANGED (no throw)', () => {
    seed(root, 'tab-5a', []);
    const input = 'Báo cáo.';
    expect(appendMissingVerifiedFindings(input, root, 'tab-5a')).toBe(input);
  });

  it('AC5: a CORRUPT index ⇒ the output is UNCHANGED (never throws)', () => {
    const dir = path.join(root, '.code-intel', 'sessions', 'tab-5b');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'worker-findings-index.json'), '{not json', 'utf8');
    const input = 'Báo cáo.';
    expect(appendMissingVerifiedFindings(input, root, 'tab-5b')).toBe(input);
  });

  it('AC6: the guard is IDEMPOTENT (the 2nd call changes nothing)', () => {
    seed(root, 'tab-6', [row()]);
    const once = appendMissingVerifiedFindings('Báo cáo.', root, 'tab-6');
    const twice = appendMissingVerifiedFindings(once, root, 'tab-6');
    expect(twice).toBe(once);
    expect(once.match(/HOST-APPENDED/g)?.length ?? 0).toBe(1);
  });

  it('AC7: a PEER turn NEVER gets the coordinator appendix (and writes NO artifact)', async () => {
    seed(root, 'tab-7', [row()]);
    const out = await visibleTextOf(collector('worker report') as never, root, 'tab-7', 'peer');
    expect(out).not.toContain(HOST_APPENDED_VERIFIED_HEADING);
    expect(readDeliveredReport(root, 'tab-7')).toBeNull();
    expect(fs.existsSync(path.join(root, '.code-intel', 'sessions', 'tab-7', 'delivered-report.json'))).toBe(false);
  });

  it('AC8: the NORMAL coordinator path writes the artifact (source coordinator-report) with the appendix', async () => {
    seed(root, 'tab-8', [row()]);
    const out = await visibleTextOf(collector('Báo cáo cuối.') as never, root, 'tab-8', 'user');
    expect(out).toContain(HOST_APPENDED_VERIFIED_HEADING);
    const artifact = readDeliveredReport(root, 'tab-8');
    expect(artifact?.source).toBe('coordinator-report');
    expect(artifact?.report).toContain(HOST_APPENDED_VERIFIED_HEADING);
    expect(artifact?.report).toBe(out);
    expect(artifact?.deliveredAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('AC9: a coordinator WITHOUT an index ⇒ NO artifact and the text is UNCHANGED', async () => {
    const out = await visibleTextOf(collector('a normal answer') as never, root, 'tab-9', 'user');
    expect(out).toBe('a normal answer');
    expect(readDeliveredReport(root, 'tab-9')).toBeNull();
    expect(fs.existsSync(path.join(root, '.code-intel', 'sessions', 'tab-9', 'delivered-report.json'))).toBe(false);
  });

  it('AC9b: an EMPTY visible text ⇒ NO artifact (an empty report would false-pass I2)', async () => {
    seed(root, 'tab-9b', [row()]);
    const out = await visibleTextOf(collector('') as never, root, 'tab-9b', 'user');
    expect(out.trim().length).toBeGreaterThan(0);
    const artifact = readDeliveredReport(root, 'tab-9b');
    expect(artifact?.report ?? '').not.toBe('');
  });

  it('the excerpt comes from the LOCAL body (never invented)', () => {
    seed(root, 'tab-10', [row()], 'the real body line\nFINDINGS: 1');
    const out = appendMissingVerifiedFindings('Báo cáo.', root, 'tab-10');
    expect(out).toContain('the real body line');
    expect(out).not.toContain('declaredCount is read but never compared');
  });
});
