/**
 * SA4E-479 FEAT-003 — job routes (FSD UC-07, TDD 5, 12): the running-job lifecycle with a gated
 * fake executor, the SSE stream, cooperative cancel (audited first), the list's `activeJob`
 * (reload resumes progress) and the `auditPending` flag when the end audit fails.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import type { MigrationExecutor } from '../../../../modules/memory/migrations/console/models/ExecutorContract.js';
import type { AuditSink } from '../../../../modules/memory/migrations/console/audit/MigrationAudit.js';
import type { TargetInfo } from '../../../../modules/memory/migrations/console/models/MigrationStatus.js';
import type { Harness } from './migrations-test-harness.js';
import { buildHarness, fakeExecutor, fakeOpener, json, req } from './migrations-test-harness.js';

const BASE = '/api/admin/migrations';
const DRAIN = `${BASE}/b468-backlog-drain`; // PostgreSQL-only + cancellable (fake PG target)
const UAT: TargetInfo = { database: 'sa4e_db_uat', engine: 'postgresql', pgvector: '0.8.0', isProduction: false };
const TERMINAL = ['succeeded', 'failed', 'cancelled', 'interrupted'];

/** An apply that loops passes until the gate releases or the signal aborts. */
function gatedExecutor(gate: Promise<void>): MigrationExecutor {
  return fakeExecutor({
    apply: async (ctx, sink) => {
      await gate;
      let passes = 0;
      while (passes < 20 && !ctx.signal.aborted) {
        passes += 1;
        sink.log(`pass ${passes}`);
        sink.progress(passes, 20);
        await new Promise((r) => setTimeout(r, 5));
      }
      return { changes: passes, cancelled: ctx.signal.aborted, report: {} };
    },
  });
}

/** A harness with a gated cancellable job target (fast SSE polling). */
function gatedHarness(gate: Promise<void>): Promise<Harness> {
  return buildHarness({
    target: UAT, optIn: () => true, createExecutor: () => gatedExecutor(gate), openContext: fakeOpener(), ssePollMs: 40,
  });
}

/** Plan + apply the drain; returns the job id (the job stays gated). */
async function startGatedJob(h: Harness): Promise<string> {
  const plan = await json(await req(h.app, 'POST', `${DRAIN}/plan`, {}));
  const res = await req(h.app, 'POST', `${DRAIN}/apply`, { planId: plan.planId, planHash: plan.planHash });
  expect(res.status).toBe(202);
  return (await json(res)).jobId;
}

/** Extract the `state` of every complete SSE event; returns [unprocessed rest, states]. */
function drainEvents(buf: string): [string, string[]] {
  const states: string[] = [];
  let rest = buf;
  let cut: number;
  while ((cut = rest.indexOf('\n\n')) >= 0) {
    const m = /^data: (.+)$/m.exec(rest.slice(0, cut));
    rest = rest.slice(cut + 2);
    if (m) states.push(JSON.parse(m[1]).state);
  }
  return [rest, states];
}

/** Read SSE `data:` events until a terminal state or the deadline; returns the states seen. */
async function readSse(app: Hono, jobId: string): Promise<string[]> {
  const res = await req(app, 'GET', `${BASE}/jobs/${jobId}/events`);
  expect(res.status).toBe(200);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const states: string[] = [];
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const drained = drainEvents(buf);
    buf = drained[0];
    states.push(...drained[1]);
    if (states.length > 0 && TERMINAL.includes(states[states.length - 1])) break;
  }
  await reader.cancel().catch(() => undefined);
  return states;
}

let h: Harness | null = null;
afterEach(async () => { await h?.cleanup(); h = null; });

describe('job lifecycle, SSE and cancel', () => {
  it('streams SSE events of a gated job and ends at the terminal state', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    h = await gatedHarness(gate);
    const jobId = await startGatedJob(h);
    await new Promise((r) => setTimeout(r, 60));
    const states = readSse(h.app, jobId);
    release();
    await h.services.runner.idle();
    expect((await states).at(-1)).toBe('succeeded');
  });

  it('cancels a running cancellable job (JOB_CANCEL audited first) and records cancelled', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    h = await gatedHarness(gate);
    const jobId = await startGatedJob(h);
    await new Promise((r) => setTimeout(r, 60));
    const cancel = await req(h.app, 'POST', `${BASE}/jobs/${jobId}/cancel`, {});
    expect(cancel.status).toBe(200);
    expect(await json(cancel)).toMatchObject({ state: 'cancelling' });
    expect(h.audits.some((a) => a.action === 'JOB_CANCEL')).toBe(true);
    release();
    await h.services.runner.idle();
    expect((await json(await req(h.app, 'GET', `${BASE}/jobs/${jobId}`))).state).toBe('cancelled');
  });

  it('cancelling a finished short job is 409 NOT_CANCELLABLE', async () => {
    h = await buildHarness();
    const plan = await json(await req(h.app, 'POST', `${BASE}/m009-backlog-schema/plan`, {}));
    const applied = await req(h.app, 'POST', `${BASE}/m009-backlog-schema/apply`, { planId: plan.planId, planHash: plan.planHash });
    const jobId = (await json(applied)).jobId;
    await h.services.runner.idle();
    const res = await req(h.app, 'POST', `${BASE}/jobs/${jobId}/cancel`, {});
    expect(res.status).toBe(409);
    expect((await json(res)).error).toBe('NOT_CANCELLABLE');
  });

  it('the list carries the in-flight job (activeJob) and clears it at the end', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    h = await gatedHarness(gate);
    const jobId = await startGatedJob(h);
    await new Promise((r) => setTimeout(r, 60));
    expect((await json(await req(h.app, 'GET', BASE))).activeJob).toMatchObject({ id: jobId, state: 'running' });
    release();
    await h.services.runner.idle();
    expect((await json(await req(h.app, 'GET', BASE))).activeJob).toBeNull();
  });
});

describe('audit integrity (TDD 12)', () => {
  it('a failed end audit surfaces auditPending on the next list', async () => {
    const recorded: string[] = [];
    const sink: AuditSink = {
      write: async (_a, action, _r, _c) => {
        if (action === 'MIGRATION_APPLY_RESULT') throw new Error('audit store down');
        recorded.push(action);
      },
      lastEntryHash: async () => '0'.repeat(64),
    };
    h = await buildHarness({ auditSink: sink });
    const plan = await json(await req(h.app, 'POST', `${BASE}/m009-backlog-schema/plan`, {}));
    await req(h.app, 'POST', `${BASE}/m009-backlog-schema/apply`, { planId: plan.planId, planHash: plan.planHash });
    await h.services.runner.idle();
    expect(recorded).toContain('MIGRATION_APPLY_START');
    expect((await json(await req(h.app, 'GET', BASE))).auditPending).toBe(true);
  });
});
