/**
 * SA4E-445 fix #7 — the files a worker REALLY read feed its agent run.
 *
 * Without a producer the registry's `filesCovered` was always 0, so the retry
 * brief had no "ALREADY CHECKED" list and was again a near-copy of the
 * original (UAT 2026-11-27: the same files were re-read in every round).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getAgentRuns, resetAgentRuns } from '../agent-runs.js';
import { filesFromReply, recordWorkerFiles } from '../agent-run-files.js';

const WS = 'C:/ws/sa4e-445-fix7';

beforeEach(() => resetAgentRuns());
afterEach(() => resetAgentRuns());

describe('fix #7 — filesCovered is fed by the real worker output', () => {
  it('extracts the cited files of a reply', () => {
    const files = filesFromReply('Bug in extension/src/foo.ts:12 — the guard is missing.');
    expect(files).toContain('extension/src/foo.ts');
  });

  it('records the files of a run (the retry brief narrows from it)', () => {
    const registry = getAgentRuns();
    registry.open({
      runId: 'r1', tabId: 'tab-1', parentTabId: 'tab-parent', role: 'qa-agent',
      scope: 'extension/src', title: 'qa → extension/src', round: 1, attempt: 1,
      state: 'running', startedAt: new Date().toISOString(), filesCovered: [],
    });
    recordWorkerFiles('r1', 'tab-1', WS, 'Bug in extension/src/foo.ts:12 and extension/src/bar.ts:40');
    expect(registry.get('r1')?.filesCovered).toEqual(
      expect.arrayContaining(['extension/src/foo.ts', 'extension/src/bar.ts']),
    );
  });

  it('is a no-op when the run id is unknown (never throws)', () => {
    expect(() => recordWorkerFiles(undefined, 'tab-1', WS, 'x.ts:1')).not.toThrow();
  });
});
