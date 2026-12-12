/**
 * SA4E-445 — PHẦN 6, Z1..Z4 — the 12-FACTOR 16K leaf-worker suite.
 *
 * Every test is REVERT-PROOF: undoing the production fix makes it fail.
 * The suite covers the four fixes of the blueprint against the REAL 16K
 * transcript `14-00-31-412` (tab `dae4bff9`):
 *
 *  Z1 — the leaf worker gets a MINIMAL loadout + a <= 600-char prompt, and
 *       the tool guidance is NOT duplicated in the brief (1.059 chars saved).
 *  Z2 — the HOST pre-fetches the scope (real file list + ONE module context).
 *  Z3 — `submit_finding` is verified against the REAL source (4 checks).
 *  Z4 — the resolved tool errors are compacted, and a wide scope is split.
 */
import { describe, it, expect, vi } from 'vitest';
import * as path from 'node:path';
import { getSessionToolLoadout, isLeafReviewWorker, LEAF_WORKER_TOOLS } from '../session-host/loadout.js';
import { buildLeafWorkerSystemPrompt, LEAF_WORKER_PREAMBLE } from '../peer/leaf-worker-prompt.js';
import { generateSubagentBrief } from '../peer/subagent-prompt.js';
import { buildInitialSpecs } from '../peer/delegation-specs.js';
import { WORKER_EXECUTE_NOW, WORKER_REPORT_FORMAT } from '../peer/worker-tool-guidance.js';
import { prefetchWorkerScope } from '../peer/worker-scope-prefetch.js';
import { buildSubmitFindingTool } from '../peer/submit-finding-tool.js';
import { readVerifiedFindings } from '../peer/verified-findings-store.js';
import { buildVerifiedFindingsTable } from '../peer/verified-findings-table.js';
import { compactResolvedToolErrors } from '../transcript-compaction/resolved-error-compactor.js';
import { flattenContent } from '../transcript-compaction/messages.js';
import { splitOversizedScopes, SMALL_TIER_SCOPE_FILE_THRESHOLD } from '../peer/delegation-scopes-split.js';
import { listCodeFiles } from '../peer/delegation-estimate.js';
import { makeWorkspace, makeSourceFiles, makeE2eFixture } from './helpers/sa4e-445-z-fixtures.js';

/** The measured static context of a 16K leaf worker (real transcript). */
const PROJECT_CONTEXT_CHARS = 266;
const CWD_CHARS = 54;
const TOOL_SCHEMA_CHARS = 4350;
/** The blueprint budget for `systemPrompt + tools + user#1` on a 16K window. */
const LEAF_BUDGET_CHARS = 8400;
/** The duplicated directive the blueprint measured (>= 1.059 chars). */
const DUPLICATED_DIRECTIVE_CHARS = WORKER_EXECUTE_NOW.length + WORKER_REPORT_FORMAT.length + 6;

/** How often a marker appears in a text. */
function countOf(text: string, marker: string): number {
  return text.split(marker).length - 1;
}

/** The text of a tool result (the rejection reason is shown verbatim). */
function textOf(result: { content?: Array<{ type?: string; text?: string }> }): string {
  return (result.content ?? []).map((b) => b.text ?? '').join('\n');
}

/** The `submit_finding` tool of ONE worker over the fixture workspace. */
function findingTool(root: string, scope = 'e2e/src') {
  return buildSubmitFindingTool({
    workspaceRoot: root, parentTabId: 'p1', workerTabId: 'w1',
    role: 'qa-agent', assignedScope: scope, round: 1,
  });
}

/** A finding payload over one file range. */
function finding(file: string, from: number, to: number, quote: string) {
  return {
    file_path: file, start_line: from, end_line: to, quoted_code: quote,
    severity: 'LOW' as const,
    symptom: 'the assertion never matches a real defect',
    root_cause: 'the cited code does not do what the report claims',
  };
}

