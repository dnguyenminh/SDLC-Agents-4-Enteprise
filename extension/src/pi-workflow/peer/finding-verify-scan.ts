/**
 * SA4E-445 Bug #5 — the bounded workspace scan of the finding verification.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveCitedFile } from '../../pi-agent/context-retrieval/workspace-path-resolver.js';
import { chainDeclaredInFile, splitMemberChain } from './finding-verify-chain.js';

/** Bounds — a finding must stay cheap to verify. */
export const SCAN_BUDGET = 1500;
const MAX_CACHE = 8;
const SCAN_TTL_MS = 10_000;
/** Never index these when grepping the workspace for a symbol. */
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'out', 'build', 'coverage', '.pi', '.vscode-test']);
/** Only these extensions are grepped for symbols (source code, not prose). */
const SOURCE_RE = /\.(?:tsx?|jsx?|mjs|cjs|py|go|java|rb|cs|sql)$/i;

/** True when the cited relative path exists as a file under `root`. */
export function fileExists(root: string, rel: string): boolean {
  // SA4E-445 D3: the SHARED resolver (same one `read_code_block` uses) —
  // a package-relative / scope-relative / bare-name citation resolves to the
  // real file instead of being reported as "not found".
  return resolveCitedFile(root, rel) !== null;
}

/** Absolute path of a cited file (null when it does not exist). */
export function filePathOf(root: string, rel: string): string | null {
  return resolveCitedFile(root, rel)?.absolute ?? null;
}

/** Read a file (size-bounded) and look for the symbol. */
function readContains(abs: string, symbol: string): boolean {
  try {
    if (fs.statSync(abs).size > 4_000_000) return false;
    return fs.readFileSync(abs, 'utf8').includes(symbol);
  } catch { return false; }
}

/** A qualified symbol: `Owner.member` (exactly one dot, no path separator). */
export interface QualifiedSymbol {
  owner: string;
  member: string;
}

/**
 * Split a QUALIFIED symbol (`Owner.member`).
 *
 * LIVE EVIDENCE (session `979fa5f4`, tab `45d4b9a7`, kb `#653414`): the
 * worker cited `` `PegaBuiltinFunctions.call` `` — the source declares
 * `export class PegaBuiltinFunctions { static call(...) }`, so the DOTTED form
 * never appears literally in the file ⇒ the old literal `includes` check
 * failed ⇒ `[SYSTEM-CHECK UNVERIFIED — not found: PegaBuiltinFunctions.call]`.
 *
 * The owner must be at least 3 characters (a class-like name) so a short
 * expression (`a.pxVal`) is NOT accepted as a qualified symbol.
 */
export function splitQualifiedSymbol(symbol: string): QualifiedSymbol | null {
  if (!symbol || symbol.includes('/') || symbol.includes('\\')) return null;
  const parts = symbol.split('.');
  if (parts.length !== 2) return null;
  const [owner, member] = parts as [string, string];
  if (!/^[A-Za-z_$][\w$]{2,}$/.test(owner)) return null;
  if (!/^[A-Za-z_$][\w$]{1,}$/.test(member)) return null;
  return { owner, member };
}

/** Escape a symbol so it can be used inside a RegExp. */
function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True when the file declares BOTH parts of a qualified symbol. */
function declaresBoth(abs: string, owner: string, member: string): boolean {
  try {
    if (fs.statSync(abs).size > 4_000_000) return false;
    const text = fs.readFileSync(abs, 'utf8');
    return new RegExp(`\\b${escapeRegExp(owner)}\\b`).test(text)
      && new RegExp(`\\b${escapeRegExp(member)}\\b`).test(text);
  } catch { return false; }
}

/**
 * Resolve a BARE file name in the folder of the files that DID resolve.
 *
 * LIVE EVIDENCE (session `979fa5f4`, tab `6917cd3d`, kb `#653429`): the
 * worker read `backend/src/modules/pega/semantic/types.ts` but cited it short
 * (`types.ts:21-25`). The bare name exists in MANY folders ⇒ the resolver
 * returns `null` (ambiguous by design) ⇒ the host reported `not found:
 * types.ts`. The sibling folder (the folder of the files that resolved) is the
 * context that disambiguates it.
 *
 * @returns the workspace-relative path, or null when no sibling folder has it.
 */
