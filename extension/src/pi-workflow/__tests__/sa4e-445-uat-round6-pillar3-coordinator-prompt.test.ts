/**
 * SA4E-445 VÒNG 6 — TRỤ CỘT 3 — the 16K coordinator's static prompt is SLIM.
 *
 * THE LIVE DEFECT (transcript `12-52-43-793`, coordinator `0a8fb22d`): the
 * coordinator's static system sections measured 26.778 chars (~6.695 tokens):
 * preamble 126 + tools 410 + rules 2.236 + docs 1.311 + addendum 20.388 (the
 * FULL workspace prompt + the SM persona with the Jira transition manual, the
 * DOCX/Draw.io attachment manual, 7 SDLC checklists and the code intelligence
 * indexing manual) + project_context 2.253 + cwd 54 — 53% of the 16K window
 * was gone BEFORE Turn 1.
 *
 * THE FIX (Vòng 6 / Trụ cột 3): a custom PREAMBLE (the Pi SDK 1.5.0 then emits
 * NO `tools` / `rules` / `docs` sections — `buildSystemPromptSections` in
 * `dist/core/system-prompt.js`) + a slim workspace prompt that keeps ONLY the
 * five invariants. Every long manual moves to the ON-DEMAND knowledge base.
 *
 * THE MEASUREMENT: the REAL `DefaultResourceLoader` of the REAL session host
 * (never a mock) — the sections are rebuilt from the loader's public getters
 * exactly like the Pi SDK renders them (`<name>…</name>` around each section).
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
import {
  COORDINATOR_16K_PREAMBLE, buildSmallTierCoordinatorPrompt, isSmallTierCoordinator,
} from '../peer/small-tier-coordinator-prompt.js';
import type { SessionHostOptions } from '../session-host/types.js';

const N_CTX_16K = 16384;
let WS = '';

/** A hermetic workspace (no AGENTS.md ⇒ no `project_context` section). */
beforeAll(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-pillar3-'));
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

describe('SA4E-445 Vòng 6 — Trụ cột 3 — the 16K coordinator prompt is slim', () => {
  it('(a) the slim prompt is <= 1.800 chars and keeps EXACTLY the 5 invariant groups', () => {
    const prompt = buildSmallTierCoordinatorPrompt(WS, 'sm-agent');
    expect(prompt.length).toBeLessThanOrEqual(1800);
    for (const group of ['[ROLE]', '[GROUNDING]', '[CITATIONS]', '[LANGUAGE]', '[KB ON-DEMAND]']) {
      expect(prompt).toContain(group);
    }
    expect(prompt).toContain('[CONFIRMED]');
    expect(prompt).toContain('file:line');
    expect(prompt).toContain('verified:true');
    expect(prompt).toContain('NO FINDINGS');
    expect(prompt).toContain('ORIGINAL USER REQUEST');
    expect(prompt).toContain('mem_search');
  });

  it('(b) the coordinator preamble is <= 500 chars (the SDK drops tools/rules/docs)', () => {
    expect(COORDINATOR_16K_PREAMBLE.length).toBeLessThanOrEqual(500);
    expect(COORDINATOR_16K_PREAMBLE).toContain('coordinator');
    expect(COORDINATOR_16K_PREAMBLE).toContain('autonomously');
  });

  it('(c1) the 16K coordinator gets the slim prompt (role sm-agent / coordinator / absent)', async () => {
    for (const role of ['sm-agent', 'coordinator', undefined]) {
      const parts = await resolvePromptParts(hostOpts({ role }), {});
      expect(parts.workspacePrompt).toBe(buildSmallTierCoordinatorPrompt(WS, role));
      expect(parts.tierPersona).toBeUndefined();
    }
  });

  it('(c2) the peer worker keeps the LEAF prompt (the slim prompt never touches a worker)', async () => {
    const parts = await resolvePromptParts(hostOpts({ role: 'qa-agent', isPeerWorker: true, readOnly: true }), {});
    expect(parts.workspacePrompt).toBe(buildLeafWorkerSystemPrompt(WS, 'qa-agent'));
    expect(parts.workspacePrompt).not.toContain('[GROUNDING]');
  });

  it('(c3) a PHASE-SCOPED coordinator keeps the FULL prompt (the SDLC manuals stay)', async () => {
    // SA4E-445 Vòng 6 (Trụ cột 3, bản vá #2): the guard keys on the EXPLICIT
    // `phaseScoped` flag — `phase: 'requirements'` alone is the chat DEFAULT.
    const parts = await resolvePromptParts(hostOpts({ role: 'sm-agent', phase: 'requirements', phaseScoped: true }), {});
    expect(parts.workspacePrompt).not.toBe(buildSmallTierCoordinatorPrompt(WS, 'sm-agent'));
    expect(parts.workspacePrompt).toContain('Workspace root:');
  });

  it('(c4) another role (dev-agent) keeps the FULL prompt', async () => {
    const parts = await resolvePromptParts(hostOpts({ role: 'dev-agent' }), {});
    expect(parts.workspacePrompt).not.toBe(buildSmallTierCoordinatorPrompt(WS, 'dev-agent'));
  });

  it('(c5) dot 8.7.1: 32K uses the COMPACT prompt; the genuinely big tier (64K) stays FULL', async () => {
    // SA4E-454 dot 8.7.1 Muc 2: the 16,384 cliff is GONE — the compact prompt is
    // continuous up to usable <= 28_500 (covers 16K / 17,664 / 24K / 32K, where
    // the full SM persona + SDK default + 30 tool schemas eat >40% of usable).
    const compact = await resolvePromptParts(hostOpts({ role: 'sm-agent', nCtxDetected: 32768 }), {});
    expect(compact.workspacePrompt).toBe(buildSmallTierCoordinatorPrompt(WS, 'sm-agent'));
    expect(compact.tierPersona).toBeUndefined();
    // 64K (usable 58,293 > 28,500) keeps the FULL prompt — the big tiers untouched.
    const big = await resolvePromptParts(hostOpts({ role: 'sm-agent', nCtxDetected: 65536 }), {});
    expect(big.workspacePrompt).not.toBe(buildSmallTierCoordinatorPrompt(WS, 'sm-agent'));
  });

  it('(c6) the guard itself: worker / phase-scoped / big window / other role are skipped', () => {
    expect(isSmallTierCoordinator({ role: 'sm-agent' }, true)).toBe(true);
    expect(isSmallTierCoordinator({ role: 'coordinator' }, true)).toBe(true);
    expect(isSmallTierCoordinator({}, true)).toBe(true);
    expect(isSmallTierCoordinator({ role: 'sm-agent', isPeerWorker: true }, true)).toBe(false);
    // SA4E-445 Vòng 6 (Trụ cột 3, bản vá #2): the EXPLICIT flag is the guard;
    // the chat DEFAULT phase is NOT phase-scoped (the no-op fix).
    expect(isSmallTierCoordinator({ role: 'sm-agent', phaseScoped: true }, true)).toBe(false);
    expect(isSmallTierCoordinator({ role: 'sm-agent', phase: 'requirements' }, true)).toBe(true);
    expect(isSmallTierCoordinator({ role: 'sm-agent' }, false)).toBe(false);
    expect(isSmallTierCoordinator({ role: 'dev-agent' }, true)).toBe(false);
  });
});
