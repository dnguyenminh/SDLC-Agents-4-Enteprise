/**
 * SA4E-445 Q4 — Round-2 brief self-contradiction (round-level tests)
 *
 * Tests nextRoundSpecs behavior with realFilesInScope.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { nextRoundSpecs } from '../peer/delegation-round-policy.js';
import { getAgentRuns, resetAgentRuns } from '../peer/agent-runs.js';
import { listScopeFiles } from '../peer/worker-scope-prefetch.js';

const TEST_ROOT = path.join(process.cwd(), '.test-q4-round-' + Date.now());

function makeWorkspace() {
  fs.rmSync(TEST_ROOT, { recursive: true, force: true });
  fs.mkdirSync(TEST_ROOT, { recursive: true });
}

function writeFile(relPath: string, content: string) {
  const full = path.join(TEST_ROOT, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

function cleanup() {
  fs.rmSync(TEST_ROOT, { recursive: true, force: true });
  resetAgentRuns();
}

function genRunId(): string {
  return `run-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function openAndFinishRun(registry: ReturnType<typeof getAgentRuns>, filesCovered: string[]) {
  const runId = registry.open({
    runId: genRunId(),
    role: 'qa-agent', scope: 'src', title: 'qa-agent → src', round: 1,
    attempt: 1, state: 'running', startedAt: new Date().toISOString(), filesCovered,
    parentTabId: 'parent-1', tabId: 'child-1',
  }).runId;
  registry.markFinished(runId);
}

function makeFulfilledResult(output: string) {
  return {
    workerId: 'child-1', role: 'qa-agent', title: 'qa-agent → src', status: 'fulfilled' as const,
    output, evidenceIds: [], scope: 'src', attempt: 1,
  };
}

function makeRound(output: string) {
  return {
    round: 1,
    specs: [{ role: 'qa-agent', title: 'qa-agent → src', scope: 'src', attempt: 1 }],
    results: [makeFulfilledResult(output)],
  };
}

function realFilesMap(files: string[]) {
  const m = new Map<string, string[]>();
  m.set('src', files);
  return m;
}

describe('SA4E-445 Q4 — nextRoundSpecs round behavior', () => {
  beforeEach(() => {
    makeWorkspace();
    resetAgentRuns();
  });
  afterEach(cleanup);

  it('scope exhausted + clean FINDINGS: 0 → NO retry', () => {
    writeFile('src/a.ts', 'export const a = 1;\n');
    writeFile('src/b.ts', 'export const b = 2;\n');
    writeFile('src/c.ts', 'export const c = 3;\n');

    const registry = getAgentRuns();
    openAndFinishRun(registry, ['src/a.ts', 'src/b.ts', 'src/c.ts']);

    const round = makeRound('FINDINGS: 0');
    const realFiles = realFilesMap(['src/a.ts', 'src/b.ts', 'src/c.ts']);

    const next = nextRoundSpecs(round, { registry, realFilesInScope: realFiles });
    expect(next).toHaveLength(0);
  });

  it('retry brief never contains both "do NOT re-read" and "MUST cite"', () => {
    writeFile('src/a.ts', 'export const a = 1;\n');
    writeFile('src/b.ts', 'export const b = 2;\n');
    writeFile('src/c.ts', 'export const c = 3;\n');

    const registry = getAgentRuns();
    openAndFinishRun(registry, ['src/a.ts', 'src/b.ts']);

    const round = makeRound('FINDINGS: 0');
    const realFiles = realFilesMap(['src/a.ts', 'src/b.ts', 'src/c.ts']);

    const next = nextRoundSpecs(round, { registry, realFilesInScope: realFiles });
    expect(next).toHaveLength(1);

    const task = next[0]!.task;
    expect(task).not.toContain('do NOT re-read these');
    expect(task).toContain('PREVIOUSLY READ — re-read only lines/files needed to verify a defect');
  });

  it('files remain → neutral retry (no PREVIOUS ATTEMPT FAILED)', () => {
    writeFile('src/a.ts', 'export const a = 1;\n');
    writeFile('src/b.ts', 'export const b = 2;\n');
    writeFile('src/c.ts', 'export const c = 3;\n');

    const registry = getAgentRuns();
    openAndFinishRun(registry, ['src/a.ts', 'src/b.ts']);

    const round = makeRound('FINDINGS: 0');
    const realFiles = realFilesMap(['src/a.ts', 'src/b.ts', 'src/c.ts']);

    const next = nextRoundSpecs(round, { registry, realFilesInScope: realFiles });
    expect(next).toHaveLength(1);
    expect(next[0]!.task).not.toContain('PREVIOUS ATTEMPT FAILED');
    expect(next[0]!.task).toContain('PREVIOUSLY READ — re-read only lines/files needed to verify a defect');
  });

  it('true GAP (no verified reads) → PREVIOUS ATTEMPT FAILED', () => {
    writeFile('src/a.ts', 'export const a = 1;\n');

    const registry = getAgentRuns();
    openAndFinishRun(registry, []);

    const round = makeRound('FINDINGS: 0');
    const realFiles = realFilesMap(['src/a.ts']);

    const next = nextRoundSpecs(round, { registry, realFilesInScope: realFiles });
    expect(next).toHaveLength(1);
    expect(next[0]!.task).toContain('PREVIOUS ATTEMPT FAILED');
    expect(next[0]!.task).not.toContain('PREVIOUSLY READ — re-read only lines/files needed to verify a defect');
  });
});