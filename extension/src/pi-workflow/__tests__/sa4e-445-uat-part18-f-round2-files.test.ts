/**
 * SA4E-445 JJ27 — agent-run-files tests (file level)
 *
 * Tests filesFromLedger, filesFromReply, recordWorkerFiles.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  filesFromLedger,
  filesFromReply,
  recordWorkerFiles,
} from '../peer/agent-run-files.js';
import { getAgentRuns, resetAgentRuns } from '../peer/agent-runs.js';
import { emptyLedger, saveLedger } from '../peer/evidence-ledger.js';

const TEST_ROOT = path.join(process.cwd(), '.test-jj27-files-' + Date.now());

function makeWorkspace() {
  fs.rmSync(TEST_ROOT, { recursive: true, force: true });
  fs.mkdirSync(TEST_ROOT, { recursive: true });
}

function cleanup() {
  fs.rmSync(TEST_ROOT, { recursive: true, force: true });
  resetAgentRuns();
}

function createLedgerWithEntries(sessionId: string, entries: any[]) {
  const ledger = emptyLedger(sessionId, TEST_ROOT);
  ledger.entries = entries.map(e => ({
    id: e.id,
    tool: e.tool,
    kind: e.kind,
    args: e.args ?? {},
    file: e.file,
    lineStart: e.lineStart,
    lineEnd: e.lineEnd,
    symbols: e.symbols ?? [],
    found: e.found,
    contentHash: e.contentHash,
    at: e.at,
    findingId: e.findingId,
    result: e.result,
    isError: e.isError,
  }));
  saveLedger(ledger);
}

function createValidFileReadEntry(overrides: Partial<any> = {}) {
  return {
    id: `entry-${Date.now()}-${Math.random()}`,
    tool: 'read_code_block',
    kind: 'file-read',
    args: { file_path: overrides.file, start_line: 1, end_line: 10 },
    file: overrides.file,
    lineStart: 1,
    lineEnd: 10,
    symbols: [],
    found: true,
    contentHash: 'hash-' + Math.random().toString(36).slice(2),
    at: new Date().toISOString(),
    findingId: undefined,
    result: 'file content',
    isError: false,
    ...overrides,
  };
}

describe('SA4E-445 JJ27 — filesFromLedger', () => {
  beforeEach(() => {
    makeWorkspace();
    resetAgentRuns();
  });
  afterEach(cleanup);

  it('only returns verified reads (found=true && contentHash exists)', () => {
    const sessionId = 'test-session-1';
    createLedgerWithEntries(sessionId, [
      createValidFileReadEntry({ file: 'src/a.ts', id: '1' }),
      { ...createValidFileReadEntry({ file: 'src/b.ts', id: '2' }), found: false, contentHash: undefined, isError: true, result: 'ENOENT' },
      createValidFileReadEntry({ file: 'src/c.ts', id: '3' }),
      { id: '4', tool: 'code_search', kind: 'symbol-search', args: {}, symbols: ['foo'], found: true, at: new Date().toISOString(), result: 'ok' },
    ]);

    const files = filesFromLedger(sessionId, TEST_ROOT);
    expect(files).toContain('src/a.ts');
    expect(files).toContain('src/c.ts');
    expect(files).not.toContain('src/b.ts');
    expect(files.length).toBe(2);
  });

  it('canonicalizes paths (POSIX, no ./ prefix)', () => {
    const sessionId = 'test-session-2';
    createLedgerWithEntries(sessionId, [
      createValidFileReadEntry({ file: '.\\src\\a.ts', id: '1' }),
      createValidFileReadEntry({ file: 'src/b.ts', id: '2' }),
    ]);

    const files = filesFromLedger(sessionId, TEST_ROOT);
    expect(files).toContain('src/a.ts');
    expect(files).toContain('src/b.ts');
    expect(files).not.toContain('.\\src\\a.ts');
  });
});

describe('SA4E-445 JJ27 — filesFromReply', () => {
  it('canonicalizes cited paths', () => {
    const reply = 'I read `src/a.ts` and `./src/b.ts` and found issues.';
    const files = filesFromReply(reply);
    expect(files).toContain('src/a.ts');
    expect(files).toContain('src/b.ts');
  });
});

describe('SA4E-445 JJ27 — recordWorkerFiles', () => {
  beforeEach(() => {
    makeWorkspace();
    resetAgentRuns();
  });
  afterEach(cleanup);

  it('uses ledger files when ledger is NOT empty (no fallback to reply)', () => {
    const sessionId = 'test-session-3';
    createLedgerWithEntries(sessionId, [createValidFileReadEntry({ file: 'src/ledger-file.ts', id: '1' })]);

    const runId = getAgentRuns().open({
      runId: `run-${Date.now()}`,
      role: 'qa-agent', scope: 'src', title: 'qa-agent → src', round: 1,
      attempt: 1, state: 'running', startedAt: new Date().toISOString(), filesCovered: [],
      parentTabId: 'parent-1', tabId: 'child-1',
    }).runId;

    recordWorkerFiles(runId, sessionId, TEST_ROOT, 'I read `src/reply-file.ts`');

    const run = getAgentRuns().get(runId);
    expect(run?.filesCovered).toContain('src/ledger-file.ts');
    expect(run?.filesCovered).not.toContain('src/reply-file.ts');
  });

  it('falls back to reply ONLY when ledger is empty', () => {
    const sessionId = 'test-session-4';
    createLedgerWithEntries(sessionId, []);

    const runId = getAgentRuns().open({
      runId: `run-${Date.now()}`,
      role: 'qa-agent', scope: 'src', title: 'qa-agent → src', round: 1,
      attempt: 1, state: 'running', startedAt: new Date().toISOString(), filesCovered: [],
      parentTabId: 'parent-1', tabId: 'child-1',
    }).runId;

    recordWorkerFiles(runId, sessionId, TEST_ROOT, 'I read `src/reply-file.ts`');

    const run = getAgentRuns().get(runId);
    expect(run?.filesCovered).toContain('src/reply-file.ts');
  });

  it('deduplicates bare name + full path', () => {
    const sessionId = 'test-session-5';
    createLedgerWithEntries(sessionId, [createValidFileReadEntry({ file: 'src/expressionNodes.ts', id: '1' })]);

    const runId = getAgentRuns().open({
      runId: `run-${Date.now()}`,
      role: 'qa-agent', scope: 'src', title: 'qa-agent → src', round: 1,
      attempt: 1, state: 'running', startedAt: new Date().toISOString(), filesCovered: [],
      parentTabId: 'parent-1', tabId: 'child-1',
    }).runId;

    recordWorkerFiles(runId, sessionId, TEST_ROOT, 'I read `expressionNodes.ts` and `src/expressionNodes.ts`');

    const run = getAgentRuns().get(runId);
    const covered = run?.filesCovered ?? [];
    const exprNodes = covered.filter(f => f.includes('expressionNodes.ts'));
    expect(exprNodes.length).toBe(1);
  });
});