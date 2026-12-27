/**
 * SA4E-467 BLOCKER — the `.mjs` parse guard of the operational scripts.
 *
 * ROOT CAUSE: `tsx` transpiles ONLY `.ts`/`.tsx`. A `.mjs` file is handed to
 * Node's ESM parser AS-IS ⇒ a TypeScript annotation inside a `.mjs` file is a
 * hard `SyntaxError` at LOAD time. It killed `kb:vector:benchmark:apply`
 * before a single artefact was written ⇒ AC-A.4 / AC-A.5 un-signable.
 *
 * THE GUARD: every `.mjs` file under `backend/scripts` MUST parse under
 * `node --check`. `node --check` is PARSE-ONLY — it never executes the file ⇒
 * the guard can never connect to a database nor run a script.
 *
 * THE PROOF: a TEMPORARY `.mjs` file carrying TypeScript syntax is classified
 * as UNPARSABLE ⇒ the guard is not vacuous.
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(HERE, '..', '..', '..', '..', '..');
const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');
const SCRIPTS_ROOT = path.join(BACKEND_ROOT, 'scripts');

/** The verdict of ONE parse-only check. */
interface CheckResult {
  file: string;
  ok: boolean;
  detail: string;
}

/** The ANSI escape sequence — built from its code point (no control-char literal). */
const ANSI_PATTERN = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

/** The head of the stderr — the file, the line number and the offending source. */
function stderrHead(stderr: string): string {
  const lines = stderr
    .replace(ANSI_PATTERN, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  return lines.slice(0, 2).join(' | ') || '(no stderr)';
}

/** PARSE-ONLY check of ONE file — `node --check` NEVER executes it. */
function checkMjs(filePath: string): CheckResult {
  const run = spawnSync(process.execPath, ['--check', filePath], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30_000,
  });
  return { file: filePath, ok: run.status === 0, detail: stderrHead(run.stderr ?? '') };
}

/** The guard's decision function — is this `.mjs` file parsable? */
function isParsableMjs(filePath: string): boolean {
  return checkMjs(filePath).ok;
}

/** Every `.mjs` file under `dir`, recursively. */
function collectMjsFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...collectMjsFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.mjs')) found.push(full);
  }
  return found;
}

/** The repo-relative path — a failure message must be readable. */
function relPath(filePath: string): string {
  return path.relative(REPO_ROOT, filePath);
}

/** Write a TEMPORARY `.mjs` file — returns its directory (for the cleanup). */
function writeTempMjs(name: string, content: string): { dir: string; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-vector-mjs-guard-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, content, 'utf8');
  return { dir, file };
}

describe('SA4E-467 BLOCKER — the `.mjs` parse guard of backend/scripts', () => {
  it(
    'parses EVERY `.mjs` script under backend/scripts (node --check, parse-only)',
    { timeout: 180_000 },
    () => {
      const files = collectMjsFiles(SCRIPTS_ROOT);
      expect(files.length).toBeGreaterThan(1);
      expect(files.some((f) => f.endsWith('benchmark-clock.mjs'))).toBe(true);

      const failures = files
        .map((file) => checkMjs(file))
        .filter((result) => !result.ok)
        .map((result) => `${relPath(result.file)} — ${result.detail}`);

      expect(failures, `Unparsable .mjs script(s):\n${failures.join('\n')}`).toEqual([]);
    },
  );

  it('CATCHES a `.mjs` file that carries TypeScript syntax (the guard is not vacuous)', () => {
    const { dir, file } = writeTempMjs('ts-syntax.mjs', 'export function f(): number { return 1; }\n');
    try {
      const result = checkMjs(file);
      expect(isParsableMjs(file)).toBe(false);
      expect(result.detail).toContain('ts-syntax.mjs');
      expect(result.detail).toContain(': number');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('accepts a plain JavaScript `.mjs` file (the classifier is not always-false)', () => {
    const { dir, file } = writeTempMjs('plain.mjs', 'export function f() { return 1; }\n');
    try {
      expect(isParsableMjs(file)).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
