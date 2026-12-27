/**
 * Read-only `audit_loc` custom tool — fast deterministic physical line-count
 * audit with standard excludes AND project-agnostic KB-backed boundary
 * classification (`active` | `vendored` | `test`).
 * Zero hardcoded repo paths; auto-learns and shares boundaries through KB.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Type } from 'typebox';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import { resolveContainedPath } from '../../pi-agent/context-retrieval/path-containment.js';
import {
  classifyRelPath,
  detectLocalBoundaryRules,
  emptyBoundaryRules,
  mergeBoundaryRules,
  normalizePrefix,
  type BoundaryRole,
  type RepoBoundaryRules,
} from './repo-boundary-detector.js';
import { loadRepoBoundaryFromKb, persistAutoBoundaryToKb } from './repo-boundary-kb.js';

export const AUDIT_LOC_TOOL_NAME = 'audit_loc';

const DEFAULT_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.java', '.kt', '.go', '.rs', '.cs'];
const EXCLUDED_DIRS = new Set([
  'node_modules', '.git', '.pi', '.code-intel', '.gradle', '.idea', '.vscode',
  'dist', 'out', 'build', 'target', 'bin', 'coverage', 'third_party', 'vendor',
  'generated', 'generated-sources', 'svelte-shim', '__pycache__', '.venv', 'venv',
]);
const EXCLUDED_SUFFIX_RE = /(\.min\.(js|css)|\.bundle\.js|\.d\.ts)$/i;

const auditLocSchema = Type.Object({
  path: Type.Optional(Type.String({ description: 'Workspace-relative directory to scan (default ".")' })),
  max_lines: Type.Optional(Type.Number({ description: 'Line limit threshold (default 200)' })),
  extensions: Type.Optional(Type.Array(Type.String(), { description: 'File extensions to include (e.g. [".ts", ".java"])' })),
  exclude: Type.Optional(Type.Array(Type.String(), { description: 'Workspace-relative path prefixes to skip' })),
  exclude_tests: Type.Optional(Type.Boolean({ description: 'Omit test files from the violation list (default false; tests are still grouped separately)' })),
  top: Type.Optional(Type.Number({ description: 'Maximum violations to list (default 40, max 100)' })),
});

export interface AuditLocParams {
  path?: string; max_lines?: number; extensions?: string[]; exclude?: string[]; exclude_tests?: boolean; top?: number;
}
export interface LocEntry { rel: string; lines: number; over: number; role?: BoundaryRole }
export interface AuditLocSummary {
  rootRel: string; maxLines: number; scanned: number; violations: LocEntry[]; truncated: number;
  boundarySource?: RepoBoundaryRules['source']; autoVendored?: string[]; roleCounts?: Record<BoundaryRole, number>;
}

function normalizeExts(raw?: string[]): Set<string> {
  const list = raw && raw.length > 0 ? raw : DEFAULT_EXTENSIONS;
  return new Set(list.map((e) => (e.startsWith('.') ? e.toLowerCase() : `.${e.toLowerCase()}`)));
}

function isExcludedByUser(rel: string, excludes: string[]): boolean {
  const norm = normalizePrefix(rel);
  return excludes.some((p) => {
    const np = normalizePrefix(p);
    return np.length > 0 && (norm === np || norm.startsWith(`${np}/`));
  });
}

function countPhysicalLines(filePath: string): number {
  const content = fs.readFileSync(filePath, 'utf8');
  if (content.length === 0) return 0;
  const trimmed = content.endsWith('\n') ? content.slice(0, -1) : content;
  return trimmed.length === 0 ? 0 : trimmed.split('\n').length;
}

function walkFiles(dir: string, exts: Set<string>, out: string[]): void {
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const ent of entries) {
    if (ent.isDirectory()) {
      if (!EXCLUDED_DIRS.has(ent.name)) walkFiles(path.join(dir, ent.name), exts, out);
      continue;
    }
    if (!ent.isFile() || EXCLUDED_SUFFIX_RE.test(ent.name)) continue;
    if (exts.has(path.extname(ent.name).toLowerCase())) out.push(path.join(dir, ent.name));
  }
}

function scanWorkspace(workspaceRoot: string, params: AuditLocParams): { rootRel: string; maxLines: number; top: number; files: Array<{ abs: string; rel: string }> } {
  const relArg = (params.path ?? '.').trim() || '.';
  const targetDir = resolveContainedPath(workspaceRoot, relArg);
  if (!targetDir) throw new Error(`Path escapes workspace root: ${relArg}`);
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    throw new Error(`Directory not found inside workspace: ${relArg}`);
  }
  const maxLines = typeof params.max_lines === 'number' && params.max_lines > 0 ? Math.floor(params.max_lines) : 200;
  const top = Math.min(100, Math.max(1, typeof params.top === 'number' ? Math.floor(params.top) : 40));
  const rawFiles: string[] = [];
  walkFiles(targetDir, normalizeExts(params.extensions), rawFiles);
  const excludes = (params.exclude ?? []).map(normalizePrefix).filter(Boolean);
  const files = rawFiles
    .map((abs) => ({ abs, rel: path.relative(workspaceRoot, abs).split(path.sep).join('/') }))
    .filter((f) => !isExcludedByUser(f.rel, excludes));
  return { rootRel: path.relative(workspaceRoot, targetDir).split(path.sep).join('/') || '.', maxLines, top, files };
}

function buildSummary(
  scan: ReturnType<typeof scanWorkspace>,
  params: AuditLocParams,
  rules?: RepoBoundaryRules,
): AuditLocSummary {
  const roleCounts: Record<BoundaryRole, number> = { active: 0, vendored: 0, test: 0 };
  const all: LocEntry[] = [];
  for (const f of scan.files) {
    let lines = 0;
    try { lines = countPhysicalLines(f.abs); } catch { continue; }
    if (lines <= scan.maxLines) continue;
    const role = rules ? classifyRelPath(f.rel, rules) : undefined;
    if (role) roleCounts[role]++;
    if (params.exclude_tests && role === 'test') continue;
    all.push(role ? { rel: f.rel, lines, over: lines - scan.maxLines, role } : { rel: f.rel, lines, over: lines - scan.maxLines });
  }
  all.sort((a, b) => b.lines - a.lines || a.rel.localeCompare(b.rel));
  const shown = all.slice(0, scan.top);
  return {
    rootRel: scan.rootRel,
    maxLines: scan.maxLines,
    scanned: scan.files.length,
    violations: shown,
    truncated: Math.max(0, all.length - shown.length),
    ...(rules ? { boundarySource: rules.source, autoVendored: [...rules.confirmedVendored, ...rules.gitattributesVendored, ...rules.autoVendored], roleCounts } : {}),
  };
}

/** Synchronous deterministic audit (kept backwards-compatible for callers/tests). */
export function runAuditLoc(workspaceRoot: string, params: AuditLocParams): AuditLocSummary {
  return buildSummary(scanWorkspace(workspaceRoot, params), params);
}

