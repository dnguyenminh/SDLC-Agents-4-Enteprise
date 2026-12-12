/**
 * SA4E-445 VÒNG 6 — TRỤ CỘT 5 (P0-3) — the evidence ledger's atomic save.
 *
 * LIVE EVIDENCE (the Windows file-lock incident of the round-5 runs): the
 * temp file was ALWAYS `{target}.tmp` — SHARED by every writer of the ledger
 * (the coordinator + N workers + the peer dispatcher). Two concurrent saves
 * wrote the SAME temp file ⇒ the rename moved a HALF-WRITTEN file onto the
 * target, or the rename failed with `EPERM` / `EBUSY` ⇒ the ledger was LOST.
 *
 * THE FIX (3 parts):
 *   1. the temp name is UNIQUE per write (`{pid}.{ts}.{4 random bytes}`);
 *   2. the rename is retried (max 5 attempts, short SYNCHRONOUS backoff) on
 *      the Windows lock codes (`EPERM` / `EBUSY` / `EACCES`);
 *   3. the LAST resort is a direct write of the target (same content) and the
 *      temp file is ALWAYS removed (the `finally`).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { emptyLedger, ledgerPath, saveLedger } from '../peer/evidence-ledger.js';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  const rename = actual.renameSync as unknown as (...args: unknown[]) => void;
  const mod = { ...actual } as Record<string, unknown>;
  return {
    ...mod,
    default: mod.default ?? actual,
    renameSync: vi.fn((...args: unknown[]) => rename(...args)),
  };
});

const renameMock = vi.mocked(fs.renameSync);
let WS = '';

/** A Windows-style file-lock error (the code the save retries on). */
function fsError(code: string): NodeJS.ErrnoException {
  const err = new Error(`rename failed: ${code}`) as NodeJS.ErrnoException;
  err.code = code;
  return err;
}

/** The temp files left in the session directory (must be EMPTY). */
function tmpFiles(sessionId: string): string[] {
  const dir = path.dirname(ledgerPath(sessionId, WS));
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'));
}

beforeEach(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-pillar5-'));
  renameMock.mockClear();
});

afterEach(() => {
  try { fs.rmSync(WS, { recursive: true, force: true }); } catch { /* best-effort */ }
});

describe('SA4E-445 Vòng 6 — Trụ cột 5 (P0-3): the ledger save is atomic + retried', () => {
  it('(e) a TRANSIENT rename failure (EPERM/EBUSY) is retried ⇒ the target is written', () => {
    const ledger = emptyLedger('sess-e', WS);
    renameMock.mockImplementationOnce(() => { throw fsError('EPERM'); });
    renameMock.mockImplementationOnce(() => { throw fsError('EBUSY'); });
    saveLedger(ledger);
    expect(renameMock).toHaveBeenCalledTimes(3);
    expect(fs.readFileSync(ledgerPath('sess-e', WS), 'utf8')).toBe(JSON.stringify(ledger));
    expect(tmpFiles('sess-e')).toHaveLength(0);
  });

  it('(e2) the rename retries at most 5 times ⇒ the direct write keeps the content', () => {
    const ledger = emptyLedger('sess-e2', WS);
    for (let i = 0; i < 5; i++) renameMock.mockImplementationOnce(() => { throw fsError('EACCES'); });
    saveLedger(ledger);
    expect(renameMock).toHaveBeenCalledTimes(5);
    expect(fs.readFileSync(ledgerPath('sess-e2', WS), 'utf8')).toBe(JSON.stringify(ledger));
    expect(tmpFiles('sess-e2')).toHaveLength(0);
  });

  it('(f) a NORMAL save writes the target with the right content (and no temp file)', () => {
    const ledger = emptyLedger('sess-f', WS);
    saveLedger(ledger);
    expect(renameMock).toHaveBeenCalledTimes(1);
    expect(fs.readFileSync(ledgerPath('sess-f', WS), 'utf8')).toBe(JSON.stringify(ledger));
    expect(tmpFiles('sess-f')).toHaveLength(0);
  });

  it('(g) the temp file name is UNIQUE (two saves in the SAME millisecond)', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    try {
      saveLedger(emptyLedger('sess-g', WS));
      saveLedger(emptyLedger('sess-g', WS));
      const names = renameMock.mock.calls.map((c) => String(c[0]));
      expect(names).toHaveLength(2);
      expect(names[0]).not.toBe(names[1]);
      for (const n of names) expect(n).toMatch(/\.\d+\.1700000000000\.[0-9a-f]{8}\.tmp$/);
    } finally {
      now.mockRestore();
    }
  });

  it('(g2) the temp file name carries the pid + the timestamp + 4 random bytes', () => {
    saveLedger(emptyLedger('sess-g2', WS));
    const tmp = String(renameMock.mock.calls[0]?.[0] ?? '');
    expect(tmp.startsWith(ledgerPath('sess-g2', WS))).toBe(true);
    expect(tmp.endsWith('.tmp')).toBe(true);
    expect(tmp).toContain(`.${process.pid}.`);
  });
});
