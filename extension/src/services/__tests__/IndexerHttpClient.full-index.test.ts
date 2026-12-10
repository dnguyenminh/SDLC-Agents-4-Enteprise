import { describe, it, expect, vi, beforeEach } from 'vitest';
import { IndexerHttpClient } from '../IndexerHttpClient';
import { httpPostJson } from '../../utils/http-client-utils';

vi.mock('vscode', () => ({
  StatusBarAlignment: { Left: 1 },
  window: {
    createOutputChannel: vi.fn(() => ({ appendLine: vi.fn(), show: vi.fn() })),
    createStatusBarItem: vi.fn(() => ({ show: vi.fn(), dispose: vi.fn() })),
    showErrorMessage: vi.fn(),
  },
  workspace: {
    getConfiguration: vi.fn(() => ({ get: vi.fn() })),
    workspaceFolders: [],
  },
}));

vi.mock('../../extension', () => ({ getProjectId: () => 'project-smoke' }));
vi.mock('../../utils/http-client-utils', () => ({ httpPostJson: vi.fn() }));

const mockHttpPostJson = vi.mocked(httpPostJson);

describe('SA4E-449 IndexerHttpClient full-index contract', () => {
  beforeEach(() => {
    mockHttpPostJson.mockReset();
  });

  it('SF-001: public triggerFullIndex reaches the implementation and parses operation metadata', async () => {
    mockHttpPostJson.mockResolvedValue({
      operationId: 'operation-123',
      projectId: 'project-smoke',
    } as any);

    const result = await new IndexerHttpClient('http://localhost:48721')
      .triggerFullIndex('jwt-token');

    expect(result).toEqual({
      ok: true,
      status: 200,
      error: '',
      operationId: 'operation-123',
      projectId: 'project-smoke',
    });
    expect(mockHttpPostJson).toHaveBeenCalledTimes(1);
    const [url, payload, options] = mockHttpPostJson.mock.calls[0];
    expect(url).toBe('http://localhost:48721/api/index/full');
    expect(payload).toEqual({});
    expect(options).toMatchObject({
      timeoutMs: 60000,
      headers: {
        Authorization: 'Bearer jwt-token',
        'X-Project-Id': 'project-smoke',
      },
    });
  });
});
