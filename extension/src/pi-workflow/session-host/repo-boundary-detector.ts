/**
 * Project-agnostic repository boundary detector.
 * Uses universal signals ONLY (zero hardcoded repo/folder names):
 *   1. Team-confirmed KB overrides (`activePrefixes` / `vendoredPrefixes`)
 *   2. Universal test-file conventions across major ecosystems
 *   3. `.gitattributes` standard (`linguist-vendored` / `linguist-generated`)
 *   4. Git commit-churn heuristic (single bulk-import commit vs active history)
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';

export type BoundaryRole = 'active' | 'vendored' | 'test';

export interface RepoBoundaryRules {
  /** Highest precedence: team-confirmed active source prefixes (from KB). */
  confirmedActive: string[];
  /** Highest precedence: team-confirmed vendored/library prefixes (from KB). */
  confirmedVendored: string[];
  /** Universal `.gitattributes` vendored/generated prefixes. */
  gitattributesVendored: string[];
  /** Auto-detected bulk-imported / low-churn prefixes (from git log). */
  autoVendored: string[];
  /** Whether this snapshot came from KB or fresh local detection. */
  source: 'kb-confirmed' | 'kb-auto' | 'local-detected';
}

const TEST_PATH_RE = /(?:^|\/)(?:__tests__|tests?|spec|specs|cypress|e2e)(?:\/|$)/i;
const TEST_FILE_RE = /(?:\.(?:test|spec)\.[^./]+|_test\.go|^test_[^/]+\.py|Test\.java|Tests\.cs)$/i;
const LINGUIST_VENDORED_RE = /\blinguist-(?:vendored|generated)(?:=true)?(?:\s|$)/i;
const LINGUIST_FALSE_RE = /\blinguist-(?:vendored|generated)=false(?:\s|$)/i;

export function emptyBoundaryRules(source: RepoBoundaryRules['source'] = 'local-detected'): RepoBoundaryRules {
  return { confirmedActive: [], confirmedVendored: [], gitattributesVendored: [], autoVendored: [], source };
}

export function normalizePrefix(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '');
}

function matchesPrefix(rel: string, prefixes: string[]): boolean {
  const norm = normalizePrefix(rel);
  for (const p of prefixes) {
    const np = normalizePrefix(p);
    if (!np) continue;
    if (norm === np || norm.startsWith(`${np}/`)) return true;
  }
  return false;
}

export function isTestFile(rel: string): boolean {
  const norm = normalizePrefix(rel);
  const base = path.posix.basename(norm);
  return TEST_PATH_RE.test(norm) || TEST_FILE_RE.test(base);
}

/** Parse standard `.gitattributes` `linguist-vendored` / `linguist-generated` patterns. */
export function parseGitattributesVendored(workspaceRoot: string): string[] {
  const gaPath = path.join(workspaceRoot, '.gitattributes');
  if (!fs.existsSync(gaPath)) return [];
  let text = '';
  try { text = fs.readFileSync(gaPath, 'utf8'); } catch { return []; }
  const out: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (LINGUIST_FALSE_RE.test(line)) continue;
    if (!LINGUIST_VENDORED_RE.test(line)) continue;
    const pattern = line.split(/\s+/)[0] ?? '';
    const cleaned = normalizePrefix(pattern.replace(/\/\*\*$/, '').replace(/\/\*$/, ''));
    if (cleaned && !cleaned.includes('*') && !out.includes(cleaned)) out.push(cleaned);
  }
  return out;
}

