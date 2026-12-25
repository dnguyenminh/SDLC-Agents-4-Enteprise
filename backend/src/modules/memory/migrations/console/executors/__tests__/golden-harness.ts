/**
 * SA4E-459 FEAT-002 — golden-output harness for the migration CLI scripts.
 * Runs a script through tsx, captures exit code + stderr + the normalised stdout
 * (the JSON payload is reduced to its top-level key/type shape so a shared UAT
 * database whose counts drift does not make the golden flaky).
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

/** Backend package root (cwd of every npm alias). */
export const BACKEND_ROOT = path.resolve(__dirname, '../../../../../../..');
const TSX_CLI = path.join(path.dirname(createRequire(path.join(BACKEND_ROOT, 'package.json')).resolve('tsx/package.json')), 'dist', 'cli.mjs');

/** One recorded CLI case. */
export interface GoldenCase {
  readonly name: string;
  readonly script: string;
  readonly args: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  /** True when the case needs the UAT database to be reachable. */
  readonly needsDb: boolean;
  /** Top-level payload fields that are stable and compared exactly. */
  readonly stableKeys?: readonly string[];
}

/** The normalised, comparable result of one run. */
export interface GoldenResult {
  readonly exitCode: number | null;
  readonly stderr: string[];
  readonly stdoutText: string[];
  readonly payloadShape: Array<[string, string]> | null;
  readonly stable: Record<string, unknown>;
}

/** Environment without any KB_* gate or connection override (deterministic base). */
function cleanEnv(extra: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!/^(KB_|DATABASE_URL$|PG|CODE_INTEL_EMBEDDING_MODEL$)/.test(key)) env[key] = value;
  }
  // Evidence artefacts of the scripts go to a temp dir, never into documents/.
  return { ...env, KB_VECTOR_EVIDENCE_DIR: path.join(os.tmpdir(), 'sa4e-golden-evidence'), ...extra };
}

/** Split stdout into non-JSON lines and the JSON payload (prefix lines like `[kb-chunk] plan {` allowed). */
function splitPayload(stdout: string): { text: string[]; json: unknown } {
  const lines = stdout.split(/\r?\n/).filter((l) => l.length > 0);
  const inline = lines.findIndex((l) => /^\[kb-chunk\] \w+ \{/.test(l));
  if (inline >= 0) {
    const at = lines[inline].indexOf(' {');
    const text = [...lines.slice(0, inline), lines[inline].slice(0, at)];
    return { text, json: JSON.parse(lines[inline].slice(at + 1)) };
  }
  const start = lines.findIndex((l) => l.startsWith('{'));
  if (start < 0) return { text: lines, json: null };
  const json = JSON.parse(lines.slice(start).join('\n'));
  return { text: lines.slice(0, start), json };
}

/** Run one case and normalise the result. */
export function runCase(c: GoldenCase): GoldenResult {
  const proc = spawnSync(process.execPath, [TSX_CLI, c.script, ...c.args], {
    cwd: BACKEND_ROOT, env: cleanEnv(c.env ?? {}), encoding: 'utf8', timeout: 110_000,
  });
  const { text, json } = splitPayload(proc.stdout ?? '');
  const obj = (json ?? {}) as Record<string, unknown>;
  const stable: Record<string, unknown> = {};
  for (const key of c.stableKeys ?? []) stable[key] = obj[key];
  return {
    exitCode: proc.status,
    stderr: (proc.stderr ?? '').split(/\r?\n/).filter((l) => l.length > 0 && !l.startsWith('{"level"')),
    stdoutText: text,
    payloadShape: json ? Object.entries(obj).map(([k, v]) => [k, Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v]) : null,
    stable,
  };
}
