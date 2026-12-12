/**
 * SA4E-445 Vòng 6.2 (HM3) — the BARE file names a report cites.
 *
 * LIVE EVIDENCE (session `2a47cfaf`, the delivered coordinator report): the
 * report cited `screenplay.expression.ts:95-240` and `screenplay.tasks.ts:99-175`
 * — two files that exist NOWHERE in the workspace — and the missing-file pass
 * never saw them: its regex only matched a path WITH a folder prefix
 * (`backend|extension|e2e|documents|scripts|src`). 100% of the bare citations
 * escaped the check.
 *
 * A bare citation is a file name + a line number. The lookbehind
 * `(?<![/\w.-])` drops the tail of a FULL path (`backend/src/x.ts` ⇒ the
 * `x.ts` part is preceded by `/`) so the two passes never report the same
 * citation twice.
 *
 * SA4E-445 UAT-7e010c33 (U2) — the BARE name WITHOUT a `:line`.
 *
 * LIVE EVIDENCE (session `7e010c33`): the gap section named
 * `zod-version-guard.ts` — only `zod-version-guard.test.ts` exists — and the
 * old regex (it required `:digits`) never saw it. The new check catches the
 * bare name, NEVER the tail of a full path (the same lookbehind) and NEVER a
 * runtime name (`node.js` is not a citation).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { repoFilesOf } from './report-missing-files.js';

/**
 * A BARE file name + a line number (`screenplay.expression.ts:95`).
 *
 * SA4E-445 Vòng 6.2 (HM3): the lookbehind also rejects the `\` of a WINDOWS
 * path (`backend\src\foo.ts:12`) — the tail of a full path is never a bare
 * citation (the old lookbehind only knew `/`).
 */
const BARE_FILE_RE =
  /(?<![/\w.\\-])[A-Za-z][A-Za-z0-9_.-]*\.(?:tsx|jsx|mjs|cjs|ts|js|py|go|java|cs|svelte|vue):\d+/g;

/**
 * A BARE file name WITHOUT a line number (`zod-version-guard.ts`).
 *
 * The lookbehind `(?<![/\w.\-])` keeps the tail of a full path out (the
 * `/` of `backend/src/x.ts`); the negative lookahead drops a name that IS
 * followed by `:digits` (the with-line pass owns that one).
 */
const BARE_FILE_NO_LINE_RE =
  /(?<![/\w.\-])[A-Za-z][A-Za-z0-9_.\-]*\.(?:tsx|jsx|mjs|cjs|ts|js|py|go|java|cs|svelte|vue|sql)(?![A-Za-z0-9_.\-])(?!\s*:\d)/g;

/**
 * The source extensions a bare citation can carry.
 *
 * SA4E-445 UAT-7e010c33 (U2): `sql` joined the family — the live report
 * named a migration file (a `.sql` claim) and the old family never saw it.
 */
export const SOURCE_EXT_RE = /\.(?:tsx|jsx|mjs|cjs|ts|js|py|go|java|cs|svelte|vue|sql)$/i;

/**
 * The directories never indexed (vendored deps + build output).
 *
 * The name is prefixed on purpose: a bare `SKIP_DIRS` would collide with the
 * local constants of 4 other production modules and would blind the
 * dead-export gate.
 */
export const REPORT_SKIP_DIRS = new Set(['node_modules', '.git', 'out', 'dist', 'coverage', 'webview-assets']);

/** The runtime/framework names that are NEVER a file citation. */
const RUNTIME_FILE_ALLOWLIST = new Set([
  'node.js', 'next.js', 'vue.js', 'react.js', 'express.js', 'nuxt.js', 'd3.js', 'three.js', 'chart.js',
]);

/** The basename cache (one scan per workspace, refreshed after the TTL). */
const NAME_CACHE = new Map<string, { at: number; names: Set<string> }>();
const CACHE_TTL_MS = 10_000;
const MAX_CACHED_ROOTS = 4;
const MAX_DEPTH = 12;

/** The last segment of a path (`backend/src/a.ts` → `a.ts`). */
function basenameOf(rel: string): string {
  return rel.replace(/\\/g, '/').split('/').pop() ?? rel;
}

/** Collect the source-file basenames of one directory (recursive, bounded). */
function collectNames(dir: string, out: Set<string>, depth: number): void {
  if (depth > MAX_DEPTH) return;
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!REPORT_SKIP_DIRS.has(e.name)) collectNames(p, out, depth + 1); }
    else if (e.isFile() && SOURCE_EXT_RE.test(e.name)) out.add(e.name);
  }
}

/**
 * The basenames of every source file under `root` (cached per workspace).
 *
 * The cache keeps the hot path cheap: the sanitizer runs on every delivered
 * report and must NOT rescan the workspace for every line.
 */
export function workspaceBasenames(root: string): Set<string> {
  const hit = NAME_CACHE.get(root);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.names;
  const names = new Set<string>();
  collectNames(root, names, 0);
  if (NAME_CACHE.size >= MAX_CACHED_ROOTS) NAME_CACHE.clear();
  NAME_CACHE.set(root, { at: Date.now(), names });
  return names;
}

/** The BARE file names cited by one line (the full paths are excluded). */
export function bareFileNamesOf(line: string): string[] {
  const full = new Set(repoFilesOf(line).map(basenameOf));
  const out: string[] = [];
  for (const m of line.matchAll(BARE_FILE_RE)) {
    const name = m[0].replace(/:\d+$/, '');
    if (full.has(name) || out.includes(name)) continue;
    out.push(name);
  }
  return out;
}

/** The BARE file names of one line that do NOT exist anywhere under `root`. */
export function missingBareFiles(line: string, root: string): string[] {
  const names = workspaceBasenames(root);
  return bareFileNamesOf(line).filter((n) => !names.has(n));
}

/**
 * SA4E-445 UAT-7e010c33 (U2) — the BARE file names of one line that carry NO
 * `:line` (the gap-section names of the live report).
 */
export function bareFileNamesWithoutLine(line: string): string[] {
  const text = line.replace(/https?:\/\/\S+/gi, ' ');
  const full = new Set(repoFilesOf(line).map(basenameOf));
  const out: string[] = [];
  for (const m of text.matchAll(BARE_FILE_NO_LINE_RE)) {
    const name = m[0];
    const at = m.index ?? 0;
    if (at > 0 && text[at - 1] === '\\') continue; // the tail of a WINDOWS path
    if (RUNTIME_FILE_ALLOWLIST.has(name.toLowerCase())) continue;
    if (full.has(name) || out.includes(name)) continue;
    out.push(name);
  }
  return out;
}

/** The bare names (NO `:line`) of one line that do NOT exist under `root`. */
export function missingBareFilesWithoutLine(line: string, root: string): string[] {
  const names = workspaceBasenames(root);
  const lower = new Set([...names].map((n) => n.toLowerCase()));
  return bareFileNamesWithoutLine(line).filter((n) => !lower.has(n.toLowerCase()));
}