function runGit(workspaceRoot: string, args: string[]): string {
  try {
    return execFileSync('git', args, {
      cwd: workspaceRoot,
      encoding: 'utf8',
      timeout: 3_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/**
 * Identify subtrees that appear to be bulk-imported / vendored using RELATIVE
 * git churn across peer subtrees (zero hardcoded commit-count magic like `<= 1`).
 *
 * A subtree is flagged `autoVendored` when:
 *   1. It has a meaningful batch of files (`>= minSubtreeFiles`),
 *   2. Its commit share vs the most active peer subtree is very low (`c_s / c_max <= maxRelativeChurn`), AND
 *   3. Its files-per-commit density is high (`f_s / c_s >= minFilesPerCommit`, bulk-import signature).
 */
export function detectBulkImportPrefixes(
  workspaceRoot: string,
  subtreeFileCounts: Map<string, number>,
  opts?: {
    minRepoCommits?: number;
    minSubtreeFiles?: number;
    sampleLimit?: number;
    maxRelativeChurn?: number;
    minFilesPerCommit?: number;
  },
): string[] {
  const minRepoCommits = opts?.minRepoCommits ?? 5;
  const minSubtreeFiles = opts?.minSubtreeFiles ?? 10;
  const sampleLimit = opts?.sampleLimit ?? 100;
  const maxRelativeChurn = opts?.maxRelativeChurn ?? 0.05;
  const minFilesPerCommit = opts?.minFilesPerCommit ?? 10;

  const repoCommitCountRaw = runGit(workspaceRoot, ['rev-list', '--count', 'HEAD']);
  const repoCommits = Number.parseInt(repoCommitCountRaw, 10);
  if (!Number.isFinite(repoCommits) || repoCommits < minRepoCommits) return [];

  const candidates = [...subtreeFileCounts.entries()]
    .filter(([, count]) => count >= minSubtreeFiles)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12);
  if (candidates.length === 0) return [];

  const measured: Array<{ prefix: string; files: number; commits: number }> = [];
  for (const [prefix, files] of candidates) {
    const out = runGit(workspaceRoot, ['log', '--no-merges', '-n', String(sampleLimit), '--format=%H', '--', prefix]);
    const commits = out ? out.split(/\r?\n/).filter(Boolean).length : 0;
    if (commits > 0) measured.push({ prefix, files, commits });
  }
  if (measured.length < 2) return [];

  const maxCommits = Math.max(...measured.map((m) => m.commits));
  if (maxCommits < minRepoCommits) return [];

  const vendored: string[] = [];
  for (const m of measured) {
    const relativeChurn = m.commits / maxCommits;
    const filesPerCommit = m.files / m.commits;
    if (relativeChurn <= maxRelativeChurn && filesPerCommit >= minFilesPerCommit) {
      vendored.push(normalizePrefix(m.prefix));
    }
  }
  return vendored;
}

/** Compute 2-level subtree file counts for generic bulk-import inspection. */
export function countSubtreeFiles(rels: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const rel of rels) {
    const parts = normalizePrefix(rel).split('/');
    if (parts.length < 3) continue;
    const twoLevel = `${parts[0]}/${parts[1]}`;
    counts.set(twoLevel, (counts.get(twoLevel) ?? 0) + 1);
  }
  return counts;
}

export function classifyRelPath(rel: string, rules: RepoBoundaryRules): BoundaryRole {
  if (matchesPrefix(rel, rules.confirmedActive)) return 'active';
  if (matchesPrefix(rel, rules.confirmedVendored)) return 'vendored';
  if (isTestFile(rel)) return 'test';
  if (matchesPrefix(rel, rules.gitattributesVendored)) return 'vendored';
  if (matchesPrefix(rel, rules.autoVendored)) return 'vendored';
  return 'active';
}

export function detectLocalBoundaryRules(workspaceRoot: string, rels: string[]): RepoBoundaryRules {
  const gitattributesVendored = parseGitattributesVendored(workspaceRoot);
  const autoVendored = detectBulkImportPrefixes(workspaceRoot, countSubtreeFiles(rels));
  return { confirmedActive: [], confirmedVendored: [], gitattributesVendored, autoVendored, source: 'local-detected' };
}

export function mergeBoundaryRules(base: RepoBoundaryRules, overlay: Partial<RepoBoundaryRules>): RepoBoundaryRules {
  const uniq = (a: string[], b: string[]) => [...new Set([...a, ...b].map(normalizePrefix).filter(Boolean))];
  const confirmedActive = uniq(base.confirmedActive, overlay.confirmedActive ?? []);
  const confirmedVendored = uniq(base.confirmedVendored, overlay.confirmedVendored ?? []);
  const gitattributesVendored = uniq(base.gitattributesVendored, overlay.gitattributesVendored ?? []);
  const autoVendored = uniq(base.autoVendored, overlay.autoVendored ?? []);
  const source: RepoBoundaryRules['source'] =
    (confirmedActive.length > 0 || confirmedVendored.length > 0)
      ? 'kb-confirmed'
      : overlay.source === 'kb-auto' ? 'kb-auto' : base.source;
  return { confirmedActive, confirmedVendored, gitattributesVendored, autoVendored, source };
}
