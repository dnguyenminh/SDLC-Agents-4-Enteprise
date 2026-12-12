/**
 * SA4E-445 VÒNG 6 — TRỤ CỘT 3 (phần 2) — the TOTAL static sections of the
 * 16K coordinator (the live metric of the transcript `12-52-43-793`).
 *
 * LIVE (coordinator `0a8fb22d`): 26.778 chars (~6.695 tokens) of static system
 * sections BEFORE Turn 1 — preamble 126 + tools 410 + rules 2.236 + docs 1.311
 * + addendum 20.388 (the FULL workspace prompt + the SM persona with the Jira
 * transition manual, the DOCX/Draw.io attachment manual, 7 SDLC checklists and
 * the code intelligence indexing manual) + project_context 2.253 + cwd 54.
 *
 * THE TARGET: <= 3.000 chars on the 16K coordinator (> 5.500 tokens freed).
 * The measurement drives the REAL `DefaultResourceLoader` of the REAL session
 * host (never a mock) and rebuilds the sections from the loader's public
 * getters exactly like the Pi SDK renders them.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { DefaultResourceLoader, SettingsManager } from '@earendil-works/pi-coding-agent';
import { resolvePromptParts } from '../session-host/create-host-context.js';
import { buildHostResourceLoader } from '../session-host/host-resources.js';
import { createSkeletonRuntime, emptySkeletonSections } from '../skeleton/skeleton-wiring.js';
import { resolveContextBudget } from '../../pi-agent/context-budget-resolver.js';
import { LEAF_WORKER_PREAMBLE, buildLeafWorkerSystemPrompt } from '../peer/leaf-worker-prompt.js';
import { COORDINATOR_16K_PREAMBLE } from '../peer/small-tier-coordinator-prompt.js';
import type { SessionHostOptions } from '../session-host/types.js';

const N_CTX_16K = 16384;
let WS = '';

/** A hermetic workspace (no AGENTS.md ⇒ no `project_context` section). */
beforeAll(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-pillar3-a2-'));
});

afterAll(() => {
  try { fs.rmSync(WS, { recursive: true, force: true }); } catch { /* best-effort */ }
});

/** The host options of ONE coordinator / worker (16K by default). */
function hostOpts(extra: Partial<SessionHostOptions> = {}): SessionHostOptions {
  return { workspaceRoot: WS, providerId: 'lmstudio', nCtxDetected: N_CTX_16K, ...extra };
}

/** The loader params of ONE host (the real Pi SDK loader — never a mock). */
function loaderParams(opts: SessionHostOptions, workspacePrompt: string) {
  const budget = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: opts.nCtxDetected ?? N_CTX_16K });
  return {
    opts, agentDir: WS, settingsManager: SettingsManager.inMemory(), workspacePrompt,
    budget, steeringBudget: budget, tierSmall: (opts.nCtxDetected ?? N_CTX_16K) <= N_CTX_16K,
    finalCompress: true, peerExtensionFactories: [], skeletonRuntime: createSkeletonRuntime(undefined),
    sections: emptySkeletonSections(), engineCtx: { pin: undefined, contextFiles: [] }, engineFiles: [],
  };
}

/** The REAL resource loader of ONE host (the Pi SDK loader, reloaded). */
async function loaderFor(opts: SessionHostOptions, workspacePrompt: string): Promise<DefaultResourceLoader> {
  const piCoding = await import('@earendil-works/pi-coding-agent');
  const loader = buildHostResourceLoader(piCoding, loaderParams(opts, workspacePrompt)) as DefaultResourceLoader;
  await loader.reload();
  return loader;
}

/** The `project_context` section of the Pi SDK (the context files rendered). */
function projectContextChars(files: ReadonlyArray<{ path: string; content: string }>): number {
  const body = [
    'Project-specific instructions and guidelines:',
    ...files.map((f) => `<project_instructions path="${f.path}">\n${f.content}\n</project_instructions>`),
  ].join('\n\n');
  return body.length + 37;
}