export function resolveSiblingFile(root: string, name: string, siblings: readonly string[]): string | null {
  if (!name || name.includes('/') || name.includes('\\')) return null;
  for (const sibling of siblings) {
    const abs = filePathOf(root, sibling);
    if (!abs) continue;
    const candidate = path.join(path.dirname(abs), name);
    try { if (!fs.statSync(candidate).isFile()) continue; } catch { continue; }
    return path.relative(root, candidate).replace(/\\/g, '/');
  }
  return null;
}

/** Cached, bounded list of greppable source files under `root`. */
const scanCache = new Map<string, { at: number; files: string[] }>();
function listSourceFiles(root: string): string[] {
  const hit = scanCache.get(root);
  if (hit && Date.now() - hit.at < SCAN_TTL_MS) return hit.files;
  const files: string[] = [];
  walkSource(root, files, 0);
  if (scanCache.size >= MAX_CACHE) scanCache.clear();
  scanCache.set(root, { at: Date.now(), files });
  return files;
}

/** Depth- and size-bounded recursive walk (node_modules and build output skipped). */
function walkSource(dir: string, out: string[], depth: number): void {
  if (depth > 12 || out.length >= SCAN_BUDGET) return;
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (out.length >= SCAN_BUDGET) return;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walkSource(p, out, depth + 1); }
    else if (e.isFile() && SOURCE_RE.test(e.name)) out.push(p);
  }
}

/** Symbol lives in a cited file, else in the bounded workspace grep. */
export function symbolFound(root: string, symbol: string, cited: string[], budget: { left: number }): boolean {
  for (const rel of cited) {
    const abs = filePathOf(root, rel);
    if (abs && readContains(abs, symbol)) return true;
  }
  for (const f of listSourceFiles(root)) {
    if (budget.left-- <= 0) return false;
    if (readContains(f, symbol)) return true;
  }
  return false;
}

/**
 * SA4E-445 hardening: the symbol must be present in one of the CITED files
 * (usage counts — `includes` matches call sites too). Never greps the workspace.
 *
 * SA4E-445 vá 4 (P0, mục 1b): a QUALIFIED symbol (`Owner.member`) is also
 * accepted when the SAME cited file declares both parts (`class Owner` +
 * `member`) — the dotted form never appears literally in the source. The
 * check stays strict for a plain symbol: an invented `getJwtSecret` on
 * `McpConfigService.ts` is still NOT found.
 *
 * SA4E-445 (live r20): a MEMBER CHAIN (`ability.session.browser`) is accepted
 * when the cited file declares every segment AND the chain TAIL really appears
 * in it (`finding-verify-chain.ts`) — the old one-dot split could not read the
 * chain at all ⇒ the golden finding was dropped as "not found".
 */
export function symbolInCitedFiles(root: string, symbol: string, cited: string[]): boolean {
  if (cited.some((rel) => hasLiteral(root, rel, symbol))) return true;
  return qualifiedInCitedFiles(root, symbol, cited) || chainInCitedFiles(root, symbol, cited);
}

/** True when the cited file holds the symbol LITERALLY. */
function hasLiteral(root: string, rel: string, symbol: string): boolean {
  const abs = filePathOf(root, rel);
  return !!abs && readContains(abs, symbol);
}

/** True when the cited file declares BOTH parts of a 2-segment symbol. */
function qualifiedInCitedFiles(root: string, symbol: string, cited: string[]): boolean {
  const qualified = splitQualifiedSymbol(symbol);
  if (!qualified) return false;
  return cited.some((rel) => {
    const abs = filePathOf(root, rel);
    return !!abs && declaresBoth(abs, qualified.owner, qualified.member);
  });
}

/** True when the cited file declares a MEMBER CHAIN of 3+ segments. */
function chainInCitedFiles(root: string, symbol: string, cited: string[]): boolean {
  const parts = splitMemberChain(symbol);
  if (!parts || parts.length < 3) return false;
  return cited.some((rel) => {
    const abs = filePathOf(root, rel);
    return !!abs && chainDeclaredInFile(abs, parts);
  });
}
