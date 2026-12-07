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
    return roots.slice(0, 8).join(', ');
  } catch {
    return '(workspace shape unavailable)';
  }
}
