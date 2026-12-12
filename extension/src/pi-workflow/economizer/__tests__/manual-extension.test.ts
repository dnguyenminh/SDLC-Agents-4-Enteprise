/** SA4E-445 B3: the manual extension injects the facts as a prompt section. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createManualExtension, MANUAL_SECTION, carriedSection } from '../manual-extension.js';

type Handler = (event: any, ctx?: any) => any;

let root: string;
let handlers: Record<string, Handler>;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'econ-manual-ext-'));
  handlers = {};
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** Builds the extension over a fake Pi API. */
function setup(): void {
  const ext = createManualExtension({ workspaceRoot: root, role: 'DEV' });
  const pi = { on: (ev: string, fn: Handler) => { handlers[ev] = fn; return () => {}; } };
  (ext as any).factory(pi);
}

/** A `before_agent_start` event with a mutable sections map. */
function promptEvent(): any {
  return { type: 'before_agent_start', systemPromptOptions: { sections: {} as Record<string, string> } };
}

describe('carriedSection', () => {
  it('reads the section a resumed conversation carries', () => {
    const entries = [{
      type: 'message',
      message: { role: 'system', sections: { [MANUAL_SECTION]: 'learned facts' } },
    }];
    expect(carriedSection(entries)).toBe('learned facts');
  });

  it('unwraps the rendered section', () => {
    const entries = [{
      type: 'message',
      message: { role: 'system', sections: { [MANUAL_SECTION]: `<${MANUAL_SECTION}>\nbody\n</${MANUAL_SECTION}>` } },
    }];
    expect(carriedSection(entries)).toBe('body');
  });

  it('returns an empty string when there is nothing carried', () => {
    expect(carriedSection([])).toBe('');
  });
});

describe('manual extension', () => {
  it('sets NO section when there is nothing learned yet', () => {
    setup();
    const event = promptEvent();
    handlers.before_agent_start(event);
    expect(event.systemPromptOptions.sections[MANUAL_SECTION]).toBeUndefined();
  });

  it('sets the section on EVERY prompt once a fact is learned', () => {
    setup();
    handlers.agent_start({});
    const failed = {
      toolName: 'bash', toolCallId: 'b1', input: { command: 'pytest tests/' }, isError: true,
      content: [{ type: 'text', text: 'ModuleNotFoundError: No module named app' }],
    };
    const worked = {
      toolName: 'bash', toolCallId: 'b2', input: { command: 'python -m pytest tests/' }, isError: false,
      content: [{ type: 'text', text: 'Tests run: 3' }],
    };
    for (let turn = 0; turn < 4; turn++) {
      handlers.agent_start({});
      handlers.tool_result(failed);
      handlers.tool_result(worked);
      handlers.agent_end({});
    }
    const event = promptEvent();
    handlers.before_agent_start(event);
    expect(event.systemPromptOptions.sections[MANUAL_SECTION]).toContain('# environment facts');
  });

  it('keeps the other prompt sections untouched', () => {
    setup();
    const event = promptEvent();
    event.systemPromptOptions.sections.existing = 'keep me';
    handlers.before_agent_start(event);
    expect(event.systemPromptOptions.sections.existing).toBe('keep me');
  });

  it('never throws on a tool result without content', () => {
    setup();
    expect(() => handlers.tool_result({ toolName: 'bash', toolCallId: 'x', input: {} })).not.toThrow();
  });
});
