import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import * as cp from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { McpServerManager } from '../mcp-server-manager';
import { McpBridge } from '../mcp/mcp-bridge';
import { spawnBackend, waitForBackendReady, mockOutputChannel } from './helpers/e2e-backend.helpers';

// Mock VSCode workspace for the proxy response interceptor
const mockWorkspaceFolders = [{ uri: { fsPath: path.join(__dirname, '.tmp-cross-e2e') } }];
vi.mock('vscode', () => {
  class EventEmitter { event = vi.fn(); fire = vi.fn(); dispose = vi.fn(); }
  class TreeItem {
    label: string; collapsibleState: number;
    constructor(label: string, collapsibleState = 0) { this.label = label; this.collapsibleState = collapsibleState; }
  }
  return {
    workspace: {
      get workspaceFolders() { return mockWorkspaceFolders; },
      getConfiguration: vi.fn(() => ({ get: vi.fn((key) => (key === 'mcpServerPort' ? TEST_PORT : null)) })),
    },
    window: { createOutputChannel: vi.fn(() => ({ appendLine: vi.fn(), show: vi.fn(), dispose: vi.fn() })) },
    EventEmitter, TreeItem,
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  };
});

const TEST_PORT = 9182;
const BACKEND_DIR = path.resolve(__dirname, '../../../backend');
const TMP_DIR = path.join(__dirname, '.tmp-cross-e2e');

describe('Cross-Process E2E: Extension <-> Backend', () => {
  let backendProcess: cp.ChildProcess;
  let bridge: McpBridge;
  let manager: McpServerManager;

  beforeAll(async () => {
    if (fs.existsSync(TMP_DIR)) fs.rmSync(TMP_DIR, { recursive: true, force: true });
    fs.mkdirSync(TMP_DIR, { recursive: true });
    backendProcess = spawnBackend({ cwd: BACKEND_DIR, port: TEST_PORT });
    await waitForBackendReady(backendProcess);
    console.log('[E2E] Backend server is ready!');
    manager = new McpServerManager(TMP_DIR, mockOutputChannel(), undefined, `http://127.0.0.1:${TEST_PORT}`);
    await manager.connect();
    bridge = new McpBridge(manager);
  }, 65000); // Allow up to 65s for startup

  afterAll(() => {
    console.log(`[E2E] Tearing down backend server...`);
    if (backendProcess) backendProcess.kill('SIGTERM'); // Graceful shutdown
    if (fs.existsSync(TMP_DIR)) fs.rmSync(TMP_DIR, { recursive: true, force: true });
  });

  it('TC-E2E-01: Should connect to backend via listTools and fetch real tool definitions', async () => {
    const tools = await bridge.listTools();
    expect(tools.length).toBeGreaterThan(0);

    // Verify that utility tools (agent_log) exist from the backend UtilityModule
    console.log('[E2E] Tools from backend:', tools.map(t => t.name).join(', '));
    const streamWriteFileTool = tools.find(t => t.name === 'stream_write_file');
    expect(streamWriteFileTool).toBeDefined();
    expect(streamWriteFileTool?.description).toContain('Write');
  });

  it.skip('TC-E2E-02: Should convert local file to Base64, send to Backend, and get Backend response', async () => {
    // 1. Create a local file in Extension scope
    const filePath = path.join(TMP_DIR, 'hello.txt');
    fs.writeFileSync(filePath, 'Hello from Cross-Process E2E', 'utf-8');

    // 2. Call the tool via McpBridge (with _as_path)
    // The bridge will convert `message_as_path` -> read file -> encode to Base64 -> send as `message`
    // The backend UtilityModule's agent_log tool takes `message` and returns `Logged: <message>`
    const resultJson = await bridge.callTool('agent_log', {
      message_as_path: filePath
    });

    // 3. Verify the result
    const resultObj = JSON.parse(resultJson);
    expect(resultObj.isError).toBe(false);

    // The text should contain the Base64 representation of "Hello from Cross-Process E2E"
    const expectedBase64 = Buffer.from('Hello from Cross-Process E2E', 'utf-8').toString('base64');
    expect(resultObj.content[0].text).toContain(`Logged: ${expectedBase64}`);
  });
});