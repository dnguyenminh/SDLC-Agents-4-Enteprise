/**
 * SA4E-445 — Shared helpers of `peer-parallel.test.ts`.
 *
 * The test file stays small (size gate: <=200 dòng/file, <=20 logical
 * SLOC/hàm); the fixtures live here so each test body stays readable.
 */
import { expect, vi } from 'vitest';
import {
  makeHarness,
  TAB_A,
  TEST_WORKSPACE_ROOT,
  type PeerHarness,
} from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnParallelTool } from '../tab-tools.js';
import { getOrCreateEvidenceStore } from '../../session-host/session-evidence-store.js';

/** SA4E-445 v2.6: fake KB — mem_ingest returns sequential ids like the backend. */
export const makeKb = () => {
  let next = 100;
  return { callTool: vi.fn(async (name: string, _args?: Record<string, unknown>) => (name === 'mem_ingest' ? `Knowledge entry created: id=${++next}, type=WORKER_FINDING` : 'ok')) };
};

/** The 3-worker headless fan-out used by the blocking path. */
export const HEADLESS_FANOUT = [
  { role: 'dev-agent', task: 'Write auth service', title: 'Dev Auth', headless: true },
  { role: 'qa-agent', task: 'Write auth tests', title: 'QA Auth', headless: true },
  { role: 'sa-agent', task: 'Review auth architecture', title: 'SA Review', headless: true },
];

/** A worker that really worked: 3 tool calls + a normal stop (no continuation). */
export const worked = (text: string) => ({
  text,
  toolCalls: [{ name: 'write' }, { name: 'read' }, { name: 'grep' }],
  stopReason: 'stop',
});

export const parse = (res: unknown): any =>
  JSON.parse((res as { content: Array<{ text: string }> }).content[0].text);

export const byRole = (results: Array<{ role: string }>): Record<string, any> =>
  Object.fromEntries(results.map((r) => [r.role, r]));

export const spawnParallel = (
  h: PeerHarness,
  id: string,
  workers: unknown[],
  extra: Record<string, unknown> = {},
): Promise<unknown> =>
  buildPeerSpawnParallelTool(TAB_A, h.bus).execute(id, { workers, ...extra });

/** Runs the async batch and returns the consolidated summary sent to the parent. */
export const asyncSummary = async (h: PeerHarness, seen: string[]): Promise<string> => {
  const res = await spawnParallel(h, 'call-async-fail', [
    { role: 'dev-agent', task: 'boom task', title: 'Boom Reviewer' },
    { role: 'qa-agent', task: 'good task', title: 'Good Reviewer' },
  ], { async: true });
  const body = parse(res);
  expect(body.status).toBe('spawned');
  expect(body.workers).toHaveLength(2);
  await vi.waitFor(() => {
    expect(seen.some((t) => t.includes('[Workers finished]'))).toBe(true);
  }, { timeout: 3000, interval: 20 });
  return seen.find((t) => t.includes('[Workers finished]'))!;
};

/** Every worker answered with ITS OWN report — the work loop did not replace it. */
export const expectOwnReports = (results: Array<any>): void => {
  const reports = byRole(results);
  expect(reports['dev-agent'].output).toContain('auth service implemented');
  expect(reports['qa-agent'].output).toContain('auth tests written');
  expect(reports['sa-agent'].output).toContain('architecture reviewed');
};

/** SA4E-445 v2.6: worker tool evidence is NOT merged into the coordinator; the worker is purged. */
export const expectWorkerPurged = (workerTabId: string, h: PeerHarness): void => {
  const coordinator = getOrCreateEvidenceStore(TAB_A, TEST_WORKSPACE_ROOT).getEvidence();
  expect(coordinator.filter((e) => e.title === 'Test Bug')).toHaveLength(0);
  expect(getOrCreateEvidenceStore(workerTabId, TEST_WORKSPACE_ROOT).getEvidence()).toHaveLength(0);
  expect(h.evictCalls.map(([, tabId]) => tabId)).toContain(workerTabId);
};

