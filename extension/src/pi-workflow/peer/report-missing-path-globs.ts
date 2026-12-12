/**
 * SA4E-445 UAT-7e010c33 (U2) — the path GLOBS a report cites.
 *
 * LIVE EVIDENCE (session `7e010c33`): the gap section named
 * `db/migrations/**` — the directory does NOT exist in the workspace (the real
 * migrations live in `backend/src/database/migrations`). A glob is a claim
 * about the workspace too ⇒ it is checked against the DISK.
 *
 * The label is SOFT and IN-BAND: the line is never deleted (the report keeps
 * its content) and no verdict marker is touched.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

/** A path glob (`db/migrations/**`, `src/*.ts`). */
const PATH_GLOB_RE = /(?<![/\w.\-])((?:[A-Za-z0-9_.\-]+\/)+\*+(?:\.[A-Za-z0-9_.\-]+)?)/g;

/** The root directory of a glob (the part before the first `/*`). */
function globRootDir(glob: string): string {
  const at = glob.indexOf('/*');
  return at < 0 ? glob : glob.slice(0, at);
}

/** True when the path exists on disk. */
function existsOnDisk(root: string, rel: string): boolean {
  try { return fs.existsSync(path.resolve(root, rel)); } catch { return false; }
}

/** The path globs of one line whose root directory does NOT exist. */
export function missingPathGlobs(line: string, root: string): string[] {
  const text = line.replace(/https?:\/\/\S+/gi, ' ');
  const out: string[] = [];
  for (const m of text.matchAll(PATH_GLOB_RE)) {
    const glob = m[0];
    // an ELIDED path (`backend/src/.../jwt.ts`) is never a glob claim.
    if (glob.includes('...') || glob.includes('…')) continue;
    const dir = globRootDir(glob);
    if (!dir || existsOnDisk(root, dir)) continue;
    if (!out.includes(glob)) out.push(glob);
  }
  return out;
}

/** The soft label of the missing path glob (the line is never deleted). */
export function missingPathGlobNote(globs: readonly string[]): string {
  return globs.map((g) => `[SYSTEM-CHECK UNVERIFIED — path not found: ${g}]`).join(' ');
}
