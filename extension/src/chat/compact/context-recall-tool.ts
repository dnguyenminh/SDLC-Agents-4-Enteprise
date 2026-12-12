/**
 * SA4E-445 — peer tool `context_recall`: pull compacted single-session
 * history back from the KB (LLM-selected, char-bounded).
 *
 * Binds the caller tab to its own compacted-history index — the tool can
 * only read chunks that THIS session ingested at compact time.
 */
import { Type } from 'typebox';
import { z } from 'zod';
import { readContextHistoryIndex } from '../../pi-workflow/session-host/context-history-index.js';
import { WORKER_FINDINGS_RECALL_TOOL } from '../../pi-workflow/session-host/worker-findings-types.js';
import { recallContextHistory, MAX_RECALL_CHARS, DEFAULT_RECALL_CHARS } from './context-recall.js';

export const CONTEXT_RECALL_TOOL = 'context_recall';

/**
 * Recall params (zod-validated at the tool layer).
 */
const RecallArgsSchema = z.object({
  query: z.string().trim().min(1),
  maxChars: z.number().int().min(200).max(MAX_RECALL_CHARS).default(DEFAULT_RECALL_CHARS),
});

/** MCP-style text result (same shape as peer_findings tools). */
function textResult(result: unknown): unknown {
  return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], details: result };
}

/**
 * Build the recall tool for one calling tab.
 * @param callerTabId - coordinator tab (only its own compacted-history index is readable)
 * @param llm - selector model; undefined → plain excerpts (flagged in the result)
 */
export function buildContextRecallTool(
  callerTabId: string,
  workspaceRoot: string,
  llm?: { chat(messages: Array<{ role: string; content: string }>, options?: { maxTokens?: number }): Promise<string> },
) {
  return {
    name: CONTEXT_RECALL_TOOL,
    label: 'Recall compacted context',
    description:
      'Recall compacted history of THIS session from the KB. Ask a focused question; an LLM returns only the ' +
      'relevant parts (findings, file:line, decisions) within maxChars. Use after auto-compaction when the ' +
      'in-context summary is not enough.',
    parameters: Type.Object({
      query: Type.String({ description: 'What you need from the compacted history (e.g. "findings about user.service.ts SQL injection").' }),
      maxChars: Type.Optional(Type.Number({ description: `Max chars to return (default ${DEFAULT_RECALL_CHARS}, max ${MAX_RECALL_CHARS}).` })),
    }),
    promptSnippet: 'Recall compacted context (by question) from the KB',
    promptGuidelines: [
      'Compacted history is NOT in your prompt — only a summary is. Call context_recall to read it back.',
      'Ask narrow questions to keep your context small.',
    ],
    execute: async (_id: string, params: unknown, _signal?: AbortSignal) => {
      const parsed = RecallArgsSchema.safeParse(params ?? {});
      if (!parsed.success) {
        return textResult({ error: { code: 'PEER_010', message: `Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}` } });
      }
      const index = readContextHistoryIndex(callerTabId, workspaceRoot);
      if (index.length === 0) {
        return textResult({ text: 'No compacted context stored for this session.', usedIds: [], gaps: [] });
      }
      const kbIds = index.map((e) => e.kbId);
      try {
        return textResult(await recallContextHistory(callerTabId, parsed.data.query, kbIds, llm, parsed.data.maxChars));
      } catch (err) {
        return textResult({ error: { code: 'KB_UNAVAILABLE', message: `Recall failed: ${(err as Error).message}` } });
      }
    },
  };
}
