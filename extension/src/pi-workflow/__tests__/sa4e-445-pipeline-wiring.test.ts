/**
 * SA4E-445 — TẦNG 1.5: the PIPELINE WIRING of the 4 infra fixes.
 *
 * WHY this suite exists: the 4 fixes of the live session `9b9af7b5` each had
 * a UNIT replay, but the UAT bug was the WIRING between the modules (the
 * brief → the source → the ingest → the recall → the self-heal). A unit test
 * that mocks an internal module proves nothing about the wiring, so this
 * suite wires the REAL modules together and only stubs the two boundaries
 * that MUST be stubbed in a 0-LLM run:
 *   - the KB transport (`mem_ingest` / `mem_get`) — a remote service;
 *   - the session-host FACTORY (the LLM host) — the model boundary.
 *
 * The self-heal logic, the source builder, the ingest verdict, the recall
 * fallback and the KB-source builder are NEVER mocked here.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';

const { mocks } = vi.hoisted(() => ({
  mocks: { ensureSessionHost: vi.fn(), evictSessionHost: vi.fn() },
}));

vi.mock('../session-host/registry.js', () => ({
  ensureSessionHost: (...args: unknown[]) => mocks.ensureSessionHost(...args),
  evictSessionHost: (...args: unknown[]) => mocks.evictSessionHost(...args),
}));

import { buildInitialSpecs } from '../peer/delegation-rounds.js';
import { ingestWorkerFindings, workerFindingSource } from '../peer/worker-findings-kb.js';
import { recallWorkerFindings } from '../peer/worker-findings-recall.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import {
  resetLearnedNCtx, resetSessionHostGatewayContext, sessionHostGateway, setSessionHostGatewayContext,
} from '../peer/session-gateway.js';
import { PeerSessionExecutor } from '../peer/session-gateway-executor.js';
import {
  batchScopes, brokenKb, fakeKb, LIVE_REPORT, META, OVERFLOW, seedLostEntry, seedWorkspace,
} from './helpers/sa4e-445-wiring-fixtures.js';

/** The peer request of ONE worker of the live round. */
const REQ = {
  workspaceRoot: '/ws', providerId: 'lmstudio', configuredModelId: 'qwen',
  role: 'qa-agent', activeAgentId: '', tabId: 'tab-a',
};

/** A host factory: the first 2 hosts overflow, the rebuilt ones succeed. */
function overflowThenOk() {
  let built = 0;
  mocks.ensureSessionHost.mockImplementation(async () => {
    built++;
    const first = built <= 2;
    return {
      promptTurn: vi.fn(async () => {
        if (first) throw new Error(OVERFLOW);
        return { text: 'ok' };
      }),
    };
  });
}

describe('wiring 1 — the batch brief and the KB source', () => {
  it('the worker brief NEVER carries the raw `#files=` batch syntax', () => {
    const specs = buildInitialSpecs('review the module', ['dev-agent'], batchScopes());
    expect(specs).toHaveLength(3);
    for (const spec of specs) expect(spec.task).not.toContain('#files=');
  });

  it('the 3 batches of ONE module get 3 DIFFERENT KB sources', () => {
    const sources = batchScopes().map((scope) => workerFindingSource({ ...META, scope }));
    expect(new Set(sources).size).toBe(3);
  });
});

describe('wiring 2 — the ingest keeps the host-verified findings', () => {
  let ws: string;
  beforeEach(() => { ws = seedWorkspace(); });
  afterEach(() => { setWorkerFindingsKb(undefined); fs.rmSync(ws, { recursive: true, force: true }); });

  it('the fenced code is the evidence ⇒ verified:true and NO gap', async () => {
    setWorkerFindingsKb(fakeKb());
    const entry = await ingestWorkerFindings(META, ws, LIVE_REPORT);
    expect(entry?.verified).toBe(true);
    expect(entry?.error).toBeUndefined();
    expect(entry?.systemCheck).toBeUndefined();
  });
});

describe('wiring 3 — the recall survives a KB outage', () => {
  let ws: string;
  beforeEach(() => { ws = seedWorkspace(); seedLostEntry(ws); });
  afterEach(() => { setWorkerFindingsKb(undefined); fs.rmSync(ws, { recursive: true, force: true }); });

  it('mem_get throws ⇒ the LOCAL COPY is returned', async () => {
    setWorkerFindingsKb(brokenKb());
    const r = await recallWorkerFindings({ sessionId: 'tab-lost', workspaceRoot: ws, query: 'null check', maxChars: 4000 });
    expect(r.text).toContain('realGuard()');
    expect(r.text).not.toContain('RECALL ERROR');
  });
});

describe('wiring 4 — two workers self-heal in parallel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSessionHostGatewayContext();
    resetLearnedNCtx();
    setSessionHostGatewayContext({
      providerId: 'lmstudio', baseUrl: 'http://localhost:1234/v1',
      configuredModelId: 'qwen', nCtxDetected: 32768,
    });
  });

  it('BOTH workers rebuild+retry once and succeed', async () => {
    overflowThenOk();
    const a = await sessionHostGateway.ensureSessionHost(REQ);
    const b = await sessionHostGateway.ensureSessionHost({ ...REQ, tabId: 'tab-b' });
    expect(a).toBeInstanceOf(PeerSessionExecutor);
    const [ra, rb] = await Promise.all([a.promptTurn('x'), b.promptTurn('y')]);
    expect(ra.text).toBe('ok');
    expect(rb.text).toBe('ok');
    expect(mocks.ensureSessionHost).toHaveBeenCalledTimes(4);
  });

  it('the rebuild of EACH worker carries the learned REAL window', async () => {
    overflowThenOk();
    const a = await sessionHostGateway.ensureSessionHost(REQ);
    const b = await sessionHostGateway.ensureSessionHost({ ...REQ, tabId: 'tab-b' });
    await Promise.all([a.promptTurn('x'), b.promptTurn('y')]);
    const rebuilds = mocks.ensureSessionHost.mock.calls.slice(2);
    expect(rebuilds.every((c) => (c[0] as { nCtxDetected?: number }).nCtxDetected === 16384)).toBe(true);
  });
});
