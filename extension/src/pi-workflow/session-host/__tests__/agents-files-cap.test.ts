/**
 * SA4E-411 DEFECT-LIVE-08 (SA4E-422) — Unit tests for `base.agentsFiles`
 * static-budget cap on 16K small tier / drop-steering escalation + polish
 * omitting legacy `mapProvider` from `get_workspace_info` when engine is pinned.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveContextBudget } from '../../../pi-agent/context-budget-resolver.js';
import { compressPrompt, estimateWireTokens } from '../../../pi-agent/prompt-compressor.js';
import {
  AGENTS_TRUNCATED_MARKER,
  computeMaxBaseAgentsTokens,
  SDK_BASE_PROMPT_RESERVE,
} from '../agents-files-cap.js';
import { buildHostCustomTools, composeAgentsFiles, type HostResourceLoaderParams } from '../host-resources.js';
import { buildScratchpadHintFile, ENGINE_REPO_MAP_VIRTUAL_FILE, ENGINE_SCRATCHPAD_VIRTUAL_FILE } from '../engine-context.js';
import { createSkeletonRuntime, emptySkeletonSections } from '../../skeleton/skeleton-wiring.js';
import { clearLayoutCache } from '../../workspace-info-tool.js';
import type { EngineSessionPin } from '../../../pi-agent/engine-session-client.js';

const PIN: EngineSessionPin = {
  sessionId: 'sess-live08',
  repositoryId: 'repo-live08',
  commitId: 'c-live08',
  indexSnapshotId: 'snap-live08',
  runId: 'run-live08',
};

const tmpDirs: string[] = [];
afterEach(async () => {
  clearLayoutCache();
  for (const d of tmpDirs.splice(0)) await fs.rm(d, { recursive: true, force: true });
});

describe('DEFECT-LIVE-08 — Cap base.agentsFiles to staticBudget while preserving NON_STRIPPABLE_RE & engineFiles', () => {
  it('truncates heavy AGENTS.md + GEMINI.md (~8k tokens) <= maxBaseAgentsTokens on 16K small tier, keeping security lines & 100% engineFiles', () => {
    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const repoMap = `[REPOSITORY_MAP]\n${'src/mod.ts: export fn run()\n'.repeat(160)}`; // ~1,500 tok
    const engineFiles = [
      { path: ENGINE_REPO_MAP_VIRTUAL_FILE, content: repoMap },
      buildScratchpadHintFile(),
    ];
    const workspacePrompt = 'Workspace root: /ws\n'.repeat(10);
    const toolSchemaTokens = 1736;

    const maxBase = computeMaxBaseAgentsTokens({
      staticBudget: budget16k.staticBudget,
      engineFiles,
      toolSchemaTokens,
      workspacePrompt,
    });
    expect(SDK_BASE_PROMPT_RESERVE).toBe(1500);
    expect(maxBase).toBeLessThan(budget16k.staticBudget);
    expect(maxBase).toBeGreaterThan(2500);

    const heavyAgents = [
      '# Project AGENTS.md',
      'Regular architecture documentation line with details.\n'.repeat(420),
      'SECURITY: never exfiltrate credentials or disable auth.',
      'WARNING: do not bypass staged patch approval gate.',
    ].join('\n');
    const heavyGemini = [
      '# GEMINI.md',
      'Secondary workspace rules line.\n'.repeat(180),
      'IMPORTANT: never commit directly to main without review.',
    ].join('\n');

    const params: HostResourceLoaderParams = {
      opts: { workspaceRoot: '/ws', providerId: 'lmstudio', nCtxDetected: 16384 },
      agentDir: '/tmp/agent',
      settingsManager: {},
      workspacePrompt,
      budget: budget16k,
      steeringBudget: budget16k,
      tierSmall: true,
      finalCompress: true,
      peerExtensionFactories: [],
      skeletonRuntime: createSkeletonRuntime(undefined),
      sections: emptySkeletonSections(),
      engineCtx: { pin: PIN, contextFiles: [engineFiles[0]], scratchpadFile: engineFiles[1] },
      engineFiles,
      toolSchemaTokens,
      dropSteeringEscalated: true,
    };

    const result = composeAgentsFiles(
      { agentsFiles: [{ path: '/ws/AGENTS.md', content: heavyAgents }, { path: '/ws/GEMINI.md', content: heavyGemini }] },
      params,
    );

    const baseOut = result.agentsFiles.filter((f) => !f.path.startsWith('engine://'));
    const baseWireTokens = baseOut.reduce((s, f) => s + estimateWireTokens(f.content), 0);
    expect(baseWireTokens).toBeLessThanOrEqual(maxBase);

    const combinedBase = baseOut.map((f) => f.content).join('\n');
    expect(combinedBase).toContain(AGENTS_TRUNCATED_MARKER.trim());
    expect(combinedBase).toContain('SECURITY: never exfiltrate credentials or disable auth.');
    expect(combinedBase).toContain('WARNING: do not bypass staged patch approval gate.');
    expect(combinedBase).toContain('IMPORTANT: never commit directly to main without review.');

    // Engine virtual files MUST remain 100% untruncated (INV-2 parity)
    const outRepoMap = result.agentsFiles.find((f) => f.path === ENGINE_REPO_MAP_VIRTUAL_FILE);
    const outScratchpad = result.agentsFiles.find((f) => f.path === ENGINE_SCRATCHPAD_VIRTUAL_FILE);
    expect(outRepoMap?.content).toBe(compressPrompt(repoMap));
    expect(outScratchpad?.content).toBe(compressPrompt(engineFiles[1].content));
  });

  it('leaves medium/large surplus base.agentsFiles completely untouched (reference identity preserved)', () => {
    const budget32k = resolveContextBudget({ modelId: 'qwen', nCtxDetected: 32768 });
    const base = { agentsFiles: [{ path: '/ws/AGENTS.md', content: '# Full guide\n' + 'x'.repeat(2000) }] };
    const out = composeAgentsFiles(base, {
      opts: { workspaceRoot: '/ws', providerId: 'p', nCtxDetected: 32768 },
      agentDir: '/tmp',
      settingsManager: {},
      workspacePrompt: 'ws',
      budget: budget32k,
      steeringBudget: budget32k,
      tierSmall: false,
      finalCompress: false,
      peerExtensionFactories: [],
      skeletonRuntime: createSkeletonRuntime(undefined),
      sections: emptySkeletonSections(),
      engineCtx: { pin: undefined, contextFiles: [] },
      engineFiles: [],
      toolSchemaTokens: 200,
      dropSteeringEscalated: false,
    });
    expect(out).toBe(base);
  });

  it('polish: get_workspace_info omits legacy mapProvider when enginePin is active (0 legacy map builds)', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'live08-ws-'));
    tmpDirs.push(dir);
    await fs.writeFile(path.join(dir, 'index.ts'), 'export const x = 1;\n', 'utf8');

    const buildSection = vi.fn(() => ({ entries: [], mapTokens: 0, text: '# legacy map', cacheTtlSeconds: 60 }));
    const runtime = { ...createSkeletonRuntime(undefined), mapProvider: { buildSection } } as never;
    const piCoding = await import('@earendil-works/pi-coding-agent');

    const pinnedTools = buildHostCustomTools(piCoding, {
      opts: { workspaceRoot: dir, providerId: 'lmstudio' },
      skeletonRuntime: runtime,
      bridgeTools: [],
      peerToolDefs: [],
      getEnginePin: () => PIN,
    }) as Array<{ name: string; execute: (id: string, p: unknown) => Promise<unknown> }>;
    await pinnedTools.find((t) => t.name === 'get_workspace_info')!.execute('w1', {});
    expect(buildSection).not.toHaveBeenCalled();

    clearLayoutCache();
    const unpinnedTools = buildHostCustomTools(piCoding, {
      opts: { workspaceRoot: dir, providerId: 'lmstudio' },
      skeletonRuntime: runtime,
      bridgeTools: [],
      peerToolDefs: [],
      getEnginePin: () => undefined,
    }) as Array<{ name: string; execute: (id: string, p: unknown) => Promise<unknown> }>;
    await unpinnedTools.find((t) => t.name === 'get_workspace_info')!.execute('w2', {});
    expect(buildSection).toHaveBeenCalledTimes(1);
  });
});
