/**
 * SA4E-445 — the RUN MANIFEST of the Real-LLM E2E.
 *
 * The manifest is the bridge between the vitest entry (which owns the REAL
 * adapter) and the Node runner / gate (which own the CLI + the scorecard).
 * It records WHAT ran, WHERE it ran and WHAT it produced — the gate never
 * trusts a "PASS" that the manifest does not support.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

/** The LLM endpoint the run used. */
export interface LiveE2eLlm {
  provider: string;
  baseUrl: string;
  model: string;
}

/** The raw facts of ONE run (the manifest is derived from them). */
export interface LiveE2eManifestInput {
  mode: string;
  coordTabId: string;
  workspaceRoot: string;
  mcpUrl: string;
  llm: LiveE2eLlm;
  prompt: string;
  startedAt: string;
  finishedAt: string;
  durationSec: number;
  timedOut: boolean;
  error?: string;
  workerTabIds: string[];
  progressFile: string;
  progressLines: number;
  finalTextChars: number;
  errorCount: number;
}

/** The manifest of ONE live E2E run. */
export interface LiveE2eManifest extends LiveE2eManifestInput {
  schema: 'sa4e-445-live-e2e';
  ok: boolean;
  workerCount: number;
}

/** Derive the manifest from the raw facts (`ok` is NEVER asserted by hand). */
export function buildManifest(input: LiveE2eManifestInput): LiveE2eManifest {
  return {
    schema: 'sa4e-445-live-e2e',
    ...input,
    ok: !input.timedOut && !input.error,
    workerCount: input.workerTabIds.length,
  };
}

/** Write the manifest (UTF-8, no BOM). */
export function writeManifest(file: string, manifest: LiveE2eManifest): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}
