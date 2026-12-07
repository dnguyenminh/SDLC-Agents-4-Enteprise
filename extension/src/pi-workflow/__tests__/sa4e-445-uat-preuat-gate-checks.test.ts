/**
 * SA4E-445 — the Pre-UAT Gate: the gate's CHECKS must see what production
 * really writes.
 *
 * WHY this suite exists: the first version of the gate matched only
 * `RECALL ERROR` / `NOT a missing finding` and read the id with `\[#(\d+)`,
 * while production ALSO writes `#<kbId>: recall failed (<reason>)` — so a run
 * where EVERY recall failed reported "0 recall failures" (a FALSE PASS).
 * The same suite pins the other blind spots of the audit:
 *   - an empty / missing index must FAIL LOUD (not "0 violations");
 *   - the cold-start overflow of the COORDINATOR must be counted;
 *   - an env death visible only in the artifacts ⇒ INVALID-ENV (exit 2);
 *   - the run scope must ignore the transcripts of the other runs.
 *
 * MUTATION PROOF: revert the recall regex / the index throw / the recovery
 * rule / the window filter ⇒ the matching test FAILS.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  envDeathsFromArtifacts, failedIngestRows, recallFailureHits, recallFailuresIgnoringLocal,
} from '../../../../scripts/uat/live-e2e-recall-check.mjs';
import {
  countColdStartOverflows, countUnrecoveredEnvDeaths, duplicateKbIds, loadIndexRows,
} from '../../../../scripts/uat/live-e2e-gate-checks.mjs';
import { scopeRun } from '../../../../scripts/uat/live-e2e-run-scope.mjs';

/** ONE temporary file that EXISTS on disk (the local copy of a finding). */
function tempFile(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, 'the finding body', 'utf8');
  return file;
}

/** ONE transcript (the shape the gate reads). */
function transcript(file: string, msgs: Array<Record<string, unknown>>): Record<string, unknown> {
  return { file, msgs, assistants: msgs.filter((m) => m.role === 'assistant'), last: msgs[msgs.length - 1], raw: '' };
}

describe('SA4E-445 — Pre-UAT Gate: the recall-failure detection', () => {
  it('sees the production fold gap (#<kbId>: recall failed (<reason>))', () => {
    const hits = recallFailureHits('#653486: recall failed (TypeError: fetch failed)');
    expect(hits).toHaveLength(1);
    expect(hits[0].kbId).toBe(653486);
    expect(hits[0].reason).toMatch(/fetch failed/);
  });

  it('sees the production RECALL ERROR label ([#<kbId> …] RECALL ERROR: …)', () => {
    const hits = recallFailureHits('[#653486 tab:01a2465f qa-agent → src/x r1] RECALL ERROR: system issue, NOT a missing finding');
    expect(hits).toHaveLength(1);
    expect(hits[0].kbId).toBe(653486);
  });

  it('flags a recall failure that IGNORED an existing local copy', () => {
    const localPath = tempFile('finding.md');
    const rows = [{ kbId: 653486, localPath }];
    const violations = recallFailuresIgnoringLocal(rows, '#653486: recall failed (TypeError: fetch failed)');
    expect(violations).toHaveLength(1);
    expect(violations[0].kind).toBe('ignored-local-copy');
  });

  it('flags a recall failure whose kbId cannot be resolved (fail-loud)', () => {
    const violations = recallFailuresIgnoringLocal([], '[#null tab:01a2465f qa-agent → src/x r1] RECALL ERROR: local copy unreadable.');
    expect(violations).toHaveLength(1);
    expect(violations[0].kind).toBe('unresolved');
  });

  it('does NOT flag a recall failure that had NO local copy to fall back to', () => {
    const rows = [{ kbId: 653486, localPath: path.join(os.tmpdir(), 'does-not-exist-653486.md') }];
    expect(recallFailuresIgnoringLocal(rows, '#653486: recall failed (TypeError: fetch failed)')).toHaveLength(0);
  });
});

describe('SA4E-445 — Pre-UAT Gate: the env death in the ARTIFACTS', () => {
  it('detects a KB outage recorded in the index rows', () => {
    const deaths = envDeathsFromArtifacts([{ kbId: null, error: 'fetch failed' }], '');
    expect(deaths).toHaveLength(1);
    expect(deaths[0].source).toBe('index-row');
  });

  it('detects a KB outage recorded in a recall gap', () => {
    const deaths = envDeathsFromArtifacts([], '#653486: recall failed (TypeError: fetch failed)');
    expect(deaths).toHaveLength(1);
    expect(deaths[0].source).toBe('recall-gap');
  });

  it('lists the index rows whose KB ingest FAILED', () => {
    expect(failedIngestRows([{ kbId: null, error: 'x' }, { kbId: 1 }])).toHaveLength(1);
  });
});