/** Async audit enriched with KB-shared repo boundary rules + auto-detection bootstrap. */
export async function runAuditLocWithBoundary(
  workspaceRoot: string,
  params: AuditLocParams,
  bridgeTools?: AgentTool[],
): Promise<AuditLocSummary> {
  const scan = scanWorkspace(workspaceRoot, params);
  const { rules: kbRules, hasKbEntry } = await loadRepoBoundaryFromKb(workspaceRoot, bridgeTools);
  const localRules = hasKbEntry && kbRules.source === 'kb-confirmed'
    ? emptyBoundaryRules('local-detected')
    : detectLocalBoundaryRules(workspaceRoot, scan.files.map((f) => f.rel));
  const effective = mergeBoundaryRules(localRules, kbRules);
  if (!hasKbEntry && (effective.autoVendored.length > 0 || effective.gitattributesVendored.length > 0)) {
    void persistAutoBoundaryToKb(workspaceRoot, effective, bridgeTools);
  }
  return buildSummary(scan, params, effective);
}

function formatSummary(s: AuditLocSummary): string {
  const total = s.violations.length + s.truncated;
  const lines = [`AUDIT_LOC root="${s.rootRel}" max_lines=${s.maxLines} | scanned=${s.scanned} | violations=${total}`];
  if (s.roleCounts && s.boundarySource) {
    lines.push(`BOUNDARY source=${s.boundarySource} | active=${s.roleCounts.active} vendored=${s.roleCounts.vendored} test=${s.roleCounts.test}`);
    if (s.autoVendored?.length) lines.push(`VENDORED_PREFIXES: ${[...new Set(s.autoVendored)].join(', ')}`);
  }
  if (total === 0) return [...lines, `No files exceed ${s.maxLines} lines.`].join('\n');
  for (const v of s.violations) lines.push(`  ${String(v.lines).padStart(5)}  (+${v.over})${v.role ? ` [${v.role}]` : ''}  ${v.rel}`);
  if (s.truncated > 0) lines.push(`... and ${s.truncated} more violation(s)`);
  return lines.join('\n');
}

export function createAuditLocTool(workspaceRoot: string, bridgeTools?: AgentTool[]): ToolDefinition<typeof auditLocSchema, unknown> {
  return {
    name: AUDIT_LOC_TOOL_NAME,
    label: 'Audit LOC',
    description:
      'Deterministic read-only line-count audit across workspace source files. ' +
      'Classifies violations into [active], [vendored], and [test] using KB-shared repo boundaries, ' +
      '.gitattributes linguist-vendored, and git bulk-import signals (zero hardcoded project paths).',
    promptSnippet: 'Count exact LOC per file grouped by active/vendored/test role (default max_lines=200)',
    parameters: auditLocSchema,
    execute: async (_id, params) => {
      try {
        const text = formatSummary(await runAuditLocWithBoundary(workspaceRoot, params, bridgeTools));
        return { content: [{ type: 'text' as const, text }], details: {} };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: 'text' as const, text: `AUDIT_LOC_ERROR: ${msg}` }], isError: true, details: {} };
      }
    },
  };
}
