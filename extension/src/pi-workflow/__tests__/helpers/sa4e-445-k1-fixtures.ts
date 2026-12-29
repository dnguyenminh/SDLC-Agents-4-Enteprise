/**
 * SA4E-445 K1 — shared test fixtures for K1 fallback tests.
 */
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import type { WorkerLoopState, WorkerLoopSessionContext } from '../worker-work-loop-types.js';

export let MOCK_SESSION_ID = 'test-sess-k1';
export let MOCK_WORKSPACE: string;

export function setMockSessionId(id: string): void {
  MOCK_SESSION_ID = id;
}

export function setMockWorkspace(ws: string): void {
  MOCK_WORKSPACE = ws;
}

export function getMockWorkspace(): string {
  return MOCK_WORKSPACE;
}

export function ledgerPath(): string {
  return path.join(MOCK_WORKSPACE, '.code-intel', 'sessions', MOCK_SESSION_ID, 'evidence-ledger.json');
}

export function createLedger(entries: object[]): string {
  return JSON.stringify({
    version: 1,
    sessionId: MOCK_SESSION_ID,
    workspaceRoot: MOCK_WORKSPACE,
    updatedAt: new Date().toISOString(),
    entries,
    cursor: { findings: [], activeId: null },
  }, null, 2);
}

export function writeLedger(entries: object[]): void {
  clearLedger();
  const lp = ledgerPath();
  fs.mkdirSync(path.dirname(lp), { recursive: true });
  fs.writeFileSync(lp, createLedger(entries));
}

export function clearLedger(): void {
  const lp = ledgerPath();
  if (fs.existsSync(lp)) fs.unlinkSync(lp);
}

export function createSourceFile(relPath: string, content: string): string {
  const fullPath = path.join(MOCK_WORKSPACE, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
  return fullPath;
}

export function makeRanges(paths: string[]): { path: string; ranges: { start: number; end: number }[]; totalLines: number }[] {
  return paths.map((p, i) => ({
    path: p,
    ranges: [{ start: 1, end: 50 - i * 20 }],
    totalLines: 50 - i * 20,
  }));
}

export function makeState(text: string, overrides: Partial<WorkerLoopState> = {}): WorkerLoopState {
  return {
    result: { text },
    totalTools: 1,
    idle: 0,
    checkpoints: 0,
    startedAt: Date.now(),
    usedTokens: 0,
    ...overrides,
  };
}

export function makeSessionCtx(overrides: Partial<WorkerLoopSessionContext> = {}): WorkerLoopSessionContext {
  return {
    sessionId: MOCK_SESSION_ID,
    workspaceRoot: MOCK_WORKSPACE,
    ...overrides,
  };
}

export function setupTestEnv(): { sessionId: string; workspace: string } {
  MOCK_SESSION_ID = `test-sess-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  MOCK_WORKSPACE = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-test-k1-'));
  clearLedger();
  return { sessionId: MOCK_SESSION_ID, workspace: MOCK_WORKSPACE };
}

export function teardownTestEnv(): void {
  clearLedger();
  if (fs.existsSync(MOCK_WORKSPACE)) {
    fs.rmSync(MOCK_WORKSPACE, { recursive: true, force: true });
  }
}