describe('SA4E-445 Z1 — the 16K leaf worker loadout + prompt', () => {
  it('a 16K leaf review worker gets ONLY the four leaf tools', () => {
    const names = getSessionToolLoadout('/ws', { isPeerWorker: true, isSmallTier: true, readOnly: true });
    expect(names).toEqual([...LEAF_WORKER_TOOLS]);
    for (const forbidden of ['peer_spawn_tab', 'peer_spawn_parallel', 'worker_findings_recall', 'peer_agents', 'get_workspace_info', 'read_method', 'read', 'bash', 'powershell']) {
      expect(names).not.toContain(forbidden);
    }
  });

  it('the leaf rule is "peer worker AND (small tier OR read-only)"', () => {
    expect(isLeafReviewWorker({ isPeerWorker: true, isSmallTier: true, readOnly: true })).toBe(true);
    expect(isLeafReviewWorker({ isPeerWorker: true, isSmallTier: false, readOnly: true })).toBe(true);
    expect(isLeafReviewWorker({ isPeerWorker: true, isSmallTier: false, readOnly: false })).toBe(false);
    expect(isLeafReviewWorker({ isPeerWorker: false, isSmallTier: true, readOnly: true })).toBe(false);
  });

  it('the leaf system prompt is <= 600 chars and names no tool the worker lacks', () => {
    const prompt = buildLeafWorkerSystemPrompt('/ws', 'qa-agent');
    expect(prompt.length).toBeLessThanOrEqual(600);
    expect(prompt).not.toContain('get_repo_map');
    expect(prompt).not.toContain('sandbox_exec');
    expect(prompt).not.toContain('Design Patterns');
  });

  it('a task that already carries MANDATORY TOOL ORDER is NOT given the directive twice', async () => {
    const spec = buildInitialSpecs('Review the auth module.', ['qa-agent'], ['e2e/src'])[0];
    const brief = await generateSubagentBrief(undefined, { role: 'qa-agent', task: spec.task });
    expect(countOf(brief, 'MANDATORY TOOL ORDER')).toBe(1);
    expect(brief.length).toBe(spec.task.length);
    expect(DUPLICATED_DIRECTIVE_CHARS).toBeGreaterThanOrEqual(1059);
  });

  it('the leaf static context + user#1 stays <= 8.400 chars on a 16K window', async () => {
    const spec = buildInitialSpecs('Review the auth module.', ['qa-agent'], ['e2e/src'])[0];
    const brief = await generateSubagentBrief(undefined, { role: 'qa-agent', task: spec.task });
    const sections = LEAF_WORKER_PREAMBLE.length
      + buildLeafWorkerSystemPrompt('/ws', 'qa-agent').length
      + PROJECT_CONTEXT_CHARS + CWD_CHARS;
    expect(sections + TOOL_SCHEMA_CHARS + brief.length).toBeLessThanOrEqual(LEAF_BUDGET_CHARS);
  });
});

describe('SA4E-445 Z2 — the host-side scope pre-fetch', () => {
  it('lists the REAL files and calls get_module_context exactly once', async () => {
    const root = makeWorkspace();
    makeE2eFixture(root);
    const bridge = { isAvailable: () => true, callTool: vi.fn(async () => 'module rules') };
    const block = await prefetchWorkerScope(root, 'e2e/src', bridge, 1800);
    expect(bridge.callTool).toHaveBeenCalledTimes(1);
    expect(bridge.callTool).toHaveBeenCalledWith('get_module_context', expect.objectContaining({ module: 'e2e/src' }));
    expect(block).toContain('e2e/src/__tests__/config-hygiene.test.ts');
    expect(block.length).toBeLessThanOrEqual(1800);
  });

  it('fails OPEN when the bridge is offline (no call, still the real file list)', async () => {
    const root = makeWorkspace();
    makeE2eFixture(root);
    const bridge = { isAvailable: () => false, callTool: vi.fn(async () => 'x') };
    const block = await prefetchWorkerScope(root, 'e2e/src', bridge, 1800);
    expect(bridge.callTool).not.toHaveBeenCalled();
    expect(block).toContain('e2e/src/__tests__/compatibility-matrix.test.ts');
    expect(block.length).toBeLessThanOrEqual(1800);
  });
});

