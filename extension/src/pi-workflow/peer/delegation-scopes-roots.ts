/**
 * SA4E-445 — the first-party code roots of a workspace.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Directories that never contain first-party source to review. */
const NON_CODE_DIRS = new Set([
  'node_modules', '.git', 'dist', 'out', 'build', '.code-intel', '.pi',
  'documents', 'docs', 'tests', '__tests__', 'scripts', 'skills', 'steering',
  'Pega', 'backups', 'secrets', 'models', 'cache', 'conversions', 'graphify-out',
]);

const CODE_EXT = /\.(ts|tsx|py|js|jsx|kt|kts|c|cpp|h|hpp|go|rs|java)$/i;

/** A directory that holds first-party source (a `src/` child or loose code files). */
function isCodeRoot(abs: string): boolean {
  try {
    if (fs.existsSync(path.join(abs, 'src')) && fs.statSync(path.join(abs, 'src')).isDirectory()) return true;
    const files = fs.readdirSync(abs).filter((f) => CODE_EXT.test(f));
    return files.length >= 3;
  } catch {
    return false;
  }
}

/** The workspace's first-party code roots (workspace-relative paths). */
export function findCodeRoots(workspaceRoot: string): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(workspaceRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  const codeRoots: string[] = [];
  for (const e of entries) {
    if (!e.isDirectory() || NON_CODE_DIRS.has(e.name)) continue;
    const abs = path.join(workspaceRoot, e.name);
    if (isCodeRoot(abs)) {
      codeRoots.push(fs.existsSync(path.join(abs, 'src')) ? `${e.name}/src` : e.name);
    }
  }
  return codeRoots;
}
