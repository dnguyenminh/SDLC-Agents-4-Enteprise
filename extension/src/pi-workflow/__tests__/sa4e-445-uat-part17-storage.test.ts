/**
 * SA4E-445 PHẦN 17 — the STORAGE half of the PHẦN 16 review findings.
 *
 * (Split out of sa4e-445-uat-part17.test.ts: that file was at 214 lines.)
 *
 *   P1-1 — a torn JSONL line does not void the cost ledger; the summary is
 *          written through a UNIQUE temp file (15 workers flush concurrently).
 *   P1-2 — "clear ALL chat history" deletes the SDK transcripts too (the
 *          evidence purge only removed `.pi/sessions/<tabId>/`).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  readLedgerRecords, writeLedgerSummary, ledgerPath, ledgerSummaryTempPath,
} from '../economizer/ledger-store.js';
import { purgeSessionTranscripts } from '../session-host/session-transcript-purge.js';

let ws = '';
beforeEach(() => {
  ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-p17s-'));
});
afterEach(() => {
  try { fs.rmSync(ws, { recursive: true, force: true }); } catch { /* best effort */ }
});

describe('SA4E-445 PHẦN 17 (P1-1) — the cost ledger survives a torn line', () => {
  it('a broken line does not void the other rows', () => {
    const file = ledgerPath(ws);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const row = {
      kind: 'exec',
      usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 3, usd: 0 },
      effectiveTokens: 3,
    };
    fs.writeFileSync(file, `${JSON.stringify(row)}\n{"torn":\n${JSON.stringify(row)}\n`, 'utf8');
    // The old code parsed every line in ONE try/catch ⇒ one torn line made
    // the whole ledger read as EMPTY ⇒ the summary was rewritten with zeros.
    expect(readLedgerRecords(ws).length).toBe(2);
  });

  it('the summary is written through a UNIQUE temp file (no leftover .tmp)', () => {
    const file = path.join(path.dirname(ledgerPath(ws)), 'cost-summary.json');
    const first = ledgerSummaryTempPath(file);
    const second = ledgerSummaryTempPath(file);
    expect(first).not.toBe(second);
    expect(first.endsWith('.tmp')).toBe(true);
    writeLedgerSummary(ws, {
      calls: 3, input: 1, output: 2, cacheRead: 0, cacheWrite: 0,
      totalTokens: 3, effectiveTokens: 3, usd: 0, overheadEffectiveTokens: 0,
    } as never);
    const dir = path.dirname(ledgerPath(ws));
    const leftovers = fs.readdirSync(dir).filter((f) => f.includes('.tmp'));
    expect(leftovers).toEqual([]);
    expect(fs.existsSync(path.join(dir, 'cost-summary.json'))).toBe(true);
  });
});

describe('SA4E-445 PHẦN 17 (P1-2) — "clear ALL chat history" deletes the transcripts', () => {
  it('the SDK transcripts are deleted, the evidence directories stay', () => {
    const dir = path.join(ws, '.code-intel', 'sessions');
    fs.mkdirSync(path.join(dir, 'tab-1'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'tab-1', 'worker-findings-index.json'), '{}', 'utf8');
    fs.writeFileSync(path.join(dir, '2026-12-01T08-25-34-643Z_uuid.jsonl'), '{}', 'utf8');
    fs.writeFileSync(path.join(dir, '2026-12-01T08-26-00-000Z_uuid2.jsonl'), '{}', 'utf8');
    const removed = purgeSessionTranscripts(ws);
    expect(removed).toBe(2);
    expect(fs.existsSync(path.join(dir, '2026-12-01T08-25-34-643Z_uuid.jsonl'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'tab-1', 'worker-findings-index.json'))).toBe(true);
  });
});
