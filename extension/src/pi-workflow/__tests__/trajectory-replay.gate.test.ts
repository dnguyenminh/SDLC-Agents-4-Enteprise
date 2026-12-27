/**
 * SA4E-445 — Trajectory Replay & Eval Gate.
 *
 * Replays every sanitized failure fixture under `fixtures/trajectories/`
 * through the LIVE guards (withinScope, readOnlyGateVerdict, the bridge
 * execute handler + approvalHook, ResultRepeatDedupe, SandboxSyntaxGuard,
 * runSandboxLocal) and asserts 100% invariant pass. A whole bug class can
 * only regress if a fixture event starts failing — with the exact event
 * index and reason reported.
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { fileURLToPath } from 'node:url';
import { replayTrajectory, loadTrajectoryFixture } from './helpers/trajectory-replay.js';
import type { ReplaySummary } from './helpers/trajectory-replay.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = path.join(HERE, 'fixtures', 'trajectories');

/** Every fixture the gate must replay (add new bug classes here). */
const FIXTURES = [
  'win32-scope-case-and-slashes.jsonl',
  'read-only-peer-send.jsonl',
  'dynamic-tool-approval.jsonl',
  'repeated-mem-search-loop.jsonl',
  'sandbox-win32-shim-and-syntax.jsonl',
];

/** The failing events of one summary, formatted for the assertion message. */
function failures(summary: ReplaySummary): string[] {
  return summary.results
    .filter((r) => !r.passed && !r.skipped)
    .map((r) => `event #${r.eventIndex} [${r.type}]: ${r.reason}`);
}

describe('Trajectory Replay & Eval Gate (SA4E-445)', () => {
  for (const fixture of FIXTURES) {
    it(`${fixture} — every invariant passes`, async () => {
      const summary = await replayTrajectory(path.join(FIXTURE_DIR, fixture));
      expect(summary.results.length, `fixture ${fixture} produced no events`).toBeGreaterThan(0);
      const failed = failures(summary);
      expect(failed, `fixture ${fixture} regressions:\n${failed.join('\n')}`).toEqual([]);
      expect(summary.failed).toBe(0);
      expect(summary.passed + summary.skipped).toBe(summary.results.length);
    });
  }

  it('every fixture is counted exactly once (passed + failed + skipped = events)', async () => {
    for (const fixture of FIXTURES) {
      const summary = await replayTrajectory(path.join(FIXTURE_DIR, fixture));
      expect(summary.passed + summary.failed + summary.skipped, fixture).toBe(summary.results.length);
    }
  });

  it('a malformed fixture line fails loudly (loader validates type + toolName)', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'traj-gate-'));
    const bad = path.join(tmp, 'gate-loader-check.jsonl');
    fs.writeFileSync(bad, '{"type":"scope"}\n');
    try {
      expect(() => loadTrajectoryFixture(bad)).toThrow(/type|toolName/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
