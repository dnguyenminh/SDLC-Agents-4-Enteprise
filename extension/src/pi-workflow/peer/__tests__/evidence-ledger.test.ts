/**
 * EBV — Evidence Ledger: idempotent recording, empty-search marking, render.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  emptyLedger, recordToolResult, renderLedger, toolEntryId, loadLedger, saveLedger,
} from '../evidence-ledger.js';
import type { ToolLiveEvent } from '../../pi-event-mapper.js';

const WS = fs.mkdtempSync(path.join(os.tmpdir(), 'ebv-ledger-'));
const ev = (name: string, args: Record<string, unknown>, result: string): ToolLiveEvent =>
  ({ phase: 'end', id: name + Math.random(), name, args, result });

describe('evidence-ledger', () => {
  it('records a file-read with a content hash', () => {
    const l = emptyLedger('s1', WS);
    const e = recordToolResult(l, ev('read_code_block', { file_path: 'a/b.ts', start_line: 1, end_line: 10 }, 'code'), WS);
    expect(e?.kind).toBe('file-read');
    expect(e?.file).toBe('a/b.ts');
    expect(e?.lineEnd).toBe(10);
    expect(e?.contentHash).toBeTruthy();
    expect(l.entries).toHaveLength(1);
  });

  it('marks an empty grep found=false with no symbols (I2)', () => {
    const l = emptyLedger('s1', WS);
    recordToolResult(l, ev('grep', { pattern: 'getTokenResponse', path: 'backend/src' }, 'No matches found'), WS);
    const e = l.entries[0]!;
    expect(e.found).toBe(false);
    expect(e.symbols).toEqual([]);
  });

  it('is idempotent by (tool,args)', () => {
    const l = emptyLedger('s1', WS);
    const args = { pattern: 'foo', path: 'src' };
    recordToolResult(l, ev('grep', args, 'No matches found'), WS);
    recordToolResult(l, ev('grep', args, 'No matches found'), WS);
    expect(l.entries).toHaveLength(1);
    expect(toolEntryId('grep', args)).toBe(l.entries[0]!.id);
  });

  it('ignores non-tracked tools and start-phase events', () => {
    const l = emptyLedger('s1', WS);
    expect(recordToolResult(l, { phase: 'start', id: 'x', name: 'read', args: {} }, WS)).toBeNull();
    expect(recordToolResult(l, ev('peer_send', {}, 'ok'), WS)).toBeNull();
    expect(l.entries).toHaveLength(0);
  });

  it('round-trips through disk (save/load) and degrades on corrupt', () => {
    const l = emptyLedger('s2', WS);
    recordToolResult(l, ev('grep', { pattern: 'bar', path: 'src' }, 'No matches found'), WS);
    saveLedger(l);
    expect(loadLedger('s2', WS).entries).toHaveLength(1);
    const file = path.join(WS, '.code-intel', 'sessions', 's3', 'evidence-ledger.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{corrupt');
    expect(loadLedger('s3', WS).entries).toEqual([]);
  });

  it('renders a bounded table and an empty marker', () => {
    const l = emptyLedger('s1', WS);
    expect(renderLedger(l)).toContain('[LEDGER empty');
    for (let i = 0; i < 30; i++) recordToolResult(l, ev('grep', { pattern: `p${i}`, path: 'src' }, 'No matches found'), WS);
    expect(renderLedger(l, 5).split('\n')).toHaveLength(6); // header + 5 rows
  });
});