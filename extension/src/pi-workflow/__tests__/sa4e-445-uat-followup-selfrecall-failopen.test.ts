/**
 * SA4E-445 — UAT live follow-up (Lane B): the host recall MUST fail open.
 *
 * The recall of the host is a BONUS (the local copies already carry the
 * findings). When the recall itself blows up (the KB bridge is gone, the
 * backend timed out), the report is STILL delivered and the failure is NEVER
 * swallowed silently — a warn line is always written.
 *
 * The recall is mocked here so the EXCEPTION path of `hostRecallFindings`
 * (not only the "gap" path) is covered.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../peer/worker-findings-recall.js', () => ({
  recallWorkerFindings: vi.fn(async () => {
    throw new Error('KB_DOWN (the backend is gone)');
  }),
}));

import { buildFallbackCoordinatorReport } from '../session-host/fallback-coordinator-report.js';
import { logger } from '../../logger.js';
import { makeWorkspace, writeWorkspaceFile } from './helpers/sa4e-445-z-fixtures.js';
import { indexRow, writeIndex } from './helpers/sa4e-445-bb-fixtures.js';

describe('SA4E-445 Lane B — a failing host recall never kills the report', () => {
  let root: string;
  beforeEach(() => { root = makeWorkspace('sa4e-445-laneB-failopen-'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('still builds the report from the local copies and logs the failure', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const sid = 'failopen-1';
    const local = writeWorkspaceFile(root, `.code-intel/sessions/${sid}/findings/dev-agent-r1.md`,
      'backend/src/x.ts:1 — the real finding body');
    writeIndex(root, sid, [indexRow(42, 'dev-agent', 'backend/src', { localPath: local })]);
    const report = await buildFallbackCoordinatorReport(root, sid, 'hãy review toàn bộ repo');
    expect(report).toContain('the real finding body');
    expect(report).not.toContain('worker_findings_recall');
    const logged = warn.mock.calls.map((c) => JSON.stringify(c)).join('\n');
    expect(logged).toContain('[HostFindingsRecall]');
    expect(logged).toContain('KB_DOWN');
  });

  it('reports the honest gap when neither the local copy nor the recall has the body', async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const sid = 'failopen-2';
    writeIndex(root, sid, [indexRow(43, 'dev-agent', 'backend/src')]);
    const report = await buildFallbackCoordinatorReport(root, sid, 'hãy review toàn bộ repo');
    expect(report).toContain('(không có bản local — KB #43)');
  });
});
