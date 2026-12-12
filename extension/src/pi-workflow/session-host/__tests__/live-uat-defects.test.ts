/**
 * SA4E-411 Live UAT 16K Large-Workspace Stress Test — Regression & Fix Tests:
 *  - DEFECT-LIVE-01: Skip legacy skeleton when engine RepoMap is pinned; keep 5 CORE_ENGINE_TOOLS in min-loadout & omit read_method.
 *  - DEFECT-LIVE-02: Suppress heavy 3rd-party Pi extensions on small tier (<=16K) or pinned engine; keep Request #1 prompt well below staticBudget.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { DefaultResourceLoader, SettingsManager } from '@earendil-works/pi-coding-agent';
import { CORE_ENGINE_TOOLS } from '../../../pi-agent/tool-loadout.js';
import { resolveContextBudget } from '../../../pi-agent/context-budget-resolver.js';
import { estimateWireTokens } from '../../../pi-agent/prompt-compressor.js';
import {
  buildHostCustomTools,
  buildHostResourceLoader,
  resolveHostSkeletonSections,
  shouldSuppressHeavyExtensions,
} from '../host-resources.js';
import { buildSessionLoadout, getSessionToolLoadout, tokensOfNames } from '../loadout.js';
import { ENGINE_REPO_MAP_VIRTUAL_FILE, buildScratchpadHintFile, type EngineSessionContext } from '../engine-context.js';
import { createSkeletonRuntime } from '../../skeleton/skeleton-wiring.js';
import { buildWorkspaceSystemPrompt } from '../../pi-coding-tools.js';
import type { EngineSessionPin } from '../../../pi-agent/engine-session-client.js';

const PIN: EngineSessionPin = {
  sessionId: 'sess-uat-1',
  repositoryId: 'repo-uat-1',
  commitId: 'abc999',
  indexSnapshotId: 'snap-uat-1',
  runId: 'run-uat-1',
};

const tmpDirs: string[] = [];
afterEach(async () => {
  for (const dir of tmpDirs.splice(0)) await fs.rm(dir, { recursive: true, force: true });
});

describe('DEFECT-LIVE-01 — Skip duplicate legacy skeleton & protect 5 CORE_ENGINE_TOOLS in min-loadout', () => {
  it('skips legacy buildSkeletonSections (0 code_symbols calls) when engine RepoMap is pinned', async () => {
    const getSections = vi.fn(async () => {
      throw new Error('legacy skeleton must not be invoked when engine RepoMap is pinned');
    });
    const fakeRuntime = { ...createSkeletonRuntime(undefined), provider: { getSections } } as never;
    const pinnedCtx: EngineSessionContext = {
      pin: PIN,
      contextFiles: [{ path: ENGINE_REPO_MAP_VIRTUAL_FILE, content: '[REPOSITORY_MAP]\nsrc/a.ts: fnA' }],
      scratchpadFile: buildScratchpadHintFile(),
    };
    const sections = await resolveHostSkeletonSections(fakeRuntime, '/ws', 9117, pinnedCtx);
    expect(getSections).not.toHaveBeenCalled();
    expect(sections.skeleton.skeletonContent).toBe('');
    expect(sections.skeleton.skeletonTokens).toBe(0);
    expect(sections.map).toBeUndefined();
  });

  it('falls back to legacy buildSkeletonSections when unpinned or RepoMap is empty', async () => {
    const getSections = vi.fn(async () => ({
      skeleton: { skeletonContent: '# legacy', skeletonTokens: 2, truncationApplied: false, fallbackFiles: 0, skippedFiles: 0, gateDecision: 'PASS' as const },
    }));
    const fakeRuntime = { ...createSkeletonRuntime(undefined), provider: { getSections } } as never;
    const unpinned: EngineSessionContext = { pin: undefined, contextFiles: [] };
    const sections = await resolveHostSkeletonSections(fakeRuntime, '/ws', 9117, unpinned);
    expect(getSections).toHaveBeenCalledTimes(1);
    expect(sections.skeleton.skeletonContent).toBe('# legacy');
  });

  it('keeps all 5 CORE_ENGINE_TOOLS in baseTools (min-loadout immune) & omits legacy read_method when pinned', async () => {
    const pinnedBase = getSessionToolLoadout('/ws', { engineSandboxActive: true, enginePinned: true });
    for (const tool of CORE_ENGINE_TOOLS) expect(pinnedBase).toContain(tool);
    expect(pinnedBase).not.toContain('read_method');
    expect(pinnedBase).not.toContain('bash');
    expect(pinnedBase).not.toContain('powershell');

    const unpinnedBase = getSessionToolLoadout('/ws');
    expect(unpinnedBase).toContain('read_method');
    // SA4E-445: read_code_block is CLIENT-side — workers (no engine pin) get it
    // so they read targeted symbol ranges instead of whole files. The other 4
    // CORE_ENGINE_TOOLS stay engine-gated when unpinned.
    expect(unpinnedBase).toContain('read_code_block');
    for (const tool of CORE_ENGINE_TOOLS.filter((t) => t !== 'read_code_block')) {
      expect(unpinnedBase).not.toContain(tool);
    }

    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const built = await buildSessionLoadout(budget16k, { workspaceRoot: '/ws', providerId: 'lmstudio', nCtxDetected: 16384 }, () => PIN);
    for (const tool of CORE_ENGINE_TOOLS) {
      expect(built.baseTools).toContain(tool);
      expect(built.loadout.loadout).toContain(tool);
    }
    expect(built.extNames).toEqual([]); // heavy 3rd-party ext tools skipped
    expect(tokensOfNames(built.baseTools)).toBeGreaterThan(0);
  });
});

describe('DEFECT-LIVE-02 — Suppress heavy 3rd-party extensions on small tier / pinned engine', () => {
  it('suppresses heavy extensions for tierSmall OR pinned engine, preserves them on medium/large unpinned', () => {
    expect(shouldSuppressHeavyExtensions(true, undefined)).toBe(true);
    expect(shouldSuppressHeavyExtensions(false, PIN)).toBe(true);
    expect(shouldSuppressHeavyExtensions(true, PIN)).toBe(true);
    expect(shouldSuppressHeavyExtensions(false, undefined)).toBe(false);
  });

  it('real DefaultResourceLoader on 16K pinned session loads 0 third-party extensions, keeps eviction hook, and fits well below staticBudget', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'live02-16k-'));
    tmpDirs.push(dir);
    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const repoMap = `[REPOSITORY_MAP]\n${'src/mod.ts: export fn run()\n'.repeat(120)}`; // ~1,100 tok
    const engineCtx: EngineSessionContext = {
      pin: PIN,
      contextFiles: [{ path: ENGINE_REPO_MAP_VIRTUAL_FILE, content: repoMap }],
      scratchpadFile: buildScratchpadHintFile(),
    };
    const engineFiles = [...engineCtx.contextFiles, engineCtx.scratchpadFile!];
    const skeletonRuntime = createSkeletonRuntime(undefined);
    const sections = await resolveHostSkeletonSections(skeletonRuntime, dir, budget16k.staticBudget, engineCtx);
    const workspacePrompt = buildWorkspaceSystemPrompt(dir);

    const piCoding = await import('@earendil-works/pi-coding-agent');
    const loader = buildHostResourceLoader(piCoding, {
      opts: { workspaceRoot: dir, providerId: 'lmstudio', nCtxDetected: 16384 },
      agentDir: dir,
      settingsManager: SettingsManager.inMemory(),
      workspacePrompt,
      budget: budget16k,
      steeringBudget: budget16k,
      tierSmall: true,
      finalCompress: true,
      peerExtensionFactories: [],
      skeletonRuntime,
      sections,
      engineCtx,
      engineFiles,
    }) as DefaultResourceLoader;

    await loader.reload();

    // Only our inline eviction extension is loaded — ZERO 3rd-party extensions (no aft-pi / billion-context-pi)
    const exts = loader.getExtensions().extensions;
    expect(exts.every((e) => e.path.startsWith('<inline:'))).toBe(true);
    const contextHandlers = exts.flatMap((e) => e.handlers.get('context') ?? []);
    expect(contextHandlers.length).toBeGreaterThanOrEqual(1);

    // Total static prompt content (agentsFiles + appendSystemPrompt) stays well below staticBudget (~9,117)
    const allStaticText = [
      ...loader.getAgentsFiles().agentsFiles.map((f) => f.content),
      ...loader.getAppendSystemPrompt(),
    ].join('\n');
    const staticTokens = estimateWireTokens(allStaticText);
    expect(staticTokens).toBeLessThan(budget16k.staticBudget);
    expect(staticTokens).toBeLessThan(6000);

    // Custom tools omit legacy read_method when pinned and wire staged patch + sandbox_exec cleanly
    const customTools = buildHostCustomTools(piCoding, {
      opts: { workspaceRoot: dir, providerId: 'lmstudio', engineSessionConfig: { baseUrl: 'http://127.0.0.1:48721' } },
      skeletonRuntime,
      bridgeTools: [],
      peerToolDefs: [],
      getEnginePin: () => PIN,
    }) as Array<{ name: string }>;
    const customNames = customTools.map((t) => t.name);
    expect(customNames).not.toContain('read_method');
    expect(customNames).toContain('sandbox_exec');
    expect(customNames).toContain('edit');
    expect(customNames).toContain('write');
  });
});
