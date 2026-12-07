/**
 * SA4E-445 — Single-session context recall from KB.
 *
 * When SessionCompactor compacts the live transcript (raw history is
 * discarded, only the LLM summary survives in-context), the raw messages are
 * ingested into the backend KB under a session-scoped source. A follow-up
 * tool lets the model pull back the parts it needs (LLM-selected,
 * char-bounded) instead of re-running the whole exploration.
 *
 * Reuses the SAME KB port + MCP-unwrap helper as worker-findings so the
 * ingest/recall path is byte-identical (single source of truth).
 */
import { debugError, debugLog } from '../../debug-logger.js';
import { extractText } from '../../pi-agent/context-retrieval/search-provider.js';
import { requireWorkerFindingsKb } from '../../pi-workflow/peer/worker-findings-kb-port.js';
import { recordRecallSelected } from '../../pi-workflow/session-host/thread-state-ledger.js';

/** KB knowledge type for compacted single-session history. */
export const CONTEXT_HISTORY_KB_TYPE = 'WORKER_FINDING';

/** Session-scoped KB source prefix for compacted history. */
export const CONTEXT_HISTORY_SOURCE = 'context-history';

/** Max stored chars per compacted chunk (keeps KB entries reviewable). */
export const MAX_CONTEXT_CHUNK_CHARS = 8000;

/** Default / max chars returned per recall (keeps the parent's context dense). */
export const DEFAULT_RECALL_CHARS = 2000;
export const MAX_RECALL_CHARS = 6000;

/** Selector LLM timeout (ms) — falls back to a plain excerpt when exceeded. */
export const RECALL_LLM_TIMEOUT_MS = 20_000;

/** Marker the selector returns when a chunk has nothing relevant. */
const NONE = 'NO RELEVANT FINDINGS';

/**
 * One ingestable chunk of a compacted transcript.
 * @property text - raw chat content (role-prefixed lines)
 * @property summary - one-line LLM digest, used by the recall selector
 */
export interface ContextChunk {
  text: string;
  summary: string;
  messageCount: number;
}

/** Ingest outcome (one KB entry per chunk, plus an index row). */
export interface IngestResult {
  kbId: number | null;
  chunkIndex: number;
  error?: string;
}

/**
 * Ingest compacted history into the KB.
 * @param sessionId - chat-tab id (scopes the KB source)
 * @param chunks - chunks produced by the compactor
 * @returns one IngestResult per chunk (kbId=null + error when KB is down)
 */
export async function ingestContextHistory(
  sessionId: string,
  chunks: readonly ContextChunk[],
): Promise<IngestResult[]> {
  const out: IngestResult[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    if (!chunk || !chunk.text) { out.push({ kbId: null, chunkIndex: i, error: 'empty chunk' }); continue; }
    const text = chunk.text.slice(0, MAX_CONTEXT_CHUNK_CHARS);
    try {
      const raw = await requireWorkerFindingsKb().callTool('mem_ingest', {
        content: text,
        summary: `${chunk.summary || 'Compacted context'}. ${i + 1}/${chunks.length} (${chunk.messageCount} messages).`,
        type: CONTEXT_HISTORY_KB_TYPE,
        scope: 'PROJECT',
        source: `${CONTEXT_HISTORY_SOURCE}/${sessionId}/chunk-${i}`,
        tags: 'context-history,compaction',
      });
      const m = /id=(\d+)/.exec(extractText(raw) ?? '');
      if (!m) throw new Error(`mem_ingest did not return an id: ${String(raw).slice(0, 160)}`);
      out.push({ kbId: Number(m[1]), chunkIndex: i });
    } catch (err) {
      debugError('[ContextRecall] KB ingest failed — gap recorded', err as Error);
      out.push({ kbId: null, chunkIndex: i, error: (err as Error).message });
    }
  }
  return out;
}

/**
 * Recall the parts of one session's compacted history that answer `query`.
 * Mirrors worker-findings-recall: LLM-select within a char budget; plain
 * excerpt when no LLM is wired. Returns gaps for chunks that were never
 * stored (KB outage at compact time).
 */