/** The static system sections of a REAL loader (the SDK wraps each non-preamble section). */
function staticSections(loader: DefaultResourceLoader): Record<string, number> {
  const preamble = loader.getSystemPrompt() ?? '';
  const addendum = loader.getAppendSystemPrompt().join('\n\n');
  const files = loader.getAgentsFiles().agentsFiles;
  const sections: Record<string, number> = { preamble: preamble.length };
  if (addendum) sections.addendum = addendum.length + 23;
  if (files.length > 0) sections.project_context = projectContextChars(files);
  sections.cwd = WS.replace(/\\/g, '/').length + 13;
  return sections;
}

/** The sum of the measured static sections (the live metric of the transcript). */
function totalChars(sections: Record<string, number>): number {
  return Object.values(sections).reduce((sum, n) => sum + n, 0);
}

describe('SA4E-445 Vòng 6 — Trụ cột 3 — the 16K static sections of the coordinator', () => {
  it('(d1) the coordinator 16K static sections total <= 3.000 chars (live: 26.778)', async () => {
    const opts = hostOpts({ role: 'sm-agent' });
    const parts = await resolvePromptParts(opts, {});
    const sections = staticSections(await loaderFor(opts, parts.workspacePrompt));
    expect(sections.preamble).toBe(COORDINATOR_16K_PREAMBLE.length);
    expect(sections.addendum).toBeLessThanOrEqual(1800 + 23);
    expect(totalChars(sections)).toBeLessThanOrEqual(3000);
  });

  it('(d2) the loader carries the slim preamble + ONLY the slim prompt (no manual)', async () => {
    const opts = hostOpts({ role: 'sm-agent' });
    const parts = await resolvePromptParts(opts, {});
    const loader = await loaderFor(opts, parts.workspacePrompt);
    expect(loader.getSystemPrompt()).toBe(COORDINATOR_16K_PREAMBLE);
    expect(loader.getAppendSystemPrompt().join('\n\n')).toBe(parts.workspacePrompt);
    expect(loader.getAppendSystemPrompt().join('\n\n')).not.toContain('Jira Transition');
  });

  it('(d3) the peer worker static sections are UNCHANGED (leaf preamble + leaf prompt)', async () => {
    const opts = hostOpts({ role: 'qa-agent', isPeerWorker: true, readOnly: true });
    const parts = await resolvePromptParts(opts, {});
    const loader = await loaderFor(opts, parts.workspacePrompt);
    expect(loader.getSystemPrompt()).toBe(LEAF_WORKER_PREAMBLE);
    expect(loader.getAppendSystemPrompt().join('\n\n')).toBe(buildLeafWorkerSystemPrompt(WS, 'qa-agent'));
    expect(loader.getAppendSystemPrompt().join('\n\n')).not.toContain('[GROUNDING]');
  });

  it('(d4) a PHASE-SCOPED coordinator gets NO custom preamble (the FULL path is kept)', async () => {
    // SA4E-445 Vòng 6 (Trụ cột 3, bản vá #2): the EXPLICIT `phaseScoped` flag
    // marks the phase-scoped host (the chat DEFAULT phase is not one).
    const opts = hostOpts({ role: 'sm-agent', phase: 'requirements', phaseScoped: true });
    const parts = await resolvePromptParts(opts, {});
    const loader = await loaderFor(opts, parts.workspacePrompt);
    expect(loader.getSystemPrompt()).toBeUndefined();
  });

  it('(d5) the FULL coordinator prompt (phase-scoped + SM persona) is >10x the slim one', async () => {
    const persona = 'PERSONA-LINE\n'.repeat(1462); // 19.006 chars (the live SM persona: 20.388)
    const full = await resolvePromptParts(hostOpts({ role: 'sm-agent', phase: 'requirements', phaseScoped: true, personaBody: persona }), {});
    const slim = await resolvePromptParts(hostOpts({ role: 'sm-agent', personaBody: persona }), {});
    expect(full.workspacePrompt.length).toBeGreaterThan(10_000);
    expect(slim.workspacePrompt.length).toBeLessThanOrEqual(1800);
    expect(full.workspacePrompt.length - slim.workspacePrompt.length).toBeGreaterThan(18_000);
    expect(slim.workspacePrompt).not.toContain('PERSONA-LINE');
  });
});
