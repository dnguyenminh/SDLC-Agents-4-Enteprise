import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const updateMock = vi.fn().mockResolvedValue(undefined);
const getMock = vi.fn().mockReturnValue(0);

vi.mock('vscode', () => ({
  workspace: {
    getConfiguration: () => ({ get: getMock, update: updateMock }),
  },
  ConfigurationTarget: { Global: 1 },
  commands: { executeCommand: vi.fn() },
}));

import { handleSimpleCase } from '../message-handler/handlers-simple.js';
import type { HandlerCtx } from '../message-handler/handlers-common.js';

function fakeCtx(sent: unknown[]): HandlerCtx {
  return {
    getEngine: () => ({} as never),
    sendToWebview: (m) => sent.push(m),
    workspaceRoot: '.',
    getCurrentModel: () => 'auto',
    getCurrentMode: () => 'autopilot',
    setCurrentModel: () => {},
    setCurrentMode: () => {},
  };
}

beforeEach(() => { updateMock.mockClear(); getMock.mockReturnValue(0); });

describe('Chat Panel Harness Config UI', () => {
  it('persists normalized thinkingCapChars to sdlcAgents.harness.thinkingCapChars and echoes back', async () => {
    const sent: unknown[] = [];
    const handled = await handleSimpleCase({ type: 'chat:setThinkingCapChars', value: 12000.7 }, fakeCtx(sent));
    expect(handled).toBe(true);
    expect(updateMock).toHaveBeenCalledWith('harness.thinkingCapChars', 12000, 1);
    expect(sent).toEqual([{ type: 'chat:harnessConfig', thinkingCapChars: 12000 }]);
  });

  it('normalizes negative/NaN values to 0 (auto)', async () => {
    const sent: unknown[] = [];
    await handleSimpleCase({ type: 'chat:setThinkingCapChars', value: -500 }, fakeCtx(sent));
    expect(updateMock).toHaveBeenCalledWith('harness.thinkingCapChars', 0, 1);
    expect(sent).toEqual([{ type: 'chat:harnessConfig', thinkingCapChars: 0 }]);
  });

  it('wires #oc-sb-harness and chat-harness-config.js in ChatHtmlBuilder and chat-inbox.js', () => {
    const builder = fs.readFileSync(path.resolve(__dirname, '../ChatHtmlBuilder.ts'), 'utf8');
    const inbox = fs.readFileSync(path.resolve(__dirname, '../../../webview-assets/chat/chat-inbox.js'), 'utf8');
    const asset = fs.readFileSync(path.resolve(__dirname, '../../../webview-assets/chat/chat-harness-config.js'), 'utf8');
    expect(builder).toContain('"chat-harness-config.js"');
    expect(builder).toContain('id="oc-sb-harness"');
    expect(inbox).toContain('case "chat:harnessConfig":');
    expect(asset).toContain('chat:setThinkingCapChars');
    expect(asset).toContain('sdlcAgents.harness.thinkingCapChars');
  });
});
