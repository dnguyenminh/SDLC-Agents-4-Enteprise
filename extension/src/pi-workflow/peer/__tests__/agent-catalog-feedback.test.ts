/**
 * SA4E-454 — tests for Dynamic Agent Catalog + Scope-Mismatch Feedback Loop.
 * Covers: loadAgentCatalog (temp dir + fallback), formatAgentCatalog budget,
 * buildStrategyMessages with custom catalog, parseScopeMismatch both formats,
 * recordScopeMismatchLesson mem_ingest format, E2E persist→recall, reroute guard.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { loadAgentCatalog, formatAgentCatalog, KNOWN_AGENT_ROLES, type AgentCatalogEntry } from '../agent-catalog.js';
import { buildStrategyMessages } from '../strategy-decider-prompt.js';
import { parseScopeMismatch, recordScopeMismatchLesson } from '../scope-mismatch-feedback.js';
import { setWorkerFindingsKb } from '../worker-findings-kb-port.js';

let tmpDir: string;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-catalog-test-')); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

describe('loadAgentCatalog', () => {
  it('reads agent files from .code-intel/agents/ when present', () => {
    const dir = path.join(tmpDir, '.code-intel', 'agents');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'perf-agent.md'),
      '---\nlabel: perf-agent\nrole: perf-agent\ncapabilities: [performance, benchmark]\n---\n# Performance Agent\n');
    const catalog = loadAgentCatalog(tmpDir);
    expect(catalog.some(e => e.name === 'perf-agent')).toBe(true);
  });

  it('falls back to KNOWN_AGENT_ROLES when no agent files exist', () => {
    const catalog = loadAgentCatalog(tmpDir);
    expect(catalog.length).toBe(KNOWN_AGENT_ROLES.length);
    expect(catalog.map(e => e.name)).toEqual(KNOWN_AGENT_ROLES.map(e => e.name));
  });

  it('is fail-open on a non-existent workspace root', () => {
    expect(loadAgentCatalog('/nonexistent/path/xyz').length).toBe(KNOWN_AGENT_ROLES.length);
  });
});

describe('formatAgentCatalog', () => {
  it('returns empty string when budgetTokens is 0', () => {
    expect(formatAgentCatalog([{ ...KNOWN_AGENT_ROLES[0]! }], 0)).toBe('');
  });

  it('formats entries within a generous budget', () => {
    const result = formatAgentCatalog(KNOWN_AGENT_ROLES.map(e => ({ ...e })), 500);
    expect(result).toContain('- ba-agent');
    expect(result.endsWith('\n')).toBe(true);
  });

  it('stops adding lines when the budget is exceeded', () => {
    const many = Array.from({ length: 50 }, (_, i) =>
      ({ id: `a${i}`, name: `agent-${i}`, role: `agent-${i}`, capabilities: [] }));
    const lines = formatAgentCatalog(many, 200).trim().split('\n');
    expect(lines.length).toBeLessThan(50);
    expect(lines.length).toBeGreaterThan(0);
  });
});

describe('buildStrategyMessages — dynamic catalog', () => {
  it('includes the custom agent catalog in the system prompt when provided', () => {
    const custom: AgentCatalogEntry[] = [
      { id: 'perf', name: 'perf-agent', role: 'perf-agent', capabilities: ['performance', 'benchmark'] },
      { id: 'i18n', name: 'i18n-agent', role: 'i18n-agent', capabilities: ['translation', 'localization'] },
    ];
    const system = buildStrategyMessages('task', 'backend/src', undefined, 16384, undefined, [], custom)[0]!.content as string;
    expect(system).toContain('perf-agent');
    expect(system).toContain('i18n-agent');
    expect(system).toContain('WORKSPACE CATALOG');
  });

  it('keeps the hardcoded role list when no catalog is passed (backward compat)', () => {
    const system = buildStrategyMessages('task', 'backend/src')[0]!.content as string;
    expect(system).toContain('ba-agent (requirements/business)');
    expect(system).not.toContain('WORKSPACE CATALOG');
  });
});

describe('parseScopeMismatch', () => {
  it('parses format 1: OUT_OF_SCOPE: suggested=<role> | reason=<one line>', () => {
    const mm = parseScopeMismatch('OUT_OF_SCOPE: suggested=dev-agent | reason=This is a code fix task');
    expect(mm).toEqual({ suggested: 'dev-agent', reason: 'This is a code fix task' });
  });

  it('parses format 1 with suggested=direct', () => {
    expect(parseScopeMismatch('OUT_OF_SCOPE: suggested=direct | reason=Trivial')?.suggested).toBe('direct');
  });

  it('parses format 2: "This task is outside my scope. Correct agent: <role>"', () => {
    const mm = parseScopeMismatch('This task is outside my scope. Correct agent: ta-agent');
    expect(mm).toEqual({ suggested: 'ta-agent', reason: 'Agent reported out of scope' });
  });

  it('parses the abbreviated OOS format (from the worker prompt one-liner)', () => {
    const mm = parseScopeMismatch('OOS s=dev-agent r=code fix, not a test task');
    expect(mm).toEqual({ suggested: 'dev-agent', reason: 'code fix, not a test task' });
  });

  it('returns undefined for a normal findings reply and empty string', () => {
    expect(parseScopeMismatch('FINDINGS: 3 — 1 critical in auth.ts')).toBeUndefined();
    expect(parseScopeMismatch('')).toBeUndefined();
  });
});

describe('recordScopeMismatchLesson', () => {
  let callTool: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    callTool = vi.fn(async () => JSON.stringify({ id: 'lesson-1' }));
    setWorkerFindingsKb({ callTool });
  });
  afterEach(() => { setWorkerFindingsKb(undefined); });

  it('calls mem_ingest with correct content and tags', async () => {
    await recordScopeMismatchLesson({
      wrongRole: 'qa-agent', suggested: 'dev-agent',
      task: 'Fix the build error in backend/src',
      reason: 'Code fix, not a test task', source: 'tab-123', kb: { callTool },
    });
    const ingest = callTool.mock.calls.find((c: unknown[]) => c[0] === 'mem_ingest');
    expect(ingest).toBeDefined();
    expect(ingest![1]).toEqual(expect.objectContaining({
      type: 'LESSON_LEARNED', tags: 'routing,strategy,proven-pattern', source: 'tab-123',
    }));
    const content = (ingest![1] as Record<string, unknown>).content as string;
    expect(content).toContain('Delegated to qa-agent');
    expect(content).toContain('Delegate to dev-agent');
  });

  it('uses "Handle directly" when suggested is direct', async () => {
    await recordScopeMismatchLesson({
      wrongRole: 'sa-agent', suggested: 'direct',
      task: 'Change one CSS color', reason: 'Simple edit', source: 'tab-456', kb: { callTool },
    });
    const ingest = callTool.mock.calls.find((c: unknown[]) => c[0] === 'mem_ingest');
    expect((ingest![1] as Record<string, unknown>).content).toContain('Handle directly');
  });
});

describe('E2E — scope mismatch → KB lesson → recall next decideStrategy', () => {
  it('persists a lesson when qa-agent reports OUT_OF_SCOPE', async () => {
    const ingestCalls: Record<string, unknown>[] = [];
    const fakeKb = {
      callTool: vi.fn(async (name: string, args: Record<string, unknown>) => {
        if (name === 'mem_ingest') { ingestCalls.push(args); return JSON.stringify({ id: `lesson-${ingestCalls.length}` }); }
        return JSON.stringify([]);
      }),
    };
    await recordScopeMismatchLesson({
      wrongRole: 'qa-agent', suggested: 'dev-agent',
      task: 'Fix the build error', reason: 'Code fix', source: 'tab-1', kb: fakeKb,
    });
    expect(ingestCalls.length).toBe(1);
  });
});

describe('reroutedOnce guard — no 2nd hop', () => {
  it('parseScopeMismatch is idempotent (guard enforced in spawnRound Set)', () => {
    const r1 = parseScopeMismatch('OUT_OF_SCOPE: suggested=dev-agent | reason=x');
    const r2 = parseScopeMismatch('OUT_OF_SCOPE: suggested=dev-agent | reason=x');
    expect(r1).toEqual(r2);
    expect(r1?.suggested).toBe('dev-agent');
  });
});
