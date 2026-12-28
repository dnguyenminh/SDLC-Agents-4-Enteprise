/**
 * SA4E-411 Wave 3 (Gap #3 / SA4E-418, SA4E-422) — Dynamic Repository Map
 * prompt injection with INV-2 budget parity (measured == injected).
 *
 * Fetches POST /api/engine/repo-map for the pinned snapshot capped at
 * Math.min(1500, Math.floor(staticBudget * 0.25)) and returns virtual context
 * file entries injected identically into gateFiles and agentsFilesOverride.
 * Strict fail-open: offline/error/empty map always yields [].
 */

import { compressPrompt } from '../../pi-agent/prompt-compressor.js';
import {
  fetchRepoMap,
  type EngineSessionClientConfig,
  type EngineSessionPin,
} from '../../pi-agent/engine-session-client.js';
import { resolveEnginePinForHost } from './engine-pin.js';

export const ENGINE_REPO_MAP_VIRTUAL_FILE = 'engine://repo-map.md';
export const ENGINE_SCRATCHPAD_VIRTUAL_FILE = 'engine://scratchpad-format.md';
export const ENGINE_REPO_MAP_MAX_TOKENS = 1500;
export const ENGINE_REPO_MAP_BUDGET_RATIO = 0.25;

/** SA4E-421 (Wave 4): compact 6-line <scratchpad> format guidance. */
export const SCRATCHPAD_PROMPT_HINT = [
  '<scratchpad>',
  '* Goal: [1-sentence objective; inline XML tag only — NEVER write a scratchpad/ file to disk]',
  '* DeadEnds: [file:lines -> reason not relevant]',
  '* Facts: [file:lines -> key logic; cite evidence:<id> or chunk:<id> to exempt from eviction]',
  '* Plan: [next tool call + reason (required before every tool call; read-only asks never write files)]',
  '</scratchpad>',
].join('\n');

export interface EngineVirtualContextFile {
  path: string;
  content: string;
}

export interface EngineContextOptions {
  includeScratchpadHint?: boolean;
}

export interface EngineSessionContext {
  pin?: EngineSessionPin;
  contextFiles: readonly EngineVirtualContextFile[];
  scratchpadFile?: EngineVirtualContextFile;
}

/** Build the compact 6-line <scratchpad> virtual context file. */
export function buildScratchpadHintFile(): EngineVirtualContextFile {
  return { path: ENGINE_SCRATCHPAD_VIRTUAL_FILE, content: SCRATCHPAD_PROMPT_HINT };
}

/** All virtual engine files (RepoMap + optional scratchpad hint) for INV-2 parity. */
export function allEngineContextFiles(ctx: EngineSessionContext): EngineVirtualContextFile[] {
  return ctx.scratchpadFile ? [...ctx.contextFiles, ctx.scratchpadFile] : [...ctx.contextFiles];
}

/** Compute the RepoMap token budget cap: min(1500, floor(staticBudget * 0.25)). */
export function resolveRepoMapTokenBudget(staticBudget: number): number {
  if (!Number.isFinite(staticBudget) || staticBudget <= 0) return 0;
  return Math.min(ENGINE_REPO_MAP_MAX_TOKENS, Math.floor(staticBudget * ENGINE_REPO_MAP_BUDGET_RATIO));
}

/**
 * Fetch the pinned Repository Map DSL and wrap it as a virtual context file.
 * Fail-open: returns [] when config/pin is absent, budget is 0, or backend is offline.
 */
export async function buildEngineContextFiles(
  config: EngineSessionClientConfig | undefined,
  pin: EngineSessionPin | undefined,
  staticBudget: number,
  query?: string,
): Promise<EngineVirtualContextFile[]> {
  if (!config?.baseUrl?.trim() || !pin?.sessionId || !pin?.indexSnapshotId) return [];
  const tokenBudget = resolveRepoMapTokenBudget(staticBudget);
  if (tokenBudget <= 0) return [];
  try {
    const res = await fetchRepoMap(
      config,
      { sessionId: pin.sessionId, indexSnapshotId: pin.indexSnapshotId },
      { tokenBudget, query },
    );
    if (!res || !res.map.trim()) return [];
    return [{ path: ENGINE_REPO_MAP_VIRTUAL_FILE, content: res.map }];
  } catch {
    return [];
  }
}

/** Resolve pinned session/run + RepoMap + <scratchpad> hint in one fail-open step. */
export async function initEngineContext(
  config: EngineSessionClientConfig | undefined,
  staticBudget: number,
  query?: string,
  opts?: EngineContextOptions,
): Promise<EngineSessionContext> {
  const pin = await resolveEnginePinForHost(config);
  const scratchpadFile = pin || opts?.includeScratchpadHint ? buildScratchpadHintFile() : undefined;
  if (!pin) return { pin: undefined, contextFiles: [], ...(scratchpadFile ? { scratchpadFile } : {}) };
  const contextFiles = await buildEngineContextFiles(config, pin, staticBudget, query);
  return { pin, contextFiles, ...(scratchpadFile ? { scratchpadFile } : {}) };
}

/**
 * INV-2 parity override: appends the exact measured virtual context files into
 * agentsFilesOverride (applying compressPrompt iff the budget gate escalated).
 */
export function applyEngineContextFilesOverride(
  contextFiles: readonly EngineVirtualContextFile[],
  shouldCompress: boolean,
): <T extends { path: string; content: string }>(base: { agentsFiles: T[] }) => { agentsFiles: T[] } {
  return (base) => {
    if (contextFiles.length === 0) return base;
    const files = [...base.agentsFiles];
    const template = base.agentsFiles[0] ?? ({} as never);
    for (const entry of contextFiles) {
      const content = shouldCompress ? compressPrompt(entry.content) : entry.content;
      files.push({ ...template, path: entry.path, content } as never);
    }
    return { agentsFiles: files };
  };
}
