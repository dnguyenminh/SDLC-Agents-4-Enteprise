/** SA4E-445 B0: the cost-ledger extension measures the provider's OWN usage. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createCostLedgerExtension } from '../cost-ledger-extension.js';
import { readLedgerRecords, readLedgerSummary } from '../ledger-store.js';

type Handler = (event: any, ctx?: any) => any;

let root: string;
let handlers: Record<string, Handler>;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'econ-cost-'));
  handlers = {};
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** Builds the extension over a fake Pi API. */
function setup(): void {
  const ext = createCostLedgerExtension({ workspaceRoot: root, sessionId: 'tab-1', role: 'DEV' });
  const pi = { on: (ev: string, fn: Handler) => { handlers[ev] = fn; return () => {}; } };
  (ext as any).factory(pi);
}

/** An assistant message with a provider usage block. */
function assistant(total: number): any {
  return {
    role: 'assistant',
    model: 'claude-sonnet-5',
    timestamp: 1000 + total,
    usage: {
      input: total, output: 10, cacheRead: 100, cacheWrite: 0, totalTokens: total + 110,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0.01 },
    },
  };
}

describe('cost-ledger extension', () => {
  it('records one row per assistant message', () => {
    setup();
    handlers.message_end({ message: assistant(1000) }, { model: { cost: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1 } } });
    handlers.message_end({ message: assistant(2000) }, { model: { cost: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1 } } });
    const rows = readLedgerRecords(root);
    expect(rows).toHaveLength(2);
    expect(rows[0].model).toBe('claude-sonnet-5');
    expect(rows[0].role).toBe('DEV');
    expect(rows[0].kind).toBe('exec');
  });

  it('ignores messages without usage and non-assistant messages', () => {
    setup();
    handlers.message_end({ message: { role: 'user', content: 'hi' } });
    handlers.message_end({ message: { role: 'assistant', usage: { totalTokens: 0 } } });
    expect(readLedgerRecords(root)).toHaveLength(0);
  });

  it('writes the summary when the turn ends', () => {
    setup();
    handlers.message_end({ message: assistant(1000) });
    handlers.agent_end({});
    const summary = readLedgerSummary(root);
    expect(summary?.calls).toBe(1);
    expect(summary?.input).toBe(1000);
  });

  it('never throws on a malformed message', () => {
    setup();
    expect(() => handlers.message_end({ message: null })).not.toThrow();
    expect(() => handlers.message_end({})).not.toThrow();
  });
});