describe('SA4E-445 — Pre-UAT Gate: the KB + env checks', () => {
  it('reports a kbId shared by TWO DIFFERENT workers (the overwrite defect)', () => {
    const rows = [{ kbId: 7, workerTabId: 'a', localPath: 'x' }, { kbId: 7, workerTabId: 'b', localPath: 'y' }];
    expect(duplicateKbIds(rows)).toHaveLength(1);
  });

  it('does NOT report the SAME row listed twice', () => {
    const row = { kbId: 7, workerTabId: 'a', localPath: 'x' };
    expect(duplicateKbIds([row, { ...row }])).toHaveLength(0);
  });

  it('counts a cold-start overflow of the COORDINATOR (not only of the workers)', () => {
    const coord = transcript('coord.jsonl', [{ role: 'assistant', errorMessage: '400 exceed_context_size_error (16384)' }]);
    expect(countColdStartOverflows([coord])).toBe(1);
  });

  it('does NOT count an aborted turn as a recovery of the env death', () => {
    const t = transcript('w.jsonl', [
      { role: 'assistant', errorMessage: '500 proxy error', stopReason: 'error' },
      { role: 'assistant', stopReason: 'aborted', content: [{ type: 'text', text: 'partial' }] },
    ]);
    expect(countUnrecoveredEnvDeaths([t])).toBe(1);
  });

  it('counts a real answer as a recovery of the env death', () => {
    const t = transcript('w.jsonl', [
      { role: 'assistant', errorMessage: '500 proxy error', stopReason: 'error' },
      { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'the answer' }] },
    ]);
    expect(countUnrecoveredEnvDeaths([t])).toBe(0);
  });
});

describe('SA4E-445 — Pre-UAT Gate: the evidence + the run scope', () => {
  it('THROWS when the worker-findings index is missing (a check cannot see its evidence)', () => {
    expect(() => loadIndexRows(process.cwd(), 'no-such-session-dir')).toThrow(/MISSING/);
  });

  it('scopes the coordinator to the run WINDOW (a later run does not steal it)', () => {
    const coord = transcript('run.jsonl', [
      { role: 'user', timestamp: '2026-12-05T21:03:40.000Z', content: [{ type: 'text', text: 'review 2 scope\n\n[AUTO-DELEGATION] Plan' }] },
      { role: 'assistant', timestamp: '2026-12-05T21:03:45.000Z', content: [{ type: 'text', text: 'the plan' }] },
    ]);
    const later = transcript('later.jsonl', [
      { role: 'user', timestamp: '2026-12-05T22:10:00.000Z', content: [{ type: 'text', text: 'review 2 scope\n\n[AUTO-DELEGATION] Plan' }] },
      { role: 'assistant', timestamp: '2026-12-05T22:10:30.000Z', content: [{ type: 'text', text: 'another plan' }] },
    ]);
    const manifest = { startedAt: '2026-12-05T21:03:30.000Z', finishedAt: '2026-12-05T21:04:46.000Z' };
    const scope = scopeRun([later, coord], 'coord-1', manifest);
    expect(scope.coord).toBe(coord);
    expect(scope.peers).toHaveLength(0);
  });

  it('finds the coordinator of the run that SPAWNED the workers (no manifest)', () => {
    const mine = transcript('mine.jsonl', [
      { role: 'user', timestamp: '2026-12-05T20:59:00.000Z', content: [{ type: 'text', text: 'review 2 scope\n\n[AUTO-DELEGATION] Plan' }] },
      { role: 'assistant', timestamp: '2026-12-05T20:59:10.000Z', content: [{ type: 'text', text: 'my plan' }] },
    ]);
    const other = transcript('other.jsonl', [
      { role: 'user', timestamp: '2026-12-05T21:59:00.000Z', content: [{ type: 'text', text: 'review 2 scope\n\n[AUTO-DELEGATION] Plan' }] },
      { role: 'assistant', timestamp: '2026-12-05T21:59:30.000Z', content: [{ type: 'text', text: 'the other plan' }] },
    ]);
    const worker = transcript('worker.jsonl', [
      { role: 'user', timestamp: '2026-12-05T20:59:20.000Z', content: [{ type: 'text', text: '--- [DELEGATED TASK from your coordinator\nfrom coordinator tab: coord-1' }] },
    ]);
    worker.raw = 'from coordinator tab: coord-1';
    const scope = scopeRun([other, worker, mine], 'coord-1', null);
    expect(scope.coord).toBe(mine);
    expect(scope.workers).toHaveLength(1);
  });
});