describe('SA4E-445 Z3 — the host-verified structured finding', () => {
  it('REJECTS a finding whose cited lines are comments (isError)', async () => {
    const root = makeWorkspace();
    makeE2eFixture(root);
    const res = await findingTool(root).execute('c1', finding(
      'e2e/src/__tests__/compatibility-matrix.test.ts', 5, 6, "toHaveProperty('browsers')",
    ));
    expect(res.isError).toBe(true);
    expect(textOf(res)).toContain('comments/blank');
  });

  it('REJECTS a finding outside the scope or on a missing file', async () => {
    const root = makeWorkspace();
    makeE2eFixture(root);
    const tool = findingTool(root);
    const outside = await tool.execute('c2', finding('outside/evil.ts', 1, 1, 'const x = 1;'));
    expect(outside.isError).toBe(true);
    expect(textOf(outside)).toContain('OUTSIDE your assigned scope');
    const missing = await tool.execute('c3', finding('e2e/src/__tests__/nope.test.ts', 1, 1, 'const x = 1;'));
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toContain('does not exist on disk');
  });

  it('ACCEPTS a real citation and hands it to the coordinator table', async () => {
    const root = makeWorkspace();
    makeE2eFixture(root);
    const res = await findingTool(root).execute('c4', finding(
      'e2e/src/__tests__/config-hygiene.test.ts', 6, 6, "expect(raw).not.toContain('api_key');",
    ));
    expect(res.isError).toBeFalsy();
    expect(readVerifiedFindings('p1', root)).toHaveLength(1);
    const table = buildVerifiedFindingsTable('p1', root);
    expect(table).toContain('[HOST-VERIFIED STRUCTURED FINDINGS]');
    expect(table).toContain('config-hygiene.test.ts:6-6');
  });
});

describe('SA4E-445 Z4 — the context compaction of the resolved errors', () => {
  it('compacts a SUPERSEDED ENOENT and KEEPS the current-turn failure', () => {
    const enoent = { role: 'toolResult', toolName: 'read_code_block', isError: true, content: [{ type: 'text', text: `FILE_NOT_FOUND: "e2e/src/missing.ts"\n[REAL LISTING]\n${'x'.repeat(900)}` }] };
    const ok = { role: 'toolResult', toolName: 'read_code_block', isError: false, content: [{ type: 'text', text: 'real content' }] };
    const current = { role: 'toolResult', toolName: 'read_code_block', isError: true, content: [{ type: 'text', text: 'FILE_NOT_FOUND: "e2e/src/other.ts"' }] };
    const { messages, compactedErrors } = compactResolvedToolErrors([enoent, ok, current] as never);
    expect(compactedErrors).toBe(1);
    expect(flattenContent(messages[0].content)).toContain('[resolved-error:');
    expect(flattenContent(messages[0].content).length).toBeLessThan(120);
    expect(flattenContent(messages[2].content)).toContain('FILE_NOT_FOUND');
  });

  it('splits a wide scope (> 30 files) into sub-modules on the 16K tier', () => {
    const root = makeWorkspace();
    makeSourceFiles(root, 'wide', 40);
    const scopes = splitOversizedScopes(root, ['wide'], 16384);
    expect(scopes.length).toBeGreaterThan(1);
    expect(scopes).not.toContain('wide');
    for (const scope of scopes) {
      expect(listCodeFiles(path.join(root, scope)).length).toBeLessThanOrEqual(SMALL_TIER_SCOPE_FILE_THRESHOLD);
    }
  });
});
