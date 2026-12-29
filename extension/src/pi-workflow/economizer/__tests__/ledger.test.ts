/** SA4E-445 B0: the cost ledger — one definition of cost for every mechanism. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { CostLedger, totalsFromLedger } from '../ledger.js';
import { ledgerPath, readLedgerRecords, readLedgerSummary, summaryPath } from '../ledger-store.js';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'econ-ledger-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const execUsage = { input: 1000, output: 200, cacheRead: 5000, cacheWrite: 0, totalTokens: 6200, usd: 0 };

describe('CostLedger', () => {
  it('records a call and accumulates the cache-aware effective cost', () => {
    const ledger = new CostLedger(root);
    ledger.record({ sessionId: 'tab-1', role: 'DEV', model: 'claude-sonnet-5', kind: 'exec', mechanism: 'exec', usage: execUsage });
    const totals = ledger.snapshot();
    expect(totals.calls).toBe(1);
    expect(totals.input).toBe(1000);
    expect(totals.cacheRead).toBe(5000);
    expect(totals.effectiveTokens).toBe(1000 + 500 + 1000);
    expect(totals.overheadEffectiveTokens).toBe(0);
  });

  it('keeps mechanism overhead in the SAME account but separates it from exec', () => {
    const ledger = new CostLedger(root);
    ledger.record({ sessionId: 't', role: 'DEV', model: 'claude-sonnet-5', kind: 'exec', mechanism: 'exec', usage: execUsage });
    ledger.record({
      sessionId: 't', role: 'DEV', model: 'economizer', kind: 'overhead', mechanism: 'loop-judge',
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 500, usd: 0 },
      // The mechanism already priced its own call — the ledger must not price it twice.
      effectiveOverride: 2500,
    });
    const totals = ledger.snapshot();
    expect(totals.overheadEffectiveTokens).toBe(2500);
    expect(totals.effectiveTokens).toBe(1000 + 500 + 1000 + 2500);
  });

  it('persists every row as JSONL and rebuilds the same totals', () => {
    const ledger = new CostLedger(root);
    ledger.record({ sessionId: 't', role: 'DEV', model: 'gpt-4o', kind: 'exec', mechanism: 'exec', usage: execUsage });
    ledger.flush();
    expect(fs.existsSync(ledgerPath(root))).toBe(true);
    const rows = readLedgerRecords(root);
    expect(rows).toHaveLength(1);
    expect(rows[0].model).toBe('gpt-4o');
    expect(readLedgerSummary(root)?.calls).toBe(1);
    expect(totalsFromLedger(root).effectiveTokens).toBe(ledger.snapshot().effectiveTokens);
  });

  it('never throws when the workspace is not writable', () => {
    const blocked = path.join(root, 'blocked');
    fs.writeFileSync(blocked, 'not a directory');
    const ledger = new CostLedger(blocked);
    expect(() => ledger.record({
      sessionId: 't', role: 'DEV', model: 'gpt-4o', kind: 'exec', mechanism: 'exec', usage: execUsage,
    })).not.toThrow();
  });

  it('writes the summary next to the ledger', () => {
    const ledger = new CostLedger(root);
    ledger.flush();
    expect(summaryPath(root)).toContain(path.join('.code-intel', 'economizer'));
  });

  // SA4E-445 PHẦN 16 (`II1`) — TWO instances write ONE summary file for the
  // same workspace (the cost-ledger extension + the loop-judge extension).
  // The summary must be the AGGREGATE of the JSONL, not the totals of the
  // instance that happens to flush last (it wrote all zeros).
  it('flushes the AGGREGATE of the workspace ledger, not the instance totals', () => {
    const cost = new CostLedger(root);
    cost.record({ sessionId: 't1', role: 'DEV', model: 'gpt-4o', kind: 'exec', mechanism: 'exec', usage: execUsage });
    const judge = new CostLedger(root);
    expect(judge.snapshot().calls).toBe(0);
    judge.flush();
    const summary = readLedgerSummary(root);
    expect(summary?.calls).toBe(1);
    expect(summary?.effectiveTokens).toBe(totalsFromLedger(root).effectiveTokens);
    expect(summary?.effectiveTokens).toBeGreaterThan(0);
  });
});
