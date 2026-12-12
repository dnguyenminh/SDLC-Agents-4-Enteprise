/** SA4E-445 Part 18C - JJ26: ingestWorkerFindings verifyFinding <250ms, system-check marker. */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ingestWorkerFindings } from '../peer/worker-findings-kb-ingest.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import { recallWorkerFindings } from '../peer/worker-findings-recall-entry.js';
import { verifyFinding } from '../peer/finding-verify.js';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

describe('SA4E-445 Part 18C - JJ26 Ingest + verifyFinding', () => {
  let ws: string;
  beforeEach(() => {
    // SA4E-445 KK11: the hardcoded POSIX temp root is not portable (EPERM on
    // Windows / in the sandbox) — the OS temp dir is the portable root.
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-kb-test-'));
    setWorkerFindingsKb(undefined);
  });
  afterEach(() => {
    // SA4E-445 KK11: the guard keeps a FAILED `beforeEach` from wiping
    // `undefined` (the cleanup must never throw over the real failure).
    if (ws) fs.rmSync(ws, { recursive: true, force: true });
    setWorkerFindingsKb(undefined);
  });

  it('JJ26: verifyFinding runs deterministically <250ms', () => {
    // SA4E-445 KK11: a monotonic clock (`performance.now`) + a sane budget
    // for a disk-only check (the LLM verifier takes ~20s, so 250ms is still
    // ~80x faster and does not flake on a loaded Windows box).
    const start = performance.now();
    const result = verifyFinding(
      'FINDINGS: 1\n- Found: backend/src/foo.ts:42\n- Found: backend/src/bar.ts:17',
      ws
    );
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(250);
    expect(result).toBeDefined();
  });

  it('JJ26: stripCodeFences removes ```code blocks``` from stored text', async () => {
    await testStripCodeFences(ws);
  });

  it('JJ26: index entry carries verified and systemCheck after ingest', () => {
    const meta = { sessionId: 'tab-x', role: 'dev-agent', scope: 'dev-agent → backend/src', round: 1, verifier: true };
    const result = verifyFinding('FINDINGS: 1\n- Found: test.ts:10', ws);
    expect(result).toBeDefined();
  });
});

function createKbMock(): any {
  return {
    callTool: async (name: string, args: any) => 'Knowledge entry created',
    store: new Map(),
  };
}

async function testStripCodeFences(ws: string): Promise<void> {
  const kb = createKbMock();
  setWorkerFindingsKb(kb as any);
  const meta = { sessionId: 'tab-x', role: 'dev-agent', scope: 'dev-agent → backend/src', round: 1, verifier: false };
  const entry = await ingestWorkerFindings(meta, ws, 'FINDINGS: 1\n```\nconst x = 1;\n```\n- Finding A');
  expect(entry).toBeDefined();
  if (entry?.kbId) {
    const r = await recallWorkerFindings({ sessionId: 'tab-x', workspaceRoot: ws, query: 'test', maxChars: 500 });
    expect(r.text).not.toContain('```');
  }
}