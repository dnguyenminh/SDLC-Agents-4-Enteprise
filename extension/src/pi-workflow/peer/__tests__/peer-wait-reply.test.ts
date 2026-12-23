/**
 * Regression (live 2026-12-23, session `19-17-04-973Z`): a structured worker
 * report > 3000 chars was cut to 500 chars as "raw thinking" and pointed at an
 * unnamed retrieval path — the coordinator could not recall it. A large
 * `peer_wait` reply now goes through the peer_send claim-check: the full text
 * is stored as a worker finding and the pointer names worker_findings_recall.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('vscode', () => ({}));
vi.mock('../../../debug-logger.js', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
const { store, emit } = vi.hoisted(() => ({
  store: vi.fn(async () => ({ kbId: 661224 })),
  emit: vi.fn(async () => undefined),
}));
vi.mock('../worker-findings-store.js', () => ({ storeWorkerFindings: store }));
vi.mock('../reply-envelope-emitter.js', () => ({ emitReplyEnvelope: emit }));
import { compactWaitReply } from '../peer-wait-reply.js';

/** A bus whose registry knows the coordinator workspace and the worker role. */
const bus = {
  deps: { registry: { getEntry: (id: string) => (id === 'coord' ? { workspaceRoot: '/ws' } : { role: 'dev-agent' }) } },
} as never;
/** A completed wait answer carrying `reply`. */
const completed = (reply: string) => ({ taskId: 't-1', state: 'completed', toTabId: 'worker', reply });

describe('peer_wait reply claim-check', () => {
  beforeEach(() => { store.mockClear(); emit.mockClear(); });

  it('a large structured report is stored in full and the pointer names worker_findings_recall', async () => {
    const report = '## Files exceeding the 200-line/file limit\n' + 'row\n'.repeat(1500);
    const out = await compactWaitReply(bus, 'coord', completed(report)) as { reply: { replyKbId: number; note: string; preview: string } };
    expect(store).toHaveBeenCalledWith('coord', '/ws', { round: 1 }, 'dev-agent', 'dev-agent', report, 'worker');
    expect(out.reply.replyKbId).toBe(661224);
    expect(out.reply.note).toContain('worker_findings_recall');
    expect(out.reply.preview.startsWith('## Files exceeding')).toBe(true);
  });

  it('a small reply passes through untouched', async () => {
    const answer = completed('short report');
    expect(await compactWaitReply(bus, 'coord', answer)).toBe(answer);
    expect(store).not.toHaveBeenCalled();
  });

  it('a running task is never compacted', async () => {
    const answer = { taskId: 't-1', state: 'running', note: 'still running' };
    expect(await compactWaitReply(bus, 'coord', answer)).toBe(answer);
  });

  it('a failing store keeps the FULL reply (never a silent cut)', async () => {
    store.mockRejectedValueOnce(new Error('KB down'));
    const answer = completed('x'.repeat(5000));
    expect(await compactWaitReply(bus, 'coord', answer)).toBe(answer);
  });
});
