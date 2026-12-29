/**
 * SA4E-445 fix #4 — SHA-256 cached LLM digest for agent personas — Types & Constants.
 */
import * as crypto from 'node:crypto';

export const DIGEST_SCHEMA_VERSION = 2;

export interface AgentPersonaDigest {
  schemaVersion?: number;
  sha256: string;
  promptHash?: string;
  sourcePath?: string;
  sourceBytes: number;
  digest: string;
  hardConstraints: string[];
  updatedAt: string;
}

export interface AgentPersonaDigestCache {
  [role: string]: AgentPersonaDigest;
}

const CACHE_DIR = '.code-intel/cache';
const CACHE_FILE = 'agent-persona-digests.json';
const PEERBUS_BLOCK_START = '<!-- SA4E-385:PEERBUS-GUIDANCE:BEGIN -->';
const PEERBUS_BLOCK_END = '<!-- SA4E-385:PEERBUS-GUIDANCE:END -->';
const HARD_CONSTRAINT_PATTERNS = [
  /\bMUST\b/i,
  /\bNEVER\b/i,
  /\bMANDATORY\b/i,
  /⛔/,
];

/** Compute SHA-256 of file content. */
export function computeSha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

export { CACHE_DIR, CACHE_FILE, PEERBUS_BLOCK_START, PEERBUS_BLOCK_END, HARD_CONSTRAINT_PATTERNS };