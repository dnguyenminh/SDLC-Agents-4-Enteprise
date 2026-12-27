/**
 * SA4E-445 fix #4 — SHA-256 cached LLM digest for agent personas — Cache operations.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { debugLog } from '../../debug-logger.js';
import { AgentPersonaDigest, AgentPersonaDigestCache, computeSha256, CACHE_DIR, CACHE_FILE, DIGEST_SCHEMA_VERSION } from './agent-persona-digest-types.js';

/** Load cache from disk. */
export function loadCache(workspaceRoot: string): Record<string, AgentPersonaDigest> {
  const cachePath = path.join(workspaceRoot, '.pi/cache', 'agent-persona-digests.json');
  try {
    if (!fs.existsSync(cachePath)) return {};
    const raw = fs.readFileSync(cachePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

/** Save cache to disk atomically (unique temp → rename). */
export function saveCache(workspaceRoot: string, cache: Record<string, AgentPersonaDigest>): void {
  const cacheDir = path.join(workspaceRoot, '.pi/cache');
  const cachePath = path.join(cacheDir, 'agent-persona-digests.json');
  const tempPath = `${cachePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(tempPath, JSON.stringify(cache, null, 2), 'utf8');
    fs.renameSync(tempPath, cachePath);
  } catch (err) {
    debugLog(`[agent-persona-digest] failed to save cache: ${err instanceof Error ? err.message : String(err)}`);
    try { fs.unlinkSync(tempPath); } catch { /* ignore */ }
  }
}

/** Get cache entry for a role, validating schema version, hash, and optional prompt/source metadata. */
export function getCachedDigest(
  workspaceRoot: string,
  role: string,
  fileContent: string,
  expected?: { promptHash?: string; sourcePath?: string },
): AgentPersonaDigest | null {
  const cache = loadCache(workspaceRoot);
  const sha256 = computeSha256(fileContent);
  const entry = cache[role];
  if (!entry) return null;
  if (entry.sha256 !== sha256) return null;
  if (entry.schemaVersion !== undefined && entry.schemaVersion !== DIGEST_SCHEMA_VERSION) return null;
  if (expected?.promptHash && entry.promptHash && entry.promptHash !== expected.promptHash) return null;
  if (expected?.sourcePath && entry.sourcePath && entry.sourcePath !== expected.sourcePath) return null;
  return entry;
}