/** A harness whose FIRST worker overflows (the async summary must surface it). */
export const overflowHarness = (seen: string[]): PeerHarness =>
  makeHarness({
    promptTurn: vi.fn(async (text: string) => {
      seen.push(text);
      if (text.includes('boom')) throw new Error('exceed_context_size_error: 16628 > 16384');
      return { text: 'reviewed fine' };
    }),
  });

/**
 * A harness whose worker adds evidence to its OWN store (then stops normally).
 * The worker tab id comes from the harness itself (the store is per tab).
 */
export const evidenceHarness = (): PeerHarness => {
  const state: { h?: PeerHarness } = {};
  const h = makeHarness({
    promptTurn: vi.fn(async (text: string) => {
      const targetTabId = state.h?.ensureCalls[state.h.ensureCalls.length - 1]?.tabId;
      if (targetTabId) {
        const store = getOrCreateEvidenceStore(targetTabId, TEST_WORKSPACE_ROOT);
        store.addEvidence({ category: 'bug', title: 'Test Bug', description: 'Found a defect' });
      }
      return {
        text: `analyzed: ${text}`,
        toolCalls: [{ name: 'grep' }, { name: 'read' }, { name: 'read' }],
        stopReason: 'stop',
      };
    }),
  });
  state.h = h;
  return h;
};

/** The KB row of the worker reply (the claim-check pair + the unique source). */
export const expectFindingRow = (kb: ReturnType<typeof makeKb>, workerTabId: string): void => {
  const ingests = kb.callTool.mock.calls.filter(([name]) => name === 'mem_ingest');
  const ingest = ingests.find((call) => (call[1] as Record<string, unknown>)?.type === 'WORKER_FINDING');
  expect(ingest).toBeDefined();
  const args = (ingest?.[1] ?? {}) as Record<string, unknown>;
  expect(args).toMatchObject({ type: 'WORKER_FINDING', scope: 'PROJECT', tags: 'worker-findings,dev-agent,round-1,reviewer' });
  // SA4E-445 live `9b9af7b5` (P0): the source carries the WORKER discriminator
  // (the WORKER's tab id) ⇒ two workers of the same round NEVER share one KB
  // source ⇒ `mem_ingest` can never overwrite a sibling's report.
  expect(String(args.source)).toBe(`worker-findings/${TAB_A}/r1/dev-agent/defect-finder-${workerTabId.slice(0, 8)}`);
  expect(String(args.content)).toContain('analyzed:');
};

/** The FAILED line carries the real reason + the category + the retry decision. */
export const expectFailedSummary = (summary: string): void => {
  expect(summary).toContain('1/2 succeeded');
  expect(summary).toContain('FAILED —');
  expect(summary).toContain('exceed_context_size_error');
  // SA4E-445 Bug #2: a context overflow means "split the task", never
  // "resend the same one" (the UAT coordinator retried blindly).
  expect(summary).toMatch(/FAILED — [^\n]*CONTEXT_OVERFLOW[^\n]*\n {2}↳ RETRY ONLY AFTER SPLITTING THE TASK/);
};

/** The GOOD worker is reported by its KB id — its text stays in the KB. */
export const expectGoodWorkerSummary = (summary: string): void => {
  expect(summary).toMatch(/#10\d — Good Reviewer — round 1 findings/);
  expect(summary).not.toContain('reviewed fine');
  // SA4E-445: async summary also mandates coordinator verification.
  expect(summary).toContain('do NOT explore or read files yourself');
};

/** A harness whose three headless workers each report their own work. */
export const fanoutHarness = (): PeerHarness =>
  makeHarness({
    promptTurn: vi.fn(async (text) => {
      // SA4E-445: a worker that really worked used tools and stopped
      // normally — the work loop then returns its report unchanged.
      if (text.includes('Write auth service')) return worked('auth service implemented');
      if (text.includes('Write auth tests')) return worked('auth tests written');
      return worked('architecture reviewed');
    }),
  });
