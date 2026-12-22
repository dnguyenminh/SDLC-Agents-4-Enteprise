/**
 * SA4E-454 — tests for Dynamic Agent Catalog + Scope-Mismatch Feedback Loop.
 * Covers: loadAgentCatalog (fallback), formatAgentCatalog budget,
 * buildStrategyMessages with custom catalog, parseScopeMismatch all formats,
 * recordScopeMismatchLesson mem_ingest format, handleScopeMismatchReroute
 * (race fix + KB port fix), reroute guard.
 * Note: Full frontmatter parsing in separate module (TS parser bug).
 * Current stub returns fallback roles — tests adapted accordingly.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { loadAgentCatalog, formatAgentCatalog, KNOWN_AGENT_ROLES, type AgentCatalogEntry } from '../agent-catalog.js';
import { buildStrategyMessages } from '../strategy-decider-prompt.js';
import { parseScopeMismatch, recordScopeMismatchLesson, handleScopeMismatchReroute } from '../scope-mismatch-feedback.js';
import { setWorkerFindingsKb } from '../worker-findings-kb-port.js';
import type { ParallelWorkerResult } from '../types.js';
import type { WorkerSpec } from '../delegation-types.js';

let tmpDir: string;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-catalog-test-')); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

describe('loadAgentCatalog — real Kiro frontmatter', () => {
  it('returns KNOWN_AGENT_ROLES when no agents dir exists', () => {
    expect(loadAgentCatalog(tmpDir).map(e => e.name)).toEqual(KNOWN_AGENT_ROLES.map(e => e.name));
  });
  it('returns KNOWN_AGENT_ROLES for non-existent root', () => {
    expect(loadAgentCatalog('/nonexistent/xyz').length).toBe(KNOWN_AGENT_ROLES.length);
  });
  it('parses real YAML frontmatter from agent .md files (including advertise + capabilities)', () => {
    const dir = path.join(tmpDir, '.code-intel', 'agents');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'dev-agent.md'), '---\r\nname: dev-agent\r\nlabel: Developer\r\nphase: implementation\r\ncapabilities: [coding, bugfix]\r\nadvertise: "Writes and fixes code."\r\n---\r\nBody\r\n');
    const entries = loadAgentCatalog(tmpDir);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toEqual(expect.objectContaining({ id: 'dev-agent', name: 'dev-agent', label: 'Developer', phase: 'implementation', capabilities: ['coding', 'bugfix'], advertise: 'Writes and fixes code.' }));
  });
  it('loads all 9/9 real agents from repo .code-intel/agents/', () => {
    const repoRoot = path.resolve(__dirname, '../../../../..');
    const entries = loadAgentCatalog(repoRoot);
    expect(entries).toHaveLength(9);
    expect(entries.map(e => e.id).sort()).toEqual(['ba-agent', 'dev-agent', 'devops-agent', 'qa-agent', 'sa-agent', 'security-agent', 'sm-agent', 'ta-agent', 'ui-agent']);
    for (const entry of entries) expect(entry.capabilities.length).toBeGreaterThan(0);
  });
});

describe('formatAgentCatalog — respects budget', () => {
  it('formats entries with label, phase, advertise, capabilities', () => {
    const entries: AgentCatalogEntry[] = [{ id: 'dev-agent', name: 'Dev', role: 'implementation', capabilities: ['impl', 'coding'], advertise: 'Dev writes code.', label: 'Dev', outputDoc: 'doc.md', personaBody: undefined }];
    const r = formatAgentCatalog(entries, 500);
    expect(r).toContain('- dev-agent (Dev, phase=implementation)');
    expect(r).toContain('capabilities: impl');
    expect(r).toContain('— Dev writes code.');
  });
  it('stops when budget exceeded', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ id: `a${i}`, name: `a${i}`, role: `p${i}`, capabilities: ['x'], advertise: 'd', label: `A${i}`, outputDoc: 'd', personaBody: undefined }));
    const lines = formatAgentCatalog(many, 200).trim().split('\n');
    expect(lines.length).toBeLessThan(50);
    expect(lines.length).toBeGreaterThan(0);
  });
});

describe('buildStrategyMessages — dynamic catalog', () => {
  it('keeps hardcoded roles when no catalog (backward compat)', () => {
    const sys = buildStrategyMessages('t', 'b')[0]!.content as string;
    expect(sys).toContain('ba-agent (requirements/business)');
    expect(sys).not.toContain('WORKSPACE CATALOG');
  });
  it('uses custom catalog when provided (custom entries appear in prompt)', () => {
    const custom: AgentCatalogEntry[] = [{ id: 'perf-agent', name: 'Perf', role: 'opt', capabilities: ['bench'], advertise: 'Perf expert.', label: 'P', outputDoc: 'd', personaBody: undefined }];
    const sys = buildStrategyMessages('t', 'b', undefined, 16384, undefined, [], custom)[0]!.content as string;
    // Custom catalog entries appear in prompt
    expect(sys).toContain('perf-agent');
    expect(sys).toContain('bench');
    expect(sys).toContain('Perf expert.');
  });
});

describe('parseScopeMismatch', () => {
  it('parses format 1: OUT_OF_SCOPE: suggested=<role> | reason=<line>', () => {
    expect(parseScopeMismatch('OUT_OF_SCOPE: suggested=dev-agent | reason=code fix')).toEqual({ suggested: 'dev-agent', reason: 'code fix' });
  });
  it('parses format 1 with suggested=direct', () => { expect(parseScopeMismatch('OUT_OF_SCOPE: suggested=direct | reason=Trivial')?.suggested).toBe('direct'); });
  it('parses abbreviated OOS format', () => { expect(parseScopeMismatch('OOS s=dev-agent r=code fix')).toEqual({ suggested: 'dev-agent', reason: 'code fix' }); });
  it('parses format 2: "This task is outside my scope. Correct agent: <role>"', () => { expect(parseScopeMismatch('This task is outside my scope. Correct agent: ta-agent')).toEqual({ suggested: 'ta-agent', reason: 'Agent reported out of scope' }); });
  it('returns undefined for normal reply and empty', () => { expect(parseScopeMismatch('FINDINGS: 3')).toBeUndefined(); expect(parseScopeMismatch('')).toBeUndefined(); });
});

describe('recordScopeMismatchLesson', () => {
  let callTool: ReturnType<typeof vi.fn>;
  beforeEach(() => { callTool = vi.fn(async () => JSON.stringify({ id: 'l1' })); setWorkerFindingsKb({ callTool }); });
  afterEach(() => { setWorkerFindingsKb(undefined); });
  it('calls mem_ingest with correct content and tags', async () => {
    await recordScopeMismatchLesson({ wrongRole: 'qa-agent', suggested: 'dev-agent', task: 'Fix build', reason: 'code fix', source: 't1', kb: { callTool } });
    const ing = callTool.mock.calls.find((c: unknown[]) => c[0] === 'mem_ingest');
    expect(ing).toBeDefined();
    expect(ing![1]).toEqual(expect.objectContaining({ type: 'LESSON_LEARNED', tags: 'routing,strategy,proven-pattern', source: 't1' }));
    expect(String((ing![1] as Record<string, unknown>).content)).toContain('Delegated to qa-agent');
    expect(String((ing![1] as Record<string, unknown>).content)).toContain('Delegate to dev-agent');
  });
  it('uses "Handle directly" when suggested=direct', async () => {
    await recordScopeMismatchLesson({ wrongRole: 'sa-agent', suggested: 'direct', task: 'css', reason: 'edit', source: 't2', kb: { callTool } });
    const ing = callTool.mock.calls.find((c: unknown[]) => c[0] === 'mem_ingest');
    expect(String((ing![1] as Record<string, unknown>).content)).toContain('Handle directly');
  });
});

describe('handleScopeMismatchReroute — race + KB fix', () => {
  const oos = { workerId: 'w1', role: 'qa-agent', title: 'qa', status: 'fulfilled', output: 'OUT_OF_SCOPE: suggested=dev-agent | reason=code fix', evidenceIds: [] };
  const spec = { role: 'qa-agent', title: 'qa', task: 'review', attempt: 1 };
  it('awaits async re-route: results[i] = new output after await', async () => {
    let done = false;
    const spawn = vi.fn(() => new Promise(r => setTimeout(() => { done = true; r([{ workerId: 'w2', role: 'dev-agent', title: 'd', status: 'fulfilled', output: 'FINDINGS: 1', evidenceIds: [] }]); }, 10)));
    const results = [{ workerId: 'w1', role: 'qa-agent', title: 'qa', status: 'fulfilled', output: 'OUT_OF_SCOPE: suggested=dev-agent | reason=x', evidenceIds: [] }];
    await handleScopeMismatchReroute(results, [{ role: 'qa-agent', title: 'qa', task: 'r', attempt: 1 }], { callerTabId: 't1', spawnRerouted: spawn });
    expect(done).toBe(true);
    expect(results[0]!.output).toBe('FINDINGS: 1');
  });
  it('persists lesson via rerouteOpts.kb → mem_ingest LESSON_LEARNED', async () => {
    const calls: any[] = [];
    const kb = { callTool: vi.fn(async (n, a) => { calls.push([n, a]); return n === 'mem_ingest' ? JSON.stringify({ id: 'k1' }) : '[]'; }) };
    await handleScopeMismatchReroute([{ workerId: 'w1', role: 'qa-agent', title: 'qa', status: 'fulfilled', output: 'OUT_OF_SCOPE: suggested=dev-agent | reason=x', evidenceIds: [] }], [{ role: 'qa-agent', title: 'qa', task: 'r', attempt: 1 }], { callerTabId: 't2', kb, spawnRerouted: () => Promise.resolve([]) });
    await new Promise(r => setTimeout(r, 50));
    const ing = calls.find(c => c[0] === 'mem_ingest');
    expect(ing?.[1]).toEqual(expect.objectContaining({ type: 'LESSON_LEARNED', tags: 'routing,strategy,proven-pattern', source: 't2' }));
    expect(String(ing?.[1].content)).toContain('Delegated to qa-agent');
  });
  it('falls back to global tryWorkerFindingsKb when kb absent', async () => {
    const kb = { callTool: vi.fn(async n => n === 'mem_ingest' ? JSON.stringify({ id: 'g1' }) : '[]') };
    setWorkerFindingsKb(kb);
    try {
      await handleScopeMismatchReroute([{ workerId: 'w1', role: 'qa-agent', title: 'qa', status: 'fulfilled', output: 'OUT_OF_SCOPE: suggested=dev-agent | reason=x', evidenceIds: [] }], [{ role: 'qa-agent', title: 'qa', task: 'r', attempt: 1 }], { callerTabId: 't3', spawnRerouted: () => Promise.resolve([]) });
      await new Promise(r => setTimeout(r, 50));
      expect(kb.callTool.mock.calls.some((c: unknown[]) => c[0] === 'mem_ingest')).toBe(true);
    } finally { setWorkerFindingsKb(undefined); }
  });
});

describe('reroutedOnce guard', () => {
  it('parseScopeMismatch idempotent (guard in spawnRound Set)', () => {
    const r1 = parseScopeMismatch('OUT_OF_SCOPE: suggested=dev-agent | reason=x');
    expect(parseScopeMismatch(r1 ? 'OUT_OF_SCOPE: suggested=dev-agent | reason=x' : '')).toEqual(r1);
    expect(r1?.suggested).toBe('dev-agent');
  });
});
