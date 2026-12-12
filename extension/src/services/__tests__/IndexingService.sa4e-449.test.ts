import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { IndexingService } from '../IndexingService';
import { IndexPollTimeoutError } from '../IndexerHttpClientChain/errors';
import type { IndexOptions, ProgressReporter } from '../IndexingService/types';

vi.mock('vscode', () => ({
  StatusBarAlignment: { Left: 1 },
  ProgressLocation: { Notification: 15 },
  window: {
    createStatusBarItem: vi.fn(() => ({ show: vi.fn(), dispose: vi.fn() })),
    createOutputChannel: vi.fn(() => ({ appendLine: vi.fn(), show: vi.fn() })),
    showWarningMessage: vi.fn(),
    showErrorMessage: vi.fn(),
  },
  workspace: { getConfiguration: vi.fn(() => ({ get: vi.fn() })), workspaceFolders: [] },
}));

const OPTIONS: IndexOptions = { code: true, documents: false, sync: true, schemas: false, jira: false };

interface TaskRunner {
  runIndexTasks(
    root: string,
    options: IndexOptions,
    report: ProgressReporter,
    token: string | undefined,
    secrets: undefined,
    results: string[],
  ): Promise<void>;
}

/** Build a client double that records the upload → full-index → poll → sync sequence. */
function createSequencedClient(events: string[]) {
  return {
    setOnTokenRefreshed: vi.fn(),
    uploadSourceFiles: vi.fn(async () => {
      events.push('upload');
      return { uploaded: 1, errors: 0, summary: 'upload complete' };
    }),
    triggerFullIndex: vi.fn(async () => {
      events.push('full-index');
      return { ok: true, status: 200, error: '', operationId: 'op-1' };
    }),
    pollIndexProgress: vi.fn(async () => { events.push('poll-complete'); }),
    syncCodeSymbols: vi.fn(async () => {
      events.push('sync');
      return JSON.stringify({ status: 'completed', symbolCount: 3 });
    }),
  };
}

describe('SA4E-449 IndexingService race regression', () => {
  let workspace: string;
  const report: ProgressReporter = { report: vi.fn() };

  beforeEach(() => {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-449-service-'));
  });

  afterEach(() => {
    fs.rmSync(workspace, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('TQ-001 / TC-718: executes upload → full index → poll → sync in order', async () => {
    const events: string[] = [];
    const client = createSequencedClient(events);
    const service = new IndexingService(client as any);
    const results: string[] = [];

    await (service as unknown as TaskRunner).runIndexTasks(
      workspace, OPTIONS, report, 'jwt', undefined, results,
    );

    expect(events).toEqual(['upload', 'full-index', 'poll-complete', 'sync']);
    expect(results).toEqual([
      'upload complete',
      '✅ Code symbol sync: 3 symbols synchronized',
    ]);
    expect(client.pollIndexProgress).toHaveBeenCalledWith('jwt', 600000);
  });

  it('SF-004 / TC-101: shared polling timeout skips sync and returns a warning', async () => {
    const client = {
      setOnTokenRefreshed: vi.fn(),
      uploadSourceFiles: vi.fn(async () => ({ uploaded: 1, errors: 0, summary: 'upload complete' })),
      triggerFullIndex: vi.fn(async () => ({ ok: true, status: 200, error: '', operationId: 'op-1' })),
      pollIndexProgress: vi.fn(async () => {
        throw new IndexPollTimeoutError('timed out in test');
      }),
      syncCodeSymbols: vi.fn(),
    };
    const service = new IndexingService(client as any);
    const results: string[] = [];

    await expect((service as unknown as TaskRunner).runIndexTasks(
      workspace, OPTIONS, report, 'jwt', undefined, results,
    )).resolves.toBeUndefined();

    expect(results).toContain('⚠️ Index polling timed out. Index may still be running. Run sync manually.');
    expect(client.syncCodeSymbols).not.toHaveBeenCalled();
  });
});
