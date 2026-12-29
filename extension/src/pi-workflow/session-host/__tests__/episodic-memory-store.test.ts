/**
 * Three-tier Agent Memory — unit tests for local Episodic Event Store
 * and its integration with `createDeclarativeLoopExtension`.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appendEpisodicEvent,
  countEpisodicEvents,
  episodicStorePath,
  formatEpisodicRecallBlock,
  loadRecentEpisodicEvents,
} from '../episodic-memory-store.js';
import { createDeclarativeLoopExtension } from '../declarative-loop-extension.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-episodic-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

describe('episodic-memory-store', () => {
  it('appends, counts, loads recent events, and formats a recall block inside .code-intel/sessions/', () => {
    const root = makeTempDir();
    const file = episodicStorePath(root, 'tab-1');
    expect(file.replace(/\\/g, '/')).toContain('/.code-intel/sessions/tab-1/episodic-events.jsonl');

    appendEpisodicEvent(root, 'tab-1', { kind: 'action_observation', toolName: 'mem_search', ok: true, summary: 'found 2 chunks', sources: 2 });
    appendEpisodicEvent(root, 'tab-1', { kind: 'loop_outcome', ok: true, summary: 'verified (2 src, 0.4s)', sources: 2, elapsedMs: 400 });

    expect(countEpisodicEvents(root, 'tab-1')).toBe(2);
    const events = loadRecentEpisodicEvents(root, 'tab-1', 5);
    expect(events).toHaveLength(2);
    expect(events[0].toolName).toBe('mem_search');
    expect(events[1].kind).toBe('loop_outcome');

    const block = formatEpisodicRecallBlock(events);
    expect(block).toContain('[EPISODIC MEMORY');
    expect(block).toContain('[mem_search:ok]');
    expect(block).toContain('[loop:done]');
  });

  it('persists Action -> Observation -> LoopOutcome events from createDeclarativeLoopExtension', () => {
    const root = makeTempDir();
    const telemetry: Array<{ episodicEvents: number; sources: number; done: boolean }> = [];
    const handlers = new Map<string, (ev: unknown) => unknown>();
    const api = {
      on: (name: string, fn: (ev: unknown) => unknown) => { handlers.set(name, fn); },
      sendMessage: vi.fn(),
    };
    createDeclarativeLoopExtension({
      requiredChecks: ['mem_search'],
      maxAdjustRetries: 2,
      workspaceRoot: root,
      sessionId: 'tab-loop',
      onLoopTelemetry: (ev) => telemetry.push(ev),
    }).factory(api as never);

    handlers.get('tool_result')?.({
      toolName: 'mem_search',
      input: { query: 'memory tiers' },
      content: [{ type: 'text', text: '{"results":[{"entry_id":"e1"}]}' }],
      isError: false,
    });
    handlers.get('agent_end')?.({});

    expect(countEpisodicEvents(root, 'tab-loop')).toBe(2);
    expect(telemetry[0]).toMatchObject({ episodicEvents: 2, sources: 1, done: true });
  });
});