export async function recallContextHistory(
  sessionId: string,
  query: string,
  kbIds: readonly (number | null)[],
  llm?: { chat(messages: Array<{ role: string; content: string }>, options?: { maxTokens?: number }): Promise<string> },
  maxChars = DEFAULT_RECALL_CHARS,
): Promise<{ text: string; usedIds: number[]; gaps: string[] }> {
  const capped = Math.min(Math.max(200, maxChars), MAX_RECALL_CHARS);
  const per = Math.max(200, Math.floor(capped / Math.max(1, kbIds.length)));
  const parts: string[] = [];
  const used: number[] = [];
  const gaps: string[] = [];
  for (let i = 0; i < kbIds.length; i++) {
    const id = kbIds[i];
    if (id === null) { gaps.push(`chunk ${i + 1}: not stored`); continue; }
    let body: string;
    try {
      const raw = await requireWorkerFindingsKb().callTool('mem_get', { id });
      body = extractText(raw) ?? '';
    } catch (err) {
      debugError(`[ContextRecall] mem_get #${id} failed`, err as Error);
      gaps.push(`chunk ${i + 1}: recall error (${(err as Error).message})`);
      continue;
    }
    if (!body.trim()) { gaps.push(`chunk ${i + 1}: empty (system issue, not a missing finding)`); continue; }
    let picked = body.slice(0, per);
    if (llm) {
      try {
        const sel = await selectRelevantChunk(llm, query, body, per);
        picked = sel || picked;
      } catch { /* fall back to plain excerpt */ }
    }
    if (!picked || picked.startsWith(NONE)) continue;
    parts.push(`[chunk ${i + 1}]\n${picked.slice(0, per)}`);
    used.push(id);
    // SA4E-411 P0-1: WHICH KB entries the LLM selected is a decision that must
    // replay — fold it into the thread state (the recall cache alone is RAM).
    recordRecallSelected(sessionId, String(id), `chunk-${i + 1}`);
  }
  const text = parts.length > 0 ? parts.join('\n\n').slice(0, capped) : `NO RELEVANT FINDINGS for: ${query}`;
  return { text, usedIds: used, gaps };
}

/** One LLM call selecting the parts of ONE chunk that answer the query. */
async function selectRelevantChunk(
  llm: { chat(messages: Array<{ role: string; content: string }>, options?: { maxTokens?: number }): Promise<string> },
  query: string,
  body: string,
  cap: number,
): Promise<string> {
  const out = await llm.chat([
    {
      role: 'system',
      content:
        'You extract evidence for a coordinator. From the compacted history, copy ONLY the parts that ' +
        'answer the QUESTION: keep file:line, findings, decisions, constraints, code references verbatim. ' +
        `Never add facts. If nothing is relevant reply exactly "${NONE}". Max ${cap} chars, no preamble.`,
    },
    { role: 'user', content: `QUESTION: ${query}\n\nCOMPACTED HISTORY:\n${body}` },
  ], { maxTokens: Math.ceil(cap / 3) + 200 }); // ~3 chars/token + headroom
  const t = (out ?? '').trim();
  if (!t || t === NONE) return '';
  return t;
}

/**
 * Split a transcript into chunks of at most `max` messages, preserving order.
 * Each chunk text is role-prefixed lines + a one-line LLM digest placeholder
 * (the caller may fill `summary` later; ingest works without it).
 */
export function chunkTranscript(
  messages: ReadonlyArray<{ role: string; content: string }>,
  max = 8,
): ContextChunk[] {
  const out: ContextChunk[] = [];
  for (let i = 0; i < messages.length; i += max) {
    const slice = messages.slice(i, i + max);
    const text = slice.map((m) => `[${m.role}] ${m.content}`).join('\n').trim();
    // Skip chunks whose only content is the role marker (empty content).
    if (!text || slice.every((m) => !(m.content ?? '').trim())) continue;
    out.push({ text, summary: '', messageCount: slice.length });
  }
  return out;
}

/** Log a compacted-history ingest outcome (best-effort, never throws). */
export function logIngestOutcome(sessionId: string, results: readonly IngestResult[]): void {
  const ok = results.filter((r) => r.kbId !== null).length;
  debugLog(`[ContextRecall] session=${sessionId} ingested ${ok}/${results.length} chunks`);
}
