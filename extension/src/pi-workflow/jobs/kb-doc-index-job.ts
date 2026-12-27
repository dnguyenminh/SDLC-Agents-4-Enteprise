/**
 * SA4E-445 — Headless KB document batch-indexing job built on DurableJobRunner.
 * Discovers document files safely inside `workspaceRoot` and ingests each file
 * via an injected callback (typically `mem_ingest_file`), checkpointing after
 * every item so pause / resume / reload never re-indexes completed files.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveContainedPath } from '../../pi-agent/context-retrieval/path-containment.js';
import type { DurableJobHandler } from './models/durable-job.js';

export const KB_DOC_INDEX_JOB_KIND = 'kb-doc-index';

export interface KbDocIndexItem {
  /** Workspace-relative POSIX path to the document file. */
  relPath: string;
  /** Document KB type (e.g. REQUIREMENT, ARCHITECTURE, PROCEDURE). */
  docType: string;
}

export type KbDocIngestFn = (absPath: string, docType: string, signal: AbortSignal) => Promise<'succeeded' | 'skipped' | void>;

const DEFAULT_DOC_EXTS = new Set(['.md', '.txt', '.rst', '.adoc', '.json', '.yaml', '.yml']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.pi', '.code-intel', 'dist', 'out', 'build', 'coverage']);

function walkDocFiles(dir: string, workspaceRoot: string, exts: Set<string>, out: string[]): void {
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const ent of entries) {
    if (ent.isDirectory()) {
      if (!SKIP_DIRS.has(ent.name)) walkDocFiles(path.join(dir, ent.name), workspaceRoot, exts, out);
      continue;
    }
    if (!ent.isFile()) continue;
    const ext = path.extname(ent.name).toLowerCase();
    if (!exts.has(ext)) continue;
    const rel = path.relative(workspaceRoot, path.join(dir, ent.name)).split(path.sep).join('/');
    out.push(rel);
  }
}

function normalizeExtensions(extensions?: string[] | string): Set<string> {
  const raw = Array.isArray(extensions)
    ? extensions
    : typeof extensions === 'string'
      ? extensions.split(',')
      : [];
  const list = raw.map((e) => String(e).trim().toLowerCase()).filter(Boolean);
  return list.length > 0
    ? new Set(list.map((e) => (e.startsWith('.') ? e : `.${e}`)))
    : DEFAULT_DOC_EXTS;
}

/** Collects document items safely inside `workspaceRoot` sorted deterministically. */
export function collectKbDocItems(
  workspaceRoot: string,
  dirRel = 'documents',
  docType = 'REQUIREMENT',
  extensions?: string[] | string,
): KbDocIndexItem[] {
  const relArg = dirRel.trim() || 'documents';
  const targetDir = resolveContainedPath(workspaceRoot, relArg);
  if (!targetDir) throw new Error(`Path escapes workspace root: ${relArg}`);
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    throw new Error(`Directory not found inside workspace: ${relArg}`);
  }
  const exts = normalizeExtensions(extensions);
  const relPaths: string[] = [];
  walkDocFiles(targetDir, workspaceRoot, exts, relPaths);
  relPaths.sort();
  return relPaths.map((relPath) => ({ relPath, docType }));
}

/** Builds a cooperative DurableJobHandler for indexing one document per item. */
export function createKbDocIndexHandler(
  workspaceRoot: string,
  ingestFile: KbDocIngestFn,
): DurableJobHandler<KbDocIndexItem> {
  return async (item, _index, signal) => {
    if (signal.aborted) throw new Error('aborted');
    const absPath = resolveContainedPath(workspaceRoot, item.relPath);
    if (!absPath) throw new Error(`Path escapes workspace root: ${item.relPath}`);
    if (!fs.existsSync(absPath)) return 'skipped';
    const outcome = await ingestFile(absPath, item.docType, signal);
    return outcome === 'skipped' ? 'skipped' : 'succeeded';
  };
}
