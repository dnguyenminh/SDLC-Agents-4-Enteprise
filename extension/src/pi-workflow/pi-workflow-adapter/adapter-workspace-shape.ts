/**
 * SA4E-445 v2.1 — the workspace shape (top-level code roots) shown to the
 * strategy decider. The model picks scopes FROM this list, so it never
 * invents a path. Bounded: max 8 roots.
 *
 * Split out of ./adapter-session-turns.ts so the adapter class stays inside
 * the repo standard (200 lines/file, 20 logical SLOC/function).
 */

/** Directories that never hold first-party code roots. */
const NON_CODE = new Set([
  'node_modules', '.git', 'dist', 'out', 'build', '.code-intel', '.pi',
  'documents', 'docs', 'tests', '__tests__', 'scripts', 'skills',
  'steering', 'Pega', 'backups', 'secrets', 'models', 'cache',
  'conversions', 'graphify-out',
]);

/** The file extensions that mark a loose source file. */
const CODE_EXT = /\.(ts|tsx|py|js|jsx|kt|kts|c|cpp|h|hpp|go|rs|java)$/i;

type NodeFs = typeof import('node:fs');
type NodePath = typeof import('node:path');

/** Does the directory hold a `src/` sub-directory? */
function hasSrcDir(fs: NodeFs, path: NodePath, abs: string): boolean {
  const src = path.join(abs, 'src');
  return fs.existsSync(src) && fs.statSync(src).isDirectory();
}

/** The number of loose source files directly inside the directory. */
function countLooseCode(fs: NodeFs, abs: string): number {
  try {
    return fs.readdirSync(abs).filter((f: string) => CODE_EXT.test(f)).length;
  } catch {
    return 0;
  }
}

/** The code roots of the workspace (in directory order). */
function collectCodeRoots(fs: NodeFs, path: NodePath, root: string): string[] {
  const roots: string[] = [];
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (!e.isDirectory() || NON_CODE.has(e.name)) continue;
    const abs = path.join(root, e.name);
    const hasSrc = hasSrcDir(fs, path, abs);
    if (hasSrc || countLooseCode(fs, abs) >= 3) roots.push(hasSrc ? `${e.name}/src` : e.name);
  }
  return roots;
}

/** SA4E-454 role diversity — UI/frontend siblings detected next to a code root. */
const UI_SIBLINGS = ['webview-assets', 'svelte', 'frontend', 'ui', 'pages'];
/** Domain-specialist subdirs listed in parentheses after a `<dir>/src` root. */
const SPECIALIST_SUBDIRS = ['auth', 'admin', 'security', 'routes', 'server', 'api', 'mcp', 'tool-router', 'modules', 'engine', 'database', 'services', 'pi-workflow', 'rag', 'ui', 'webview', 'chat-panel', 'panels', 'sidebar'];
const TEST_DIR = new Set(['__tests__', 'test', 'tests']);

/** True when a directory holds code (a loose source file or a code-bearing subdir). */
function containsCode(fs: NodeFs, path: NodePath, abs: string): boolean {
  if (countLooseCode(fs, abs) > 0) return true;
  try {
    return fs.readdirSync(abs, { withFileTypes: true }).some(
      (e) => e.isDirectory() && countLooseCode(fs, path.join(abs, e.name)) > 0);
  } catch { return false; }
}

/** Up to `max` direct subdirs of a `src/` root — specialists first, no test dirs. */
function specialistSubdirs(fs: NodeFs, path: NodePath, absSrc: string, max: number): string[] {
  try {
    const dirs = fs.readdirSync(absSrc, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !NON_CODE.has(e.name) && !TEST_DIR.has(e.name))
      .map((e) => e.name);
    return dirs.sort((a, b) => {
      const ia = SPECIALIST_SUBDIRS.indexOf(a);
      const ib = SPECIALIST_SUBDIRS.indexOf(b);
      return (ia < 0 ? 1 : 0) - (ib < 0 ? 1 : 0) || a.localeCompare(b);
    }).slice(0, max);
  } catch { return []; }
}

/** UI/frontend siblings of a code root's parent dir (e.g. `extension/webview-assets`). */
function uiSiblings(fs: NodeFs, path: NodePath, root: string, dir: string, max: number): string[] {
  const out: string[] = [];
  for (const sib of UI_SIBLINGS) {
    if (out.length >= max) break;
    const abs = path.join(root, dir, sib);
    try {
      if (fs.existsSync(abs) && fs.statSync(abs).isDirectory() && containsCode(fs, path, abs)) out.push(`${dir}/${sib}`);
    } catch { /* skip */ }
  }
  return out;
}

/** Join `parts` while the total stays <= `max` chars (the leading roots stay intact). */
function capParts(parts: string[], max: number): string {
  const out: string[] = [];
  let len = 0;
  for (const p of parts) {
    const add = len === 0 ? p.length : len + 2 + p.length;
    if (add > max) break;
    out.push(p);
    len = add;
  }
  return out.join(', ');
}

/**
 * SA4E-454 role diversity — the enriched shape: each `<dir>/src` root carries
 * its specialist subdirs in parentheses (`backend/src (admin, modules, …)`) and
 * the UI/frontend siblings of the parent dir follow (`extension/webview-assets`).
 * The Strategy Decider LLM only saw bare `backend/src, e2e/src, extension/src`
 * before, so it never picked `ui-agent` / `ta-agent` / `security-agent`. Capped
 * at 360 chars (~70 tokens) to fit the 16K/32K budget.
 */
function formatShape(fs: NodeFs, path: NodePath, root: string, roots: string[]): string {
  const parts: string[] = [];
  for (const r of roots) {
    if (!r.endsWith('/src')) { parts.push(r); continue; }
    const dir = r.slice(0, -'/src'.length);
    const subs = specialistSubdirs(fs, path, path.join(root, r), 6);
    parts.push(subs.length > 0 ? `${r} (${subs.join(', ')})` : r);
    for (const sib of uiSiblings(fs, path, root, dir, 2)) parts.push(sib);
  }
  return capParts(parts, 360);
}

/**
 * Describe the workspace shape (top-level code roots) for the strategy decider
 * prompt. The model picks scopes FROM this list, so it never invents a path.
 */
export function describeWorkspaceShape(workspaceRoot: string): string {
  try {
    const fs = require('node:fs') as NodeFs;
    const path = require('node:path') as NodePath;
    if (!workspaceRoot || !fs.existsSync(workspaceRoot)) return '(no workspace)';
    const roots = collectCodeRoots(fs, path, workspaceRoot);
    if (roots.length === 0) return '(no code roots found)';
    return formatShape(fs, path, workspaceRoot, roots.slice(0, 8));
  } catch {
    return '(workspace shape unavailable)';
  }
}
