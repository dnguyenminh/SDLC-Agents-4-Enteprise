/**
 * SA4E-445 VÒNG 6 — TRỤ CỘT 3 (bản vá bổ sung) — the `project_context` of the
 * 16K coordinator.
 *
 * THE FALSE-PASS: the first patch slimmed the preamble (318 chars) + the prompt
 * (1.241) but left the `project_context` (the workspace `AGENTS.md`) untouched
 * ⇒ the REAL repo workspace measured 7.585 static chars (> 3.000).
 *
 * THE TARGET: the coordinator's TOTAL static sections (preamble + addendum +
 * project_context + cwd) stay <= 3.000 chars on a REAL `DefaultResourceLoader`
 * with a 6.000-char `AGENTS.md`, while the peer worker / the phase-scoped host
 * / the >16K host keep their previous behaviour BYTE-FOR-BYTE.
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
import { LEAF_WORKER_PREAMBLE } from '../peer/leaf-worker-prompt.js';
import { AGENTS_TRUNCATED_MARKER, securityLinesOf } from '../session-host/agents-files-cap.js';
import {
  COORDINATOR_16K_STATIC_CHAR_BUDGET,
  coordinatorProjectContextTokenBudget,
} from '../session-host/small-tier-coordinator-context.js';
import { WIRE_CHARS_PER_TOKEN } from '../../pi-agent/prompt-compressor.js';
import type { SessionHostOptions } from '../session-host/types.js';

const N_CTX_16K = 16384;
let WS = '';

/** A hermetic workspace with a 6.000+ char AGENTS.md (headings + security lines). */
beforeAll(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-pillar3-a3-'));
  fs.writeFileSync(path.join(WS, 'AGENTS.md'), buildAgentsFile(), 'utf8');
});

afterAll(() => {
  try { fs.rmSync(WS, { recursive: true, force: true }); } catch { /* best-effort */ }
});

/** The 6.000+ char context file (headings + a security line + a never line). */
function buildAgentsFile(): string {
  const head = [
    '# Project Rules',
    '## Overview',
    'The project follows the SDLC pipeline.',
    'Security: never commit secrets or credentials to the repository.',
    'Never skip the mandatory test suites.',
    '## Details',
  ].join('\n');
  const tail = 'TAIL-MARKER-LINE: the last line of the project context file.';
  const unit = 'Filler rule line for the coordinator static-budget test.\n';
  let filler = '';
  while (head.length + filler.length + tail.length < 6100) filler += unit;
  return `${head}\n${filler}${tail}\n`;
}

/** The host options of ONE host (16K by default). */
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

/** The content of the workspace context file of a REAL loader. */
function contextContent(loader: DefaultResourceLoader): string {
  const files = loader.getAgentsFiles().agentsFiles;
  const own = files.find((f) => f.path.replace(/\\/g, '/').includes(WS.replace(/\\/g, '/')));
  return (own ?? files[0])?.content ?? '';
}

describe('SA4E-445 Vòng 6 — Trụ cột 3 — the project_context of the 16K coordinator', () => {
  it('(a) the 16K coordinator static sections stay <= 3.000 chars (AGENTS.md 6.000)', async () => {
    const opts = hostOpts({ role: 'sm-agent' });
    const parts = await resolvePromptParts(opts, {});
    const sections = staticSections(await loaderFor(opts, parts.workspacePrompt));
    expect(sections.project_context).toBeGreaterThan(0);
    expect(totalChars(sections)).toBeLessThanOrEqual(COORDINATOR_16K_STATIC_CHAR_BUDGET);
  });

  it('(b) the coordinator context file is trimmed but keeps the security lines', async () => {
    const opts = hostOpts({ role: 'sm-agent' });
    const parts = await resolvePromptParts(opts, {});
    const content = contextContent(await loaderFor(opts, parts.workspacePrompt));
    expect(content.length).toBeLessThan(6000);
    expect(content).toContain('Security:');
    expect(content).toContain('Never ');
    expect(content).toContain(AGENTS_TRUNCATED_MARKER);
  });

  it('(c) the peer worker context file is EXACTLY the security-lines slice (uncapped)', async () => {
    const opts = hostOpts({ role: 'qa-agent', isPeerWorker: true, readOnly: true });
    const parts = await resolvePromptParts(opts, {});
    const loader = await loaderFor(opts, parts.workspacePrompt);
    const raw = fs.readFileSync(path.join(WS, 'AGENTS.md'), 'utf8');
    expect(loader.getSystemPrompt()).toBe(LEAF_WORKER_PREAMBLE);
    expect(contextContent(loader)).toBe(securityLinesOf(raw).join('\n'));
  });

  it('(d) the phase-scoped coordinator is NOT capped (the FULL context is kept)', async () => {
    // SA4E-445 Vòng 6 (Trụ cột 3, bản vá #2): `phaseScoped` là cờ phase TƯỜNG
    // MINH (đường ticket `SA4E-445 <phase>`) — khác `phase` MẶC ĐỊNH của chat.
    const opts = hostOpts({ role: 'sm-agent', phase: 'requirements', phaseScoped: true, personaBody: 'PERSONA-LINE\n'.repeat(50) });
    const parts = await resolvePromptParts(opts, {});
    const loader = await loaderFor(opts, parts.workspacePrompt);
    expect(loader.getSystemPrompt()).toBeUndefined();
    expect(contextContent(loader).length).toBeGreaterThan(3000);
    expect(totalChars(staticSections(loader))).toBeGreaterThan(3000);
  });

  it('(e) the >16K coordinator is NOT capped (the FULL context is kept)', async () => {
    const opts = hostOpts({ role: 'sm-agent', nCtxDetected: 32768 });
    const parts = await resolvePromptParts(opts, {});
    const loader = await loaderFor(opts, parts.workspacePrompt);
    expect(contextContent(loader).length).toBeGreaterThan(3000);
    expect(contextContent(loader)).not.toContain(AGENTS_TRUNCATED_MARKER);
  }, 60_000); // the >16K loader loads the full extension/theme set (slow, not flaky)

  it('(f) the budget function spends the remaining chars (a spent budget => 0)', () => {
    const budget = coordinatorProjectContextTokenBudget({
      preambleChars: 318, promptChars: 1251, cwdChars: 54, projectPathChars: 54,
    });
    expect(budget).toBeGreaterThan(0);
    expect(318 + 1251 + 54 + 54 + budget * WIRE_CHARS_PER_TOKEN).toBeLessThanOrEqual(3000);
    expect(coordinatorProjectContextTokenBudget({
      preambleChars: 5000, promptChars: 5000, cwdChars: 500, projectPathChars: 60,
    })).toBe(0);
  });
});
