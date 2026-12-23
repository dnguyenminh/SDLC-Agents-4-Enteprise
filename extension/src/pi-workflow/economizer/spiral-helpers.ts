/**
 * Spiral state (SA4E-445 B1) — Helper functions.
 *
 * Helper functions for the spiral state: canonTool, basename, failureSig.
 */
import { createHash } from 'node:crypto';
import { ERR_RE, TOOL_CANON } from './spiral-constants.js';

/** Canonical tool names — one code path for every agent-style tool naming. */
export function canonTool(name: string | undefined): string {
  const raw = (name || '').trim().toLowerCase();
  return TOOL_CANON[raw] ?? raw ?? '?';
}

/** The last component of a path in either separator. */
export function basename(p: string | undefined): string {
  if (!p) return '';
  return p.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() ?? '';
}

/** A normalized signature of a failing output — a hash, never the content. */
export function failureSig(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const line = text.split(/\r?\n/).find((l) => ERR_RE.test(l));
  if (line === undefined) return undefined;
  const norm = line.replace(/0x[0-9a-f]+|\d+|\/\S+/gi, '').trim();
  if (!norm) return undefined;
  return createHash('md5').update(norm).digest('hex').slice(0, 10);
}

/** One completed tool call, as the fold sees it. */
export interface ToolCallObservation {
  toolName: string;
  input?: Record<string, unknown>;
  resultText?: string;
  /** What the agent reported: true = failed, false = succeeded, undefined = unknown. */
  failed?: boolean;
  /** SA4E-445 fix #2: the canonicalized args for tracking repeated call signatures. */
  canonicalArgs?: string;
}