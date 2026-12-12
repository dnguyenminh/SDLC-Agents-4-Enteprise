/**
 * SA4E-445 UAT-7e010c33 (U3) — the DECLARED symbols of a workspace.
 *
 * The declaration cache answers ONE question: does the workspace really
 * declare `class|interface|type|const|function <Name>`? It is the SECOND tier
 * of the invented-symbol check (the first tier is the file basename — a symbol
 * that matches a workspace file name is REAL).
 *
 * The cache is bounded like the basename cache of `report-missing-bare-files.ts`
 * (TTL 10 s, max 4 roots) — the sanitizer runs on every delivered report and
 * must NOT re-scan the workspace for every line.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { REPORT_SKIP_DIRS, SOURCE_EXT_RE } from './report-missing-bare-files.js';

/** The declaration cache (one scan per workspace, refreshed after the TTL). */
const DECL_CACHE = new Map<string, { at: number; names: Set<string> }>();
const CACHE_TTL_MS = 10_000;
const MAX_CACHED_ROOTS = 4;
const MAX_DEPTH = 12;
const MAX_FILES = 8000;
const MAX_FILE_BYTES = 512 * 1024;

/** The declared names of one file content. */
function declarationsOf(text: string, out: Set<string>): void {
  const re = /\b(?:class|interface|type|const|function)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
  for (const m of text.matchAll(re)) out.add(m[1]!);
}

/** Read one source file and collect its declared names (bounded). */
function readDecls(file: string, out: Set<string>, state: { files: number }): void {
  state.files++;
  try {
    if (fs.statSync(file).size > MAX_FILE_BYTES) return;
    declarationsOf(fs.readFileSync(file, 'utf8'), out);
  } catch { /* an unreadable file is skipped */ }
}

/** Collect the declared names of one directory (recursive, bounded). */
function collectDecls(dir: string, out: Set<string>, state: { files: number }, depth: number): void {
  if (depth > MAX_DEPTH || state.files >= MAX_FILES) return;
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (state.files >= MAX_FILES) return;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!REPORT_SKIP_DIRS.has(e.name)) collectDecls(p, out, state, depth + 1); }
    else if (e.isFile() && SOURCE_EXT_RE.test(e.name)) readDecls(p, out, state);
  }
}

/**
 * The names declared in the workspace (`class|interface|type|const|function`).
 * The cache keeps the hot path cheap (the sanitizer runs per delivered report).
 */
export function workspaceDeclarations(root: string): Set<string> {
  const hit = DECL_CACHE.get(root);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.names;
  const names = new Set<string>();
  collectDecls(root, names, { files: 0 }, 0);
  if (DECL_CACHE.size >= MAX_CACHED_ROOTS) DECL_CACHE.clear();
  DECL_CACHE.set(root, { at: Date.now(), names });
  return names;
}
