/**
 * SA4E-445 Vòng 2.5 — the OFFLOAD of a compacted `mem_search` result.
 *
 * THE EVIDENCE MUST SURVIVE THE COMPACTION: the raw payload (61.050 chars in
 * the UAT r2 session) is written to the SESSION temp-KB (a local file under
 * `.pi/sessions/<tabId>/`) before it leaves the context. The cross-validation
 * of the run can still read it; the MODEL never pays for it.
 *
 * WHY THE BACKEND KB MIRROR IS OFF: the payload IS the backend KB content
 * (the result of a KB search). Mirroring it back would DUPLICATE every entry
 * and POLLUTE the next `mem_search` with the previous searches — a feedback
 * loop. The local store keeps the full text; the KB keeps its own copy.
 */
import { getOrCreateTempKbStore, hashCompactionKey } from './temp-kb-compaction-store.js';
import {
  compactMemSearchText, memOffloadNote, MEM_SEARCH_TOOL_NAME,
} from './mem-search-compaction.js';
import { memCompactMaxChars, memNeedsCompaction, type MemBudgetContext } from './mem-search-budget.js';
import type { FeedbackResultEvent, FeedbackResultPatch } from './models/tool-feedback.js';

/** The raw text of a tool result (the text parts joined). */
export function resultTextOf(e: FeedbackResultEvent): string {
  return e.content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n');
}

/** Offload the raw payload to the LOCAL temp-KB (never the backend KB). */
export function offloadMemRaw(sessionId: string, workspaceRoot: string | undefined, raw: string, toolCallId: string): string | undefined {
  try {
    const store = getOrCreateTempKbStore(sessionId, workspaceRoot);
    const entry = store.offload({
      sessionId, workspaceRoot, sourceKey: hashCompactionKey('mem_search', raw), kind: 'tool_result',
      turnIndex: 0, toolCallId, toolName: MEM_SEARCH_TOOL_NAME, rawContent: raw,
      digest: `mem_search result (${raw.length} chars)`, fileLineRefs: [], verifiedFacts: [], deadEnds: [],
      mirrorToBackendKb: false,
    });
    return entry.id;
  } catch {
    return undefined;
  }
}

/**
 * The patch of a `mem_search` result (the compacted text).
 *
 * SA4E-445 vá 4 — the DYNAMIC decision: the payload is compacted ONLY when
 * the chat + the payload cross the safe threshold of the tier. Below it the
 * payload stays 100% (the compaction is lossy — it drops the `Content:` of
 * every entry). The compacted shape always keeps the ID + the title + the
 * source of the first entries (the recall handle).
 *
 * Fail-open: any error returns undefined (the RAW result stays — the run
 * continues, the context is only bigger).
 */
export function memSearchPatch(
  e: FeedbackResultEvent, sessionId?: string, workspaceRoot?: string,
  ctx: MemBudgetContext = {},
): FeedbackResultPatch | undefined {
  if (e.toolName !== MEM_SEARCH_TOOL_NAME || e.isError) return undefined;
  const raw = resultTextOf(e);
  if (!memNeedsCompaction(raw, ctx)) return undefined;
  try {
    const entryId = sessionId ? offloadMemRaw(sessionId, workspaceRoot, raw, e.toolCallId) : undefined;
    const compacted = compactMemSearchText(raw, {
      maxChars: memCompactMaxChars(ctx, raw.length),
      offloadNote: memOffloadNote(raw.length, entryId),
    });
    return { content: [{ type: 'text', text: compacted.text }] };
  } catch {
    return undefined;
  }
}
