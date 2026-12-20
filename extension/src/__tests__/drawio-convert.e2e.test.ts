import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import * as cp from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { McpServerManager } from '../mcp-server-manager';
import { McpBridge } from '../mcp/mcp-bridge';
import { spawnBackend, waitForBackendReady, mockOutputChannel } from './helpers/e2e-backend.helpers';
import {
  TEST_PORT, TEST_WRAPPER_PORT, BACKEND_DIR, WORKSPACE_DIR, DIAGRAMS_DIR,
  resetBackendDataDir, cleanupBackendDataDir,
} from './drawio-convert.e2e.fixtures';

// Mock VSCode workspace for the proxy response interceptor
const mockWorkspaceFolders = [{ uri: { fsPath: WORKSPACE_DIR } }];
vi.mock('vscode', () => {
  class EventEmitter { event = vi.fn(); fire = vi.fn(); dispose = vi.fn(); }
  class TreeItem {
    label: string; collapsibleState: number;
    constructor(label: string, collapsibleState = 0) { this.label = label; this.collapsibleState = collapsibleState; }
  }
  return {
    workspace: {
      get workspaceFolders() { return mockWorkspaceFolders; },
      getConfiguration: vi.fn(() => ({ get: vi.fn((key) => (key === 'mcpServerPort' ? TEST_WRAPPER_PORT : null)) })),
    },
    window: { createOutputChannel: vi.fn(() => ({ appendLine: vi.fn(), show: vi.fn(), dispose: vi.fn() })) },
    EventEmitter, TreeItem,
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  };
});

describe('E2E: Convert Drawio Files', () => {
  let backendProcess: cp.ChildProcess;
  let bridge: McpBridge;
  let manager: McpServerManager;

  beforeAll(async () => {
    console.log(`[E2E] Starting local backend via tsx on port ${TEST_PORT}...`);
    const backendDataDir = resetBackendDataDir();
    backendProcess = spawnBackend({
      cwd: BACKEND_DIR, port: TEST_PORT,
      extraEnv: { CODE_INTEL_WORKSPACE: WORKSPACE_DIR, CODE_INTEL_DATA_DIR: backendDataDir },
    });
    await waitForBackendReady(backendProcess);
    console.log('[E2E] Backend server is ready! Connecting extension proxy...');
    manager = new McpServerManager(WORKSPACE_DIR, mockOutputChannel(), undefined, `http://127.0.0.1:${TEST_PORT}`);
    await manager.connect();
    bridge = new McpBridge(manager);
    console.log('[E2E] Connected!');
  }, 65000); // Allow up to 65s for startup

  afterAll(async () => {
    console.log(`[E2E] Tearing down backend server...`);
    if (backendProcess) {
      backendProcess.kill('SIGTERM');
      // Give the killed process a moment to release sqlite file locks (win32).
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    cleanupBackendDataDir();
  });

  async function convertOne(file: string): Promise<void> {
    const inputPath = path.join('documents/SA4E-124/diagrams', file);
    const outputPath = inputPath.replace('.drawio', '.png');
    console.log(`[E2E] Converting ${inputPath} -> ${outputPath}`);
    const resultJson = await bridge.callTool('execute_dynamic_tool', {
      toolName: 'drawio_export_png',
      arguments: { file_path: inputPath, output_path: outputPath },
    });
    const resultObj = JSON.parse(resultJson);
    console.log(`[E2E] Tool result for ${file}:`, JSON.stringify(resultObj, null, 2));
    expect(resultObj.isError).toBe(false);
    console.log(`[E2E] Successfully converted ${file}`);
  }

  async function probeDirectFetch(): Promise<void> {
    console.log(`[E2E] Trying direct fetch to port 9183...`);
    const rawRes = await fetch(`http://127.0.0.1:${TEST_PORT}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 999, method: 'tools/call',
        params: {
          name: 'execute_dynamic_tool',
          arguments: {
            toolName: 'drawio_export_png',
            arguments: { file_path: 'documents/SA4E-124/diagrams/brd_business_flow.drawio' },
          },
        },
      }),
    });
    console.log(`[E2E] Direct fetch status:`, rawRes.status);
    console.log(`[E2E] Direct fetch result:`, await rawRes.text());
  }

  it('Should convert all .drawio files in documents/SA4E-124/diagrams', async () => {
    const files = fs.readdirSync(DIAGRAMS_DIR);
    const drawioFiles = files.filter(f => f.endsWith('.drawio'));

    expect(drawioFiles.length).toBeGreaterThan(0);
    console.log(`[E2E] Found ${drawioFiles.length} drawio files to convert.`);

    for (const file of drawioFiles) {
      await convertOne(file);
    }
    await probeDirectFetch();
  }, 120000); // Allow 2 mins for conversion
});