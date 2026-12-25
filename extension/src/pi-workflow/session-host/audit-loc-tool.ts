/**
 * Read-only `audit_loc` custom tool — fast deterministic physical line-count
 * audit with standard excludes (no third-party/bundle/generated noise).
 * Keeps small-tier models from burning 10-70 inline `sandbox_exec` calls.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Type } from 'typebox';
import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import { resolveContainedPath } from '../../pi-agent/context-retrieval/path-containment.js';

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
  top: Type.Optional(Type.Number({ description: 'Maximum violations to list (default 40, max 100)' })),
});

export interface LocEntry { rel: string; lines: number; over: number }
export interface AuditLocSummary {
  rootRel: string;
  maxLines: number;
  scanned: number;
  violations: LocEntry[];
  truncated: number;
}

function normalizeExts(raw?: string[]): Set<string> {
  const list = raw && raw.length > 0 ? raw : DEFAULT_EXTENSIONS;
  return new Set(list.map((e) => (e.startsWith('.') ? e.toLowerCase() : `.${e.toLowerCase()}`)));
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
    const ext = path.extname(ent.name).toLowerCase();
    if (exts.has(ext)) out.push(path.join(dir, ent.name));
  }
}

export function runAuditLoc(
  workspaceRoot: string,
  params: { path?: string; max_lines?: number; extensions?: string[]; top?: number },
): AuditLocSummary {
  const relArg = (params.path ?? '.').trim() || '.';
  const targetDir = resolveContainedPath(workspaceRoot, relArg);
  if (!targetDir) throw new Error(`Path escapes workspace root: ${relArg}`);
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    throw new Error(`Directory not found inside workspace: ${relArg}`);
  }
  const maxLines = typeof params.max_lines === 'number' && params.max_lines > 0 ? Math.floor(params.max_lines) : 200;
  const top = Math.min(100, Math.max(1, typeof params.top === 'number' ? Math.floor(params.top) : 40));
  const files: string[] = [];
  walkFiles(targetDir, normalizeExts(params.extensions), files);
  const violations: LocEntry[] = [];
  for (const abs of files) {
    let lines = 0;
    try { lines = countPhysicalLines(abs); } catch { continue; }
    if (lines > maxLines) {
      const rel = path.relative(workspaceRoot, abs).split(path.sep).join('/');
      violations.push({ rel, lines, over: lines - maxLines });
    }
  }
  violations.sort((a, b) => b.lines - a.lines || a.rel.localeCompare(b.rel));
  const shown = violations.slice(0, top);
  return {
    rootRel: path.relative(workspaceRoot, targetDir).split(path.sep).join('/') || '.',
    maxLines,
    scanned: files.length,
    violations: shown,
    truncated: Math.max(0, violations.length - shown.length),
  };
}

function formatSummary(s: AuditLocSummary): string {
  const totalViolations = s.violations.length + s.truncated;
  const header = `AUDIT_LOC root="${s.rootRel}" max_lines=${s.maxLines} | scanned=${s.scanned} | violations=${totalViolations}`;
  if (totalViolations === 0) return `${header}\nNo files exceed ${s.maxLines} lines.`;
  const rows = s.violations.map((v) => `  ${String(v.lines).padStart(5)}  (+${v.over})  ${v.rel}`);
  const tail = s.truncated > 0 ? [`... and ${s.truncated} more violation(s)`] : [];
  return [header, ...rows, ...tail].join('\n');
}

export function createAuditLocTool(workspaceRoot: string): ToolDefinition<typeof auditLocSchema, unknown> {
  return {
    name: AUDIT_LOC_TOOL_NAME,
    label: 'Audit LOC',
    description:
      'Deterministic read-only line-count audit across workspace source files. ' +
      'Excludes node_modules, build/dist/out/target, third_party, vendor, generated, svelte-shim, *.min.*, *.bundle.js, *.d.ts. ' +
      'Returns exact physical line counts sorted descending.',
    promptSnippet: 'Count exact LOC per file and list files exceeding max_lines (default 200)',
    parameters: auditLocSchema,
    execute: async (_id, params) => {
      try {
        const text = formatSummary(runAuditLoc(workspaceRoot, params));
        return { content: [{ type: 'text' as const, text }], details: {} };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: 'text' as const, text: `AUDIT_LOC_ERROR: ${msg}` }], isError: true, details: {} };
      }
    },
  };
}
