/** SA4E-445 B1: the loop-judge extension — the guard that redirects, never stops. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createLoopJudgeExtension, LOOP_REDIRECT_MESSAGE_TYPE } from '../loop-judge-extension.js';

type Handler = (event: any, ctx?: any) => any;

let root: string;
let handlers: Record<string, Handler>;
let sent: Array<{ message: any; options: any }>;
let judgeCalls: number;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'econ-loop-'));
  handlers = {};
  sent = [];
  judgeCalls = 0;
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** Builds the extension over a fake Pi API. */
function setup(judgeStuck = true): void {
  const judgeRunner = async () => {
    judgeCalls += 1;
    return { raw: JSON.stringify({ stuck: judgeStuck, confidence: 0.95, reason: 'loop' }), tokens: 100 };
  };
  const ext = createLoopJudgeExtension({
    workspaceRoot: root,
    sessionId: 'tab-1',
    role: 'DEV',
    judgeRunner,
  });
  const pi = {
    on: (ev: string, fn: Handler) => { handlers[ev] = fn; return () => {}; },
    sendMessage: (message: any, options: any) => { sent.push({ message, options }); },
  };
  (ext as any).factory(pi);
}

/** Feeds one failing test run + one edit (the spiral signature). */
async function feedSpiral(count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    await handlers.tool_result({
      toolName: 'edit', toolCallId: `e${i}`, input: { path: 'src/a.ts' }, isError: false,
      content: [{ type: 'text', text: '' }],
    });
    await handlers.tool_result({
      toolName: 'bash', toolCallId: `b${i}`, input: { command: 'npm test' }, isError: true,
      content: [{ type: 'text', text: 'TypeError: cannot read property x of undefined' }],
    });
  }
}

describe('loop-judge extension', () => {
  it('sends NO redirect on a productive trajectory', async () => {
    setup();
    handlers.agent_start({});
    for (let i = 0; i < 12; i++) {
      await handlers.tool_result({
        toolName: 'bash', toolCallId: `c${i}`, input: { command: `echo ${i}` }, isError: false,
        content: [{ type: 'text', text: 'ok' }],
      });
    }
    expect(sent).toHaveLength(0);
  });

  it('redirects a spiral ONCE, as a steer, and never stops the turn', async () => {
    setup();
    handlers.agent_start({});
    await feedSpiral(6);
    expect(sent).toHaveLength(1);
    expect(sent[0].message.customType).toBe(LOOP_REDIRECT_MESSAGE_TYPE);
    expect(sent[0].options.deliverAs).toBe('steer');
    expect(sent[0].message.content).toContain('Do NOT stop');
  });

  it('sends at most ONE redirect per turn', async () => {
    setup();
    handlers.agent_start({});
    await feedSpiral(10);
    expect(sent).toHaveLength(1);
  });

  it('calls the judge at most ONCE per turn', async () => {
    setup();
    handlers.agent_start({});
    await feedSpiral(10);
    expect(judgeCalls).toBe(1);
  });

  it('allows a fresh redirect in the NEXT turn (a fair window to recover)', async () => {
    setup();
    handlers.agent_start({});
    await feedSpiral(6);
    handlers.agent_start({});
    await feedSpiral(6);
    expect(sent).toHaveLength(2);
  });

  it('spares the turn when the judge says the trajectory is productive', async () => {
    setup(false);
    handlers.agent_start({});
    await feedSpiral(8);
    expect(sent).toHaveLength(0);
  });

  it('never throws when the tool result has no content', async () => {
    setup();
    handlers.agent_start({});
    await expect(handlers.tool_result({ toolName: 'bash', toolCallId: 'x', input: {}, isError: false })).resolves.not.toThrow();
  });
});
