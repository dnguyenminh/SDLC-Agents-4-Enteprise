/**
 * SA4E-445 FIX + PHẦN 9 (CC2/CC4) — the COMPACTION BLOCK builder.
 *
 * When a worker hits TOKEN_HEADROOM_REACHED (70% of the usable context), the
 * raw thinking + low-priority tool outputs are offloaded to the Temp KB and a
 * STRUCTURED digest is injected into the worker's active context so it can
 * finish WITHOUT re-reading. The block mirrors OpenCode's compaction format:
 *
 *   ----------------------Compaction· {ctx}/{window} ctx · {size} digest------------
 *   Objective / Next Move / Work State / Relevant Files / Important Context
 *
 * SA4E-445 PHẦN 9 — THE FIVE DEFECTS OF THE REAL BLOCK (UAT 2026-11-30,
 * tab `4072cc67` — the block was byte-identical in the UI and in the prompt):
 *
 *   1. `Decisions` was `thinking.trim().slice(0, 200)` — the OPENING PREAMBLE
 *      ("Let me start by exploring my scope…"), cut mid-word at `- e`. The
 *      analysis (9.358 chars) sat in the MIDDLE of the buffer and was lost;
 *   2. `Important Context` was `(none yet)` in 6/6 workers — it read the
 *      citations of `result.text`, which is EMPTY at trip time;
 *   3. the header reported the tokens of `lastThinking` / `resultText` — NOT
 *      the real context (the tab was at 9.602/16.384 tokens = 58.6%);
 *   4. the block was cut with `slice(0, MAX_COMPACTION_CHARS)` — a string cut
 *      in half, never at an item boundary;
 *   5. the block claimed `missing: none` while the evidence ledger carried
 *      the sha1 of the EMPTY string for every real read.
 *
 * THE FIX (the sections now have HONEST sources):
 *   - `Decisions` = the worker's OWN grounded conclusions → the digest (LLM
 *     or heuristic) → `(none yet)`;
 *   - `Important Context` = the host-verified findings → the digest context →
 *     `(none yet)`;
 *   - the header reports the REAL context counter and the REAL digest size;
 *   - the assembly drops WHOLE items when the budget is tight.
 *
 * (The SECTIONS live in worker-compaction-block-sections.ts — the block
 * BUILDER lives here, the TRIP publisher lives in the facade.)
 */
import { packSections } from './worker-compaction-block-content.js';
import { sectionsOf } from './worker-compaction-block-sections.js';
import { getOrCreateTempKbStore } from '../session-host/temp-kb-compaction-store.js';
import type { CompactionSummary } from './models/compaction-summary.js';

/** The header of one compaction block (the REAL context + the digest size). */
export function compactionHeader(contextTokens?: number, contextWindow?: number, digestChars = 0): string {
  const used = contextTokens === undefined ? '?' : `${(contextTokens / 1000).toFixed(1)}K`;
  const window = contextWindow === undefined ? '?' : `${(contextWindow / 1000).toFixed(1)}K`;
  const size = `${(digestChars / 1000).toFixed(1)}K`;
  return `----------------------Compaction· ${used}/${window} ctx · ${size} digest----------------------`;
}

/** The hard cap of the digest (chars) — it competes with the context it frees. */
export const MAX_COMPACTION_CHARS = 1600;

/** The input of the compaction block. */
export interface WorkerCompactionInput {
  task?: string;
  role?: string;
  sessionId: string;
  workspaceRoot: string;
  parentTabId?: string;
  resultText: string;
  toolCalls: number;
  thinking?: string;
  isSynthesis?: boolean;
  /** The digest (LLM or heuristic) of the current trip. */
  summary?: CompactionSummary;
  /** The REAL context counter of the worker tab (the header). */
  contextTokens?: number;
  /** The REAL context window of the worker tab (the header). */
  contextWindow?: number;
}

/** Build the structured compaction block (<= MAX_COMPACTION_CHARS, item boundaries). */
export function buildWorkerCompactionBlock(input: WorkerCompactionInput): string {
  const sections = sectionsOf(input);
  const body = packSections(sections, MAX_COMPACTION_CHARS - 120);
  const header = compactionHeader(input.contextTokens, input.contextWindow, body.length);
  const overflow = header.length + 1 + body.length - MAX_COMPACTION_CHARS;
  const finalBody = overflow > 0 ? packSections(sections, MAX_COMPACTION_CHARS - header.length - 1) : body;
  return `${compactionHeader(input.contextTokens, input.contextWindow, finalBody.length)}\n${finalBody}`;
}

/**
 * Offload the raw thinking to the session Temp KB (best-effort, never throws).
 *
 * SA4E-445 FIX: the old version wrote a `context-history-index.json` row with
 * `kbId: null` — the content was NOT retrievable from anywhere. The Temp KB
 * store persists the REAL content and mirrors it to the backend KB (a real
 * `kbId`).
 *
 * SA4E-445 PHẦN 9: the `digest` field was `thinking.trim().slice(0, 200)` —
 * the same preamble defect as the block. It now carries the FIRST REAL
 * conclusion of the digest (the LLM or the heuristic), never the opening.
 */
export function offloadThinkingToTempKb(
  sessionId: string, workspaceRoot: string, thinking: string, digest?: string,
): void {
  if (!sessionId || !workspaceRoot || !thinking.trim()) return;
  try {
    const store = getOrCreateTempKbStore(sessionId, workspaceRoot);
    store.offload({
      sessionId, workspaceRoot, sourceKey: `worker-thinking:${sessionId}:${thinking.length}:${thinking.slice(0, 64)}`,
      kind: 'thinking', turnIndex: 0, rawContent: thinking,
      digest: (digest ?? '').slice(0, 600), fileLineRefs: [], verifiedFacts: [], deadEnds: [],
    });
  } catch {
    /* best-effort — compaction must never break the worker */
  }
}
