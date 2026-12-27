#!/usr/bin/env node
/**
 * SA4E-459 — function-length gate (code-standards: max 20 lines per function).
 *
 * Runs ESLint `max-lines-per-function` (max 20, blank lines and comments skipped)
 * over the .ts/.mjs files changed under backend/src and backend/scripts.
 * Only functions that START on an ADDED line are reported, so legacy functions in a
 * touched file never block a change that did not write them.
 *
 * describe(...) callbacks are exempt: they are suite containers, each it stays under the limit.
 *
 * Usage: node scripts/check-function-length.mjs [--base <ref>] [--staged] [--max N] [files...]
 * Exit:  0 = clean, 1 = violation(s).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';

const BACKEND = path.resolve(import.meta.dirname, '..');
const ROOT = path.resolve(BACKEND, '..');
const SCOPE = /^backend\/(src|scripts)\/.*\.(ts|mjs)$/;

/** Parse argv into {base, staged, max, files}. */
function parseArgs(argv) {
  const opts = { base: null, staged: false, max: 20, files: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base') opts.base = argv[++i];
    else if (argv[i] === '--staged') opts.staged = true;
    else if (argv[i] === '--max') opts.max = Number(argv[++i]);
    else opts.files.push(argv[i]);
  }
  return opts;
}

/** Run git in the repo root and return stdout lines. */
function git(args) {
  const out = execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  return out.split('\n').filter(Boolean);
}

/** Changed (and untracked) in-scope files, repo-relative. */
function changedFiles(opts) {
  const diffArgs = opts.staged ? ['diff', '--cached'] : ['diff', opts.base ? `${opts.base}...HEAD` : 'HEAD'];
  const names = git([...diffArgs, '--name-only', '--diff-filter=ACMR']);
  const fresh = opts.staged ? [] : git(['ls-files', '--others', '--exclude-standard', '--full-name']);
  return [...new Set([...names, ...fresh])].filter((f) => SCOPE.test(f));
}

/** Added line numbers of a file; null means "whole file" (new/untracked). */
function addedLines(file, opts) {
  const ref = opts.staged ? ['diff', '--cached'] : ['diff', opts.base ? `${opts.base}...HEAD` : 'HEAD'];
  const patch = git([...ref, '-U0', '--', file]);
  if (patch.length === 0) return null;
  const lines = new Set();
  for (const l of patch) {
    const m = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (!m) continue;
    const count = m[2] === undefined ? 1 : Number(m[2]);
    for (let n = 0; n < count; n++) lines.add(Number(m[1]) + n);
  }
  return lines;
}

/** Build the ESLint instance carrying only the length rule. */
function buildLinter(max) {
  return new ESLint({
    cwd: BACKEND,
    overrideConfigFile: true,
    overrideConfig: [{
      files: ['**/*.ts', '**/*.mjs'],
      languageOptions: { parser: tseslint.parser, ecmaVersion: 'latest', sourceType: 'module' },
      rules: { 'max-lines-per-function': ['error', { max, skipBlankLines: true, skipComments: true }] },
    }],
  });
}

/** Is the function a test-suite wrapper (describe(...) callback, a container of it cases)? */
function isSuiteWrapper(abs, line) {
  const text = readFileSync(abs, 'utf8').split('\n')[line - 1] ?? '';
  return /^\s*describe(\.\w+)?(\.each\([^)]*\))?\(/.test(text);
}

/** Violations of one lint result that start on an added line, minus suite wrappers. */
function relevant(result, added, abs) {
  return result.messages.filter((m) => m.ruleId === 'max-lines-per-function'
    && (added === null || added.has(m.line)) && !isSuiteWrapper(abs, m.line));
}

/** Entry point. */
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const rel = opts.files.length ? opts.files : changedFiles(opts);
  const linter = buildLinter(opts.max);
  let violations = 0;
  for (const file of rel) {
    const abs = path.resolve(opts.files.length ? process.cwd() : ROOT, file);
    const [res] = await linter.lintFiles([abs]);
    const added = opts.files.length ? null : addedLines(file, opts);
    for (const m of relevant(res, added, abs)) {
      violations++;
      console.error(`${file}:${m.line} ${m.message}`);
    }
  }
  console.log(`function-length gate: ${rel.length} file(s), ${violations} violation(s), max=${opts.max}`);
  process.exit(violations === 0 ? 0 : 1);
}

main().catch((err) => { console.error(err); process.exit(2); });
