/**
 * Unit tests for AdapterCore lifecycle purge integration.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  getOrCreateEvidenceStore,
  clearAllEvidenceStores,
  querySessionEvidence,
} from '../session-evidence-store.js';
import { AdapterCore } from '../../pi-workflow-adapter/adapter-core.js';

describe('AdapterCore session evidence purge integration', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-adapter-test-'));
    clearAllEvidenceStores();
  });

  afterEach(() => {
    clearAllEvidenceStores();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  function createMockAdapter(activeTab = 'tab-1') {
    const mockMcpManager: any = {
      status: 'running',
      listTools: vi.fn().mockResolvedValue([]),
      invokeTool: vi.fn().mockResolvedValue('ok'),
      port: 12345,
    };
    const adapter = new AdapterCore({
      mcpManager: mockMcpManager,
      workspaceRoot: tmpDir,
      onEvent: vi.fn(),
    });
    adapter.switchActiveTab(activeTab);
    return adapter;
  }

  it('clearChat purges active tab evidence on disk and in memory', async () => {
    const tabId = 'clear-chat-tab';
    const adapter = createMockAdapter(tabId);

    const store = getOrCreateEvidenceStore(tabId, tmpDir);
    store.addEvidence({
      category: 'compiler_error',
      title: 'Compile err',
      description: 'Detail',
    });

    const sessionDir = path.join(tmpDir, '.code-intel', 'sessions', tabId);
    expect(fs.existsSync(sessionDir)).toBe(true);

    await adapter.clearChat(tabId);

    expect(fs.existsSync(sessionDir)).toBe(false);
    expect(querySessionEvidence(tabId, undefined, tmpDir)).toHaveLength(0);
  });

  it('dispose purges active tab and active agents evidence on disk', async () => {
    const tabId = 'dispose-chat-tab';
    const adapter = createMockAdapter(tabId);

    const store = getOrCreateEvidenceStore(tabId, tmpDir);
    store.addEvidence({
      category: 'bug',
      title: 'Disposed bug',
      description: 'Detail',
    });

    const sessionDir = path.join(tmpDir, '.code-intel', 'sessions', tabId);
    expect(fs.existsSync(sessionDir)).toBe(true);

    adapter.dispose();

    expect(fs.existsSync(sessionDir)).toBe(false);
    expect(querySessionEvidence(tabId, undefined, tmpDir)).toHaveLength(0);
  });
});
