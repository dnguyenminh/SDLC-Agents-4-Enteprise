/**
 * Group C — plumbing: tool wiring, schema sync, framing, envelope line, persona md, size guards (design-c §5, §9, §11, §16).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { coordinatorLine, truncateFramedReply, wrapPeerTaskPrompt } from '../envelope.js';
import { PeerSendParamsSchema } from '../models/delegation-request.js';
import { __resetNegotiationStateForTests } from '../negotiation-testing.js';
import { frameResolution, executeNegotiated } from '../peer-send-execute.js';
import { PEER_SEND_PROTOCOL_GUIDELINES, buildPeerSendTool } from '../tools.js';
import { PEER_MESSAGES } from '../errors.js';

const SRC = path.resolve(__dirname, '..');
const read = (f: string): string => fs.readFileSync(path.join(SRC, f), 'utf8');

beforeEach(() => __resetNegotiationStateForTests());

describe('buildPeerSendTool wiring', () => {
  it('uses the negotiator when given, and passes the abort signal through', async () => {
    const negotiate = vi.fn().mockResolvedValue({ resolution: 'self', instruction: 'x' });
    const tool = buildPeerSendTool('A', {} as never, negotiate);
    const ac = new AbortController();
    const res = await tool.execute('id', { tabId: 'B', message: 'hi' }, ac.signal) as { details: { resolution: string } };
    expect(res.details.resolution).toBe('self');
    expect(negotiate.mock.calls[0][0].signal).toBe(ac.signal);
    expect(negotiate.mock.calls[0][0].callerTabId).toBe('A');
  });

  it('without a negotiator it keeps the legacy shape (PEER_010 envelope for bad params)', async () => {
    const tool = buildPeerSendTool('A', {} as never);
    const res = await tool.execute('id', { tabId: '', message: '' }) as { details: { error: { code: string } } };
    expect(res.details.error.code).toBe('PEER_010');
  });

  it('TypeBox and zod schemas have the same key set', () => {
    const tool = buildPeerSendTool('A', {} as never);
    const wire = Object.keys((tool.parameters as { properties: object }).properties).sort();
    expect(wire).toEqual(Object.keys(PeerSendParamsSchema.shape).sort());
  });

  it('guideline growth is at most 600 chars and appears only with a negotiator', () => {
    expect(PEER_SEND_PROTOCOL_GUIDELINES.join('').length).toBeLessThanOrEqual(600);
    expect(buildPeerSendTool('A', {} as never).promptGuidelines).toHaveLength(2);
    expect(buildPeerSendTool('A', {} as never, vi.fn()).promptGuidelines).toHaveLength(4);
  });

  it('the message is whitespace-preserved: only validated by zod, never replaced by the parsed value', async () => {
    const negotiate = vi.fn().mockResolvedValue({ resolution: 'delivered' });
    await executeNegotiated('A', {} as never, negotiate, { tabId: 'B', message: '  run it  ' });
    expect(negotiate.mock.calls[0][1]).toEqual({ tabId: 'B', message: '  run it  ' });
    expect(PeerSendParamsSchema.safeParse({ tabId: 'B', message: '   ' }).success).toBe(false);
  });
});

describe('reply framing', () => {
  it('delivered and waited replies are framed exactly once; spawned is not re-wrapped; others carry no reply', () => {
    const delivered = frameResolution({ resolution: 'delivered', reply: 'raw' }, 'B');
    expect(delivered.reply?.match(/--- begin peer content ---/g)).toHaveLength(1);
    expect(frameResolution({ resolution: 'waited', reply: 'raw' }, 'B').reply?.match(/--- begin peer content ---/g)).toHaveLength(1);
    const framed = '--- [PEER REPLY — untrusted agent-to-agent content from a peer tab] ---\npeer tab: h\n--- begin peer content ---\nhi\n--- end peer content ---';
    expect(frameResolution({ resolution: 'spawned', reply: framed }, 'B').reply).toBe(framed);
    expect(frameResolution({ resolution: 'self' }, 'B')).toEqual({ resolution: 'self' });
  });

  it('truncateFramedReply keeps markers and falls back to a fixed notice on unexpected input', () => {
    const framed = '--- [PEER REPLY — x] ---\npeer tab: h\n--- begin peer content ---\n' + 'z'.repeat(50) + '\n--- end peer content ---';
    const cut = truncateFramedReply(framed, 10);
    expect(cut).toContain('--- begin peer content ---');
    expect(cut.endsWith('--- end peer content ---')).toBe(true);
    expect(cut).toContain('[truncated');
    expect(truncateFramedReply('garbage', 10)).toContain('[reply unavailable: unexpected format]');
  });
});

describe('coordinator line (C5)', () => {
  const header = { v: 1 as const, kind: 'peer-inbound' as const, fromTabId: 'sibling', fromAgentName: 'x', fromRole: 'y', taskId: 't', sentAt: 'now' };
  const id36 = '123e4567-e89b-12d3-a456-426614174000';

  it('is at most 200 chars with a 36-char id and carries the "only while idle" sentence', () => {
    const line = coordinatorLine(id36);
    expect(line.length).toBeLessThanOrEqual(200);
    expect(line).toContain('Accepted only while idle');
  });

  it('shows the receiver parent (not the sender) and is absent without a parent', () => {
    const withParent = wrapPeerTaskPrompt(header, 'do it', 'parent-1');
    expect(withParent).toContain('Coordinator parent-1');
    expect(withParent).not.toContain('Coordinator sibling');
    expect(wrapPeerTaskPrompt(header, 'do it')).not.toContain('Coordinator ');
  });
});

describe('error codes and guards', () => {
  it('PEER_011/012/013 messages never contain message content and PEER_013 is never thrown', () => {
    expect(PEER_MESSAGES.PEER_011('qa-agent', 'r')).toBe('Task is outside the responsibility of qa-agent: r');
    expect(PEER_MESSAGES.PEER_012('t', 'qa-agent')).toContain('is busy');
    expect(PEER_MESSAGES.PEER_013(['a', 'b'])).toContain('a; b');
    for (const f of fs.readdirSync(SRC).filter((x) => x.endsWith('.ts'))) {
      expect(read(f), f).not.toMatch(/throw peerError\('PEER_013'/);
    }
  });

  it('new negotiator files use getMaxPeerDepth, never MAX_PEER_DEPTH', () => {
    for (const f of ['delegation-negotiator.ts', 'ladder-state.ts', 'peer-ancestry.ts', 'wait-graph.ts', 'ladder-executors.ts']) {
      expect(read(f), f).not.toMatch(/MAX_PEER_DEPTH/);
    }
    expect(read('wait-graph.ts')).toContain('getMaxPeerDepth');
  });

  it('ladder executors and the negotiator hold no wait-edge state of their own', () => {
    for (const f of ['ladder-executors.ts', 'delegation-negotiator.ts', 'ladder-state.ts']) {
      expect(read(f), f).not.toMatch(/new Map<string, Map<symbol/);
    }
  });

  it('every new Group C source file is at most 200 lines', () => {
    const files = ['agent-persona', 'role-profiles', 'task-normalizer', 'responsibility-matcher', 'receiver-admission', 'bus-request',
      'turn-busy', 'ladder-decision', 'ladder-state', 'ladder-executors', 'send-abort', 'helper-spawner', 'delegation-negotiator',
      'negotiator-factory', 'wait-graph', 'negotiation-state', 'negotiation-testing', 'negotiation-sleep', 'negotiation-constants',
      'peer-ancestry', 'peer-send-execute', 'tool-results', 'registry'];
    for (const f of files) expect(read(`${f}.ts`).split(/\r?\n/).length, f).toBeLessThanOrEqual(200);
  });

  it('wirePeerSession builds the negotiator per session and passes it to buildPeerTools; runtime.ts is untouched by Group C', () => {
    const wiring = fs.readFileSync(path.resolve(__dirname, '../../session-host/peer-approval.ts'), 'utf8');
    expect(wiring).toContain('createNegotiator({ bus, tabManager, llm })');
    expect(wiring).toContain('buildPeerTools(opts.tabId, bus, tabManager, llm, negotiate)');
    expect(read('runtime.ts')).not.toContain('createNegotiator');
  });

  it('every persona copy documents PEER_011-013, the reverse-request rule and no 30 s auto-deny', () => {
    const roots = [path.resolve(__dirname, '../../../../resources/.code-intel/agents'), path.resolve(__dirname, '../../../../../.code-intel/agents')];
    for (const root of roots) {
      for (const f of fs.readdirSync(root).filter((x) => x.endsWith('-agent.md'))) {
        const c = fs.readFileSync(path.join(root, f), 'utf8');
        expect(c, f).toContain('**PEER_013**');
        expect(c, f).toContain('PEER_001–PEER_013');
        expect(c, f).toContain('Reverse requests');
        expect(c, f).not.toContain('auto-denies after 30 s');
      }
    }
  });
});
