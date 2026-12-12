/**
 * SA4E-445 PHẦN 9 — the BACKEND KB MIRROR of one Temp-KB entry.
 *
 * (Split out of temp-kb-compaction-store.ts — one concern per file, the repo
 * standard keeps every file inside 200 lines.)
 *
 * THE BOUNDED SURFACE:
 *   the LOCAL store keeps the FULL offloaded content (the old `slice(0, 8000)`
 *   cut the thinking in the middle of a thought — UAT 2026-11-30: two thinking
 *   entries were truncated at exactly 8.000 chars, and the truncated text was
 *   what the cross-validation block presented as "verified facts"). The KB
 *   payload is the bounded one, and the truncation is DECLARED so a reader
 *   never mistakes a clipped thinking for a complete one.
 */
import { extractText } from '../../pi-agent/context-retrieval/search-provider.js';
import { requireWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import { WORKER_FINDING_KB_TYPE } from './worker-findings-types.js';
import type { TempKbCompactedEntry } from './models/temp-kb-compaction.js';

/** The cap of the BACKEND KB mirror payload (the local store keeps it all). */
export const MAX_KB_MIRROR_CHARS = 8000;

/** The bounded body of the KB payload (the truncation is declared). */
export function kbMirrorBody(entry: TempKbCompactedEntry): string {
  if (entry.rawContent.length <= MAX_KB_MIRROR_CHARS) return entry.rawContent;
  const head = entry.rawContent.slice(0, MAX_KB_MIRROR_CHARS);
  return `${head}\n[TRUNCATED — ${entry.rawContent.length} chars in total]`;
}

/**
 * Ingest one entry into the backend KB.
 *
 * @returns The KB id, or `undefined` when the id could not be read.
 */
export async function ingestTempKbEntry(entry: TempKbCompactedEntry): Promise<number | undefined> {
  const kb = requireWorkerFindingsKb();
  const raw = await kb.callTool('mem_ingest', {
    content: `[${entry.kind.toUpperCase()}] ${entry.digest}\n\n---\n${kbMirrorBody(entry)}`,
    summary: `TempKB ${entry.kind} (${entry.id}) — ${entry.digest.slice(0, 120)}`,
    type: WORKER_FINDING_KB_TYPE,
    scope: 'PROJECT',
    source: `temp-kb/${entry.sessionId}/${entry.kind}/${entry.id}`,
    tags: `temp-kb,compaction,${entry.kind}`,
  });
  const match = /id=(\d+)/.exec(extractText(raw) ?? '');
  return match ? Number(match[1]) : undefined;
}
