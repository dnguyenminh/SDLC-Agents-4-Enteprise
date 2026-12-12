/** SA4E-445 B2: the tool-evidence extension only MEASURES; the loadout prunes. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createToolEvidenceExtension } from '../tool-evidence-extension.js';
import { ToolEvidenceStore } from '../tool-evidence.js';

type Handler = (event: any, ctx?: any) => any;

let root: string;
let handlers: Record<string, Handler>;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'econ-tool-ext-'));
  handlers = {};
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** Builds the extension over a fake Pi API. */
function setup(active: string[]): void {
  const ext = createToolEvidenceExtension({ workspaceRoot: root, role: 'DEV' });
  const pi = {
    on: (ev: string, fn: Handler) => { handlers[ev] = fn; return () => {}; },
    getActiveTools: () => active,
  };
  (ext as any).factory(pi);
}

describe('tool-evidence extension', () => {
  it('records the tools the model actually called', () => {
    setup(['jira_create', 'drawio_export']);
    handlers.agent_start({});
    handlers.tool_result({ toolName: 'jira_create', toolCallId: 't1', input: {}, content: [] });
    handlers.message_end({ message: { role: 'assistant' } });
    handlers.agent_end({});
    const store = ToolEvidenceStore.load({ workspaceRoot: root, role: 'DEV' });
    expect(store.isProtected('jira_create')).toBe(true);
  });

  it('accrues the prompt evidence for a tool that was never called', () => {
    setup(['jira_create']);
    for (let turn = 0; turn < 2; turn++) {
      handlers.agent_start({});
      for (let i = 0; i < 6; i++) handlers.message_end({ message: { role: 'assistant' } });
      handlers.agent_end({});
    }
    const store = ToolEvidenceStore.load({ workspaceRoot: root, role: 'DEV' });
    expect(store.exclusions(['jira_create'])).toEqual(['jira_create']);
  });

  it('does nothing when the observation is disabled', () => {
    const ext = createToolEvidenceExtension({ workspaceRoot: root, role: 'DEV', enabled: false });
    const pi = { on: (ev: string, fn: Handler) => { handlers[ev] = fn; return () => {}; } };
    (ext as any).factory(pi);
    handlers.agent_start({});
    handlers.message_end({ message: { role: 'assistant' } });
    handlers.agent_end({});
    const store = ToolEvidenceStore.load({ workspaceRoot: root, role: 'DEV' });
    expect(store.exclusions(['jira_create'])).toEqual([]);
  });
});
