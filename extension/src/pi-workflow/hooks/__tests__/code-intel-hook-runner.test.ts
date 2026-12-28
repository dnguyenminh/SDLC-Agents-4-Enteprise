/**
 * SA4E-454 — tests for code-intel Hook Runner.
 * Covers: loadCodeIntelHooks (skip disabled/JSON errors), runHooksForEvent
 * (askAgent + runCommand, timeout fail-open), invalidateCodeIntelHooks.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { loadCodeIntelHooks, runHooksForEvent, invalidateCodeIntelHooks } from '../code-intel-hook-runner.js';

let tmpDir: string;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hook-test-')); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

const writeHook = (dir: string, name: string, h: object) => fs.writeFileSync(path.join(dir, name), JSON.stringify(h));

describe('loadCodeIntelHooks', () => {
  const mkDir = () => { const d = path.join(tmpDir, '.code-intel', 'hooks'); fs.mkdirSync(d, { recursive: true }); return d; };
  it('loads enabled hooks from .json and .kiro.hook', () => {
    const d = mkDir();
    writeHook(d, 'a.json', { enabled: true, name: 'A', description: 'd', version: '1', when: { type: 'agentStop' }, then: { type: 'askAgent', prompt: 'x' } });
    writeHook(d, 'b.kiro.hook', { enabled: true, name: 'B', description: 'd', version: '1', when: { type: 'promptSubmit' }, then: { type: 'runCommand', command: 'echo' } });
    const h = loadCodeIntelHooks(tmpDir);
    expect(h.length).toBe(2);
    expect(h.map(x => x.name)).toEqual(['A', 'B']);
  });
  it('skips disabled hooks', () => {
    const d = mkDir(); writeHook(d, 'x.json', { enabled: false, name: 'X', description: 'd', version: '1', when: { type: 'agentStop' }, then: { type: 'askAgent', prompt: 'x' } });
    expect(loadCodeIntelHooks(tmpDir).length).toBe(0);
  });
  it('skips malformed JSON (fail-open)', () => {
    const d = mkDir(); fs.writeFileSync(path.join(d, 'bad.json'), '{'); writeHook(d, 'g.json', { enabled: true, name: 'G', description: 'd', version: '1', when: { type: 'agentStop' }, then: { type: 'askAgent', prompt: 'x' } });
    expect(loadCodeIntelHooks(tmpDir).length).toBe(1);
    expect(loadCodeIntelHooks(tmpDir)[0].name).toBe('G');
  });
  it('skips hooks missing required fields', () => {
    const d = mkDir(); fs.writeFileSync(path.join(d, 'i.json'), JSON.stringify({ enabled: true }));
    expect(loadCodeIntelHooks(tmpDir).length).toBe(0);
  });
  it('respects cache invalidation', () => {
    const d = mkDir(); writeHook(d, 'h.json', { enabled: true, name: 'H1', description: 'd', version: '1', when: { type: 'agentStop' }, then: { type: 'askAgent', prompt: 'x' } });
    expect(loadCodeIntelHooks(tmpDir).length).toBe(1);
    writeHook(d, 'h2.json', { enabled: true, name: 'H2', description: 'd', version: '1', when: { type: 'agentStop' }, then: { type: 'askAgent', prompt: 'y' } });
    invalidateCodeIntelHooks(tmpDir);
    expect(loadCodeIntelHooks(tmpDir).length).toBe(2);
  });
});

describe('runHooksForEvent', () => {
  const mkDir = () => { const d = path.join(tmpDir, '.code-intel', 'hooks'); fs.mkdirSync(d, { recursive: true }); return d; };
  it('only runs hooks matching event type', async () => {
    const d = mkDir(); writeHook(d, 'a.json', { enabled: true, name: 'A', description: 'd', version: '1', when: { type: 'agentStop' }, then: { type: 'askAgent', prompt: 'a' } }); writeHook(d, 'b.json', { enabled: true, name: 'B', description: 'd', version: '1', when: { type: 'promptSubmit' }, then: { type: 'askAgent', prompt: 'b' } });
    let called = false; await runHooksForEvent('agentStop', { workspaceRoot: tmpDir, onAskAgent: vi.fn(async h => { called = true; expect(h.name).toBe('A'); }) });
    expect(called).toBe(true);
  });
  it('calls onAskAgent for askAgent hooks', async () => {
    const d = mkDir(); writeHook(d, 'h.json', { enabled: true, name: 'AskHook', description: 'd', version: '1', when: { type: 'agentStop' }, then: { type: 'askAgent', prompt: 'test' } });
    const fn = vi.fn(async () => {}); await runHooksForEvent('agentStop', { workspaceRoot: tmpDir, onAskAgent: fn });
    expect(fn).toHaveBeenCalledTimes(1); expect(fn.mock.calls[0]![1]).toBe('test');
  });
  it('runs runCommand hooks with timeout', async () => {
    const d = mkDir(); writeHook(d, 'c.json', { enabled: true, name: 'C', description: 'd', version: '1', when: { type: 'agentStop' }, then: { type: 'runCommand', command: 'echo hi' } });
    await runHooksForEvent('agentStop', { workspaceRoot: tmpDir });
  });
  it('fail-open: command timeout does not throw', async () => {
    const d = mkDir(); writeHook(d, 's.json', { enabled: true, name: 'S', description: 'd', version: '1', when: { type: 'agentStop' }, then: { type: 'runCommand', command: 'sleep 10' } });
    await expect(runHooksForEvent('agentStop', { workspaceRoot: tmpDir })).resolves.toBeUndefined();
  }, 20_000);
  it('fail-open: one hook error does not stop others', async () => {
    const d = mkDir(); writeHook(d, 'g.json', { enabled: true, name: 'G', description: 'd', version: '1', when: { type: 'agentStop' }, then: { type: 'askAgent', prompt: 'x' } }); writeHook(d, 'b.json', { enabled: true, name: 'B', description: 'd', version: '1', when: { type: 'agentStop' }, then: { type: 'runCommand', command: 'exit 1' } });
    const fn = vi.fn(async () => {}); await runHooksForEvent('agentStop', { workspaceRoot: tmpDir, onAskAgent: fn });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('invalidateCodeIntelHooks', () => {
  it('forces reload on next loadCodeIntelHooks', () => {
    const d = path.join(tmpDir, '.code-intel', 'hooks'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'h.json'), JSON.stringify({ enabled: true, name: 'H1', description: 'd', version: '1', when: { type: 'agentStop' }, then: { type: 'askAgent', prompt: 'x' } }));
    expect(loadCodeIntelHooks(tmpDir).length).toBe(1);
    invalidateCodeIntelHooks(tmpDir);
    expect(loadCodeIntelHooks(tmpDir).length).toBe(1);
  });
});
